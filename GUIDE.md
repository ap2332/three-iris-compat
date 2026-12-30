# Three Iris Compat 0.4.0

Use a TypeScript bundler and one copy of Three.js. Use WebGL 2. The input must be a trusted Iris shader ZIP. A shader can stall the browser or GPU. File limits are not a sandbox.

```ts
import { ShaderPack, IrisPipeline } from 'three-iris-compat'
const pack = new ShaderPack(new Uint8Array(await file.arrayBuffer()), 'en_US')
const pipeline = new IrisPipeline(renderer, pack, {})
await pipeline.loadNoise()
// Call this function for each frame. Use seconds and Minecraft ticks.
pipeline.render(scene, camera, seconds, 6000)
// Call pipeline.dispose() when you remove the pipeline.
```

Use `pack.options`, `pack.labels` and `pack.profile(name)` to create controls. Pass validated option strings to the constructor. Render a candidate before you dispose of the active pipeline. Inspect `pack.skipped`. The runtime selects root or world0 deferred, composite and final fragments. It normally uses a replacement vertex shader, browser GLSL preprocessing, sequential render targets, selected history buffers, camera state and optional noise. It supports only a subset of desktop GLSL. Literal conversion is heuristic. The input scene uses native Three.js materials. Depth slots share scene depth until the water pass. The optional normal and diffuse light passes approximate colortex1 and 2. They are not Minecraft light maps. No compute, SSBO, complete properties evaluation, WebGPU or visual parity is claimed.

## Local server

Use `catalog()` from `three-iris-compat/catalog` as Node middleware. Do not put the CurseForge API key in the browser. Set `CURSEFORGE_API_KEY` on the server. Use `/api/iris/search?source=modrinth&q=...` and `/api/iris/zip?source=modrinth&id=...`. Use `curseforge` for the other provider. The service checks the provider checksum, CDN host, size and distribution permission. Use the provider page if downloads are restricted. The middleware is for local development. Add authentication, quotas and caching before deployment. Follow the provider terms. Never redistribute pack archives.

## Geometry

Use the fourth constructor argument to select `auto` (default), `geometry` or `post`. Auto selects terrain for a terrain-only pack or when a post stage needs shadowtex0 and a shadow pair exists. Use geometry to request a terrain pair with other post stages. Inspect `pipeline.stages` for the plan; `pack.skipped` lists programs outside the fullscreen scan.

Use opaque static or instanced meshes. Set `mesh.userData.irisStage=false` to keep the native material. Terrain can write multiple outputs. The shadow pair uses a directional light and a 2048² depth map. Set `heldBlockLightValue` in the fifth render argument. Light is a day-dependent approximation unless you supply `lightmap`. A separate hand pass can supply auxiliary outputs for meshes tagged `gbuffers_hand`. The scene has no hands by default. The pass does not merge hand color into the base target. No skinning, full shader attribute conversion or Minecraft lighting parity is implied.

## Water

Tag a static mesh with `mesh.userData.irisStage = "gbuffers_water"`. Auto mode also selects terrain when preprocessing returns multiple terrain outputs. Use `geometry` to request a single-target terrain pair with post passes. If terrain is active and the ZIP contains a water pair, the renderer runs water after deferred and before composite or final. Use `post` to bypass geometry. Use trusted packs only. The library API is synchronous. Use a worker for ZIP preparation.

Terrain and water can use different logical output lists. The physical count must fit both WebGL draw-buffer and attachment limits. A separate target copies depth and previous colors. Missing outputs start at zero. Inputs use the previous textures, not the active framebuffer. Water writes depthtex0. Depthtex1 and depthtex2 retain opaque depth. The renderer uses standard alpha blending for water, not per-attachment properties. It does not simulate a fluid volume. Mesh normalMap and physical specularIntensityMap supply normals and specular. They are not LabPBR conversions. No separate hand depth, full block IDs, or pack-specific format selection is implemented.

## Runtime

Version 0.4.0 adds a bounded macro scanner. It handles nested `#if`, `#elif`, `#ifdef`, `#ifndef`, `defined`, line joins, and many function macros. It does not implement the full C preprocessor. Use `pack.enabled(stage, settings)` to check a program condition. Unknown option names keep the program in the plan. The ZIP scan still lists inactive files. The source cache uses the stage, extension, and selected settings. Treat the file map and cached results as read-only.

