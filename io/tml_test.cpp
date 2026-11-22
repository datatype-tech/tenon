#include "io/tml.h"

#include <algorithm>
#include <iostream>
#include <stdexcept>
#include <string>
#include <vector>

namespace {
using namespace tenon::tml;

void require(bool condition, const char* message)
{
    if (!condition)
        throw std::runtime_error(message);
}

template <class Result>
bool has_code(const Result& result, const std::string& code)
{
    return std::any_of(result.diagnostics.begin(), result.diagnostics.end(), [&](const auto& diagnostic) {
        return diagnostic.code == code;
    });
}

Document document(std::string source, std::string path = {})
{
    auto result = parse(std::move(source), std::move(path));
    if (!result.ok()) {
        const auto& error = result.diagnostics.front();
        throw std::runtime_error(error.path + ":" + std::to_string(error.line) + ":"
            + std::to_string(error.column) + ": " + error.message);
    }
    return std::move(*result.document);
}

const char* project_source = R"(project MyGame {
  tree {
    Maps { mount level_01 = levels/level_01.tnm; }
    Scripts { scripts = [scripts/player.tns, scripts/enemy.tns]; }
  }
  embed {
    from scripts/common/health.tns as health;
    onto $enemy_01;
  }
})";

const char* config_source = R"(config MyGame {
  title MyGame;
  window 1280 x 720;
  initial_map levels/level_01.tnm;
  default_lang en;
  rt_spp 1;
  volumetric_steps 64;
  denoise true;
})";

const char* level_source = R"(level level_01 {
  entity "enemy_01" {
    type = enemy;
    pos = 10, 0, 5;
    hp = 100;
  }
})";

const char* language_source = R"(lang zh "中文" {
  block menu {
    start = 开始游戏;
    quit = 退出;
  }
})";

const char* package_source = R"(package tnative {
  name = tnative;
  version = 1.0.0;
  repo = https://github.com/tenon-engine/tnative;
  type = git;
})";

void confirmed_examples()
{
    ValidationContext context;
    context.entity_names = std::vector<std::string>{"enemy_01"};
    context.entity_types = std::vector<std::string>{"enemy"};
    context.entity_properties = {"hp"};
    const auto project = document(project_source, "project.tproj");
    const auto checked_project = validate(project, FileKind::Project, context);
    require(checked_project.ok() && checked_project.diagnostics.empty()
        && checked_project.deferred_references.empty(), "project example validation");

    const auto config = document(config_source, "project.tconf");
    const auto checked_config = validate(config, FileKind::Config);
    require(checked_config.ok() && checked_config.diagnostics.empty(), "config example validation");
    require(checked_config.window && checked_config.window->width == "1280"
        && checked_config.window->height == "720", "window dimensions are expanded");

    const auto level = document(level_source, "levels/level_01.tnm");
    const auto checked_level = validate(level, FileKind::Level, context);
    require(checked_level.ok() && checked_level.diagnostics.empty()
        && checked_level.entity_names == std::vector<std::string>{"enemy_01"}, "level example validation");
    require(validate(document(language_source), FileKind::Language).ok(), "language example validation");
    const auto package = document(package_source);
    require(validate(package, FileKind::PackageIndex).ok(), "package example validation");
    const auto& fields = package.entries.front().children;
    require(fields[1].value->kind == ValueKind::String && fields[1].value->text == "1.0.0", "version stays text");
    require(fields[2].value->text == "https://github.com/tenon-engine/tnative", "URL is not a comment");
    for (const auto* source : {project_source, config_source, level_source, language_source, package_source}) {
        const auto parsed = document(source);
        const auto written = write(parsed, {}, {false, {}});
        require(written.ok() && *written.text == source, "example byte-preserving round trip");
    }
}

void scalars_arrays_and_comments()
{
    const auto parsed = document(R"(config Game {
      a true; b "true"; c -9.8; d 12; e "12"; f 1e3; g 1.0.0;
      url https://host/path; path some/path//part;
      values [1, [2, 3], "four words", false];
      text "line\n\r\t\"\\";
      /* comment with { and ; */ title = "中文 标题"; // trailing comment
    })");
    const auto& fields = parsed.entries.front().children;
    require(fields[0].value->kind == ValueKind::Boolean, "Boolean bare value");
    require(fields[1].value->kind == ValueKind::String, "quoted Boolean remains text");
    require(fields[2].value->kind == ValueKind::Float && fields[3].value->kind == ValueKind::Integer, "numeric values");
    require(fields[4].value->kind == ValueKind::String && fields[5].value->kind == ValueKind::Float, "quoted integer and exponent");
    require(fields[6].value->kind == ValueKind::String, "version string");
    require(fields[7].value->text == "https://host/path" && fields[8].value->text == "some/path//part", "slash inside bare value");
    require(fields[9].value->kind == ValueKind::Array && fields[9].value->elements[1].elements.size() == 2, "nested arrays");
    require(fields[10].value->text == "line\n\r\t\"\\", "all string escapes");
    require(fields[11].value->text == "中文 标题", "Unicode quoted text");
    const auto huge = document("config Game { number 99999999999999999999999999999999999999999; }");
    require(huge.entries[0].children[0].value->kind == ValueKind::Integer, "parser does not impose a numeric range");
}

