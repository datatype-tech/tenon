#pragma once

#include <cstdint>
#include <string>
#include <string_view>
#include <vector>

#include "scene/SceneEntity.h"
#include "scene/SceneMath.h"

namespace tenon::scene {

/* Attribute value types allowed on game-tree entities (S1 world-model.md, D4).
 * Int is 64 bit, Float is 64 bit, Vec3 keeps the renderer's 32 bit components
 * and Ref stores a Handle so a dead target reads back as invalid, never
 * dangles. */
enum class AttributeType : std::uint8_t {
    Int,
    Float,
    Bool,
    String,
    Vec3,
    Array,
    Ref,
};

const char* attributeName(AttributeType type) noexcept;

/* Sum type stored by value. Only the member selected by `type` is
 * meaningful; the others keep their default state. */
struct AttributeValue {
    AttributeType type = AttributeType::Int;
    std::int64_t asInt = 0;
    double asFloat = 0.0;
    bool asBool = false;
    std::string asString;
    Vec3 asVec3{};
    std::vector<AttributeValue> asArray;
    Entity asRef{};

    static AttributeValue ofInt(std::int64_t value);
    static AttributeValue ofFloat(double value);
    static AttributeValue ofBool(bool value);
    static AttributeValue ofString(std::string value);
    static AttributeValue ofVec3(Vec3 value);
    static AttributeValue ofArray(std::vector<AttributeValue> value);
    static AttributeValue ofRef(Entity value);

    /* TML value inference (D4): a quoted value is always String. A bare value
     * that parses fully as an integer is Int, as a decimal is Float, `true` /
     * `false` is Bool and exactly three comma-separated numbers is Vec3.
     * Anything else stays String with the original spelling. */
    static AttributeValue fromTml(std::string_view raw, bool quoted);

    bool equals(const AttributeValue& other) const;
};

} // namespace tenon::scene
