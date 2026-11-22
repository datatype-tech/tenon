#pragma once

#include <atomic>
#include <condition_variable>
#include <cstdint>
#include <deque>
#include <functional>
#include <memory>
#include <mutex>
#include <string>
#include <thread>
#include <utility>
#include <vector>

namespace tenon {

class JobSystem;

/// Awaitable result of JobSystem::submit; must not outlive its JobSystem.
class JobHandle {
public:
    JobHandle() noexcept = default;

    bool valid() const noexcept { return state_ != nullptr; }
    bool done() const noexcept;

    /// Helps execute queued work, then rethrows a stored task exception.
    void wait() const;

private:
    friend class JobSystem;
    struct State;

    JobHandle(JobSystem* system, std::shared_ptr<State> state) noexcept
        : system_(system), state_(std::move(state))
    {
    }

    JobSystem* system_ = nullptr;
    std::shared_ptr<State> state_;
};

/// Instance-owned worker pool and task graph base with no external dependency.
class JobSystem {
public:
    struct Stats {
        std::uint64_t submitted = 0;
        std::uint64_t executed = 0;
        std::uint64_t queued = 0;
        std::uint64_t peakQueued = 0;
    };

    /// @param workerCount 0 selects hardware_concurrency, clamped to at least 1.
    explicit JobSystem(std::uint32_t workerCount = 0);
    ~JobSystem();

    JobSystem(const JobSystem&) = delete;
    JobSystem& operator=(const JobSystem&) = delete;
    JobSystem(JobSystem&&) = delete;
    JobSystem& operator=(JobSystem&&) = delete;

    bool start(std::string& error);
    /// Drains accepted work and joins workers; not callable from a worker.
    void stop() noexcept;
    bool running() const noexcept;

    /// Throws std::runtime_error when the system is not running.
    JobHandle submit(std::function<void()> task);

    /// Splits [0, count) into grain-sized chunks claimed dynamically.
    /// Rethrows the exception recorded for the lowest failing chunk.
    void parallelFor(std::uint32_t count, std::uint32_t grain,
                     std::function<void(std::uint32_t begin,
                                        std::uint32_t end)> body);

    /// Waits for a handle while helping execute queued work.
    void wait(const JobHandle& handle);

    Stats stats() const noexcept;
    std::uint32_t workerCount() const noexcept { return workerCount_; }

private:
    friend class JobHandle;

    void workerLoop() noexcept;
    void run(JobHandle::State& job) noexcept;
    void joinWorkers() noexcept;

    mutable std::mutex mutex_;
    std::condition_variable workCv_;
    std::deque<std::shared_ptr<JobHandle::State>> queue_;
    std::vector<std::thread> workers_;
    const std::uint32_t workerCount_;
    std::uint64_t submitted_ = 0;
    std::uint64_t executed_ = 0;
    std::uint64_t peakQueued_ = 0;
    bool running_ = false;
    bool stopping_ = false;
};

} // namespace tenon