void versions_and_diagnostics()
{
    const auto implicit = document("config Game {}", "project.tconf");
    require(!implicit.explicit_version && implicit.version == 1, "default version is one");
    const auto explicit_version = document("// leading\r\n/* comment */ tml 1\r\nconfig Game {}", "project.tconf");
    require(explicit_version.explicit_version && explicit_version.version == 1, "explicit version with trivia");
    require(has_code(parse("tml 2\nconfig Game {}"), "unsupported_version"), "unknown version is rejected");
    require(has_code(parse("tml 1;\nconfig Game {}"), "invalid_version"), "version semicolon is rejected");
    require(has_code(parse("tml\n1\nconfig Game {}"), "invalid_version"), "split version header is rejected");
    require(has_code(parse("tml 1 config Game {}"), "invalid_version"), "version has its own line");

    const auto error = parse("config Game {\r\n title 中文;\r\n bad \"\\q\";\r\n}", "中文.tconf");
    require(!error.document && has_code(error, "invalid_escape"), "bad escape has no usable document");
    require(error.diagnostics.front().line == 3 && error.diagnostics.front().column == 7
        && error.diagnostics.front().path == "中文.tconf", "diagnostic file and CRLF position");
    const auto unicode_error = parse("config G { title \"中文\\q\"; }", "unicode.tconf");
    require(unicode_error.diagnostics[0].column == 21, "diagnostic column counts Unicode scalars");
    for (const auto* malformed : {"config G {", "config G { title text }", "config G {};",
        "config G { a [1, 2; }", "config G { a \"missing; }", "/* missing",
        "project G { embed { from x health; } }", "project G { embed { onto = $e; } }"}) {
        const auto result = parse(malformed);
        require(!result.ok() && !result.document, "structural error cannot be loaded");
    }
    require(has_code(parse(std::string("config G { a \xff; }")), "invalid_utf8"), "invalid UTF-8 is rejected");
    require(has_code(parse(std::string("a\0b", 3)), "invalid_text"), "NUL is rejected");
}

void schema_constraints()
{
    const auto duplicates = validate(document("config G { title one; title = two; }"), FileKind::Config);
    require(!duplicates.ok() && has_code(duplicates, "duplicate_key"), "equivalent property forms share duplicate checks");
    const auto case_sensitive = validate(document("config G { title one; Title two; }"), FileKind::Config);
    require(case_sensitive.ok() && has_code(case_sensitive, "unknown_content"), "keys are case sensitive");
    require(!validate(document("config G { window 1 x nope; denoise 1; }"), FileKind::Config).ok(), "known fields require correct types");
    require(has_code(validate(document("level wrong {}", "level_01.tnm"), FileKind::Level), "level_filename"), "filename locks level name");
    require(has_code(validate(document("level a {} level a {}", "a.tnm"), FileKind::Level), "level_count"), "only one level");
    require(has_code(validate(document("level a { entity \"bad name\" {} }", "a.tnm"), FileKind::Level), "entity_name"), "entity names exclude spaces");
    require(has_code(validate(document("level a { entity e {} entity \"e\" {} }", "a.tnm"), FileKind::Level), "duplicate_entity"), "quoted and bare names are equal");
    const auto ordered = document("level a { entity first {} entity second {} }", "a.tnm");
    require(validate(ordered, FileKind::Level).entity_names == std::vector<std::string>({"first", "second"}), "parallel blocks preserve source order");
    require(has_code(validate(document("level a { entity e { pos 1, two, 3; } }", "a.tnm"), FileKind::Level), "position_type"), "position is a numeric triple");
    require(has_code(validate(document("lang zh {}"), FileKind::Language), "block_header"), "language requires a display name");
    require(has_code(validate(document("project P { embed { onto $e.hp; from health as h; } }"), FileKind::Project), "entity_target"), "onto cannot target a property");
    require(has_code(validate(document("project P { embed { onto $e; } }"), FileKind::Project), "incomplete_embed"), "embed requires both declarations");

    ValidationContext context;
    context.entity_names = std::vector<std::string>{};
    require(has_code(validate(document(project_source), FileKind::Project, context), "missing_entity"), "complete empty target set rejects unknown entities");
    const auto deferred = validate(document(project_source), FileKind::Project);
    require(deferred.ok() && deferred.deferred_references.size() == 1, "target resolution is explicitly deferred");
    require(deferred.deferred_references[0].code == "entity_target", "deferred checks identify their reason");
    context.entity_types = std::vector<std::string>{"other"};
    require(has_code(validate(document(level_source, "level_01.tnm"), FileKind::Level, context), "entity_type"), "entity type registration is checked");

    std::vector<Document> levels;
    levels.push_back(document("level a { entity shared {} }", "a.tnm"));
    levels.push_back(document("level b { entity shared {} }", "b.tnm"));
    require(has_code(validate_levels(levels), "duplicate_entity"), "entity names must also be unique across levels");
    const auto keyword_keys = document("lang en English { block menu { from = From; onto = Onto; mount = Mount; as = As; } }");
    require(validate(keyword_keys, FileKind::Language).ok(), "declaration words can also be text keys");
    const auto quoted_names = document("level a { entity true { \"pos\" 1, 2, 3; } entity \"true\" {} }", "a.tnm");
    require(has_code(validate(quoted_names, FileKind::Level), "duplicate_entity"), "name positions do not classify Boolean spelling as values");
    require(validate(document("\"config\" \"G\" { \"title\" MyGame; }"), FileKind::Config).ok(), "quoted names and keys are supported");
}

