#include "scene/GameWorld.h"
#include "scene/SceneAttributeValue.h"

#include <cstdio>
#include <string>
#include <vector>

#define CHECK(condition)                                                       \
    do {                                                                       \
        if (!(condition)) {                                                    \
            std::fprintf(stderr, "check failed at line %d: %s\n", __LINE__,   \
                         #condition);                                          \
            return false;                                                      \
        }                                                                      \
    } while (0)

namespace {

using namespace tenon::scene;
using Attr = AttributeValue;

bool testStaticEntitiesRegisterBlockNames()
{
    GameWorld world;
    CHECK(world.version() == 1);
    const StaticEntityResult player = world.createStatic("player");
    const StaticEntityResult enemy = world.createStatic("enemy_01");
    CHECK(player.ok() && enemy.ok());
    CHECK(player.entity != enemy.entity);
    CHECK(world.blockNames().size() == 2);
    CHECK(world.version() == 3);

    Entity found{};
    CHECK(world.blockNames().find("player", found) == BlockNameResult::Ok);
    CHECK(found == player.entity);
    CHECK(world.blockNames().find("enemy_01", found) == BlockNameResult::Ok);
    CHECK(found == enemy.entity);
    CHECK(world.blockNames().find("missing", found) ==
          BlockNameResult::NotFound);
    CHECK((world.blockNames().names() ==
           std::vector<std::string>{"enemy_01", "player"}));
    return true;
}

bool testDuplicateAndInvalidNamesDoNotLeakEntities()
{
    GameWorld world;
    CHECK(world.createStatic("player").ok());
    const StaticEntityResult duplicate = world.createStatic("player");
    CHECK(duplicate.name == BlockNameResult::Duplicate);
    CHECK(!duplicate.entity.valid());
    CHECK(world.scene().entityCount() == 1);
    CHECK(world.blockNames().size() == 1);
    CHECK(world.version() == 2);

    for (const char* bad : {"1abc", "has space", "", "a-b", "$player"}) {
        const StaticEntityResult invalid = world.createStatic(bad);
        CHECK(invalid.name == BlockNameResult::InvalidName);
        CHECK(!invalid.entity.valid());
    }
    CHECK(world.scene().entityCount() == 1);
    return true;
}

bool testDynamicInstancesAreNotRegistered()
{
    GameWorld world;
    const SpawnResult first = world.spawn("Bullet");
    const SpawnResult second = world.spawn("Bullet");
    CHECK(first.ok() && second.ok());
    CHECK(first.instanceName == "Bullet#1");
    CHECK(second.instanceName == "Bullet#2");
    CHECK(first.entity != second.entity);
    CHECK(world.blockNames().size() == 0);
    Entity found{};
    CHECK(world.blockNames().find("Bullet", found) ==
          BlockNameResult::NotFound);
    CHECK(world.blockNames().find("Bullet#1", found) ==
          BlockNameResult::NotFound);

    const SpawnResult invalid = world.spawn("not referenceable");
    CHECK(!invalid.ok());
    CHECK(invalid.instanceName.empty());
    return true;
}

bool testDestroyClearsEverything()
{
    GameWorld world;
    const Entity player = world.createStatic("player").entity;
    CHECK(world.setAttribute(player, "hp", Attr::ofInt(100)) ==
          AttributeResult::Ok);
    const Entity child = world.spawn("Child").entity;
    CHECK(world.setParent(child, player));

    const std::uint64_t before = world.version();
    CHECK(world.destroy(player));
    CHECK(world.version() == before + 1);
    CHECK(!world.scene().isAlive(player));
    CHECK(world.blockNames().size() == 0);
    CHECK(world.attributes().countOf(player) == 0);
    CHECK(world.setAttribute(player, "hp", Attr::ofInt(1)) ==
          AttributeResult::InvalidEntity);
    Entity found{};
    CHECK(world.blockNames().find("player", found) ==
          BlockNameResult::NotFound);
    CHECK(world.scene().isAlive(child));
    CHECK(!world.scene().parentOf(child).valid());
    CHECK(!world.destroy(player));
    return true;
}

bool testAttributesAreTypedAndSorted()
{
    GameWorld world;
    const Entity enemy = world.createStatic("enemy_01").entity;
    CHECK(world.setAttribute(enemy, "hp", Attr::ofInt(100)) ==
          AttributeResult::Ok);
    CHECK(world.setAttribute(enemy, "speed", Attr::ofFloat(5.5)) ==
          AttributeResult::Ok);
    CHECK(world.setAttribute(enemy, "alive", Attr::ofBool(true)) ==
          AttributeResult::Ok);
    CHECK(world.setAttribute(enemy, "hp", Attr::ofInt(42)) ==
          AttributeResult::Ok);
    CHECK(world.setAttribute(enemy, "hp", Attr::ofFloat(42.0)) ==
          AttributeResult::TypeMismatch);
    CHECK(world.setAttribute(enemy, "", Attr::ofInt(1)) ==
          AttributeResult::InvalidKey);

    const AttributeValue* hp = world.attributes().find(enemy, "hp");
    CHECK(hp != nullptr && hp->type == AttributeType::Int && hp->asInt == 42);
    const std::vector<AttributeEntry>* entries =
        world.attributes().entriesOf(enemy);
    CHECK(entries != nullptr && entries->size() == 3);
    CHECK((*entries)[0].key == "alive");
    CHECK((*entries)[1].key == "hp");
    CHECK((*entries)[2].key == "speed");
    CHECK(world.attributes().entityCount() == 1);

    CHECK(world.attributes().add(enemy, "hp", Attr::ofInt(1)) ==
          AttributeResult::DuplicateKey);
    CHECK(world.attributes().remove(enemy, "speed") == AttributeResult::Ok);
    CHECK(world.attributes().remove(enemy, "speed") ==
          AttributeResult::NotFound);
    CHECK(world.attributes().countOf(enemy) == 2);
    CHECK(world.attributes().find(enemy, "speed") == nullptr);
    return true;
}

bool testRefKeepsHandleNotIndex()
{
    GameWorld world;
    const Entity player = world.createStatic("player").entity;
    const Entity target = world.createStatic("target").entity;
    CHECK(world.setAttribute(player, "aim", Attr::ofRef(target)) ==
          AttributeResult::Ok);
    const AttributeValue* aim = world.attributes().find(player, "aim");
    CHECK(aim != nullptr && aim->type == AttributeType::Ref);
    CHECK(aim->asRef == target && world.scene().isAlive(aim->asRef));
    CHECK(world.destroy(target));
    CHECK(!world.scene().isAlive(aim->asRef));
    return true;
}

bool testTmlInference()
{
    CHECK(Attr::fromTml("100", false).equals(Attr::ofInt(100)));
    CHECK(Attr::fromTml("-7", false).equals(Attr::ofInt(-7)));
    CHECK(Attr::fromTml("-9.8", false).equals(Attr::ofFloat(-9.8)));
    CHECK(Attr::fromTml("1e3", false).equals(Attr::ofFloat(1000.0)));
    CHECK(Attr::fromTml("true", false).equals(Attr::ofBool(true)));
    CHECK(Attr::fromTml("false", false).equals(Attr::ofBool(false)));
    CHECK(Attr::fromTml("10, 0, 5", false).equals(
        Attr::ofVec3(Vec3{10.0f, 0.0f, 5.0f})));
    CHECK(Attr::fromTml("enemy", false).equals(Attr::ofString("enemy")));
    CHECK(Attr::fromTml("1, 2", false).equals(Attr::ofString("1, 2")));
    CHECK(Attr::fromTml("100", true).equals(Attr::ofString("100")));
    CHECK(Attr::fromTml("", true).equals(Attr::ofString("")));
    CHECK(!Attr::ofInt(1).equals(Attr::ofFloat(1.0)));
    return true;
}

bool testParentingWithoutTransform()
{
    GameWorld world;
    const Entity manager = world.createStatic("manager").entity;
    const Entity child = world.spawn("Child").entity;
    CHECK(world.scene().tryTransform(manager) == nullptr);
    CHECK(world.setParent(child, manager));
    CHECK(world.scene().parentOf(child) == manager);
    const Transform* transform = world.scene().tryTransform(manager);
    CHECK(transform != nullptr);
    CHECK(transform->position.x == 0.0f && transform->scale.x == 1.0f);
    CHECK(world.setParent(manager, manager) == false);
    const Entity dead{9999, 7};
    CHECK(world.setParent(child, dead) == false);
    CHECK(world.scene().parentOf(child) == manager);
    return true;
}

} // namespace

int main()
{
    const bool ok = testStaticEntitiesRegisterBlockNames() &&
                    testDuplicateAndInvalidNamesDoNotLeakEntities() &&
                    testDynamicInstancesAreNotRegistered() &&
                    testDestroyClearsEverything() &&
                    testAttributesAreTypedAndSorted() &&
                    testRefKeepsHandleNotIndex() && testTmlInference() &&
                    testParentingWithoutTransform();
    std::printf("%s\n", ok ? "GameWorldTest passed" : "GameWorldTest failed");
    return ok ? 0 : 1;
}
