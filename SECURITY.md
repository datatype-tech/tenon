# Security policy

Tenon is an in-development engine. It parses project files, compiles shaders at
runtime, loads third-party libraries and, in the future, runs user scripts. Treat
project files, mods and shader sources from untrusted sources as executable input.

## Reporting a vulnerability

Please **do not** open a public issue for a security problem.

Use GitHub's private reporting flow: open the repository's **Security** tab and
choose **Report a vulnerability**, which creates a draft advisory visible only to
the maintainers. Include:

- the affected commit or version (`git rev-parse --short HEAD`)
- the platform, driver and build options
- a minimal reproducer (file, sample name or command line)
- the impact you believe it has, and any suggested fix

If the Security tab is unavailable to you, contact a maintainer directly on
GitHub and ask for a private channel.

## What to expect

- Acknowledgement within 7 days.
- An initial assessment and a remediation plan within 30 days for confirmed
  issues; complex renderer or ABI issues may take longer, and we will say so.
- Credit in the advisory once a fix is released, unless you prefer to stay
  anonymous.

## Scope

In scope:

- Memory-safety bugs in the C ABI boundary, TML parser, glTF importer, scene
  graph, input module and shader compiler plumbing.
- Out-of-bounds reads or writes in the Vulkan resource and acceleration-structure
  code that are reachable from a crafted project file or mesh.
- Resource exhaustion that can be triggered remotely or by an untrusted asset
  (unbounded allocation, infinite loop in parsing, stack exhaustion).
- Privilege or sandbox escapes once mod loading and script execution exist.

Out of scope:

- Crashes caused by an unsupported GPU or a driver that lacks the required ray
  tracing extensions; those are reported as unsupported by design.
- Denial of service through intentionally enormous assets in your own project.
- Issues in third-party libraries that have no Tenon-specific trigger; report
  those upstream, but tell us if Tenon's integration makes them exploitable.
- Social engineering and physical access.

## Supported versions

The `main` branch is the only supported line. Pre-release builds carry no
security guarantees; fixes land on `main` and are announced on
[tenonengine.com](https://tenonengine.com).

## Hardening already in place

- Public headers never expose SDL, Vulkan, STL or C++ types.
- Descriptors are validated against `struct_size`, handles are checked against
  generation counters, and array inputs are copied at the ABI boundary.
- The Vulkan ray-tracing entry points are loaded explicitly through
  `vkGetDeviceProcAddr`; a missing entry fails creation instead of leaving a
  null function pointer.
- Source files are capped at 300 lines so review stays tractable.
