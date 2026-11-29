#include "scene/SceneAttributeValue.h"

#include <cerrno>
#include <cstdlib>
#include <utility>

namespace tenon::scene {
namespace {

std::string_view trim(std::string_view text)
{
    std::size_t begin = 0;
    std::size_t end = text.size();
    while (begin < end && (text[begin] == ' ' || text[begin] == '\t')) {
        ++begin;
    }
    while (end > begin && (text[end - 1] == ' ' || text[end - 1] == '\t')) {
        --end;
    }
    return text.substr(begin, end - begin);
}

bool parseInteger(std::string_view text, std::int64_t& out)
{
    const std::string owned(text);
    const char* begin = owned.c_str();
    char* end = nullptr;
    errno = 0;
    const long long value = std::strtoll(begin, &end, 10);
    if (errno != 0 || end == begin || *end != '\0') {
        return false;
    }
    out = static_cast<std::int64_t>(value);
    return true;
}

bool parseDecimal(std::string_view text, double& out)
{
    const std::string owned(text);
    const char* begin = owned.c_str();
    char* end = nullptr;
    errno = 0;
    const double value = std::strtod(begin, &end);
    if (errno != 0 || end == begin || *end != '\0') {
        return false;
    }
    out = value;
    return true;
}

bool splitThree(std::string_view text, std::string_view parts[3])
{
    std::size_t count = 0;
    std::size_t start = 0;
    for (std::size_t i = 0; i < text.size(); ++i) {
        if (text[i] != ',') {
            continue;
        }
        if (count == 2) {
            return false;
        }
        parts[count++] = trim(text.substr(start, i - start));
        start = i + 1;
    }
    if (count != 2) {
        return false;
    }
    parts[2] = trim(text.substr(start));
    return parts[0].size() > 0 && parts[1].size() > 0 && parts[2].size() > 0;
}

} // namespace

const char* attributeName(AttributeType type) noexcept
{
    switch (type) {
    case AttributeType::Int:
        return "Int";
    case AttributeType::Float:
        return "Float";
    case AttributeType::Bool:
        return "Bool";
    case AttributeType::String:
        return "String";
    case AttributeType::Vec3:
        return "Vec3";
    case AttributeType::Array:
        return "Array";
    case AttributeType::Ref:
        return "Ref";
    }
    return "Unknown";
}

AttributeValue AttributeValue::ofInt(std::int64_t value)
{
    AttributeValue result;
    result.type = AttributeType::Int;
    result.asInt = value;
    return result;
}

AttributeValue AttributeValue::ofFloat(double value)
{
    AttributeValue result;
    result.type = AttributeType::Float;
    result.asFloat = value;
    return result;
}

AttributeValue AttributeValue::ofBool(bool value)
{
    AttributeValue result;
    result.type = AttributeType::Bool;
    result.asBool = value;
    return result;
}

AttributeValue AttributeValue::ofString(std::string value)
{
    AttributeValue result;
    result.type = AttributeType::String;
    result.asString = std::move(value);
    return result;
}

AttributeValue AttributeValue::ofVec3(Vec3 value)
{
    AttributeValue result;
    result.type = AttributeType::Vec3;
    result.asVec3 = value;
    return result;
}

AttributeValue AttributeValue::ofArray(std::vector<AttributeValue> value)
{
    AttributeValue result;
    result.type = AttributeType::Array;
    result.asArray = std::move(value);
    return result;
}

AttributeValue AttributeValue::ofRef(Entity value)
{
    AttributeValue result;
    result.type = AttributeType::Ref;
    result.asRef = value;
    return result;
}

AttributeValue AttributeValue::fromTml(std::string_view raw, bool quoted)
{
    const std::string_view text = trim(raw);
    if (quoted || text.empty()) {
        return ofString(std::string(text));
    }
    if (text == "true") {
        return ofBool(true);
    }
    if (text == "false") {
        return ofBool(false);
    }
    std::int64_t integer = 0;
    if (parseInteger(text, integer)) {
        return ofInt(integer);
    }
    double decimal = 0.0;
    if (parseDecimal(text, decimal)) {
        return ofFloat(decimal);
    }
    std::string_view parts[3];
    if (splitThree(text, parts)) {
        double x = 0.0;
        double y = 0.0;
        double z = 0.0;
        if (parseDecimal(parts[0], x) && parseDecimal(parts[1], y) &&
            parseDecimal(parts[2], z)) {
            return ofVec3(Vec3{static_cast<float>(x), static_cast<float>(y),
                               static_cast<float>(z)});
        }
    }
    return ofString(std::string(text));
}

bool AttributeValue::equals(const AttributeValue& other) const
{
    if (type != other.type) {
        return false;
    }
    switch (type) {
    case AttributeType::Int:
        return asInt == other.asInt;
    case AttributeType::Float:
        return asFloat == other.asFloat;
    case AttributeType::Bool:
        return asBool == other.asBool;
    case AttributeType::String:
        return asString == other.asString;
    case AttributeType::Vec3:
        return asVec3.x == other.asVec3.x && asVec3.y == other.asVec3.y &&
               asVec3.z == other.asVec3.z;
    case AttributeType::Array:
        if (asArray.size() != other.asArray.size()) {
            return false;
        }
        for (std::size_t i = 0; i < asArray.size(); ++i) {
            if (!asArray[i].equals(other.asArray[i])) {
                return false;
            }
        }
        return true;
    case AttributeType::Ref:
        return asRef == other.asRef;
    }
    return false;
}

} // namespace tenon::scene
