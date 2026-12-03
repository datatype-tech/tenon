#pragma once

#include <vector>

#include "io/tml.h"
#include "scene/GameWorld.h"

namespace tenon::world {

/* Result of loading one .tnm into a GameWorld.
 *
 * `loaded` is false when validation fails or an entity cannot be created.
 * Diagnostics are the TML validator's, plus one `level_load` error when
 * creation fails after a valid document. Warnings, including nested `entity`
 * blocks the validator does not yet describe, do not block a load.
 * Entities created by a failed load are destroyed before return. */
struct LevelLoadResult {
    bool loaded = false;
    std::vector<tml::Diagnostic> diagnostics;
};

/* Builds static entities from one level document.
 *
 * Nested `entity` blocks become children via GameWorld::setParent. `pos`
 * sets the local translation. Every other property is an attribute, using
 * AttributeValue::fromTml for scalars. embed, from, onto, and mount are
 * skipped and do not create entities. */
LevelLoadResult loadLevel(scene::GameWorld& world, const tml::Document& document,
                          const tml::ValidationContext& context = {});

} // namespace tenon::world
