# Renderer Vision

This document records the target architecture and uses Unreal Engine 5 as a
reference for the product behavior, not as a claim that every UE5 feature is
already implemented.

## What UE5 gets right

UE5 does not have a separate "pretty offline renderer" and a different
"gameplay renderer". The editor viewport, packaged game and Movie Render Queue
all consume the same scene and renderer stack. Offline capture changes output
resolution, sample counts, accumulators and file format; it does not swap in a
different material/lighting model. Lumen, Nanite and TSR are renderer
subsystems shared by those outputs.

Tenon previously exposed two visual paths and two artifacts: a CPU reference
image and a minimal Vulkan image. That is useful for testing, but it is not the
product behavior. The CPU path must not be presented as the game look.

## Tenon target

```text
scene + materials + lights + sky
              |
        GpuRenderCore
   (RT scene, PBR, shadows, AA, HDR)
              |
      +-------+--------+
      |                |
  runtime            offline capture
  swapchain          HDR image / PNG / EXR
                     (same pixels before encode)
```

Rules:

- The GPU renderer is the authoritative visual path.
- Runtime and capture share scene upload, material evaluation, light selection,
  shadow rays, sky, temporal/AA state and tone mapping.
- Capture is a different output sink and sample budget, not a second renderer.
- Export writes the existing HDR frame; it must not re-shade or use another
  material model.
- The CPU reference remains a deterministic test/reference backend behind an
  explicit path, not a shipped look.
- A feature is advertised only when the GPU core implements it and a test or
  capture verifies it.

## UE5-inspired subsystem targets

- **Scene and geometry**: retained GPU scene, GPU-driven instance data,
  virtualized geometry/LOD, acceleration-structure updates. Current Tenon has
  BLAS/TLAS rebuilt per offline frame; runtime must keep a persistent scene.
- **Lighting**: ray-traced shadows now; clustered direct light lists; Lumen-like
  diffuse/specular GI via ray-traced radiance caches in a later stage.
- **Materials**: metallic-roughness PBR now; layered materials, decals and
  virtual texturing later.
- **AA and reconstruction**: SSAA and stochastic sampling now; a depth-validated
  temporal reprojection pass with subpixel jitter accumulates GPU frames.
  Neighbourhood clamping, optical flow and TSR/DLSS-style reconstruction remain
  later work.
- **Denoising**: OIDN RT on the CPU reference; the Vulkan offline path runs a
  device-resident joint bilateral filter over HDR, depth, normals and albedo.
  The window path presents the raw HDR frame and has no denoise toggle yet.
- **Capture**: same frame, higher spp and accumulation, deterministic seeds,
  optional EXR/AOV output. PNG is only one sink.

## Parity definition

"Runtime and export are the same" means:

1. Both render the same scene with the same renderer core and material model.
2. Both use the same camera, lights, sky, shadow and AA settings for a frame.
3. Export receives the already-rendered HDR buffer; it does not run a second
   shading path.
4. Differences are limited to output sink, sample/accumulation budget and file
   encoding, all explicitly reported.

Bit-exact equality across different sample counts is not meaningful. The
engine should provide a **parity mode** using the same resolution, sample count,
seed and denoiser so two outputs can be compared byte-for-byte.

## Current milestone

- CPU reference: PBR, path tracing, cluster lights, AOV, SSAA, OIDN.
- Vulkan offline: PBR, AOVs, device-side joint bilateral denoising, SSAA.
- Vulkan offline: RT shadows, smooth vertex normals, SSAA, shadow flags, PBR
  materials, gradient sky with procedural cloud detail, point/spot lights, soft
  directional shadows, one diffuse GI bounce, one glossy reflection and AOVs.
  It is the product visual path; CPU remains validation.
- GPU render and PNG export are byte-identical for the same frame; the export
  test hashes both files.
- Windowed PBR frames now use the same `VulkanOfflineScene`/pipeline/shader as
  offline capture through `tenon_mortis_render_frame`; `tenon_mortis_runtime_parity`
  compares window and offline pixels byte-for-byte (currently 0 differences).
- The legacy `tenon_mortis_trace` triangle entry remains only as a smoke test.
- The window path now tone-maps on the GPU in a fullscreen pass and writes the
  swapchain directly. HDR readback occurs only when `tenon_mortis_read_pixels`
  is requested. AOVs, device-side denoising on offline captures, subpixel
  jitter, refraction and depth-validated temporal reprojection are connected;
  window denoising, neighbourhood clamping, optical flow and TSR/DLSS remain
  future work.
- Runtime Mortis still exports the legacy triangle entry as a smoke API. The
  product frame entry is `tenon_mortis_render_frame`, which shares the capture
  scene and shader; the triangle path is not the product renderer.
- A GPU render/export parity test hashes the rendered PNG and the
  `render_to_file` output; they are identical because export consumes the same
  image.

## Non-goals for this stage

- Claiming UE5-level Lumen/Nanite/TSR before the shared GPU core exists.
- Hiding GPU feature gaps behind a CPU fallback.
- Calling a CPU reference image the "runtime look".
- Adding raster fallback to make screenshots match.
