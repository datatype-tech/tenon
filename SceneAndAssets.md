# Scene, Assets and Runtime

This document describes the engine-side runtime foundations that sit around
the renderer. They are C++ internal modules; the public C rendering ABI stays
independent of them.

## Scene graph

`scene/SceneWorld` owns entities and dense component pools:

- `Entity` is an index plus generation. Destroy increments the generation, so
  stale handles fail every lookup; indices are recycled through a free list.
- `Transform` stores local position, normalized rotation, scale, parent and
  children. World matrices are cached and lazily updated through dirty flags.
- `MeshRenderer`, `Camera` and `Light` are independent component pools. Adding
  or removing a component keeps entity handles stable.
- Destroying an entity promotes its children to the destroyed entity's parent
  or to the root. Parent operations reject self-parenting and ancestor cycles.
- Hierarchical updates use explicit stacks, not recursion, so deep or large
  scenes do not overflow the call stack.
- `SceneMeshView` and `buildMeshInstances` produce a stable-ish render snapshot
  without rebuilding the whole scene graph each frame.

`SceneRenderInstances` bridges scene entities to a
`TenonRenderGeometryLibrary`. It keys instances by entity handle, updates
world transforms, hides removed renderers and maps scene mesh ids to render
mesh/material indices through explicit `SceneMeshBinding` records. Matrix
conventions are converted at this boundary: scene matrices are column-major
with column vectors, renderer transforms are scale/rotate/translate.

## glTF 2.0 assets

`asset::loadGltfFile` parses `.gltf` and `.glb` into plain values with no cgltf
allocation left after the call. The supported subset is deliberately explicit:

- triangle primitives with POSITION, optional NORMAL and TEXCOORD_0;
- uint8/uint16/uint32 indices, implicit indices, interleaved accessors and
  tightly packed sparse position data;
- node hierarchy from TRS or matrix, normalized rotations, default scene roots;
- metallic-roughness materials, base color, emissive, alpha mode, double-sided
  and texture references;
- perspective/orthographic cameras;
- `KHR_lights_punctual` directional/point/spot lights;
- image/sampler/texture metadata, without decoding pixels.

Unsupported primitives, compression, skinning, animation and unknown required
extensions fail with a descriptive error instead of silently dropping content.
Texture decoding and streaming remain a later asset-pipeline layer.

## Jobs and frame memory

`core::JobSystem` is an instance-owned worker pool with dynamic
`parallelFor`, awaitable submissions, nested-wait help and deterministic chunk
ranges. Exceptions from work are captured and rethrown on the waiting thread.
`FrameArena` is a linear aligned allocator reset once per frame. `Log` provides
thread-safe categories, levels and sink registration.

The CPU ray tracer uses `JobSystem::parallelFor` for scanline work, so thread
creation and scheduling do not live inside the renderer. The job system is not a
global singleton; applications can size it for a workstation, a server or a
future streaming world.

## Ownership

The scene, asset and job modules do not include Vulkan or SDL. They are linked
into `tenon_engine` (scene and jobs) or `tenon_asset` (glTF) and are covered by
their own CTest targets. Public C handles remain the only ownership surface for
external applications.
