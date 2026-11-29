# Tenon Runtime ABI

This directory carries only the runtime shared-library ABI skeleton that a release
package needs. No game assets, no script sources.

| Target | Role | Default |
| --- | --- | --- |
| `TRuntime` | Public engine runtime entry | always built |
| `TNSCoreRuntime` | Script core runtime ABI | always built |
| `TNSModRuntime` | Mod loading runtime ABI | `TENON_BUILD_MOD_RUNTIME=OFF`; set `ON` with mods |
| `TDeps` | Aggregated third-party static libraries | always built |

Exported functions use the C ABI and are declared under `include/`. Windows uses
`__declspec(dllexport/dllimport)`, Linux uses default visibility. A C++ consumer
example sits in `sample/consumer.cpp`. Linux produces a `.so` without the `lib`
prefix; Windows produces `.dll` plus its import library.
