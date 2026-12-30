# ![Three.js Iris Shaderpack Compat Layer](docs/assets/threejs-iris-shaderpack-compat-layer.svg)

[English](README.md) · [繁體中文](README.zh-TW.md) · [简体中文](README.zh-CN.md) · [Español](README.es.md) · [Deutsch](README.de.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Français](README.fr.md) · [Português](README.pt.md) · [Русский](README.ru.md) · [Italiano](README.it.md) · [Nederlands](README.nl.md)

La version 0.7.0 est une bibliothèque TypeScript expérimentale pour Three.js. Elle exécute certains programmes de packs de shaders Iris dans un moteur WebGL 2. Elle lit les archives ZIP et convertit les constructions GLSL de bureau prises en charge vers GLSL ES. Elle relie ces programmes à la géométrie, aux textures et aux données de caméra de l’application hôte. Ce n’est pas un moteur de rendu Iris ou Minecraft complet.

> Utilisez uniquement des archives ZIP provenant de sources fiables. Un shader peut bloquer le navigateur ou le GPU. Les limites de fichiers et le convertisseur GLSL ne constituent pas un bac à sable.

## Prérequis

- Node.js 24 ou supérieur pour le développement local. Utilisez Node.js 26 pour l’analyseur ZIP.
- Un navigateur compatible WebGL 2.
- Three.js r188 pour la configuration de référence. La dépendance homologue est three >= 0.180.0.
- Un outil de regroupement TypeScript et une seule instance de Three.js.

## Installation et vérification

1. Ouvrez un terminal dans le répertoire du dépôt.
2. Installez les dépendances.

   ```sh
   npm ci
   ```

3. Vérifiez les types TypeScript.

   ```sh
   npx tsc --noEmit
   ```

4. Exécutez les tests CPU.

   ```sh
   node --test test.mjs
   ```

## Utiliser la bibliothèque

Utilisez l’exemple suivant dans une application hôte. Fournissez un objet File ainsi que le WebGLRenderer, la scène et la caméra existants. Chargez les textures avant le premier rendu. Appelez render à chaque image d’animation. Indiquez le temps écoulé en secondes et le temps du monde en ticks Minecraft. Appelez dispose lors de la suppression du pipeline.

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

## Fonctions

- Analyse ZIP, options de shaders, profils, conditions de programmes et sélection des étapes par monde.
- Certaines passes de terrain, d’entités, d’ombres, de mains et d’eau. La prise en charge dépend du pack et du type de maillage.
- Certaines passes begin, shadowcomp, prepare, deferred, composite et final.
- Cibles de rendu multiples (MRT), certains tampons d’historique et un ensemble de cibles réutilisables.
- Certaines variables uniformes, données de caméra et de monde, textures PNG et textures 3D brutes.

## Limites

- La bibliothèque n’exécute pas les shaders natifs de calcul, de géométrie ou de tessellation, les SSBO ni les images de stockage. Elle n’utilise pas WebGPU.
- Le convertisseur ne prend pas en charge toute la syntaxe GLSL de bureau. La bibliothèque n’implémente pas toutes les propriétés Iris, ressources Minecraft ni cartes d’éclairage.
- Un rendu réussi ne confirme pas l’exécution de tous les programmes. L’équivalence visuelle avec Iris n’est pas garantie.

## Inspection et dépannage

Analysez les archives fiables avec la commande suivante. Chaque ligne JSON contient le hachage de l’archive et l’inventaire des programmes. Une entrée ne confirme pas la compilation. Inspectez pack.skipped, pipeline.stages et pipeline.onPass. En cas d’échec, consultez le journal des shaders du navigateur. Définissez le cinquième argument du constructeur sur true pour rejeter certains cas non pris en charge avant l’allocation des ressources.

```sh
node scan.mjs DIRECTORY
```

## Catalogue de packs

Le middleware Node facultatif prend en charge Modrinth et CurseForge pour le développement local. Conservez CURSEFORGE_API_KEY sur le serveur. Respectez les conditions et droits de distribution des fournisseurs. Ne redistribuez pas les archives de packs. Consultez le guide pour les points d’accès et précautions de déploiement.

## Guide détaillé

Le guide décrit l’API, la configuration du terrain et de l’eau, le graphe de rendu et les limites propres aux versions.

[GUIDE.md](GUIDE.md) · [0.2.0](GUIDE.md#geometry) · [0.3.0](GUIDE.md#water) · [0.4.0](GUIDE.md#runtime) · [0.5.0](GUIDE.md#graph)

## Licences

Le dépôt contient les trois textes de licence ci-dessous. Il comprend du code généré par IA. Les composants et packs tiers ont leurs propres licences. Respectez leurs conditions et exigences d’attribution.

- [0BSD](LICENSE-0bsd.md)
- [CC0 1.0](LICENSE-cc0.md)
- [MIT-0](LICENSE-mit-0.md)
