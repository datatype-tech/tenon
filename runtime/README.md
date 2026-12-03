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

## Exports

`TNSCoreRuntime`, `TDeps`, and `TNSModRuntime` each export `info`, `initialize`,
and `shutdown`. `TRuntime` exports those three plus `tenon_runtime_symbol`.

`initialize` and `shutdown` record lifecycle for that library. They do not
create a world, a scene, or a renderer. The engine and `GameWorld` stay in
`libtenon_engine`.

`tenon_runtime_symbol` returns the address of one symbol exported by the
`TRuntime` module, or `NULL` when `name` is `NULL`, empty, or not exported by
that module. The `void*` holds a function address; copy it into a function
pointer of the matching type. The lookup stays inside `TRuntime` — it does not
search the rest of the process, and it does not start a script VM, a scene, or
a second engine.
