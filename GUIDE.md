# Three Iris Compat 0.3.0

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

Use `pack.options`, `pack.labels` and `pack.profile(name)` to create controls. Pass validated option strings to the constructor. Render a candidate before you dispose of the active pipeline. Inspect `pack.skipped`. The runtime selects root or world0 deferred, composite and final fragments. It uses a full-screen replacement vertex shader, browser GLSL preprocessing, sequential render targets, selected history buffers, camera state and optional noise. It supports only a subset of desktop GLSL. Literal conversion is heuristic. The input scene uses native Three.js materials. Depth slots share scene depth until the water pass. The optional normal and diffuse light passes approximate colortex1 and 2. They are not Minecraft light maps. No compute, SSBO, complete properties evaluation, WebGPU or visual parity is claimed.

## Local server

Use `catalog()` from `three-iris-compat/catalog` as Node middleware. Do not put the CurseForge API key in the browser. Set `CURSEFORGE_API_KEY` on the server. Use `/api/iris/search?source=modrinth&q=...` and `/api/iris/zip?source=modrinth&id=...`. Use `curseforge` for the other provider. The service checks the provider checksum, CDN host, size and distribution permission. Use the provider page if downloads are restricted. The middleware is for local development. Add authentication, quotas and caching before deployment. Follow the provider terms. Never redistribute pack archives.

## Geometry

Use the fourth constructor argument to select `auto` (default), `geometry` or `post`. Auto selects terrain for a terrain-only pack or when a post stage needs shadowtex0 and a shadow pair exists. Use geometry to request a terrain pair with other post stages. Inspect `pipeline.stages` for the plan; `pack.skipped` lists programs outside the fullscreen scan.

Use opaque static or instanced meshes. Set `mesh.userData.irisStage=false` to keep the native material. Terrain can write multiple outputs. The shadow pair uses a directional light and a 2048² depth map. Set `heldBlockLightValue` in the fifth render argument. Light is a day-dependent approximation unless you supply `lightmap`. A separate hand pass can supply auxiliary outputs for meshes tagged `gbuffers_hand`. The scene has no hands by default. The pass does not merge hand color into the base target. No skinning, full shader attribute conversion or Minecraft lighting parity is implied.

## Water

Tag a static mesh with `mesh.userData.irisStage = "gbuffers_water"`. Auto mode also selects terrain when preprocessing returns multiple terrain outputs. Use `geometry` to request a single-target terrain pair with post passes. If terrain is active and the ZIP contains a water pair, the renderer runs water after deferred and before composite or final. Use `post` to bypass geometry. Use trusted packs only. Preprocessing is synchronous.

Terrain and water can use different logical output lists. The physical count must fit both WebGL draw-buffer and attachment limits. A separate target copies depth and previous colors. Missing outputs start at zero. Inputs use the previous textures, not the active framebuffer. Water writes depthtex0. Depthtex1 and depthtex2 retain opaque depth. The renderer uses standard alpha blending for water, not per-attachment properties. It does not simulate a fluid volume. Mesh normalMap and physical specularIntensityMap supply normals and specular. They are not LabPBR conversions. No separate hand depth, full block IDs, or pack-specific format selection is implemented.
