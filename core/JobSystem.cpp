#include "core/JobSystem.h"

#include <algorithm>
#include <exception>
#include <stdexcept>

namespace tenon {

struct JobHandle::State {
    std::function<void()> task;
    std::atomic<bool> done{false};
    std::exception_ptr error;
};

namespace {

struct ParallelForState {
    std::atomic<std::uint32_t> next{0};
    std::mutex errorMutex;
    std::uint32_t firstErrorChunk = UINT32_MAX;
    std::exception_ptr error;
    std::function<void(std::uint32_t, std::uint32_t)> body;
    std::uint32_t count = 0;
    std::uint32_t grain = 1;
    std::uint32_t chunkCount = 0;
};

void runParallelChunks(const std::shared_ptr<ParallelForState>& state)
{
    for (;;) {
        const std::uint32_t chunk =
            state->next.fetch_add(1, std::memory_order_relaxed);
        if (chunk >= state->chunkCount) {
            return;
        }
        const std::uint32_t begin =
            static_cast<std::uint32_t>(static_cast<std::uint64_t>(chunk) *
                                       state->grain);
        const std::uint32_t end = static_cast<std::uint32_t>(
            std::min<std::uint64_t>(state->count,
                                    static_cast<std::uint64_t>(begin) +
                                        state->grain));
        try {
            state->body(begin, end);
        } catch (...) {
            std::lock_guard<std::mutex> lock(state->errorMutex);
            if (chunk < state->firstErrorChunk) {
                state->firstErrorChunk = chunk;
                state->error = std::current_exception();
            }
        }
    }
}

} // namespace
JobSystem::JobSystem(std::uint32_t workerCount)
    : workerCount_(workerCount == 0
                       ? std::max(1u, std::thread::hardware_concurrency())
                       : workerCount)
{
}

JobSystem::~JobSystem()
{
    stop();
}

bool JobSystem::start(std::string& error)
{
    std::unique_lock<std::mutex> lock(mutex_);
    if (running_) {
        return true;
    }
    stopping_ = false;
    try {
        workers_.reserve(workerCount_);
        for (std::uint32_t i = 0; i < workerCount_; ++i) {
            workers_.emplace_back(&JobSystem::workerLoop, this);
        }
        running_ = true;
        return true;
    } catch (const std::exception& exception) {
        error = exception.what();
    } catch (...) {
        error = "thread creation failed";
    }
    stopping_ = true;
    lock.unlock();
    workCv_.notify_all();
    joinWorkers();
    lock.lock();
    running_ = false;
    stopping_ = false;
    return false;
}

void JobSystem::stop() noexcept
{
    {
        std::lock_guard<std::mutex> lock(mutex_);
        if (!running_ && workers_.empty()) {
            return;
        }
        stopping_ = true;
        for (const std::thread& worker : workers_) {
            if (worker.get_id() == std::this_thread::get_id()) {
                // The caller is a worker; it exits after its current task.
                workCv_.notify_all();
                return;
            }
        }
    }
    workCv_.notify_all();
    joinWorkers();
    std::lock_guard<std::mutex> lock(mutex_);
    running_ = false;
    stopping_ = false;
}

bool JobSystem::running() const noexcept
{
    std::lock_guard<std::mutex> lock(mutex_);
    return running_;
}

JobHandle JobSystem::submit(std::function<void()> task)
{
    if (!task) {
        throw std::invalid_argument("job task is empty");
    }
    auto state = std::make_shared<JobHandle::State>();
    state->task = std::move(task);
    {
        std::lock_guard<std::mutex> lock(mutex_);
        if (!running_ || stopping_) {
            throw std::runtime_error("job system is not running");
        }
        queue_.push_back(state);
        ++submitted_;
        peakQueued_ = std::max(peakQueued_,
                               static_cast<std::uint64_t>(queue_.size()));
    }
    workCv_.notify_one();
    return JobHandle(this, std::move(state));
}

void JobSystem::parallelFor(
    std::uint32_t count, std::uint32_t grain,
    std::function<void(std::uint32_t begin, std::uint32_t end)> body)
{
    if (count == 0) {
        return;
    }
    if (!body) {
        throw std::invalid_argument("parallelFor body is empty");
    }
    if (grain == 0) {
        grain = 1;
    }

    auto state = std::make_shared<ParallelForState>();
    state->count = count;
    state->grain = grain;
    state->chunkCount = static_cast<std::uint32_t>(
        (static_cast<std::uint64_t>(count) + grain - 1) / grain);
    state->body = std::move(body);

    std::vector<JobHandle> handles;
    std::exception_ptr failure;
    try {
        const std::uint32_t jobCount = std::min(
            state->chunkCount,
            std::max<std::uint32_t>(1, workerCount_ * 4));
        handles.reserve(jobCount);
        for (std::uint32_t i = 0; i < jobCount; ++i) {
            handles.push_back(submit([state] { runParallelChunks(state); }));
        }
    } catch (...) {
        failure = std::current_exception();
    }

    for (const JobHandle& handle : handles) {
        try {
            wait(handle);
        } catch (...) {
            if (!failure) {
                failure = std::current_exception();
            }
        }
    }
    {
        std::lock_guard<std::mutex> lock(state->errorMutex);
        if (state->error) {
            failure = state->error;
        }
    }
    if (failure) {
        std::rethrow_exception(failure);
    }
}

void JobSystem::wait(const JobHandle& handle)
{
    if (!handle.state_) {
        return;
    }
    JobHandle::State& job = *handle.state_;
    while (!job.done.load(std::memory_order_acquire)) {
        std::shared_ptr<JobHandle::State> next;
        {
            std::unique_lock<std::mutex> lock(mutex_);
            if (queue_.empty()) {
                workCv_.wait(lock, [this, &job] {
                    return job.done.load(std::memory_order_acquire) ||
                           !queue_.empty();
                });
                continue;
            }
            next = std::move(queue_.front());
            queue_.pop_front();
        }
        run(*next);
    }
    if (job.error) {
        std::rethrow_exception(job.error);
    }
}

JobSystem::Stats JobSystem::stats() const noexcept
{
    std::lock_guard<std::mutex> lock(mutex_);
    Stats result;
    result.submitted = submitted_;
    result.executed = executed_;
    result.queued = static_cast<std::uint64_t>(queue_.size());
    result.peakQueued = peakQueued_;
    return result;
}

void JobSystem::workerLoop() noexcept
{
    for (;;) {
        std::shared_ptr<JobHandle::State> job;
        {
            std::unique_lock<std::mutex> lock(mutex_);
            workCv_.wait(lock, [this] {
                return stopping_ || !queue_.empty();
            });
            if (queue_.empty()) {
                if (stopping_) {
                    return;
                }
                continue;
            }
            job = std::move(queue_.front());
            queue_.pop_front();
        }
        run(*job);
    }
}

void JobSystem::run(JobHandle::State& job) noexcept
{
    try {
        job.task();
    } catch (...) {
        job.error = std::current_exception();
    }
    job.task = nullptr;
    {
        std::lock_guard<std::mutex> lock(mutex_);
        job.done.store(true, std::memory_order_release);
        ++executed_;
    }
    workCv_.notify_all();
}

void JobSystem::joinWorkers() noexcept
{
    for (std::thread& worker : workers_) {
        if (worker.joinable()) {
            worker.join();
        }
    }
    workers_.clear();
}

bool JobHandle::done() const noexcept
{
    return state_ != nullptr && state_->done.load(std::memory_order_acquire);
}

void JobHandle::wait() const
{
    if (system_ != nullptr && state_ != nullptr) {
        system_->wait(*this);
    }
}

} // namespace tenon
