# ![Three.js Iris Shaderpack Compat Layer](docs/assets/threejs-iris-shaderpack-compat-layer.svg)

[English](README.md) · [繁體中文](README.zh-TW.md) · [简体中文](README.zh-CN.md) · [Español](README.es.md) · [Deutsch](README.de.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Français](README.fr.md) · [Português](README.pt.md) · [Русский](README.ru.md) · [Italiano](README.it.md) · [Nederlands](README.nl.md)

Versie 0.7.0 is een experimentele TypeScript-bibliotheek voor Three.js. Ze voert geselecteerde programma’s uit Iris-shaderpacks uit in een WebGL 2-renderer. Ze leest ZIP-bestanden en zet ondersteunde desktop-GLSL-constructies om naar GLSL ES. Ze koppelt de programma’s aan de geometrie, textures en cameragegevens van de hosttoepassing. Het is geen volledige Iris- of Minecraft-renderer.

> Gebruik alleen ZIP-bestanden uit vertrouwde bronnen. Een shader kan de browser of GPU blokkeren. Bestandslimieten en de GLSL-converter vormen geen sandbox.

## Vereisten

- Node.js 24 of hoger voor lokale ontwikkeling. Gebruik Node.js 26 voor de ZIP-scanner.
- Een browser met WebGL 2.
- Three.js r188 als referentieconfiguratie. De peerafhankelijkheid is three >= 0.180.0.
- Een TypeScript-bundler en één instantie van Three.js.

## Installeren en controleren

1. Open een terminal in de repositorymap.
2. Installeer de afhankelijkheden.

   ```sh
   npm ci
   ```

3. Controleer de TypeScript-typen.

   ```sh
   npx tsc --noEmit
   ```

4. Voer de CPU-tests uit.

   ```sh
   node --test test.mjs
   ```

## De bibliotheek gebruiken

Gebruik het volgende voorbeeld in een hosttoepassing. Lever een File-object en de bestaande WebGLRenderer, scène en camera. Laad de textures vóór de eerste render. Roep render aan voor elk animatieframe. Geef de verstreken tijd in seconden en de wereldtijd in Minecraft-ticks op. Roep dispose aan wanneer u de pipeline verwijdert.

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

## Functies

- ZIP-scan, shaderopties, profielen, programmavoorwaarden en fasekeuze per wereld.
- Geselecteerde passes voor terrein, entiteiten, schaduwen, handen en water. De ondersteuning hangt af van het shaderpack en het meshtype.
- Geselecteerde begin-, shadowcomp-, prepare-, deferred-, composite- en final-passes.
- Meerdere renderdoelen (MRT), geselecteerde geschiedenisbuffers en een pool van renderdoelen.
- Geselecteerde uniforms, camera- en wereldgegevens, PNG-textures en ruwe 3D-textures.

## Beperkingen

- De bibliotheek voert geen native compute-, geometrie- of tessellation-shaders, SSBO’s of storage images uit. Ze gebruikt geen WebGPU.
- De GLSL-converter ondersteunt niet alle desktop-GLSL-syntaxis. De bibliotheek implementeert niet alle Iris-eigenschappen, Minecraft-assets of lichtkaarten.
- Een geslaagde render bewijst niet dat alle programma’s zijn uitgevoerd. Visuele gelijkwaardigheid met Iris is niet gegarandeerd.

## Inspectie en probleemoplossing

Scan vertrouwde archieven met de volgende opdracht. Elke JSON-regel bevat de archiefhash en de programma-inventaris. Een vermelding bevestigt geen compilatie. Inspecteer pack.skipped, pipeline.stages en pipeline.onPass. Controleer bij compilatiefouten het shaderlogboek van de browser. Stel het vijfde constructorargument in op true om bepaalde niet-ondersteunde gevallen vóór resourcetoewijzing te weigeren.

```sh
node scan.mjs DIRECTORY
```

## Shaderpackcatalogus

De optionele Node-middleware ondersteunt Modrinth en CurseForge voor lokale ontwikkeling. Bewaar CURSEFORGE_API_KEY op de server. Volg de voorwaarden en distributierechten van aanbieders. Verspreid geen shaderpackarchieven opnieuw. Raadpleeg de handleiding voor endpoints en voorzorgsmaatregelen bij implementatie.

## Uitgebreide handleiding

De handleiding beschrijft de API, terrein- en waterconfiguratie, de rendergraph en versiespecifieke beperkingen.

[GUIDE.md](GUIDE.md) · [0.2.0](GUIDE.md#geometry) · [0.3.0](GUIDE.md#water) · [0.4.0](GUIDE.md#runtime) · [0.5.0](GUIDE.md#graph)

## Licenties

De repository bevat de drie licentieteksten hieronder. Ze bevat door AI gegenereerde code. Componenten en shaderpacks van derden hebben eigen licenties. Volg hun voorwaarden en naamsvermeldingsvereisten.

- [0BSD](LICENSE-0bsd.md)
- [CC0 1.0](LICENSE-cc0.md)
- [MIT-0](LICENSE-mit-0.md)
