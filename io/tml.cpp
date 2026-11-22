#include "tml.h"

#include <algorithm>
#include <cstdint>
#include <unordered_set>
#include <utility>

namespace tenon::tml {
namespace {

bool has_errors(const std::vector<Diagnostic>& diagnostics)
{
    return std::any_of(diagnostics.begin(), diagnostics.end(), [](const auto& diagnostic) {
        return diagnostic.severity == Severity::Error;
    });
}

bool space(char ch)
{
    return ch == ' ' || ch == '\t' || ch == '\r' || ch == '\n' || ch == '\f' || ch == '\v';
}

bool digit(char ch) { return ch >= '0' && ch <= '9'; }

Diagnostic diagnostic(const Document& document, Span span, std::string code,
    std::string message, Severity severity = Severity::Error)
{
    return {severity, std::move(code), std::move(message), document.path, span};
}

// Locate all diagnostics in one source pass, rather than rescanning the prefix
// for every unknown field in a large document.
void locate_diagnostics(const Document& document, std::vector<Diagnostic>& diagnostics)
{
    std::vector<Diagnostic*> ordered;
    for (auto& item : diagnostics)
        ordered.push_back(&item);
    std::sort(ordered.begin(), ordered.end(), [](const auto* left, const auto* right) {
        return left->span.begin < right->span.begin;
    });
    std::size_t cursor = 0, line = 1, column = 1;
    for (auto* item : ordered) {
        const auto end = std::min(item->span.begin, document.source.size());
        while (cursor < end) {
            const auto ch = static_cast<unsigned char>(document.source[cursor]);
            if (ch == '\r') {
                ++line;
                column = 1;
            } else if (ch == '\n') {
                if (cursor == 0 || document.source[cursor - 1] != '\r')
                    ++line;
                column = 1;
            } else if ((ch & 0xc0) != 0x80) {
                ++column;
            }
            ++cursor;
        }
        item->line = line;
        item->column = column;
    }
}

struct ParseFailure {
    Span span;
    std::string code;
    std::string message;
};

[[noreturn]] void fail(Span span, std::string code, std::string message)
{
    throw ParseFailure{span, std::move(code), std::move(message)};
}

void check_utf8(const std::string& source)
{
    for (std::size_t i = 0; i < source.size();) {
        const auto start = i;
        auto ch = static_cast<unsigned char>(source[i++]);
        if (ch < 0x80) {
            if (ch == 0)
                fail({start, i}, "invalid_text", "NUL is not allowed in TML text");
            continue;
        }
        unsigned count = 0;
        std::uint32_t value = 0;
        std::uint32_t minimum = 0;
        if (ch >= 0xc2 && ch <= 0xdf) {
            count = 1; value = ch & 0x1f; minimum = 0x80;
        } else if (ch >= 0xe0 && ch <= 0xef) {
            count = 2; value = ch & 0x0f; minimum = 0x800;
        } else if (ch >= 0xf0 && ch <= 0xf4) {
            count = 3; value = ch & 0x07; minimum = 0x10000;
        } else {
            fail({start, i}, "invalid_utf8", "invalid UTF-8 leading byte");
        }
        for (unsigned n = 0; n < count; ++n) {
            if (i == source.size() || (static_cast<unsigned char>(source[i]) & 0xc0) != 0x80)
                fail({start, i}, "invalid_utf8", "incomplete UTF-8 sequence");
            value = (value << 6) | (static_cast<unsigned char>(source[i++]) & 0x3f);
        }
        if (value < minimum || value > 0x10ffff || (value >= 0xd800 && value <= 0xdfff))
            fail({start, i}, "invalid_utf8", "invalid Unicode scalar value");
    }
}

enum class TokenKind { Word, String, LeftBrace, RightBrace, LeftBracket, RightBracket,
    Comma, Equal, Semicolon, End };

struct Token {
    TokenKind kind;
    std::string text;
    Span span;
};

TokenKind punctuation(char ch)
{
    switch (ch) {
    case '{': return TokenKind::LeftBrace;
    case '}': return TokenKind::RightBrace;
    case '[': return TokenKind::LeftBracket;
    case ']': return TokenKind::RightBracket;
    case ',': return TokenKind::Comma;
    case '=': return TokenKind::Equal;
    case ';': return TokenKind::Semicolon;
    default: return TokenKind::Word;
    }
}

std::vector<Token> lex(const Document& document, const ParseLimits& limits)
{
    const auto& source = document.source;
    std::vector<Token> tokens;
    std::size_t i = 0;
    while (i < source.size()) {
        if (space(source[i])) {
            ++i;
            continue;
        }
        if (source.compare(i, 2, "//") == 0) {
            while (i < source.size() && source[i] != '\n' && source[i] != '\r')
                ++i;
            continue;
        }
        if (source.compare(i, 2, "/*") == 0) {
            const auto start = i;
            const auto end = source.find("*/", i + 2);
            if (end == std::string::npos)
                fail({start, source.size()}, "unterminated_comment", "block comment is not closed");
            i = end + 2;
            continue;
        }
        const auto start = i;
        auto kind = punctuation(source[i]);
        std::string text;
        if (source[i] == '"') {
            kind = TokenKind::String;
            ++i;
            while (i < source.size() && source[i] != '"') {
                if (source[i] == '\\') {
                    const auto escape = i++;
                    if (i == source.size())
                        fail({start, i}, "unterminated_string", "string is not closed");
                    switch (source[i++]) {
                    case 'n': text += '\n'; break;
                    case 'r': text += '\r'; break;
                    case 't': text += '\t'; break;
                    case '"': text += '"'; break;
                    case '\\': text += '\\'; break;
                    default: fail({escape, i}, "invalid_escape", "unknown string escape");
                    }
                } else {
                    text += source[i++];
                }
            }
            if (i == source.size())
                fail({start, i}, "unterminated_string", "string is not closed");
            ++i;
        } else if (kind != TokenKind::Word) {
            ++i;
        } else {
            while (i < source.size() && !space(source[i]) && source[i] != '"'
                && punctuation(source[i]) == TokenKind::Word)
                ++i;
            text = source.substr(start, i - start);
        }
        if (tokens.size() >= limits.tokens)
            fail({start, i}, "resource_limit", "TML token limit exceeded");
        tokens.push_back({kind, std::move(text), {start, i}});
    }
    tokens.push_back({TokenKind::End, {}, {source.size(), source.size()}});
    return tokens;
}

ValueKind scalar_kind(const std::string& text)
{
    if (text == "true" || text == "false")
        return ValueKind::Boolean;
    std::size_t i = 0;
    if (i < text.size() && (text[i] == '-' || text[i] == '+'))
        ++i;
    const auto integer_start = i;
    while (i < text.size() && digit(text[i]))
        ++i;
    if (i == integer_start)
        return ValueKind::String;
    bool floating = false;
    if (i < text.size() && text[i] == '.') {
        floating = true;
        const auto start = ++i;
        while (i < text.size() && digit(text[i]))
            ++i;
        if (i == start)
            return ValueKind::String;
    }
    if (i < text.size() && (text[i] == 'e' || text[i] == 'E')) {
        floating = true;
        ++i;
        if (i < text.size() && (text[i] == '+' || text[i] == '-'))
            ++i;
        const auto start = i;
        while (i < text.size() && digit(text[i]))
            ++i;
        if (i == start)
            return ValueKind::String;
    }
    return i == text.size() ? (floating ? ValueKind::Float : ValueKind::Integer) : ValueKind::String;
}

class Parser {
public:
    Parser(Document& document, const ParseLimits& limits)
        : document_(document), limits_(limits), tokens_(lex(document, limits)) {}

