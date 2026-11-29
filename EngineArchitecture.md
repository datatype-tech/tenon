# Tenon Engine Library

`tenon_engine` is a C ABI library. A C or C++ application includes
[`include/tenon/TenonEngine.h`](include/tenon/TenonEngine.h), links `tenon_engine`, and
drives a window plus a Vulkan clear-frame loop through opaque handles. C++
types, STL containers and exceptions never cross the ABI.

The engine has a dedicated public rendering API and three frame paths:

- a clear-frame renderer that proves the platform/swapchain seams;
- **Tenon Mortis**, the windowed pure ray tracing module, described in
  [MortisArchitecture.md](MortisArchitecture.md);
- an offline API with a CPU PBR path tracer and a headless Vulkan RT backend,
  described in [RenderingArchitecture.md](RenderingArchitecture.md).

Scene-graph, glTF, job-system and frame-arena foundations are described in
[SceneAndAssets.md](SceneAndAssets.md).

Mortis requires a Vulkan device with acceleration structures and ray tracing
pipelines. It has no raster fallback. The clear path remains only as a
debugging surface and is explicitly rejected while Mortis is attached.

## Layers

```text
include/tenon/TenonApi.h     base result/export ABI shared by all modules
include/tenon/TenonEngine.h  engine/window/renderer C ABI; no SDL or Vulkan headers
include/tenon/TenonInput.h   action mapping and raw keyboard/mouse/gamepad C ABI
include/tenon/TenonMortis.h  windowed ray tracing C ABI
render/include/tenon/render/ public render, geometry, camera, image, pipeline and temporal ABI
render/                      Vulkan instance/device/swapchain, CPU PBR tracer, headless Vulkan RT
render/include/tenon/render/ material, light, sky, geometry, camera, image and temporal ABI
mortis/                      Tenon Mortis RT device, scene, pipeline, SBT, target
scene/                       entity/component scene graph and render-instance bridge
asset/                       glTF 2.0 importer (plain values, cgltf isolated)
core/                        engine runtime, job system, frame arena, logging, errors
input/                       action table, keyboard/mouse state, gamepad polling, queries
tests/                       ABI, input, PBR/AOV, scene, glTF, jobs, offline and RT smoke tests
samples/                     C consumers for windowed and headless capture
```

Conceptual dependency direction:

```text
scene  -> (render public ABI) -> render -> (Vulkan, SDL surface helper)
asset  -> (plain glTF values)
core   -> platform -> (SDL3)
core   -> render
input  -> (TenonEvent) + SDL3 gamepad only; no window or Vulkan dependency
```

`platform` does not know Vulkan. `input` consumes the public event values and
does not include window or renderer headers. `render` uses the window's native handle only
through `platform/WindowHost.h`. The current `tenon_engine` target compiles the
layers together and a few legacy registry seams are bidirectional; splitting
them into enforced library boundaries remains follow-up work rather than a
claim already satisfied by CMake.

## File budget

No first-party engine source file may exceed **300 lines**. The rule covers
`include/`, `core/`, `input/`, `platform/`, `render/`, `render/include/`,
`mortis/`, `scene/`, `asset/`, `tests/` and `samples/`.
`tools/CheckSourceLength.py` enforces it and CTest runs it as
`tenon_source_length`.

The legacy `io/tml.cpp` predates the rule and is intentionally outside the
first check; split it when it is next modified. New files must be split by
responsibility, not by arbitrary line breaks.

## Public object model

| Handle | Created by | Released by | Owns |
| --- | --- | --- | --- |
| `TenonEngine` | `tenon_engine_create` | `tenon_engine_destroy` | application config, SDL lifetime, registries |
| `TenonWindow` | `tenon_window_create` | `tenon_window_destroy` | native SDL window |
| `TenonRenderer` | `tenon_renderer_create` | `tenon_renderer_destroy` | Vulkan instance, surface, device, swapchain, frame sync |
| `TenonMortis` | `tenon_mortis_create` | `tenon_mortis_destroy` | shared GPU scene/pipeline for windowed PBR frames; legacy triangle trace remains for the smoke API |
| `TenonRenderOffline` | `tenon_render_offline_create` | `tenon_render_offline_destroy` | headless render session; no engine, SDL, window, surface or swapchain |
| `TenonRenderCamera` | `tenon_render_camera_create` | `tenon_render_camera_destroy` | validated camera state used by offline frames |
| `TenonRenderGeometryLibrary` | `tenon_render_geometry_library_create` | `tenon_render_geometry_library_destroy` | copied meshes, instances and primitive generators |
| `TenonRenderMaterialLibrary` | `tenon_render_material_library_create` | `tenon_render_material_library_destroy` | copied PBR materials |
| `TenonInput` | `tenon_input_create` | `tenon_input_destroy` | action table, raw keyboard/mouse state, first gamepad and rumble |

Rules:

- Initialize the engine before creating a window.
- Destroy renderers before their window; `tenon_engine_shutdown` does this in
  the correct order for the caller.
- Create and destroy `TenonInput` before `tenon_engine_shutdown` when gamepad
  polling is enabled; keyboard-only contexts have no SDL lifetime dependency.
  The full input frame contract is in [InputAndGameplay.md](InputAndGameplay.md).
