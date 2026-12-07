<p>
<a href="https://tenonengine.com"><img src="https://raw.githubusercontent.com/datatype-tech/tenon/main/artifacts/tenon-mark-light.svg#gh-light-mode-only" alt="Tenon Engine" width="40"></a>
<a href="https://tenonengine.com"><img src="https://raw.githubusercontent.com/datatype-tech/tenon/main/artifacts/tenon-mark-dark.svg#gh-dark-mode-only" alt="Tenon Engine" width="40"></a>
</p>

<div align="center">


# Tenon Engine

**Joinery for real-time worlds.**

The whole game is a tree of entity nodes, spliced together and scripted in TenonScript.
Rendering is Vulkan path tracing, with no raster fallback.

<a href="https://tenonengine.com"><img alt="Website" src="https://img.shields.io/badge/tenonengine.com-live-8a5a3b?style=flat-square&labelColor=17130f"></a>
<img alt="C++17" src="https://img.shields.io/badge/C%2B%2B-17-1c1a18?style=flat-square">
<img alt="Vulkan" src="https://img.shields.io/badge/Vulkan-path%20tracing%20only-b03a2e?style=flat-square">
<img alt="Platforms" src="https://img.shields.io/badge/platforms-Linux%20%C2%B7%20Windows-4a4a4a?style=flat-square">
<img alt="License" src="https://img.shields.io/badge/license-MIT-6b7f52?style=flat-square">
<img alt="Status" src="https://img.shields.io/badge/status-in%20development-c9a227?style=flat-square">

**English** · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Español](README.es.md)

</div>

> **In development · not yet released.** Tenon is being built one joint at a time; the sections below state what is already cut and fitted, and what is still on the bench.

---

## Two parts. No nails.

A tenon is cut to fit its mortise, and the two hold by shape. Tenon builds a game the same way: entity nodes spliced into one tree, each one seated where it belongs.

| | | |
| --- | --- | --- |
| **Entity** | the node | The unit of the tree. Its fields are properties, and a property is not a node. |
| **Graft** | `project.tproj` | Binds an entity as another node's subsidiary. Declared in TML, never in a script. |
| **Attach** | at runtime | Instantiates that subsidiary onto a property, so the instance sits exactly where the field says. |

```tml
project MyGame {
  tree {
    Maps { mount level_01 = levels/level_01.tnm; }
    Scripts { scripts = [scripts/player.tns, scripts/enemy.tns]; }
  }
  embed {
    from scripts/common/health.tns as health;
    onto $enemy_01;
  }
}
```

## One tree. Nothing loose.

The root node is the game itself. Everything else is spliced on. The tree says what exists and how it behaves. Rendering, physics and audio are **backends** — they are not nodes, and they never appear in the tree.

- **One block name.** Every entity has a single block name, unique across the project. Scripts reach it as `$BlockName`, compiled into a `NodePath`: a fixed table slot for AOT, a versioned inline cache for the VM.
- **Logic stays out of the tree.** `.tns` holds game logic and nothing structural. The shape of the game is `project.tproj`; configuration is `project.tconf`.
- **All of it is TML.** One human-readable, hand-editable markup language for project, level, config and language files.

| File | Holds |
| --- | --- |
| `project.tproj` | The tree, and every graft |
| `project.tconf` | Window, level, language, ray-tracing budget |
| `.tnm` | One level per file; the filename and the `level` block name are locked together |
| `*.tml` | Language packs and package indexes |
| `.tns` | TenonScript game logic |

## How a build runs

| | |
| --- | --- |
| **TRuntime** | Runtime entry: `tenon_runtime_initialize` calls the TNSCoreRuntime and TDeps stubs, which only set flags. `tenon_runtime_symbol` returns the address of a function defined in the TRuntime module, or NULL. |
| **TNSCoreRuntime** | Shared library whose initialize and shutdown only set a flag |
| **TNSModRuntime** | Stub shared library, built when `TENON_BUILD_MOD_RUNTIME` is ON (default OFF) |
| **TDeps** | Every third-party static library aggregated into one shared object |

At most four runtime binaries ship. The engine is `libtenon_engine`. The C ABI is the only boundary, and it carries no C++ type, no STL container and no exception.

## What is cut and fitted today

| Area | Status |
| --- | --- |
| **Rendering** | GPU path tracing through `render/` and `mortis/`: metallic-roughness PBR, directional/point/spot lights, angular-radius soft shadows, procedural sky with cloud detail, SSAA, six AOVs, device-side joint-bilateral denoise, one diffuse bounce, one glossy reflection, IOR refraction, subpixel jitter with depth-validated temporal reprojection. Window and offline capture share one shader core and match byte for byte. |
| **Scene** | Entity/component graph with generation-checked handles, hierarchy, glTF 2.0 import, scene-to-renderer bridge. |
| **World model** | `GameWorld`: block-name table, typed attributes, `createStatic` / `spawn` / `destroy` / `setParent`, world versioning. A validated `.tnm` loads into `GameWorld`: nested `entity` blocks become children via `setParent`, `pos` sets local translation, and every other property is an attribute. `embed`, `from`, `onto`, and `mount` are skipped and do not create entities. |
| **Input** | Standalone action mapping: keyboard, mouse, first gamepad, deadzones, edges, rumble — no SDL type above the C ABI. |
| **TML** | Parser, validator and comment-preserving writer. |
| **TenonScript** | Separate repository. This tree has no script compiler and no Cranelift pin. |
| **Not yet** | `project.tproj` → world loading, physics, audio, animation, network, UI, editor, installer. |