    void run()
    {
        if (word("tml")) {
            const auto header = take();
            if (peek().kind != TokenKind::Word || peek().text != "1")
                fail(peek().span, "unsupported_version", "only TML version 1 is supported");
            const auto version = take();
            const auto before = document_.source.substr(header.span.end,
                version.span.begin - header.span.end);
            if (before.find_first_of("\r\n") != std::string::npos)
                fail(version.span, "invalid_version", "tml and its version must be on one line");
            const auto after = document_.source.substr(version.span.end,
                peek().span.begin - version.span.end);
            if (peek().kind != TokenKind::End && after.find_first_of("\r\n") == std::string::npos)
                fail(peek().span, "invalid_version", "the version header must occupy its own line");
            document_.explicit_version = true;
        }
        while (peek().kind != TokenKind::End)
            document_.entries.push_back(entry(0));
    }

private:
    const Token& peek() const { return tokens_[cursor_]; }
    Token take() { return tokens_[cursor_++]; }
    bool word(std::string_view text) const
    {
        return peek().kind == TokenKind::Word && peek().text == text;
    }
    bool consume(TokenKind kind)
    {
        if (peek().kind != kind)
            return false;
        ++cursor_;
        return true;
    }
    Token expect(TokenKind kind, const char* message)
    {
        if (peek().kind != kind)
            fail(peek().span, "syntax", message);
        return take();
    }
    void depth(std::size_t current) const
    {
        if (current >= limits_.nesting)
            fail(peek().span, "resource_limit", "TML nesting limit exceeded");
    }
    Value scalar()
    {
        if (peek().kind != TokenKind::Word && peek().kind != TokenKind::String)
            fail(peek().span, "syntax", "expected a scalar value");
        const auto token = take();
        const auto quoted = token.kind == TokenKind::String;
        return {quoted ? ValueKind::String : scalar_kind(token.text), token.text, quoted, token.span, {}};
    }
    Value name()
    {
        auto result = scalar();
        result.kind = ValueKind::String;
        return result;
    }
    Value primary(std::size_t nesting)
    {
        if (peek().kind != TokenKind::LeftBracket)
            return scalar();
        depth(nesting);
        const auto start = take().span.begin;
        Value result{ValueKind::Array, {}, false, {start, start}, {}};
        if (peek().kind != TokenKind::RightBracket) {
            result.elements.push_back(compound(nesting + 1));
            while (consume(TokenKind::Comma))
                result.elements.push_back(compound(nesting + 1));
        }
        result.span.end = expect(TokenKind::RightBracket, "expected ']' after array").span.end;
        return result;
    }
    Value compound(std::size_t nesting)
    {
        auto first = primary(nesting);
        if (!word("x"))
            return first;
        take();
        auto second = primary(nesting);
        Value result{ValueKind::Dimension, {}, false, {first.span.begin, second.span.end}, {}};
        result.elements.push_back(std::move(first));
        result.elements.push_back(std::move(second));
        return result;
    }
    Value value(std::size_t nesting)
    {
        auto first = compound(nesting);
        if (peek().kind != TokenKind::Comma)
            return first;
        Value result{ValueKind::List, {}, false, first.span, {}};
        result.elements.push_back(std::move(first));
        while (consume(TokenKind::Comma))
            result.elements.push_back(compound(nesting));
        result.span.end = result.elements.back().span.end;
        return result;
    }
    Entry entry(std::size_t nesting, std::string_view parent = {})
    {
        depth(nesting);
        if (peek().kind != TokenKind::Word && peek().kind != TokenKind::String)
            fail(peek().span, "syntax", "expected a block or statement keyword");
        const auto key = take();
        if (key.text.empty())
            fail(key.span, "syntax", "block and statement keys must be nonempty names");
        Entry result;
        result.key = key.text;
        result.key_span = key.span;
        result.span.begin = key.span.begin;
        // Block headers consist of scalar arguments followed by '{'.
        auto block_end = cursor_;
        while (tokens_[block_end].kind == TokenKind::Word || tokens_[block_end].kind == TokenKind::String)
            ++block_end;
        if (tokens_[block_end].kind == TokenKind::LeftBrace) {
            result.kind = EntryKind::Block;
            while (cursor_ < block_end)
                result.arguments.push_back(name());
            take();
            while (peek().kind != TokenKind::RightBrace) {
                if (peek().kind == TokenKind::End)
                    fail(peek().span, "syntax", "block is not closed");
                result.children.push_back(entry(nesting + 1, result.key));
            }
            result.span.end = take().span.end;
            return result;
        }
        if (key.text == "mount" && parent == "Maps") {
            result.kind = EntryKind::Mount;
            result.arguments.push_back(name());
            expect(TokenKind::Equal, "mount requires '=' before its path");
            result.value = scalar();
        } else if (key.text == "from" && parent == "embed") {
            result.kind = EntryKind::From;
            result.value = scalar();
            if (!word("as"))
                fail(peek().span, "syntax", "from requires 'as' and an alias");
            take();
            result.arguments.push_back(name());
        } else if (key.text == "onto" && parent == "embed") {
            result.kind = EntryKind::Onto;
            result.value = scalar();
        } else {
            result.kind = EntryKind::Property;
            if (peek().kind == TokenKind::Equal)
                result.equal_span = take().span;
            result.value = value(nesting + 1);
        }
        result.span.end = expect(TokenKind::Semicolon, "expected ';' after statement").span.end;
        return result;
    }

