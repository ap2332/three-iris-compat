# ![Three.js Iris Shaderpack Compat Layer](docs/assets/threejs-iris-shaderpack-compat-layer.svg)

[English](README.md) · [繁體中文](README.zh-TW.md) · [简体中文](README.zh-CN.md) · [Español](README.es.md) · [Deutsch](README.de.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Français](README.fr.md) · [Português](README.pt.md) · [Русский](README.ru.md) · [Italiano](README.it.md) · [Nederlands](README.nl.md)

Version 0.7.0 is an experimental TypeScript library for Three.js. It uses selected programs from Iris shaderpacks in a WebGL 2 renderer. It reads shader ZIP files and converts supported desktop GLSL constructs to GLSL ES. It connects the programs to the geometry, textures, and camera data of the host application. The library is not a complete Iris or Minecraft renderer.

> Use only ZIP files from sources you trust. A shader can stop the browser or GPU from responding. The file limits and GLSL converter do not provide a sandbox.

## Requirements

- Node.js 24 or later for local development. Use Node.js 26 for the ZIP scanner.
- A browser with WebGL 2.
- Three.js r188 for the reference configuration. The peer dependency is three >= 0.180.0.
- A TypeScript bundler and one copy of Three.js.

## Install and check

1. Open a terminal in the repository directory.
2. Install the dependencies.

   ```sh
   npm ci
   ```

3. Check the TypeScript types.

   ```sh
   npx tsc --noEmit
   ```

4. Run the CPU tests.

   ```sh
   node --test test.mjs
   ```

## Use the library

Use the following example in a host application. Supply a File object and an existing WebGLRenderer, scene, and camera. Load the textures before the first render. Call render for each animation frame. Give the elapsed time in seconds and the world time in Minecraft ticks. Call dispose when you remove the pipeline.

```ts
import { ShaderPack, IrisPipeline } from 'three-iris-compat'

const pack = new ShaderPack(new Uint8Array(await file.arrayBuffer()), 'en_US')
const pipeline = new IrisPipeline(renderer, pack, {})
await pipeline.loadNoise()

// Each animation frame:
pipeline.render(scene, camera, seconds, 6000)

// On removal:
// pipeline.dispose()
```

## Functions

- ZIP scan, shader options, profiles, program conditions, and world-specific stage selection.
- Selected terrain, entity, shadow, hand, and water passes. Support depends on the shaderpack and mesh type.
- Selected begin, shadowcomp, prepare, deferred, composite, and final passes.
- Multiple render targets (MRT), selected history buffers, and a render-target pool.
- Selected uniforms, camera and world data, PNG textures, and raw 3D textures.

## Limitations

- The library does not run native compute, geometry, or tessellation shaders, SSBOs, or storage images. It does not use WebGPU.
- The GLSL converter does not support all desktop GLSL syntax. The library does not implement all Iris properties, Minecraft assets, or light maps.
- A successful draw does not show that all programs ran. The library does not guarantee visual equivalence to Iris.

## Inspection and troubleshooting

Scan trusted archives with the command below. Each JSON line gives the archive hash and program inventory. An inventory entry does not confirm compilation. Inspect pack.skipped, pipeline.stages, and pipeline.onPass. Check the browser shader log if compilation fails. Use the fifth constructor argument (true) to reject selected unsupported cases before allocation.

```sh
node scan.mjs DIRECTORY
```

## Shaderpack catalog

The optional Node middleware supports Modrinth and CurseForge. Use it for local development. Keep CURSEFORGE_API_KEY on the server. Follow the provider terms and distribution permissions. Do not redistribute shaderpack archives. See the guide for the endpoints and deployment precautions.

## Detailed guide

The guide gives the API, geometry and water setup, render graph, and version-specific limitations.

[GUIDE.md](GUIDE.md) · [0.2.0](GUIDE.md#geometry) · [0.3.0](GUIDE.md#water) · [0.4.0](GUIDE.md#runtime) · [0.5.0](GUIDE.md#graph)

## Licenses

The repository contains the three license texts below. It includes AI-generated code. Third-party components and shaderpacks have their own licenses. Obey their terms and attribution requirements.

- [0BSD](LICENSE-0bsd.md)
- [CC0 1.0](LICENSE-cc0.md)
- [MIT-0](LICENSE-mit-0.md)