25 headless tests cover the ABI, input, CPU and GPU capture, AOVs, denoising, temporal state, scene, glTF, window/offline parity, level load, runtime symbol lookup and the 300-line source budget.

## Rendering

Tenon Mortis is the mortise to the engine's tenon: rays enter the joint, radiance comes back through it. It is pure hardware ray tracing — a device without `VK_KHR_acceleration_structure` and `VK_KHR_ray_tracing_pipeline` is reported as unsupported, never silently downgraded.

- **Geometry** — per-mesh BLAS, per-instance TLAS, runtime GLSL → SPIR-V.
- **Light** — analytic sun with cone-sampled penumbra, point and spot lights, gradient sky with sun disk and cloud detail, one cosine-weighted indirect bounce.
- **Image** — internal/output extent split for 1×/2×/4× SSAA, box resolve, six AOVs, GPU `PBR Neutral` tone mapping straight into the swapchain.
- **Reconstruction** — deterministic subpixel jitter, depth-validated reprojection with an 18% history blend, device-side joint bilateral denoise on offline frames.

The CPU path tracer stays as a deterministic reference backend, not as a look. Photometric atmosphere (Rayleigh/Mie/ozone), volumetric clouds, texture sampling, persistent acceleration structures and vendor upscalers remain planned.

<div align="center">
<img src="https://raw.githubusercontent.com/datatype-tech/tenon/main/artifacts/TenonGallery.png" alt="The gallery, as the GPU path tracer renders it — tenon_sunlit_gallery_sample, 1280×720, 24 spp, 2× SSAA." width="900">
<br>
<sub>The gallery, as the GPU path tracer renders it — tenon_sunlit_gallery_sample, 1280×720, 24 spp, 2× SSAA.</sub>
</div>

## Build

Linux x86_64 is the supported bootstrap platform; Windows builds the runtime ABI and cross-compiles with MinGW-w64.

```sh
git clone https://github.com/datatype-tech/tenon.git && cd tenon

# first time: fetch and build the pinned third-party stack, then configure,
# build and run the whole test suite
python3 tools/setup_dependencies.py --jobs 2

# afterwards
cmake -S . -B build-release -G Ninja -DCMAKE_BUILD_TYPE=Release
cmake --build build-release --parallel 2
ctest --test-dir build-release --output-on-failure

# the gallery, rendered by the GPU path tracer
./build-release/samples/tenon_sunlit_gallery_sample \
  --output artifacts/TenonGallery.png --width 1280 --height 720 --spp 24 --ssaa 2

# the playable gallery: WASD / left stick, mouse / right stick, Shift sprint, R reset
./build-release/samples/tenon_game_sample
```

Requirements: CMake 3.28+, Ninja, GCC/G++, Python 3.12+, plus the system packages below. Every dependency version and SHA-256 is pinned in `tools/dependencies.json`.

<details>
<summary>Ubuntu 24.04 development packages</summary>

```sh
sudo apt update
sudo apt install -y \
  build-essential cmake ninja-build python3 perl curl ca-certificates pkg-config \
  libtext-template-perl libtbb-dev libdbus-1-dev libudev-dev \
  libx11-dev libxext-dev libxcursor-dev libxi-dev libxfixes-dev \
  libxrandr-dev libxss-dev libxtst-dev libxkbcommon-dev \
  libasound2-dev libpulse-dev
```

</details>

A Vulkan driver with ray-tracing support is required to run the samples; `SDL_VIDEODRIVER=offscreen` and a software Vulkan ICD are enough for the tests.

## Documentation

The design writing — the entity tree, the Mortis joinery graph, the rendering contract, the TML grammar — lives on [tenonengine.com](https://tenonengine.com). What ships in this repository is the engine: the public headers are the ABI contract and the samples show the rest. [third_party/README.md](third_party/README.md) lists every dependency, version and build switch, because you need it to build.

## Contributing

Tenon is built in the open. Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request and [SECURITY.md](SECURITY.md) before reporting a vulnerability; participation is covered by the [Code of Conduct](CODE_OF_CONDUCT.md).

This repository ships the **engine only**. TenonScript lives in its own repository, so a pull request that adds a second script runtime, a raster renderer, or a parallel image path is out of scope. CI builds the runtime ABI on Linux, runs the full dependency build and test suite, and cross-compiles the runtime for Windows.

## Held by shape alone

Mortise-and-tenon joinery has carried Chinese timber halls for more than a thousand years — the bracketing of the East Hall at Foguang Temple on Mount Wutai has stood since 857 CE, and the main hall at Nanchan since 782 CE. Tenon borrows the principle, not the ornament: parts that hold because they fit.

## License

Tenon's own code is [MIT](LICENSE). Third-party libraries keep their upstream licenses; every copyright and NOTICE file is preserved and ships with the binaries.

<div align="center">

**[tenonengine.com](https://tenonengine.com)** · **[github.com/datatype-tech/tenon](https://github.com/datatype-tech/tenon)**

<a href="https://dtio.org">
  <img src="https://raw.githubusercontent.com/datatype-tech/tenon/main/artifacts/datatype-logo-light.svg#gh-light-mode-only" alt="datatype" width="44">
  <img src="https://raw.githubusercontent.com/datatype-tech/tenon/main/artifacts/datatype-logo-dark.svg#gh-dark-mode-only" alt="datatype" width="44">
</a>

<sub>Maintained by the <a href="https://dtio.org">datatype-tech</a> team · Still in the workshop.</sub>

</div>