    Document& document_;
    const ParseLimits& limits_;
    std::vector<Token> tokens_;
    std::size_t cursor_ = 0;
};

enum class Scope { Project, Tree, Maps, Scripts, Embed, Config, Level, Entity, Language, TextBlock, Package };

// Only recognized fields are restyled. Unknown nodes retain their original bytes.
void style_edits(const Document& document, const Entry& parent, Scope scope, std::vector<TextEdit>& edits)
{
    for (const auto& entry : parent.children) {
        if (entry.kind == EntryKind::Block) {
            if (scope == Scope::Project && entry.key == "tree") style_edits(document, entry, Scope::Tree, edits);
            else if (scope == Scope::Project && entry.key == "embed") style_edits(document, entry, Scope::Embed, edits);
            else if (scope == Scope::Tree && entry.key == "Maps") style_edits(document, entry, Scope::Maps, edits);
            else if (scope == Scope::Tree && entry.key == "Scripts") style_edits(document, entry, Scope::Scripts, edits);
            else if (scope == Scope::Level && entry.key == "entity") style_edits(document, entry, Scope::Entity, edits);
            else if ((scope == Scope::Language || scope == Scope::TextBlock) && entry.key == "block")
                style_edits(document, entry, Scope::TextBlock, edits);
            continue;
        }
        if (entry.kind != EntryKind::Property || !entry.value)
            continue;
        const auto& key = entry.key;
        const bool known = (scope == Scope::Config && (key == "title" || key == "window" || key == "initial_map"
            || key == "default_lang" || key == "rt_spp" || key == "volumetric_steps" || key == "denoise"))
            || (scope == Scope::Entity && (key == "type" || key == "pos"))
            || (scope == Scope::Scripts && key == "scripts") || scope == Scope::TextBlock
            || (scope == Scope::Package && (key == "name" || key == "version" || key == "repo" || key == "type"));
        if (!known)
            continue;
        const bool equal = scope != Scope::Config;
        const Span gap{entry.key_span.end, entry.value->span.begin};
        const auto text = document.source.substr(gap.begin, gap.end - gap.begin);
        if (std::all_of(text.begin(), text.end(), [](char ch) { return space(ch) || ch == '='; })) {
            edits.push_back({gap, equal ? " = " : " "});
        } else if (equal && !entry.equal_span) {
            edits.push_back({{gap.begin, gap.begin}, " ="});
        } else if (!equal && entry.equal_span) {
            edits.push_back({*entry.equal_span, {}});
        }
    }
}

std::vector<TextEdit> style_edits(const Document& document, FileKind kind)
{
    const char* key = "";
    Scope scope = Scope::Project;
    switch (kind) {
    case FileKind::Project: key = "project"; scope = Scope::Project; break;
    case FileKind::Config: key = "config"; scope = Scope::Config; break;
    case FileKind::Level: key = "level"; scope = Scope::Level; break;
    case FileKind::Language: key = "lang"; scope = Scope::Language; break;
    case FileKind::PackageIndex: key = "package"; scope = Scope::Package; break;
    }
    std::vector<TextEdit> edits;
    for (const auto& entry : document.entries) {
        if (entry.kind == EntryKind::Block && entry.key == key)
            style_edits(document, entry, scope, edits);
    }
    return edits;
}

class Validator {
public:
    Validator(const Document& document, const ValidationContext& context)
        : document_(document), context_(context) {}

