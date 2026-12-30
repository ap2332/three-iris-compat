# ![Three.js Iris Shaderpack Compat Layer](docs/assets/threejs-iris-shaderpack-compat-layer.svg)

[English](README.md) · [繁體中文](README.zh-TW.md) · [简体中文](README.zh-CN.md) · [Español](README.es.md) · [Deutsch](README.de.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Français](README.fr.md) · [Português](README.pt.md) · [Русский](README.ru.md) · [Italiano](README.it.md) · [Nederlands](README.nl.md)

La versión 0.7.0 es una biblioteca experimental de TypeScript para Three.js. Ejecuta programas seleccionados de paquetes de shaders de Iris en un renderizador WebGL 2. Lee archivos ZIP y convierte las construcciones compatibles de GLSL de escritorio a GLSL ES. Conecta los programas con la geometría, las texturas y los datos de cámara de la aplicación anfitriona. No es un renderizador completo de Iris ni de Minecraft.

> Utiliza solo archivos ZIP de fuentes de confianza. Un shader puede bloquear el navegador o la GPU. Los límites de archivos y el conversor GLSL no constituyen un entorno aislado.

## Requisitos

- Node.js 24 o posterior para el desarrollo local. Utiliza Node.js 26 para el escáner ZIP.
- Un navegador compatible con WebGL 2.
- Three.js r188 como configuración de referencia. La dependencia entre pares es three >= 0.180.0.
- Un empaquetador de TypeScript y una sola instancia de Three.js.

## Instalación y comprobación

1. Abre un terminal en el directorio del repositorio.
2. Instala las dependencias.

   ```sh
   npm ci
   ```

3. Comprueba los tipos de TypeScript.

   ```sh
   npx tsc --noEmit
   ```

4. Ejecuta las pruebas de CPU.

   ```sh
   node --test test.mjs
   ```

## Utilizar la biblioteca

Utiliza el siguiente ejemplo en una aplicación anfitriona. Proporciona un objeto File y el WebGLRenderer, la escena y la cámara existentes. Carga las texturas antes del primer renderizado. Llama a render en cada fotograma de animación. Indica el tiempo transcurrido en segundos y el tiempo del mundo en ticks de Minecraft. Llama a dispose al eliminar la canalización.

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

## Funciones

- Escaneo ZIP, opciones de shaders, perfiles, condiciones de programas y selección de etapas por mundo.
- Pasadas seleccionadas de terreno, entidades, sombras, manos y agua. La compatibilidad depende del paquete y del tipo de malla.
- Pasadas seleccionadas begin, shadowcomp, prepare, deferred, composite y final.
- Múltiples destinos de renderizado (MRT), búferes de historial seleccionados y un grupo de destinos reutilizables.
- Uniformes seleccionados, datos de cámara y mundo, texturas PNG y texturas 3D sin procesar.

## Limitaciones

- La biblioteca no ejecuta shaders nativos de cómputo, geometría o teselación, SSBO ni imágenes de almacenamiento. No utiliza WebGPU.
- El conversor no admite toda la sintaxis GLSL de escritorio. La biblioteca no implementa todas las propiedades de Iris, recursos de Minecraft ni mapas de luz.
- Un dibujo correcto no confirma que se hayan ejecutado todos los programas. No se garantiza la equivalencia visual con Iris.

## Inspección y solución de problemas

Escanea archivos de confianza con el comando siguiente. Cada línea JSON contiene el hash del archivo y el inventario de programas. Una entrada no confirma la compilación. Inspecciona pack.skipped, pipeline.stages y pipeline.onPass. Si falla la compilación, revisa el registro de shaders del navegador. Establece el quinto argumento del constructor en true para rechazar determinados casos no compatibles antes de asignar recursos.

```sh
node scan.mjs DIRECTORY
```

## Catálogo de paquetes de shaders

El middleware opcional de Node admite Modrinth y CurseForge para el desarrollo local. Conserva CURSEFORGE_API_KEY en el servidor. Respeta las condiciones y permisos de distribución de los proveedores. No redistribuyas archivos de paquetes. Consulta la guía para conocer los endpoints y las precauciones de despliegue.

## Guía detallada

La guía describe la API, la configuración de terreno y agua, el grafo de renderizado y las limitaciones de cada versión.

[GUIDE.md](GUIDE.md) · [0.2.0](GUIDE.md#geometry) · [0.3.0](GUIDE.md#water) · [0.4.0](GUIDE.md#runtime) · [0.5.0](GUIDE.md#graph)

## Licencias

El repositorio contiene los tres textos de licencia que aparecen a continuación. Incluye código generado por IA. Los componentes y paquetes de terceros tienen sus propias licencias. Cumple sus términos y requisitos de atribución.

- [0BSD](LICENSE-0bsd.md)
- [CC0 1.0](LICENSE-cc0.md)
- [MIT-0](LICENSE-mit-0.md)