Geometry mode resolves a subset of `variable.*` and `uniform.*` arithmetic, vectors, matrix elements, conditional values and time smoothing. Unsupported functions and cycles leave values unbound. Smoothing is approximate. The runtime uses a directional light and one opaque shadow map for both shadow samplers. It can read a simple water ID from `block.properties`. Set `mesh.userData.irisBlockId` to override the ID. It does not evaluate all block conditions.

A fragment with flat inputs can use its ZIP vertex pair. The runtime converts some scalar literals, vector operations and global initializers for GLSL ES. This is not a type checker. For `centerDepthSmooth`, the GPU filters the center depth into two alternating 1×1 float targets. This requires `EXT_color_buffer_float`. It uses a one-second half-life. The main thread still creates and links WebGL programs. Limit loaded shaders to trusted sources.

## Graph

Version 0.5.0 adds a WebGL 2 attachment pool. The planner tracks each write to a color plane. It keeps an MRT group until the last reader finishes. It retains deferred inputs for water. It reserves two targets for passes that supply data to the next frame. Read `pipeline.attachmentStats` to compare logical post-process outputs with physical color textures. This count excludes geometry, depth, mip levels and auxiliary textures. It is not a VRAM measurement.

Set `mesh.userData.irisStage = "gbuffers_hand"` to draw a solid hand if the pack has a matching program. The terrain depth goes to `depthtex2`. The hand pass updates `depthtex1`. Water updates `depthtex0`. Without these passes, some depth inputs share a texture. The host supplies the mesh. The runtime does not generate a hand.

Call `await pipeline.loadNoise()` before the first draw to load supported pack PNG files. The loader accepts selected stage bindings. It cannot supply missing game assets. Literal scalar uniform defaults apply when no host value is available. Conflicting defaults cause an error. The world clock uses 24000 ticks per day. Biome IDs and render stages are bridge values, not a complete Minecraft registry.

The GLSL ES conversion uses syntax patterns, not full scope or type analysis. Overloads, images, mixed shadow comparison modes and custom buffer formats remain limitations. Run `node --test test.mjs` and `npx tsc --noEmit` to check the CPU tests and types. The preview does not implement all Iris programs.

## Early passes and inspection (0.6.0)

Run `node scan.mjs DIRECTORY` with Node 26 on trusted packs. Each JSON line contains the archive hash, dimension, settings and program files. `discovered` does not imply compilation. The optional fifth `IrisPipeline` argument rejects unknown conditions and unavailable shader types before allocation. It does not check every resource feature. Render a candidate before replacing a live pipeline.

`begin`, `shadowcomp` and `prepare` use separate full-screen targets. Shadow color uses the shadow resolution. Set `pipeline.onPass` to trace submitted groups. A frame and sequence identify each write. Numeric texture IDs identify storage, not content. Geometry groups report selected outputs, not individual draw calls. No readback is implied.

For an opaque non-skinned mesh set `mesh.userData.iris = {category: "entity", entityId: 42}`. If no entity pair is active, the renderer tries textured_lit, textured and basic in order. Only color 0 or a matching terrain layout is supported. The WebGL backend does not run native compute, geometry or tessellation shaders.

## Stage selection (0.6.1)

The pack reader checks the selected world directory before the base directory.
It also tracks Boolean switches used only by program conditions. Use `onPass`
to check actual submissions. An inventory entry is not a submission.
WebGL 2 does not execute native compute programs.

## GLSL and volume textures (0.7.0)

The converter now tracks local scopes, function signatures, numeric types and
some struct fields. It moves supported global initializers into `main` if they
use uniforms. This is not a complete GLSL parser. Check the driver log for
unsupported expressions. Do not use the converter as a sandbox.

Call `await pipeline.loadNoise()` before the first render. It loads PNGs and
raw 3D textures from the pack. Use R8 with RED UNSIGNED_BYTE, RGB8 with RGB
UNSIGNED_BYTE, or RGB16F with RGB HALF_FLOAT. Data must be tightly packed.
The loader checks the byte count. RGB volumes get an opaque alpha channel.
Numbered keys can bind one volume per stage group and sampler. They do not
select different volumes for each numbered pass.

The shadow pass can write shadowcolor0 and shadowcolor1. A single raw depth
texture supplies both depth names. The comparison helper does not implement
hardware PCF. The 2D gather helper uses mip level 0 and clamps at the edges.
Clouds use a generated mask. The DH projection aliases use the scene camera,
not a separate distant terrain renderer. Override the player and weather
values in the fifth argument of `render`. Use the actual scene state.

A successful draw does not confirm that every program ran. Compare `onPass`
with the inventory. WebGL 2 still cannot run native compute or storage images.