    ValidationResult run(FileKind kind)
    {
        duplicates(document_.entries);
        const char* root = "";
        Scope scope = Scope::Project;
        switch (kind) {
        case FileKind::Project: root = "project"; scope = Scope::Project; break;
        case FileKind::Config: root = "config"; scope = Scope::Config; break;
        case FileKind::Level: root = "level"; scope = Scope::Level; break;
        case FileKind::Language: root = "lang"; scope = Scope::Language; break;
        case FileKind::PackageIndex: root = "package"; scope = Scope::Package; break;
        }
        std::size_t count = 0;
        for (const auto& entry : document_.entries) {
            if (entry.key != root) {
                unknown(entry);
                continue;
            }
            ++count;
            if (!header(entry, scope == Scope::Language ? 2 : 1))
                continue;
            if (scope == Scope::Level)
                level_name(entry);
            children(entry, scope);
        }
        if (count == 0)
            error({0, 0}, "missing_root", std::string("expected a '") + root + "' block");
        if (kind == FileKind::Level && count != 1)
            error({0, 0}, "level_count", "a .tnm file must contain exactly one level block");
        locate_diagnostics(document_, result_.diagnostics);
        return std::move(result_);
    }

private:
    void error(Span span, std::string code, std::string message)
    {
        result_.diagnostics.push_back(diagnostic(document_, span, std::move(code), std::move(message)));
    }
    void unknown(const Entry& entry)
    {
        result_.diagnostics.push_back(diagnostic(document_, entry.key_span, "unknown_content",
            "unknown block or key '" + entry.key + "' is ignored", Severity::Warning));
    }
    bool header(const Entry& entry, std::size_t arguments)
    {
        if (entry.kind != EntryKind::Block || entry.arguments.size() != arguments) {
            error(entry.span, "block_header", "invalid header for '" + entry.key + "'");
            return false;
        }
        for (const auto& argument : entry.arguments) {
            if (argument.kind != ValueKind::String || argument.text.empty()) {
                error(argument.span, "block_name", "block names and display names must be nonempty text");
                return false;
            }
        }
        return true;
    }
    void duplicates(const std::vector<Entry>& entries)
    {
        std::unordered_set<std::string> keys;
        for (const auto& entry : entries) {
            if (entry.kind == EntryKind::Property && !keys.insert(entry.key).second)
                error(entry.key_span, "duplicate_key", "duplicate key '" + entry.key + "'");
            if (entry.kind == EntryKind::Block)
                duplicates(entry.children);
        }
    }
    bool property(const Entry& entry, ValueKind kind)
    {
        if (entry.kind != EntryKind::Property || !entry.value || entry.value->kind != kind) {
            error(entry.span, "field_type", "invalid value type for '" + entry.key + "'");
            return false;
        }
        return true;
    }
    bool text(const Entry& entry)
    {
        if (!property(entry, ValueKind::String))
            return false;
        if (entry.value->text.empty()) {
            error(entry.value->span, "empty_value", "'" + entry.key + "' requires nonempty text");
            return false;
        }
        return true;
    }
    void block(const Entry& entry, Scope scope, std::size_t arguments = 0)
    {
        if (header(entry, arguments))
            children(entry, scope);
    }
    void level_name(const Entry& entry)
    {
        if (document_.path.empty()) {
            result_.deferred_references.push_back({"level_filename", document_.path, entry.arguments.front().span});
            return;
        }
        const auto separator = document_.path.find_last_of("/\\");
        auto filename = document_.path.substr(separator == std::string::npos ? 0 : separator + 1);
        if (filename.size() < 4 || filename.compare(filename.size() - 4, 4, ".tnm") != 0) {
            error(entry.arguments.front().span, "level_filename", "level source must have a .tnm filename");
            return;
        }
        filename.resize(filename.size() - 4);
        if (filename != entry.arguments.front().text)
            error(entry.arguments.front().span, "level_filename", "level name must equal the .tnm filename stem");
    }
    void entity(const Entry& entry)
    {
        if (!header(entry, 1))
            return;
        const auto& name = entry.arguments.front();
        if (!is_entity_name(name.text)) {
            error(name.span, "entity_name", "entity name must match [A-Za-z_][A-Za-z0-9_]*");
        } else if (!entities_.insert(name.text).second) {
            error(name.span, "duplicate_entity", "entity name '" + name.text + "' is not unique");
        } else {
            result_.entity_names.push_back(name.text);
        }
        children(entry, Scope::Entity);
    }
    void position(const Entry& entry)
    {
        if (!property(entry, ValueKind::List))
            return;
        const auto& items = entry.value->elements;
        if (items.size() != 3 || !std::all_of(items.begin(), items.end(), [](const auto& value) {
            return value.kind == ValueKind::Integer || value.kind == ValueKind::Float;
        }))
            error(entry.value->span, "position_type", "pos requires three numeric values");
    }
    void window(const Entry& entry)
    {
        if (!property(entry, ValueKind::Dimension))
            return;
        const auto& items = entry.value->elements;
        if (items.size() != 2 || items[0].kind != ValueKind::Integer || items[1].kind != ValueKind::Integer) {
            error(entry.value->span, "window_type", "window requires two integer dimensions");
            return;
        }
        result_.window = WindowSize{items[0].text, items[1].text};
    }
    void declaration(const Entry& entry, EntryKind expected)
    {
        if (entry.kind != expected || !entry.value || entry.value->kind != ValueKind::String
            || entry.value->text.empty()) {
            error(entry.span, "declaration", "invalid '" + entry.key + "' declaration");
            return;
        }
        if (expected == EntryKind::Onto) {
            const auto& value = *entry.value;
            if (value.text.empty() || value.text.front() != '$' || !is_entity_name(value.text.substr(1))) {
                error(value.span, "entity_target", "onto must name an entity using $name");
            } else if (context_.entity_names) {
                const auto& names = *context_.entity_names;
                if (std::find(names.begin(), names.end(), value.text.substr(1)) == names.end())
                    error(value.span, "missing_entity", "onto target does not exist");
            } else {
                result_.deferred_references.push_back({"entity_target", document_.path, value.span});
            }
        } else if (entry.arguments.size() != 1 || entry.arguments[0].kind != ValueKind::String
            || entry.arguments[0].text.empty()) {
            error(entry.span, "declaration", "declaration requires a nonempty name or alias");
        }
    }
    void children(const Entry& parent, Scope scope)
    {
        bool from = false;
        bool onto = false;
        for (const auto& entry : parent.children) {
            switch (scope) {
            case Scope::Project:
                if (entry.key == "tree") block(entry, Scope::Tree);
                else if (entry.key == "embed") block(entry, Scope::Embed);
                else unknown(entry);
                break;
            case Scope::Tree:
                if (entry.key == "Maps") block(entry, Scope::Maps);
                else if (entry.key == "Scripts") block(entry, Scope::Scripts);
                else unknown(entry);
                break;
            case Scope::Maps:
                if (entry.key == "mount") declaration(entry, EntryKind::Mount);
                else unknown(entry);
                break;
            case Scope::Scripts:
                if (entry.key != "scripts") {
                    unknown(entry);
                } else if (property(entry, ValueKind::Array)) {
                    for (const auto& item : entry.value->elements) {
                        if (item.kind != ValueKind::String || item.text.empty())
                            error(item.span, "script_path", "script paths must be nonempty strings");
                    }
                }
                break;
            case Scope::Embed:
                if (entry.key == "from") { from = true; declaration(entry, EntryKind::From); }
                else if (entry.key == "onto") { onto = true; declaration(entry, EntryKind::Onto); }
                else unknown(entry);
                break;
            case Scope::Config:
                if (entry.key == "window") window(entry);
                else if (entry.key == "denoise") property(entry, ValueKind::Boolean);
                else if (entry.key == "rt_spp" || entry.key == "volumetric_steps") property(entry, ValueKind::Integer);
                else if (entry.key == "title" || entry.key == "initial_map" || entry.key == "default_lang") text(entry);
                else unknown(entry);
                break;
            case Scope::Level:
                if (entry.key == "entity") entity(entry);
                else unknown(entry);
                break;
            case Scope::Entity:
                if (entry.key == "pos") {
                    position(entry);
                } else if (entry.key == "type") {
                    if (text(entry)) {
                        if (context_.entity_types) {
                            const auto& types = *context_.entity_types;
                            if (std::find(types.begin(), types.end(), entry.value->text) == types.end())
                                error(entry.value->span, "entity_type", "entity type is not registered");
                        } else {
                            result_.deferred_references.push_back({"entity_type", document_.path, entry.value->span});
                        }
                    }
                } else if (entry.kind != EntryKind::Property || std::find(context_.entity_properties.begin(),
                    context_.entity_properties.end(), entry.key) == context_.entity_properties.end()) {
                    unknown(entry);
                }
                break;
            case Scope::Language:
            case Scope::TextBlock:
                if (entry.key == "block") block(entry, Scope::TextBlock, 1);
                else if (scope == Scope::TextBlock && entry.kind == EntryKind::Property) property(entry, ValueKind::String);
                else unknown(entry);
                break;
            case Scope::Package:
                if (entry.key == "name" || entry.key == "version" || entry.key == "repo" || entry.key == "type") text(entry);
                else unknown(entry);
                break;
            }
        }
        if (scope == Scope::Embed && (!from || !onto))
            error(parent.span, "incomplete_embed", "embed requires from and onto declarations");
    }

