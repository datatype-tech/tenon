# Contributing to Tenon

Tenon is a tree-based 3D engine written in C++17, rendered by Vulkan path tracing
with no raster fallback. This repository is the engine only.

> **Scope.** TenonScript (`.tns`, the Rust compiler and VM) lives in its own
> repository and is not accepted here. Pull requests that add a second script
> runtime, a raster renderer, or a parallel image path will be closed.

Before writing code, read [README.md](README.md), [TODO.md](TODO.md),
[EngineArchitecture.md](EngineArchitecture.md) and, for the renderer,
[MortisArchitecture.md](MortisArchitecture.md) and
[RenderingArchitecture.md](RenderingArchitecture.md). `TODO.md` is the honest
split between what ships and what is still on the bench.

## Ways to contribute

- **Bug reports** — use the issue template and include `vulkaninfo --summary`,
  compiler version and the exact commands you ran.
- **Rendering or ABI fixes** — the highest-value work; they usually have a parity
  test or a golden image that can prove them.
- **Documentation corrections** — if a document claims something the code does
  not do, that is a bug. Fix the claim or the code, not both silently.
- **Dependency or platform work** — new dependencies must make an existing
  path deeper and verifiable. Open an issue first; expect a design discussion.

## Environment

Linux x86_64 is the supported bootstrap platform. Windows builds the runtime
ABI and cross-compiles with MinGW-w64. Requirements and the apt package list
are in [README.md](README.md#build).

```sh
python3 tools/setup_dependencies.py --jobs 2
cmake -S . -B build-release -G Ninja -DCMAKE_BUILD_TYPE=Release
cmake --build build-release --parallel 2
ctest --test-dir build-release --output-on-failure
```

Run the tests before and after your change. A Vulkan device with ray tracing
support is required for the GPU tests; without one they return 77 and are
reported as skipped, which is not a pass.

## Code rules

These are enforced by review and, where possible, by CI.

- **C++17, no compiler extensions.** Third-party code keeps its own upstream
  standard and build options.
- **300 lines per file.** `tools/CheckSourceLength.py` runs as
  `tenon_source_length`; split by responsibility, never by blank lines. `io/tml.cpp`
  is the single legacy exception until it is next modified.
- **Naming.** Files are PascalCase and specific (`MortisShaderBindingTable.cpp`,
  never `util.cpp` or `common.h`). C ABI functions are `tenon_snake_case`, types
  PascalCase, methods camelCase, members camelCase with a trailing underscore,
  constants `k` + PascalCase.
- **Directory ownership.** `platform/` owns the window, `render/` owns Vulkan and
  offline execution, `mortis/` owns the windowed ray-tracing pipeline, `scene/`
  owns the entity graph and the world model, `asset/` owns glTF, `io/` owns TML.
  Do not let one directory reach into another's internals.
- **The C ABI is the boundary.** Public headers carry no SDL, Vulkan, STL or
  C++ type; descriptors start with `struct_size`; constructors return `NULL` and
  set `tenon_last_error()`; no exception crosses the boundary.
- **Comments explain intent, units, ownership and constraints** — not what the
  next line obviously does. No ASCII banner comments.
- **Formatting** follows `.clang-format` (`BasedOnStyle: LLVM`, 4 spaces, 88
  columns). Run `clang-format` on the files you touch.

## Tests

- Unit tests live next to their module; cross-module tests live in `tests/`.
- Every new behaviour needs a test, and every bug fix needs a regression test.
- Tests run without a display: `SDL_VIDEODRIVER=offscreen` plus a software
  Vulkan device is enough. A real GPU is needed only for performance numbers.
- When a test proves a document wrong, update the document in the same pull
  request.

## Commits

- One logical, verifiable block per commit: window/ABI, GPU present, AOV
  and denoising, rendering quality, samples and docs stay apart.
- The message states the motivation, the affected surface and how it was
  verified:

  ```
  render: denoise Vulkan frames on the device

  Offline frames now run a joint bilateral pass over HDR, depth, normals
  and albedo before readback, so a 8 spp capture matches the 24 spp look.

  Verified: ctest 24/24, tenon_gpu_denoise and parity tests green.
  ```

- No AI-generated signatures, no "update files", no empty bodies.
- `git diff --check` before committing; push to a branch, not to `main`.

## Pull requests

1. Fork, branch from `main`, keep the diff focused.
2. Fill in `.github/PULL_REQUEST_TEMPLATE.md`, including the commands you ran.
3. CI must be green: runtime ABI build, full dependency build with tests, and
   the Windows cross-compile.
4. A change that alters a documented contract (C ABI, TML, runtime layout,
   renderer behaviour) needs the document updated in the same pull request.
5. Review is by maintainers. Expect questions about verification, not about
   style preferences.

## Licensing

Tenon's own code is MIT. By contributing you agree that your contribution is
licensed under the same terms. Never paste code from a project whose license
is incompatible with MIT, and never remove an upstream copyright or NOTICE file.