- All calls must happen on the thread that created the engine.
- Descriptor structures start with `struct_size`; set it to
  `sizeof(TenonEngineDesc)`, `sizeof(TenonWindowDesc)` or
  `sizeof(TenonRendererDesc)`.
- Output structures (`TenonEvent`, `TenonVulkanInfo`, `TenonVulkanHandles`)
  also start with `struct_size` and must be initialized by the caller.
- `tenon_last_error()` returns a thread-local message for the most recent
  failure. It is valid until the next failure on the same thread.

## Error model

Functions return `TenonResult`; constructors return `NULL` and set the last
error. `TENON_SKIP_FRAME` means the window has no drawable area (for example
while minimized); the caller should not call `tenon_renderer_end_frame` in
that iteration.

No exception is intentionally allowed to cross the C boundary. Allocation
sites use `new (std::nothrow)` and the creation paths catch allocation
failures.

## Frame contract

```c
TenonResult r = tenon_renderer_begin_frame(renderer);
if (r == TENON_SKIP_FRAME) {
    continue;
}
if (r != TENON_OK) {
    /* report tenon_last_error() */
    break;
}
/* future: record draw commands here */
if (tenon_renderer_end_frame(renderer) != TENON_OK) {
    /* report tenon_last_error() */
    break;
}
```

`begin_frame` waits for the frame slot, acquires a swapchain image and begins
a render pass with the current clear color. `end_frame` ends the pass, submits
the command buffer and presents. Out-of-date or suboptimal swapchains are
recreated once; a resize is detected from the window's pixel size before
recording.

When `TenonMortis` is attached, this clear path is disabled. Use
`tenon_mortis_render_frame` for the product PBR frame path: it builds the same
`VulkanOfflineScene` and runs the same `VulkanOfflinePipeline` as offline
capture, then tone-maps and presents. `tenon_mortis_trace` remains the legacy
triangle smoke path and is not the product look.

`TenonVulkanInfo` reports the selected device, queue family, swapchain format,
extent and image count. `TenonVulkanHandles` exposes the raw Vulkan handles for
advanced users; the engine still owns them.

## Build

Full dependency build:

```sh
cd tenon
cmake -S . -B build-release -G Ninja -DCMAKE_BUILD_TYPE=Release
cmake --build build-release --parallel 2
ctest --test-dir build-release --output-on-failure
```

The engine library is `build-release/lib/Release/libtenon_engine.so` on Linux
and `tenon_engine.dll` plus an import library on Windows. The C samples are
`build-release/samples/tenon_window_sample` and
`build-release/samples/tenon_mortis_sample`.

`TENON_BUILD_ENGINE` defaults to `TENON_BUILD_DEPENDENCIES`. It requires SDL3,
Vulkan headers and the Vulkan loader; a runtime-only build with dependencies
off is unaffected.

Run the sample on a machine with a display:

```sh
./build-release/samples/tenon_window_sample --frames 3
```

For a headless Linux check, SDL3's `offscreen` driver works with Vulkan:

```sh
SDL_VIDEODRIVER=offscreen ./build-release/samples/tenon_window_sample --frames 3
```

The optional CTest smoke test does the same:

```sh
cmake -S . -B build-release -G Ninja -DCMAKE_BUILD_TYPE=Release \
  -DTENON_ENABLE_WINDOW_TEST=ON
cmake --build build-release --parallel 2
ctest --test-dir build-release -R tenon_window_smoke --output-on-failure
```

Mortis smoke test:

```sh
cmake -S . -B build-release -G Ninja -DCMAKE_BUILD_TYPE=Release \
  -DTENON_ENABLE_MORTIS_TEST=ON
cmake --build build-release --parallel 2
ctest --test-dir build-release -R 'tenon_mortis_smoke|tenon_joinery' \
  --output-on-failure
```

`tenon_mortis_smoke` runs `SDL_VIDEODRIVER=offscreen`, builds BLAS/TLAS,
compiles the three RT shaders, creates the pipeline/SBT and traces one frame.
It skips (return code 77) on devices without RT support.

On a machine with an X server, `DISPLAY=:95 ./build-release/samples/tenon_window_sample --frames 3`
also works.

## Windows notes

The public header uses `__declspec(dllexport/dllimport)` and `SDL_MAIN_HANDLED`
is defined for the library target. Build the SDL3, Vulkan headers and Vulkan
loader dependencies for the target Windows toolchain, then point
`TENON_DEPENDENCY_PREFIX` at that platform's prefix. Linux archives are not
valid Windows inputs.

## Next extension points

- Split `tenon_core`, `tenon_platform`, `tenon_render`, `tenon_scene` and
  `tenon_asset` into linked libraries so dependency direction is enforced.
- Replace the clear pass with an explicit render-graph interface while
  keeping `TenonRenderer` opaque.
- Extend `mortis/JoineryGraph` from a linear dry fit into a scheduled graph;
  keep shoulder/grain checks as the only resource connection.
- Add bindless resources, GPU-driven instance updates and persistent Vulkan
  scene uploads; do not put scene or asset logic inside `render/`.
- Add persistent GPU scene/AS updates and bindless-style material resources
  after the current parity tests remain green; device-resident denoising is
  already on the offline path and still needs a window toggle.
- Add neighbourhood clamping, variance estimation and a vendor reconstruction
  adapter; subpixel jitter and depth-validated history already exist.