    const Document& document_;
    const ValidationContext& context_;
    ValidationResult result_;
    std::unordered_set<std::string> entities_;
};

} // namespace

bool ParseResult::ok() const { return document.has_value() && !has_errors(diagnostics); }
bool ValidationResult::ok() const { return !has_errors(diagnostics); }
bool WriteResult::ok() const { return text.has_value() && !has_errors(diagnostics); }

bool is_entity_name(std::string_view name)
{
    const auto letter = [](char ch) {
        return ch == '_' || (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z');
    };
    if (name.empty() || !letter(name.front()))
        return false;
    return std::all_of(name.begin() + 1, name.end(), [&](char ch) { return letter(ch) || digit(ch); });
}

ParseResult parse(std::string source, std::string path, ParseLimits limits)
{
    Document document;
    document.source = std::move(source);
    document.path = std::move(path);
    ParseResult result;
    try {
        if (document.source.size() > limits.source_bytes)
            fail({0, 0}, "resource_limit", "TML source byte limit exceeded");
        check_utf8(document.source);
        Parser(document, limits).run();
        result.document = std::move(document);
    } catch (const ParseFailure& error) {
        result.diagnostics.push_back(diagnostic(document, error.span, error.code, error.message));
        locate_diagnostics(document, result.diagnostics);
    }
    return result;
}

ValidationResult validate(const Document& document, FileKind kind, const ValidationContext& context)
{
    return Validator(document, context).run(kind);
}

ValidationResult validate_levels(const std::vector<Document>& levels, const ValidationContext& context)
{
    ValidationResult result;
    std::unordered_set<std::string> names;
    for (const auto& level : levels) {
        auto checked = validate(level, FileKind::Level, context);
        for (auto& diagnostic : checked.diagnostics)
            result.diagnostics.push_back(std::move(diagnostic));
        result.deferred_references.insert(result.deferred_references.end(),
            checked.deferred_references.begin(), checked.deferred_references.end());
        std::vector<Diagnostic> duplicates;
        for (const auto& name : checked.entity_names) {
            if (!names.insert(name).second) {
                duplicates.push_back(diagnostic(level, {0, 0}, "duplicate_entity",
                    "entity name '" + name + "' is already used by another level"));
            } else {
                result.entity_names.push_back(name);
            }
        }
        locate_diagnostics(level, duplicates);
        for (auto& item : duplicates)
            result.diagnostics.push_back(std::move(item));
    }
    return result;
}

WriteResult write(const Document& document, const std::vector<TextEdit>& edits,
    WriteOptions options, ParseLimits limits)
{
    WriteResult result;
    auto ordered = edits;
    std::stable_sort(ordered.begin(), ordered.end(), [](const auto& left, const auto& right) {
        return left.span.begin < right.span.begin;
    });
    std::size_t previous_end = 0;
    std::optional<std::size_t> previous_begin;
    std::string output;
    const auto budget = [&](std::size_t extra) {
        if (extra <= limits.source_bytes && output.size() <= limits.source_bytes - extra)
            return true;
        result.diagnostics.push_back(diagnostic(document, {0, 0}, "resource_limit", "TML output byte limit exceeded"));
        return false;
    };
    for (const auto& edit : ordered) {
        const auto boundary = [&](std::size_t index) {
            return index <= document.source.size() && (index == document.source.size()
                || (static_cast<unsigned char>(document.source[index]) & 0xc0) != 0x80);
        };
        if (edit.span.begin > edit.span.end || edit.span.end > document.source.size()
            || edit.span.begin < previous_end || (previous_begin && edit.span.begin == *previous_begin)
            || !boundary(edit.span.begin) || !boundary(edit.span.end)) {
            result.diagnostics.push_back(diagnostic(document, edit.span, "invalid_edit",
                "edits must be nonoverlapping UTF-8 byte ranges"));
            locate_diagnostics(document, result.diagnostics);
            return result;
        }
        if (!budget(edit.span.begin - previous_end))
            return result;
        output.append(document.source, previous_end, edit.span.begin - previous_end);
        if (!budget(edit.replacement.size()))
            return result;
        output += edit.replacement;
        previous_end = edit.span.end;
        previous_begin = edit.span.begin;
    }
    if (!budget(document.source.size() - previous_end))
        return result;
    output.append(document.source, previous_end, std::string::npos);
    auto checked = parse(output, document.path, limits);
    if (!checked.ok()) {
        result.diagnostics = std::move(checked.diagnostics);
        return result;
    }
    if (options.style) {
        auto formatted = write(*checked.document, style_edits(*checked.document, *options.style), {false, {}}, limits);
        if (!formatted.ok())
            return formatted;
        output = std::move(*formatted.text);
    }
    if (options.include_version && !checked.document->explicit_version) {
        if (!budget(6))
            return result;
        output.insert(0, "tml 1\n");
        checked = parse(output, document.path, limits);
        if (!checked.ok()) {
            result.diagnostics = std::move(checked.diagnostics);
            return result;
        }
    }
    result.text = std::move(output);
    return result;
}

} // namespace tenon::tml
