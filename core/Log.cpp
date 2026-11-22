#include "core/Log.h"

#include <algorithm>
#include <atomic>
#include <cstddef>
#include <cstdio>
#include <mutex>
#include <utility>
#include <vector>

namespace tenon {
namespace {

void stderrSink(const LogRecord& record)
{
    std::fprintf(stderr, "[%s] %s: ", logLevelName(record.level),
                 logCategoryName(record.category));
    if (!record.message.empty()) {
        std::fwrite(record.message.data(), 1, record.message.size(), stderr);
    }
    std::fputc('\n', stderr);
}

struct LogState {
    LogState()
    {
        sinks.emplace_back(Log::kDefaultSinkId, Log::Sink(&stderrSink));
    }

    std::mutex mutex;
    std::vector<std::pair<Log::SinkId, Log::Sink>> sinks;
    std::atomic<LogLevel> minimum{LogLevel::Info};
    Log::SinkId nextSinkId = 1;
};

LogState& state()
{
    static LogState instance;
    return instance;
}

template <typename Enum, std::size_t Count>
const char* enumName(Enum value, const char* const (&names)[Count]) noexcept
{
    const std::size_t index = static_cast<std::size_t>(value);
    return index < Count ? names[index] : "unknown";
}

} // namespace

const char* logLevelName(LogLevel level) noexcept
{
    static constexpr const char* kNames[] = {
        "trace", "debug", "info", "warn", "error", "critical"};
    return enumName(level, kNames);
}

const char* logCategoryName(LogCategory category) noexcept
{
    static constexpr const char* kNames[] = {
        "core", "platform", "render", "mortis", "scene", "physics",
        "audio", "animation", "asset", "io", "network", "ui"};
    return enumName(category, kNames);
}

void Log::reset()
{
    LogState& log = state();
    std::lock_guard<std::mutex> lock(log.mutex);
    log.sinks.clear();
    log.sinks.emplace_back(kDefaultSinkId, Sink(&stderrSink));
    log.minimum.store(LogLevel::Info, std::memory_order_relaxed);
}

Log::SinkId Log::addSink(Sink sink)
{
    if (!sink) {
        return 0;
    }
    LogState& log = state();
    std::lock_guard<std::mutex> lock(log.mutex);
    if (log.nextSinkId == 0) {
        log.nextSinkId = 1;
    }
    const SinkId id = log.nextSinkId++;
    log.sinks.emplace_back(id, std::move(sink));
    return id;
}

bool Log::removeSink(SinkId id) noexcept
{
    LogState& log = state();
    std::lock_guard<std::mutex> lock(log.mutex);
    const auto entry = std::find_if(
        log.sinks.begin(), log.sinks.end(),
        [id](const std::pair<SinkId, Sink>& candidate) {
            return candidate.first == id;
        });
    if (entry == log.sinks.end()) {
        return false;
    }
    log.sinks.erase(entry);
    return true;
}

void Log::clearSinks() noexcept
{
    LogState& log = state();
    std::lock_guard<std::mutex> lock(log.mutex);
    log.sinks.clear();
}

void Log::setLevel(LogLevel level) noexcept
{
    state().minimum.store(level, std::memory_order_relaxed);
}

LogLevel Log::level() noexcept
{
    return state().minimum.load(std::memory_order_relaxed);
}

void Log::write(LogLevel level, LogCategory category,
                std::string_view message)
{
    LogState& log = state();
    if (level < log.minimum.load(std::memory_order_relaxed)) {
        return;
    }
    const LogRecord record{level, category, message};
    std::lock_guard<std::mutex> lock(log.mutex);
    for (const auto& entry : log.sinks) {
        entry.second(record);
    }
}

} // namespace tenon
