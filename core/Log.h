#pragma once

#include <cstdint>
#include <functional>
#include <string_view>

namespace tenon {

enum class LogLevel : std::uint8_t {
    Trace = 0,
    Debug,
    Info,
    Warning,
    Error,
    Critical,
};

enum class LogCategory : std::uint8_t {
    Core = 0,
    Platform,
    Render,
    Mortis,
    Scene,
    Physics,
    Audio,
    Animation,
    Asset,
    Io,
    Network,
    Ui,
    Count,
};

struct LogRecord {
    LogLevel level = LogLevel::Info;
    LogCategory category = LogCategory::Core;
    std::string_view message;
};

const char* logLevelName(LogLevel level) noexcept;
const char* logCategoryName(LogCategory category) noexcept;

/// Process-wide, thread-safe logging frontend with a default stderr sink.
class Log {
public:
    using Sink = std::function<void(const LogRecord&)>;
    using SinkId = std::uint32_t;

    static constexpr SinkId kDefaultSinkId = 0;

    Log() = delete;

    /// Restores the default stderr sink and the Info level filter.
    static void reset();

    /// Returns 0 for an empty sink; ids are never reused.
    static SinkId addSink(Sink sink);
    static bool removeSink(SinkId id) noexcept;
    static void clearSinks() noexcept;

    static void setLevel(LogLevel level) noexcept;
    static LogLevel level() noexcept;

    /// Sinks run under the logger lock and must not call back into Log.
    static void write(LogLevel level, LogCategory category,
                      std::string_view message);
};

} // namespace tenon
