# Three Iris Compat 0.2.0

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

Use `pack.options`, `pack.labels` and `pack.profile(name)` to create controls. Pass validated option strings to the constructor. Render a candidate before you dispose of the active pipeline. Inspect `pack.skipped`. The runtime selects root or world0 deferred, composite and final fragments. It uses a full-screen replacement vertex shader, browser GLSL preprocessing, sequential render targets, selected history buffers, camera state and optional noise. It supports only a subset of desktop GLSL. Literal conversion is heuristic. The input scene uses native Three.js materials. All three depth slots use the same scene depth. The optional normal and diffuse light passes approximate colortex1 and 2. They are not Minecraft light maps. No compute, SSBO, complete properties evaluation, WebGPU or visual parity is claimed.

## Local server

Use `catalog()` from `three-iris-compat/catalog` as Node middleware. Do not put the CurseForge API key in the browser. Set `CURSEFORGE_API_KEY` on the server. Use `/api/iris/search?source=modrinth&q=...` and `/api/iris/zip?source=modrinth&id=...`. Use `curseforge` for the other provider. The service checks the provider checksum, CDN host, size and distribution permission. Use the provider page if downloads are restricted. The middleware is for local development. Add authentication, quotas and caching before deployment. Follow the provider terms. Never redistribute pack archives.

## Geometry

Use the fourth constructor argument to select `auto` (default), `geometry` or `post`. Auto selects terrain for a terrain-only pack or when a post stage needs shadowtex0 and a shadow pair exists. Use geometry to request a terrain pair with other post stages. Inspect `pipeline.stages` for the plan; `pack.skipped` lists programs outside the fullscreen scan.

Use opaque static or instanced meshes. Set `mesh.userData.irisStage=false` to keep the native material. The terrain pair writes colortex0. The shadow pair uses a directional light and a 2048² depth map. Set `heldBlockLightValue` in the fifth render argument. Light is a day-dependent approximation unless you supply `lightmap`. A separate hand pass can supply auxiliary outputs for meshes tagged `gbuffers_hand`. The scene has no hands by default. The pass does not merge hand color into the base target. No terrain MRT, skinning, pack water, full shader attribute conversion or Minecraft lighting parity is implied.
