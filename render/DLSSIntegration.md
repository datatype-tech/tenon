# Temporal Reconstruction Contract

This is an engine-owned contract, not an NVIDIA SDK wrapper. It allows CPU
reference and Vulkan render paths to produce consistent temporal inputs before
an SDK is selected. No DLSS capability is advertised until the native SDK is
integrated, initialized and runtime support is queried.

## Per-frame data

`include/tenon/render/RenderTemporal.h` defines the stable engine-side data:

- Internal and output extents are independent for super resolution.
- Jitter is measured in input-resolution pixels and applied to primary ray
  generation; the unjittered camera matrices remain available for motion
  vectors and reconstruction.
- Motion vectors have an explicit scale to convert to normalized screen space.
- Exposure is linear and accompanied by HDR color.
- Current and previous view/projection matrices are row-major, row-vector.
- `reset_history` invalidates accumulated data after cuts, resolution changes,
  camera discontinuities, scene edits, or exposure discontinuities.
- AOVs are implemented on both backends: depth, motion vectors, normals,
  albedo, roughness and specular hit distance. Ray Reconstruction can require
  more than the minimum Super Resolution inputs.

The offline frame descriptor carries frame index, previous camera, jitter and
history reset. The GPU path applies subpixel jitter to primary rays and uses the
previous camera, depth and a persistent radiance history for a depth-validated
temporal accumulation pass. There is still no optical flow, neighbourhood
clamp or vendor reconstruction. DLSS remains an unimplemented integration
contract and is not advertised.

## Render path decision

Mortis remains pure ray tracing. Clustered light assignment is a compute/scene
organization technique and does not require rasterization. The current CPU
reference path is explicitly a test/reference backend; the Vulkan RT path is
for actual high-end GPU rendering. Forward-raster shading is not introduced as
a fallback.

The renderer architecture is feature-oriented rather than hardcoded to a
single effect: ray-traced visibility/shadows, cluster light lists, bindless
resources, GPU-driven instances, denoising and temporal reconstruction have
separate capability bits. The CPU path reports ray-traced shadows, clustered lighting, CPU denoising,
AOVs and supersampling. The Vulkan path reports ray-traced shadows, AOVs,
host-side OIDN denoising, supersampling and engine-owned temporal
reconstruction. DLSS/TSR bits remain clear until a vendor adapter is integrated
and runtime-tested.

## NVIDIA integration gate

DLSS will be integrated through a dedicated adapter module after checking the
SDK licensing and Vulkan support for the target platforms. The core renderer
will not include NVIDIA headers, link NVIDIA libraries unconditionally, or
advertise fake support. Unsupported devices use engine-owned CPU denoising or
the requested native-resolution output; they do not switch to rasterization.

The DLSS adapter will translate engine resources and per-frame constants into
NVIDIA Streamline/NGX conventions, query feature support, select render/output
resolution, tag resources, set options and evaluate the feature. SDK failure
must return a typed error and retain the non-DLSS ray-traced output path.

## Reference

NVIDIA's [Streamline DLSS programming guide](https://raw.githubusercontent.com/NVIDIA-RTX/Streamline/main/docs/ProgrammingGuideDLSS.md)
describes render-resolution color, output-resolution color, depth, motion
vectors, exposure, jitter, per-frame camera constants, explicit resource tags,
feature support queries and output-size selection. The
[DLSS Ray Reconstruction integration guide](https://media.githubusercontent.com/media/NVIDIA-RTX/Streamline/refs/heads/main/docs/DLSS-RR%20Integration%20Guide.pdf)
documents additional denoising AOVs such as normals, roughness, specular
albedo and specular hit distance.
