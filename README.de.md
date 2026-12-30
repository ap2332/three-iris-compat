# ![Three.js Iris Shaderpack Compat Layer](docs/assets/threejs-iris-shaderpack-compat-layer.svg)

[English](README.md) · [繁體中文](README.zh-TW.md) · [简体中文](README.zh-CN.md) · [Español](README.es.md) · [Deutsch](README.de.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Français](README.fr.md) · [Português](README.pt.md) · [Русский](README.ru.md) · [Italiano](README.it.md) · [Nederlands](README.nl.md)

Version 0.7.0 ist eine experimentelle TypeScript-Bibliothek für Three.js. Sie führt ausgewählte Programme aus Iris-Shaderpacks in einem WebGL-2-Renderer aus. Sie liest ZIP-Dateien und konvertiert unterstützte Desktop-GLSL-Konstrukte in GLSL ES. Sie verbindet die Programme mit Geometrie, Texturen und Kameradaten der Host-Anwendung. Sie ist kein vollständiger Iris- oder Minecraft-Renderer.

> Verwenden Sie nur ZIP-Dateien aus vertrauenswürdigen Quellen. Ein Shader kann den Browser oder die GPU blockieren. Dateilimits und GLSL-Konverter bilden keine Sandbox.

## Voraussetzungen

- Node.js 24 oder höher für die lokale Entwicklung. Verwenden Sie Node.js 26 für den ZIP-Scanner.
- Ein Browser mit WebGL 2.
- Three.js r188 als Referenzkonfiguration. Die Peer-Abhängigkeit lautet three >= 0.180.0.
- Ein TypeScript-Bundler und eine einzige Three.js-Instanz.

## Installation und Prüfung

1. Öffnen Sie ein Terminal im Repository-Verzeichnis.
2. Installieren Sie die Abhängigkeiten.

   ```sh
   npm ci
   ```

3. Prüfen Sie die TypeScript-Typen.

   ```sh
   npx tsc --noEmit
   ```

4. Führen Sie die CPU-Tests aus.

   ```sh
   node --test test.mjs
   ```

## Bibliothek verwenden

Verwenden Sie das folgende Beispiel in einer Host-Anwendung. Stellen Sie ein File-Objekt sowie den vorhandenen WebGLRenderer, die Szene und die Kamera bereit. Laden Sie die Texturen vor dem ersten Rendern. Rufen Sie render für jedes Animationsbild auf. Geben Sie die verstrichene Zeit in Sekunden und die Weltzeit in Minecraft-Ticks an. Rufen Sie dispose auf, wenn Sie die Pipeline entfernen.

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

## Funktionen

- ZIP-Analyse, Shader-Optionen, Profile, Programmbedingungen und weltspezifische Stufenauswahl.
- Ausgewählte Gelände-, Entitäts-, Schatten-, Hand- und Wasserpässe. Die Unterstützung hängt vom Shaderpack und Mesh-Typ ab.
- Ausgewählte begin-, shadowcomp-, prepare-, deferred-, composite- und final-Pässe.
- Mehrere Renderziele (MRT), ausgewählte Verlaufspuffer und ein Renderziel-Pool.
- Ausgewählte Uniforms, Kamera- und Weltdaten, PNG-Texturen und rohe 3D-Texturen.

## Einschränkungen

- Die Bibliothek führt keine nativen Compute-, Geometrie- oder Tessellation-Shader, SSBOs oder Speicherbilder aus. Sie verwendet kein WebGPU.
- Der GLSL-Konverter unterstützt nicht die gesamte Desktop-GLSL-Syntax. Die Bibliothek implementiert nicht alle Iris-Eigenschaften, Minecraft-Ressourcen oder Lichtkarten.
- Ein erfolgreicher Zeichenvorgang bestätigt nicht, dass alle Programme ausgeführt wurden. Visuelle Gleichheit mit Iris ist nicht garantiert.

## Prüfung und Fehlerbehebung

Analysieren Sie vertrauenswürdige Archive mit dem folgenden Befehl. Jede JSON-Zeile enthält den Archiv-Hash und die Programmliste. Ein Listeneintrag bestätigt keine Kompilierung. Prüfen Sie pack.skipped, pipeline.stages und pipeline.onPass. Prüfen Sie bei Kompilierungsfehlern das Shader-Protokoll des Browsers. Setzen Sie das fünfte Konstruktorargument auf true, um bestimmte nicht unterstützte Fälle vor der Ressourcenvergabe abzulehnen.

```sh
node scan.mjs DIRECTORY
```

## Shaderpack-Katalog

Die optionale Node-Middleware unterstützt Modrinth und CurseForge für die lokale Entwicklung. Bewahren Sie CURSEFORGE_API_KEY auf dem Server auf. Beachten Sie die Bedingungen und Vertriebsrechte der Anbieter. Verteilen Sie keine Shaderpack-Archive weiter. Endpunkte und Hinweise zur Bereitstellung stehen im Leitfaden.

## Ausführlicher Leitfaden

Der Leitfaden beschreibt die API, die Gelände- und Wasserkonfiguration, den Rendergraphen und versionsspezifische Einschränkungen.

[GUIDE.md](GUIDE.md) · [0.2.0](GUIDE.md#geometry) · [0.3.0](GUIDE.md#water) · [0.4.0](GUIDE.md#runtime) · [0.5.0](GUIDE.md#graph)

## Lizenzen

Das Repository enthält die folgenden drei Lizenztexte. Es enthält KI-generierten Code. Komponenten und Shaderpacks von Drittanbietern haben eigene Lizenzen. Beachten Sie deren Bedingungen und Namensnennungspflichten.

- [0BSD](LICENSE-0bsd.md)
- [CC0 1.0](LICENSE-cc0.md)
- [MIT-0](LICENSE-mit-0.md)
