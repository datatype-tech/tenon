# Tenon Rendering Architecture

The public rendering ABI lives in `render/include/tenon/render/`. The umbrella
header is `<tenon/render/Render.h>` and is also included by `TenonEngine.h` for
C users. No Vulkan, SDL, GLM or C++ type crosses this boundary.

## Design position

Mortis is a pure ray tracing renderer. Visibility, shadows, ambient occlusion
and specular reflections are produced by rays; there is no raster fallback.
Clustered lighting is a light-assignment strategy that feeds the ray tracing
integrator, not a raster shading model. The renderer is feature-oriented:
capability bits are reported only after the implementation exists and is
runtime-tested.

## Backend matrix

| Capability | CPU reference path | Headless Vulkan RT path |
| --- | --- | --- |
| Geometry / BVH | CPU BVH over flattened triangles | BLAS per mesh, TLAS per instance |
| Primary visibility | Ray traced | Ray traced |
| Shadows | Ray traced | Ray traced |
| PBR materials | Metallic-roughness, transmission, IOR | Metallic-roughness GGX, Fresnel, energy-conserving diffuse; one IOR-refracted ray with back-face culling |
| Lights | Directional (soft), point, spot; per-light shadow flags | Directional (soft), point, spot; per-light shadow flags |
| Procedural sky | Gradient + sun disk | Gradient + sun disk with shader-internal cloud detail; constant environment when sky is null |
| Environment / specular | Multi-bounce sky and surface reflectance | Sky ambient, one diffuse GI bounce and one glossy reflection |
| Clustered light lists | Yes, used by direct lighting | Not yet; all lights are evaluated directly |
| AOVs | Depth, motion, normals, albedo, roughness, specular hit distance | Depth, motion, normals, albedo, roughness, specular hit distance |
| Output resolution | Independent internal/output extents | Independent; CPU-side box resolve |
| Supersampling | 1x/2x/4x via internal extent | 1x/2x/4x via internal extent |
| Soft sun shadows | Angular-radius cone sampling | Angular-radius cone sampling, four deterministic rays |
| Denoising | Optional OIDN RT filter | Device-side joint bilateral filter on HDR + depth/normal/albedo |
| Temporal reconstruction | Contract only | Depth-validated reprojection with 18% history blend |
| Tone mapping | ACES, Reinhard, none, PBR Neutral | GPU PBR Neutral; CPU path uses PBR Neutral for readback/export |

The Vulkan path is the product renderer. Offline capture creates a headless
device through `VulkanContext::initializeHeadless`; the windowed path uses the
renderer's device and the same `VulkanOfflineScene`/pipeline/shader. Both fail
explicitly when ray tracing is unavailable. The CPU path is a deterministic
reference/test backend, not the shipped look. The GPU render and its PNG export
are the same HDR frame and are byte-identical when the same frame settings are
used (verified by `tenon_gpu_export_parity`). The windowed
`tenon_mortis_render_frame` path uses the same shader and, at identical
extent/sample/seed settings, matches offline pixels byte-for-byte
(`tenon_mortis_runtime_parity`). Window presentation tone-maps on the GPU and
writes the swapchain directly; host pixels are copied only on request.

## Public contracts

- `RenderTypes.h`: right-handed coordinates, +Y up, scene units, backends,
  image formats, feature flags and struct-size base.
- `RenderGeometry.h`: immutable triangle meshes, instances, visibility masks,
  base color, material index, cube/plane/triangle/sphere/torus primitives.
- `RenderMaterial.h`: metallic-roughness PBR materials with linear base color,
  emissive, metallic, roughness, IOR and transmission.
- `RenderLight.h`: directional, point and spot lights. Directional `intensity`
  is irradiance; point/spot `intensity` is candela. Spot angles are full cone
  angles in degrees. Directional `angular_radius_degrees` softens shadow
  penumbrae; `shadow_flags` bit 0 disables shadow casting for fill lights.
- `RenderSky.h`: gradient sky with zenith/horizon/ground bands and a sun disk.
  Physical scattering mode is reserved and rejected until implemented.
- `RenderCamera.h`: look-at and perspective/orthographic projection state.
- `RenderImage.h`: internal/output extents, samples, format, AOV flags, pixel
  retrieval, AOV views and PNG export.
