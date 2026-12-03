#include "world/LevelLoad.h"
#include "io/tml.h"
#include "scene/GameWorld.h"

#include <cstdio>
#include <string>
#include <vector>

#define CHECK(condition)                                                               \
    do {                                                                               \
        if (!(condition)) {                                                            \
            std::fprintf(stderr, "check failed at line %d: %s\n", __LINE__,            \
                         #condition);                                                  \
            return false;                                                              \
        }                                                                              \
    } while (0)

namespace {

using tenon::scene::AttributeType;
using tenon::scene::Entity;
using tenon::scene::GameWorld;
using tenon::tml::FileKind;
using tenon::tml::parse;
using tenon::tml::ValidationContext;
using tenon::world::loadLevel;

const char* kLevel = R"(level gallery {
  embed {
    from scripts/common/health.tns as health;
    onto $door;
  }
  entity hall {
    type = room;
    pos = 0, 0, 0;
    entity door {
      type = prop;
      pos = 1, 2, 3;
      hp = 40;
      open = true;
      label = "west";
      entity knob {
        pos = 0, 1, 0;
      }
    }
  }
  entity lamp {
    type = light;
    pos = 2, 3, 1;
  }
})";

ValidationContext context() {
    ValidationContext value;
    value.entity_types = std::vector<std::string>{"room", "prop", "light"};
    value.entity_properties = {"hp", "open", "label"};
    return value;
}

tenon::tml::Document document(const char* source, const char* path) {
    auto parsed = parse(source, path);
    if (!parsed.ok() || !parsed.document) {
        std::fprintf(stderr, "parse failed for %s\n", path);
    }
    return parsed.document ? std::move(*parsed.document) : tenon::tml::Document{};
}

bool testLevelBecomesEntitiesHierarchyAndAttributes() {
    GameWorld world;
    const auto source = document(kLevel, "gallery.tnm");
    const auto loaded = loadLevel(world, source, context());
    CHECK(loaded.loaded);
    CHECK(world.blockNames().size() == 4);

    Entity hall{};
    Entity door{};
    Entity knob{};
    Entity lamp{};
    Entity health{};
    CHECK(world.blockNames().find("hall", hall) == tenon::scene::BlockNameResult::Ok);
    CHECK(world.blockNames().find("door", door) == tenon::scene::BlockNameResult::Ok);
    CHECK(world.blockNames().find("knob", knob) == tenon::scene::BlockNameResult::Ok);
    CHECK(world.blockNames().find("lamp", lamp) == tenon::scene::BlockNameResult::Ok);
    CHECK(world.blockNames().find("health", health) ==
          tenon::scene::BlockNameResult::NotFound);

    CHECK(!world.scene().parentOf(hall).valid());
    CHECK(!world.scene().parentOf(lamp).valid());
    CHECK(world.scene().parentOf(door) == hall);
    CHECK(world.scene().parentOf(knob) == door);

    const auto* hallTransform = world.scene().tryTransform(hall);
    const auto* doorTransform = world.scene().tryTransform(door);
    const auto* lampTransform = world.scene().tryTransform(lamp);
    CHECK(hallTransform && doorTransform && lampTransform);
    CHECK(hallTransform->position.x == 0.0f && hallTransform->position.y == 0.0f &&
          hallTransform->position.z == 0.0f);
    CHECK(doorTransform->position.x == 1.0f && doorTransform->position.y == 2.0f &&
          doorTransform->position.z == 3.0f);
    CHECK(lampTransform->position.x == 2.0f && lampTransform->position.y == 3.0f &&
          lampTransform->position.z == 1.0f);
    CHECK(world.scene().tryTransform(knob)->position.y == 1.0f);

    const auto* type = world.attributes().find(door, "type");
    const auto* hp = world.attributes().find(door, "hp");
    const auto* open = world.attributes().find(door, "open");
    const auto* label = world.attributes().find(door, "label");
    CHECK(type && type->type == AttributeType::String && type->asString == "prop");
    CHECK(hp && hp->type == AttributeType::Int && hp->asInt == 40);
    CHECK(open && open->type == AttributeType::Bool && open->asBool);
    CHECK(label && label->type == AttributeType::String && label->asString == "west");
    CHECK(world.attributes().find(door, "pos") == nullptr);
    CHECK(world.attributes().find(door, "health") == nullptr);
    CHECK(world.scene().entityCount() == 4);
    return true;
}

bool testInvalidLevelDoesNotChangeTheWorld() {
    GameWorld world;
    const Entity keeper = world.createStatic("keeper").entity;
    const auto badName = document("level other { entity hall {} }", "gallery.tnm");
    const auto rejected = loadLevel(world, badName, context());
    CHECK(!rejected.loaded);
    CHECK(world.blockNames().size() == 1);
    CHECK(world.scene().entityCount() == 1);
    Entity found{};
    CHECK(world.blockNames().find("keeper", found) ==
          tenon::scene::BlockNameResult::Ok);
    CHECK(found == keeper);
    CHECK(world.blockNames().find("hall", found) ==
          tenon::scene::BlockNameResult::NotFound);

    const auto badPos =
        document("level gallery { entity hall { pos = 1, two, 3; } }", "gallery.tnm");
    CHECK(!loadLevel(world, badPos, context()).loaded);
    CHECK(world.scene().entityCount() == 1);
    return true;
}

bool testProjectGraftIsNotALevel() {
    GameWorld world;
    const char* project = R"(project MyGame {
  embed {
    from scripts/common/health.tns as health;
    onto $enemy_01;
  }
})";
    const auto source = document(project, "project.tproj");
    CHECK(!tenon::tml::validate(source, FileKind::Level).ok());
    CHECK(!loadLevel(world, source).loaded);
    CHECK(world.scene().entityCount() == 0);
    CHECK(world.blockNames().size() == 0);
    return true;
}

} // namespace

int main() {
    const bool ok = testLevelBecomesEntitiesHierarchyAndAttributes() &&
                    testInvalidLevelDoesNotChangeTheWorld() &&
                    testProjectGraftIsNotALevel();
    std::printf("%s\n", ok ? "LevelLoadTest passed" : "LevelLoadTest failed");
    return ok ? 0 : 1;
}
