#include "core/FrameArena.h"
#include "core/JobSystem.h"
#include "core/Log.h"

#include <atomic>
#include <cstdint>
#include <cstdio>
#include <stdexcept>
#include <string>
#include <type_traits>
#include <vector>

#define CHECK(condition)                                                       \
    do {                                                                       \
        if (!(condition)) {                                                    \
            std::fprintf(stderr, "check failed at line %d: %s\n", __LINE__,  \
                         #condition);                                           \
            return false;                                                      \
        }                                                                      \
    } while (0)

namespace {

using tenon::FrameArena;
using tenon::JobHandle;
using tenon::JobSystem;
using tenon::Log;
using tenon::LogCategory;
using tenon::LogLevel;
using tenon::LogRecord;

bool parallelForSum()
{
    JobSystem jobs(2);
    std::string error;
    CHECK(jobs.start(error));
    CHECK(jobs.workerCount() == 2);

    constexpr std::uint32_t kCount = 2000;
    std::vector<std::atomic<std::uint32_t>> hits(kCount);
    for (auto& hit : hits) {
        hit.store(0, std::memory_order_relaxed);
    }
    jobs.parallelFor(kCount, 17,
                     [&hits](std::uint32_t begin, std::uint32_t end) {
                         for (std::uint32_t i = begin; i < end; ++i) {
                             hits[i].fetch_add(1, std::memory_order_relaxed);
                         }
                     });

    std::uint64_t total = 0;
    bool exact = true;
    for (const auto& hit : hits) {
        total += hit.load(std::memory_order_relaxed);
        exact = exact && hit.load(std::memory_order_relaxed) == 1;
    }
    CHECK(total == kCount);
    CHECK(exact);

    const JobSystem::Stats stats = jobs.stats();
    CHECK(stats.submitted > 0);
    CHECK(stats.executed == stats.submitted);
    CHECK(stats.peakQueued >= stats.queued);
    CHECK(stats.peakQueued > 0);

    jobs.stop();
    CHECK(!jobs.running());
    return true;
}

bool nestedParallelFor()
{
    JobSystem jobs(1);
    std::string error;
    CHECK(jobs.start(error));

    std::atomic<std::uint64_t> total{0};
    jobs.parallelFor(16, 1, [&jobs, &total](std::uint32_t, std::uint32_t) {
        jobs.parallelFor(8, 2, [&total](std::uint32_t begin,
                                        std::uint32_t end) {
            total.fetch_add(end - begin, std::memory_order_relaxed);
        });
    });
    CHECK(total.load() == 16u * 8u);

    std::atomic<std::uint64_t> submittedTotal{0};
    JobHandle handle = jobs.submit([&jobs, &submittedTotal] {
        jobs.parallelFor(40, 3, [&submittedTotal](std::uint32_t begin,
                                                  std::uint32_t end) {
            submittedTotal.fetch_add(end - begin,
                                     std::memory_order_relaxed);
        });
    });
    CHECK(handle.valid());
    handle.wait();
    CHECK(handle.done());
    CHECK(submittedTotal.load() == 40);
    jobs.stop();
    return true;
}

bool parallelForException()
{
    JobSystem jobs(2);
    std::string error;
    CHECK(jobs.start(error));

    std::atomic<std::uint32_t> chunks{0};
    bool caught = false;
    try {
        jobs.parallelFor(100, 10,
                         [&chunks](std::uint32_t begin, std::uint32_t) {
                             chunks.fetch_add(1, std::memory_order_relaxed);
                             if (begin == 30) {
                                 throw std::runtime_error("parallelFor boom");
                             }
                         });
    } catch (const std::runtime_error& exception) {
        caught = std::string(exception.what()) == "parallelFor boom";
    }
    CHECK(caught);
    CHECK(chunks.load() == 10);
    jobs.stop();
    return true;
}

bool awaitableAndStats()
{
    JobSystem jobs;
    std::string error;
    CHECK(jobs.start(error));
    CHECK(jobs.workerCount() >= 1);

    std::atomic<int> value{0};
    JobHandle handle = jobs.submit([&value] {
        value.store(41, std::memory_order_relaxed);
    });
    handle.wait();
    CHECK(value.load() == 41);

    JobHandle failure = jobs.submit([] {
        throw std::runtime_error("task boom");
    });
    bool caught = false;
    try {
        failure.wait();
    } catch (const std::runtime_error& exception) {
        caught = std::string(exception.what()) == "task boom";
    }
    CHECK(caught);

    jobs.stop();
    bool rejected = false;
    try {
        jobs.submit([] {});
    } catch (const std::runtime_error&) {
        rejected = true;
    }
    CHECK(rejected);

    rejected = false;
    try {
        jobs.parallelFor(1, 1, [](std::uint32_t, std::uint32_t) {});
    } catch (const std::runtime_error&) {
        rejected = true;
    }
    CHECK(rejected);
    CHECK(!jobs.running());
    jobs.stop();
    return true;
}

bool frameArena()
{
    static_assert(!std::is_copy_constructible<FrameArena>::value,
                  "FrameArena must not be copyable");
    static_assert(!std::is_copy_assignable<FrameArena>::value,
                  "FrameArena must not be assignable");
    FrameArena arena;
    std::string error;
    CHECK(!arena.initialize(0, error));
    CHECK(arena.initialize(4096, error));
    CHECK(arena.initialized());
    CHECK(arena.used() == 0);
    CHECK(arena.remaining() == 4096);
    CHECK(!arena.initialize(64, error));

    void* byte = arena.allocate(1, 1);
    void* cacheLine = arena.allocate(8, 64);
    double* doubles = arena.allocateArray<double>(16);
    CHECK(byte != nullptr);
    CHECK(cacheLine != nullptr);
    CHECK(doubles != nullptr);
    CHECK(reinterpret_cast<std::uintptr_t>(cacheLine) % 64 == 0);
    CHECK(reinterpret_cast<std::uintptr_t>(doubles) % alignof(double) == 0);
    CHECK(arena.used() > 0);
    CHECK(arena.remaining() == arena.capacity() - arena.used());

    CHECK(arena.allocate(1, 3) == nullptr);
    CHECK(arena.allocate(0, 8) == nullptr);
    CHECK(arena.allocate(8192, 64) == nullptr);

    arena.reset();
    CHECK(arena.used() == 0);
    CHECK(arena.remaining() == arena.capacity());
    CHECK(arena.allocate(64, 64) != nullptr);

    arena.shutdown();
    CHECK(!arena.initialized());
    CHECK(arena.capacity() == 0);
    return true;
}

struct CapturedLog {
    LogLevel level;
    LogCategory category;
    std::string message;
};

bool logSink()
{
    Log::reset();
    Log::write(LogLevel::Info, LogCategory::Core, "default stderr sink");
    CHECK(Log::removeSink(Log::kDefaultSinkId));
    Log::setLevel(LogLevel::Trace);

    std::vector<CapturedLog> captured;
    const Log::SinkId id = Log::addSink([&captured](const LogRecord& record) {
        captured.push_back(
            {record.level, record.category, std::string(record.message)});
    });
    CHECK(id != 0);
    Log::write(LogLevel::Warning, LogCategory::Render, "sink received");
    CHECK(captured.size() == 1);
    CHECK(captured[0].level == LogLevel::Warning);
    CHECK(captured[0].category == LogCategory::Render);
    CHECK(captured[0].message == "sink received");

    Log::setLevel(LogLevel::Error);
    Log::write(LogLevel::Info, LogCategory::Core, "filtered");
    CHECK(captured.size() == 1);
    CHECK(std::string(tenon::logLevelName(LogLevel::Warning)) == "warn");
    CHECK(std::string(tenon::logCategoryName(LogCategory::Render)) ==
          "render");
    CHECK(Log::removeSink(id));
    Log::write(LogLevel::Critical, LogCategory::Core, "removed");
    CHECK(captured.size() == 1);
    CHECK(Log::addSink(Log::Sink{}) == 0);
    Log::reset();
    return true;
}

bool logThreadSafety()
{
    Log::setLevel(LogLevel::Trace);
    Log::clearSinks();
    std::atomic<std::uint32_t> count{0};
    const Log::SinkId id = Log::addSink([&count](const LogRecord&) {
        count.fetch_add(1, std::memory_order_relaxed);
    });
    CHECK(id != 0);

    JobSystem jobs(2);
    std::string error;
    CHECK(jobs.start(error));
    jobs.parallelFor(400, 40, [](std::uint32_t begin, std::uint32_t end) {
        for (std::uint32_t i = begin; i < end; ++i) {
            Log::write(LogLevel::Info, LogCategory::Core, "concurrent");
        }
    });
    CHECK(count.load() == 400);
    jobs.stop();
    Log::reset();
    return true;
}

} // namespace

int main()
{
    if (!parallelForSum() || !nestedParallelFor() ||
        !parallelForException() || !awaitableAndStats() || !frameArena() ||
        !logSink() || !logThreadSafety()) {
        return 1;
    }
    std::printf("job system tests passed\n");
    return 0;
}
