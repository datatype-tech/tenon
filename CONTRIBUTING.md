# Contributing to Tenon

Start with the [engine overview](README.md) and [developer guide](guides/development.md).
The active engine uses Bid 0.5.0. The [archived C++ engine](https://github.com/datatype-tech/tenon/tree/archive/main-2026-12-26)
has a different ABI, project format and toolchain.

## Make a change

- Keep game logic and engine policies in Bid. Use C or C++ for platform libraries, resource ownership and measured hot paths.
- Change native headers and the corresponding `.bind` specifications together. Run `cmake --build build --target tenon_update_bindings` and commit the generated `.bid` files. Normal builds compare them and check the C signatures.
- Keep each first-party source file within 200 lines. Split by responsibility.
- Test the public behavior, including errors. Report the backend, device and settings used for rendering comparisons. Separate physical GPU results from software Vulkan results. A test skipped with code 77 did not run.
- Keep downloaded libraries, local project caches and build artifacts out of commits. Include the source and license of new dependencies and assets.
- Use the private channel described in [SECURITY.md](SECURITY.md) for security reports.

## Verify

On Ubuntu 24.04 x86-64, install Bid as described in the README, then run the following commands.

```sh
sudo sh tools/install-ubuntu.sh
bid check .
cmake -S . -B build -G Ninja -DCMAKE_BUILD_TYPE=Release
cmake --build build --parallel 2
ctest --test-dir build --output-on-failure --parallel 2
```

Use `-DTENON_VULKAN=OFF` for a CPU build. See [portable builds](guides/portable.md)
for the additional dependencies to build and test Windows, Linux live and web games.
Include the commands you ran and any untested targets in your pull request.
