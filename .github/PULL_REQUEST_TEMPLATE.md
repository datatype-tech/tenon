# Pull request

## What this changes

<!-- One paragraph. Say which module, which contract, and which behaviour changes. -->

## Why

<!-- The problem or the gap. Link the issue, ADR, or TODO entry when there is one. -->

## Verification

<!-- Paste the commands you ran and their result. A claim without evidence is a draft. -->

- [ ] `cmake --build build-release --parallel 2`
- [ ] `ctest --test-dir build-release --output-on-failure`
- [ ] `tenon_source_limits` green (every first-party source file ≤ 200 lines)
- [ ] Built and ran the affected sample or test binary
- [ ] Windows cross-compile unaffected, or rebuilt with `tenon package --target windows`

## Checklist

- [ ] The change is one logical block; unrelated edits are in another pull request.
- [ ] New source files are added to `CMakeLists.txt` where needed and covered by a test.
- [ ] C ABI changes include generated Bid bindings and pass signature verification; breaking changes are called out.
- [ ] No SDL, Vulkan, STL or C++ type leaked into a public header.
- [ ] Any claim in `README.md` that something is "implemented" still matches the code.
- [ ] No downloaded dependencies, build output, or AI assistant files are included.
- [ ] I did not add an AI-generated signature or trailer to the commits.

## Notes for review

<!-- Screenshots, benchmarks, trade-offs, or follow-up work. -->