- `RenderPipeline.h`: offline context, materials, lights, sky, frame index,
  previous camera, jitter, cluster grid, path depth and feature query.
- `RenderTemporal.h`: DLSS-oriented per-frame matrices, jitter, motion-vector
  scale, exposure and reset contract.

All public descriptors carry `struct_size`. Descriptors and arrays are copied
during the API call. Material names are input-only; getters return a null
`debug_name` instead of a borrowed pointer.

## Materials and light transport

Materials use the metallic-roughness workflow. `base_color` is linear
reflectance; `emissive` is linear radiance. The CPU integrator combines cosine
importance-sampled diffuse lobes with GGX/Trowbridge-Reitz specular lobes,
Smith masking, Schlick Fresnel and optional rough dielectric transmission. It
uses next-event estimation with shadow rays and BSDF sampling for indirect
transport, with Russian roulette after the third bounce. Directional lights can
be sampled over a cone so the sun has a soft penumbra. Fill lights can disable
shadow casting to avoid overlapping hard shadows while still contributing
direct illumination. The path depth is caller-controlled and clamped to 64.

The cluster grid is built in view space with configurable X/Y/Z dimensions
(default 16 x 9 x 24). Point and spot lights are culled against cluster
bounds; directional lights are present in every cluster. Primary and secondary
hits use the cluster list when inside the view frustum, and fall back to the
full light list outside it so secondary rays remain correct.

## Sky

Gradient sky evaluates zenith, horizon and ground bands with a configurable
horizon exponent and adds a sun disk. Sky radiance is sampled by BSDF rays and
is not duplicated by next-event estimation. The physical scattering enum is a
reserved extension point and currently returns an explicit unsupported error.

## Images, AOVs and resolution

The image descriptor separates internal render extent from output extent. Both
backends render at the internal extent and resolve to the output extent with a
box filter; an internal extent of 2x or 4x the output is the supported SSAA
path. AOVs are resolved with the same footprint; normals are renormalized after
averaging. AOV channel counts are documented in
`RenderImage.h`: depth 1, motion 2, normals 3, albedo 4, roughness 1 and
specular hit distance 1.

Motion vectors are previous-minus-current pixel displacement and are zero when
no previous camera exists. They use the unjittered pixel center. The GPU path
also keeps one RGBA32F history image (RGB radiance, A primary depth), applies
the caller's subpixel jitter to primary rays, rejects history samples outside
the screen or with a large depth difference, and blends 18% of the reprojected
previous frame. This is basic temporal accumulation, not TSR: there is no
optical flow, neighbourhood clamp or vendor reconstruction.

## Denoising

`TenonRenderOfflineDesc.enable_denoising` selects the denoiser for the chosen
path. The CPU reference runs the OIDN RT filter on the host. The Vulkan path
requests linear depth, normal and albedo AOVs, then runs an edge-aware joint
bilateral compute pass over the HDR target on the device before the readback.
The filter preserves primary depth in the alpha channel for temporal history
and does not change material or camera ownership. It is spatial only; window
denoising and a temporal denoiser remain future work.

## Offline workflow

The offline API is independent of `TenonEngine`, SDL initialization, windows,
surfaces and swapchains. A caller selects CPU or Vulkan explicitly, builds
meshes and instances, sets a camera, then renders into `TenonRenderImage` and
exports a PNG. The Vulkan path is initialized eagerly and fails loudly when a
device lacks the required ray tracing features. GPU rendering happens once per
frame into the image; PNG export and repeated exports reuse that image instead
of tracing again.

PNG export is lossless and exposes compression, overwrite policy, exposure and
tone mapping. Rendering format and export format are separate: HDR linear
radiance remains available as `RGBA32F`; PNG applies the selected tone mapper
and linear-to-sRGB transfer.

## Scale and limits

Scene dimensions, mesh/instance/material capacities, resolution, samples,
cluster dimensions, path depth and worker count are caller-configurable.
Input validation, overflow checks and explicit error returns occur at the ABI
boundary. Remaining scale work is tracked rather than hidden: persistent GPU scene
uploads, bindless resources, GPU-driven instance updates, window denoising,
temporal clamping and DLSS/TSR integration are the next milestones. The GPU material path currently adds direct-light GGX, one diffuse
cosine bounce, one glossy reflection and a sky ambient term; CPU path tracing
remains the multi-bounce reference.
