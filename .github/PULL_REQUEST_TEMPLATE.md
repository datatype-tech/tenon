# Pull request

## What this changes

<!-- One paragraph. Say which module, which contract, and which behaviour changes. -->

## Why

<!-- The problem or the gap. Link the issue, ADR, or TODO entry when there is one. -->

## Verification

<!-- Paste the commands you ran and their result. A claim without evidence is a draft. -->

- [ ] `cmake --build build-release --parallel 2`
- [ ] `ctest --test-dir build-release --output-on-failure`
- [ ] `tenon_source_length` green (every first-party source file ≤ 300 lines)
- [ ] Built and ran the affected sample or test binary
- [ ] Windows cross-compile unaffected, or rebuilt with `cmake/mingw-w64-x86_64.cmake`

## Checklist

- [ ] The change is one logical block; unrelated edits are in another pull request.
- [ ] New source files are added to `CMakeLists.txt` / `cmake/EngineTargets.cmake` and covered by a test.
- [ ] C ABI changes keep `struct_size`, `TENON_API_VERSION`, and the no-C++-types boundary; breaking changes are called out.
- [ ] No SDL, Vulkan, STL or C++ type leaked into a public header.
- [ ] Documentation that states "implemented" still matches the code (`README.md`, `TODO.md`, architecture docs).
- [ ] No downloaded dependencies, build output, or AI assistant files are included.
- [ ] I did not add an AI-generated signature or trailer to the commits.

## Notes for review

<!-- Screenshots, benchmarks, trade-offs, or follow-up work. -->