void source_preserving_writes()
{
    const std::string source = "// user comment\nconfig G {\n title \"中文\";\n future { option [1, 2]; }\n denoise true; // keep\n}\n";
    const auto parsed = document(source, "project.tconf");
    const auto validated = validate(parsed, FileKind::Config);
    require(validated.ok() && validated.diagnostics.size() == 1
        && validated.diagnostics[0].severity == Severity::Warning, "unknown block only warns");
    require(*write(parsed, {}, {false, {}}).text == source, "exact write retains comments and unknown content");
    const auto& denoise = parsed.entries.front().children.back();
    const auto changed = write(parsed, {{denoise.value->span, "false"}});
    auto expected = source;
    expected.replace(denoise.value->span.begin, denoise.value->span.end - denoise.value->span.begin, "false");
    require(changed.ok() && *changed.text == "tml 1\n" + expected, "edit only changes the selected value and inserts version");
    const auto changed_again = write(document(*changed.text));
    require(changed_again.ok() && changed_again.text == changed.text, "version insertion is idempotent");
    require(!write(parsed, {{{0, 5}, ""}, {{3, 7}, ""}}).ok(), "overlapping edits are rejected");
    require(!write(parsed, {{denoise.value->span, "["}}).ok(), "invalid edited syntax is rejected");
    const auto chinese = source.find("中文");
    require(!write(parsed, {{{chinese + 1, chinese + 2}, "x"}}).ok(), "edit cannot split a UTF-8 sequence");

    const auto styled = write(document("config G { title = MyGame; future = untouched; denoise /* keep */ = true; }"),
        {}, {true, FileKind::Config});
    require(styled.ok() && styled.text->find("title MyGame;") != std::string::npos
        && styled.text->find("future = untouched;") != std::string::npos
        && styled.text->find("/* keep */") != std::string::npos, "config style preserves unknown fields and comments");
    const auto mapped = write(document("lang zh \"中文\" { block menu { start /* keep */ 开始; } }"),
        {}, {false, FileKind::Language});
    require(mapped.ok() && mapped.text->find("start = /* keep */ 开始;") != std::string::npos, "mapping style adds equal without losing comments");
}

void parser_limits_and_short_inputs()
{
    ParseLimits limits;
    limits.source_bytes = 3;
    require(has_code(parse("config G {}", {}, limits), "resource_limit"), "source byte limit");
    limits = {};
    limits.tokens = 2;
    require(has_code(parse("config G {}", {}, limits), "resource_limit"), "token limit");
    limits = {};
    limits.nesting = 2;
    require(has_code(parse("a { b { c {} } }", {}, limits), "resource_limit"), "block nesting limit");
    require(has_code(parse("a { b [[[1]]]; }", {}, limits), "resource_limit"), "array nesting limit");
    const auto input = document("config G {}");
    limits = {};
    limits.source_bytes = input.source.size();
    require(has_code(write(input, {}, {}, limits), "resource_limit"), "output byte limit includes inserted version");
    const std::string alphabet = "a{}[]=;,/\"\\ \n";
    for (char a : alphabet) {
        for (char b : alphabet) {
            for (char c : alphabet) {
                const std::string source{a, b, c};
                const auto result = parse(source);
                if (result.ok()) {
                    require(write(*result.document, {}, {false, {}}).text == std::optional<std::string>(source),
                        "short valid input round trip");
                } else {
                    require(!result.document && !result.diagnostics.empty(), "short invalid input has diagnostics");
                    const auto span = result.diagnostics.front().span;
                    require(span.begin <= span.end && span.end <= source.size(), "diagnostic ranges stay in source");
                }
            }
        }
    }
}

} // namespace

int main()
{
    try {
        confirmed_examples();
        scalars_arrays_and_comments();
        versions_and_diagnostics();
        schema_constraints();
        source_preserving_writes();
        parser_limits_and_short_inputs();
        std::cout << "TML checks passed (examples, syntax, schema, writes, limits)\n";
        return 0;
    } catch (const std::exception& error) {
        std::cerr << error.what() << '\n';
        return 1;
    }
}
