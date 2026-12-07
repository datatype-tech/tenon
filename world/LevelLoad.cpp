#include "world/LevelLoad.h"

#include <cstdlib>
#include <string>
#include <utility>
#include <vector>

namespace tenon::world {
namespace {

using scene::AttributeValue;
using scene::Entity;
using scene::GameWorld;
using scene::Vec3;
using tml::Diagnostic;
using tml::Document;
using tml::Entry;
using tml::EntryKind;
using tml::Severity;
using tml::Value;
using tml::ValueKind;

Diagnostic errorDiagnostic(std::string code, std::string message, std::string path) {
    Diagnostic diagnostic;
    diagnostic.severity = Severity::Error;
    diagnostic.code = std::move(code);
    diagnostic.message = std::move(message);
    diagnostic.path = std::move(path);
    return diagnostic;
}

void rollback(GameWorld& world, std::vector<Entity>& created) {
    for (auto it = created.rbegin(); it != created.rend(); ++it) {
        world.destroy(*it);
    }
    created.clear();
}

bool parseComponent(std::string_view text, float& out) {
    const std::string owned(text);
    char* end = nullptr;
    const double value = std::strtod(owned.c_str(), &end);
    if (end == owned.c_str() || *end != '\0') {
        return false;
    }
    out = static_cast<float>(value);
    return true;
}

bool readPosition(const Entry& entry, Vec3& out) {
    if (!entry.value || entry.value->kind != ValueKind::List ||
        entry.value->elements.size() != 3) {
        return false;
    }
    float component[3] = {};
    for (int index = 0; index < 3; ++index) {
        const Value& item = entry.value->elements[static_cast<std::size_t>(index)];
        if ((item.kind != ValueKind::Integer && item.kind != ValueKind::Float) ||
            !parseComponent(item.text, component[index])) {
            return false;
        }
    }
    out = Vec3{component[0], component[1], component[2]};
    return true;
}

AttributeValue toAttribute(const Value& value) {
    if (value.kind == ValueKind::Array || value.kind == ValueKind::List) {
        std::vector<AttributeValue> items;
        items.reserve(value.elements.size());
        for (const Value& element : value.elements) {
            items.push_back(toAttribute(element));
        }
        return AttributeValue::ofArray(std::move(items));
    }
    return AttributeValue::fromTml(value.text, value.quoted);
}

bool isGraft(const Entry& entry) {
    return entry.key == "embed" || entry.key == "from" || entry.key == "onto" ||
           entry.key == "mount";
}

bool loadEntity(GameWorld& world, const Entry& entry, Entity parent,
                std::vector<Entity>& created, std::string& error) {
    if (entry.arguments.empty() || entry.arguments.front().text.empty()) {
        error = "entity block is missing a name";
        return false;
    }
    const auto made = world.createStatic(entry.arguments.front().text);
    if (!made.ok()) {
        error = "cannot register entity '" + entry.arguments.front().text + "'";
        return false;
    }
    created.push_back(made.entity);
    if (!world.setParent(made.entity, parent)) {
        error = "cannot parent entity '" + entry.arguments.front().text + "'";
        return false;
    }
    for (const Entry& child : entry.children) {
        if (isGraft(child)) {
            continue;
        }
        if (child.kind == EntryKind::Block && child.key == "entity") {
            if (!loadEntity(world, child, made.entity, created, error)) {
                return false;
            }
            continue;
        }
        if (child.key == "pos") {
            Vec3 position;
            if (!readPosition(child, position) ||
                !world.scene().setLocalPosition(made.entity, position)) {
                error = "invalid pos on '" + entry.arguments.front().text + "'";
                return false;
            }
            continue;
        }
        if (child.kind != EntryKind::Property || !child.value) {
            continue;
        }
        if (world.setAttribute(made.entity, child.key, toAttribute(*child.value)) !=
            scene::AttributeResult::Ok) {
            error = "cannot set attribute '" + child.key + "'";
            return false;
        }
    }
    return true;
}

const Entry* levelBlock(const Document& document) {
    const Entry* found = nullptr;
    for (const Entry& entry : document.entries) {
        if (entry.kind == EntryKind::Block && entry.key == "level") {
            if (found != nullptr) {
                return nullptr;
            }
            found = &entry;
        }
    }
    return found;
}

} // namespace

LevelLoadResult loadLevel(GameWorld& world, const Document& document,
                          const tml::ValidationContext& context) {
    LevelLoadResult result;
    const tml::ValidationResult checked =
        tml::validate(document, tml::FileKind::Level, context);
    if (!checked.ok()) {
        result.diagnostics = checked.diagnostics;
        return result;
    }
    const Entry* level = levelBlock(document);
    if (level == nullptr) {
        result.diagnostics.push_back(errorDiagnostic(
            "level_count", "a level file needs one level block", document.path));
        return result;
    }
    std::vector<Entity> created;
    std::string error;
    for (const Entry& child : level->children) {
        if (isGraft(child)) {
            continue;
        }
        if (child.kind == EntryKind::Block && child.key == "entity") {
            if (!loadEntity(world, child, Entity{}, created, error)) {
                rollback(world, created);
                result.diagnostics.push_back(
                    errorDiagnostic("level_load", error, document.path));
                return result;
            }
        }
    }
    result.loaded = true;
    result.diagnostics = checked.diagnostics;
    return result;
}

} // namespace tenon::world
