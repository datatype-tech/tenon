#pragma once

#include <cstddef>
#include <optional>
#include <string>
#include <string_view>
#include <vector>

namespace tenon::tml {

// Half-open UTF-8 byte range in Document::source.
struct Span {
    std::size_t begin = 0;
    std::size_t end = 0;
};

enum class Severity { Warning, Error };

struct Diagnostic {
    Severity severity = Severity::Error;
    std::string code;
    std::string message;
    std::string path;
    Span span;
    std::size_t line = 1;
    std::size_t column = 1;
};

enum class ValueKind { String, Integer, Float, Boolean, Array, List, Dimension };

struct Value {
    ValueKind kind = ValueKind::String;
    // Decoded string, or the exact spelling of a numeric/Boolean scalar.
    // Numeric conversion is deferred to field validation, without a parser range limit.
    std::string text;
    bool quoted = false;
    Span span;
    std::vector<Value> elements;
};

enum class EntryKind { Block, Property, Mount, From, Onto };

struct Entry {
    EntryKind kind = EntryKind::Property;
    std::string key;
    Span span;
    Span key_span;
    std::optional<Span> equal_span;
    // Block header arguments, or mount/from declaration arguments.
    std::vector<Value> arguments;
    std::optional<Value> value;
    std::vector<Entry> children;
};

struct Document {
    std::string path;
    std::string source;
    unsigned version = 1;
    bool explicit_version = false;
    std::vector<Entry> entries;
};

struct ParseLimits {
    std::size_t source_bytes = 16 * 1024 * 1024;
    std::size_t tokens = 1'000'000;
    std::size_t nesting = 128;
};

struct ParseResult {
    // No document is returned after lexical or structural failure.
    std::optional<Document> document;
    std::vector<Diagnostic> diagnostics;
    bool ok() const;
};

ParseResult parse(std::string source, std::string path = {}, ParseLimits limits = {});

enum class FileKind { Project, Config, Level, Language, PackageIndex };

struct ValidationContext {
    // Supply the complete set after loading project levels to check onto targets.
    // nullopt means target existence is deferred, rather than assumed valid.
    std::optional<std::vector<std::string>> entity_names;
    std::optional<std::vector<std::string>> entity_types;
    // Host-defined properties supplement the built-in type and pos fields.
    std::vector<std::string> entity_properties;
};

struct WindowSize {
    std::string width;
    std::string height;
};

struct DeferredCheck {
    std::string code;
    std::string path;
    Span span;
};

struct ValidationResult {
    std::vector<Diagnostic> diagnostics;
    std::optional<WindowSize> window;
    std::vector<std::string> entity_names;
    // Checks needing a filename or project/type information not supplied by the host.
    std::vector<DeferredCheck> deferred_references;
    bool ok() const;
};

ValidationResult validate(const Document& document, FileKind kind,
    const ValidationContext& context = {});

// Validate several loaded levels, including global entity-name uniqueness.
ValidationResult validate_levels(const std::vector<Document>& levels,
    const ValidationContext& context = {});

struct TextEdit {
    Span span;
    std::string replacement;
};

struct WriteResult {
    std::optional<std::string> text;
    std::vector<Diagnostic> diagnostics;
    bool ok() const;
};

struct WriteOptions {
    bool include_version = true;
    // Normalize '=' only for recognized fields; untouched unknown content stays exact.
    std::optional<FileKind> style;
};

// Writes the original bytes with nonoverlapping edits, preserving all untouched
// comments and unknown content. The result is reparsed before it is returned.
// include_version adds "tml 1\n" only when the input has no explicit version.
WriteResult write(const Document& document, const std::vector<TextEdit>& edits = {},
    WriteOptions options = {}, ParseLimits limits = {});

bool is_entity_name(std::string_view name);

} // namespace tenon::tml
