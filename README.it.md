# ![Three.js Iris Shaderpack Compat Layer](docs/assets/threejs-iris-shaderpack-compat-layer.svg)

[English](README.md) · [繁體中文](README.zh-TW.md) · [简体中文](README.zh-CN.md) · [Español](README.es.md) · [Deutsch](README.de.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Français](README.fr.md) · [Português](README.pt.md) · [Русский](README.ru.md) · [Italiano](README.it.md) · [Nederlands](README.nl.md)

La versione 0.7.0 è una libreria TypeScript sperimentale per Three.js. Esegue alcuni programmi dei pacchetti shader di Iris in un renderer WebGL 2. Legge gli archivi ZIP e converte i costrutti GLSL desktop supportati in GLSL ES. Collega i programmi alla geometria, alle texture e ai dati della telecamera dell’applicazione host. Non è un renderer completo di Iris o Minecraft.

> Usare solo file ZIP da fonti attendibili. Uno shader può bloccare il browser o la GPU. I limiti dei file e il convertitore GLSL non costituiscono una sandbox.

## Requisiti

- Node.js 24 o successivo per lo sviluppo locale. Usare Node.js 26 per lo scanner ZIP.
- Un browser con WebGL 2.
- Three.js r188 come configurazione di riferimento. La dipendenza peer è three >= 0.180.0.
- Un bundler TypeScript e una sola istanza di Three.js.

## Installazione e verifica

1. Aprire un terminale nella directory del repository.
2. Installare le dipendenze.

   ```sh
   npm ci
   ```

3. Verificare i tipi TypeScript.

   ```sh
   npx tsc --noEmit
   ```

4. Eseguire i test CPU.

   ```sh
   node --test test.mjs
   ```

## Utilizzo della libreria

Usare il seguente esempio in un’applicazione host. Fornire un oggetto File e il WebGLRenderer, la scena e la telecamera esistenti. Caricare le texture prima del primo rendering. Chiamare render per ogni fotogramma. Indicare il tempo trascorso in secondi e il tempo del mondo in tick di Minecraft. Chiamare dispose quando si rimuove la pipeline.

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

## Funzioni

- Scansione ZIP, opzioni shader, profili, condizioni dei programmi e selezione delle fasi per mondo.
- Pass selezionati per terreno, entità, ombre, mani e acqua. Il supporto dipende dal pacchetto e dal tipo di mesh.
- Pass selezionati begin, shadowcomp, prepare, deferred, composite e final.
- Destinazioni di rendering multiple (MRT), buffer storici selezionati e un pool di destinazioni.
- Uniform selezionati, dati di telecamera e mondo, texture PNG e texture 3D grezze.

## Limitazioni

- La libreria non esegue shader nativi di calcolo, geometria o tassellazione, SSBO o immagini di storage. Non usa WebGPU.
- Il convertitore non supporta tutta la sintassi GLSL desktop. La libreria non implementa tutte le proprietà Iris, le risorse Minecraft o le mappe di illuminazione.
- Un rendering riuscito non conferma l’esecuzione di tutti i programmi. Non garantisce l’equivalenza visiva con Iris.

## Ispezione e risoluzione dei problemi

Analizzare gli archivi attendibili con il comando seguente. Ogni riga JSON contiene l’hash dell’archivio e l’inventario dei programmi. Una voce non conferma la compilazione. Controllare pack.skipped, pipeline.stages e pipeline.onPass. Se la compilazione non riesce, controllare il registro shader del browser. Impostare il quinto argomento del costruttore su true per rifiutare alcuni casi non supportati prima dell’allocazione.

```sh
node scan.mjs DIRECTORY
```

## Catalogo dei pacchetti shader

Il middleware Node opzionale supporta Modrinth e CurseForge per lo sviluppo locale. Conservare CURSEFORGE_API_KEY sul server. Rispettare i termini e i permessi di distribuzione dei fornitori. Non ridistribuire gli archivi dei pacchetti. Consultare la guida per endpoint e precauzioni di distribuzione.

## Guida dettagliata

La guida descrive l’API, la configurazione di terreno e acqua, il grafo di rendering e i limiti di ogni versione.

[GUIDE.md](GUIDE.md) · [0.2.0](GUIDE.md#geometry) · [0.3.0](GUIDE.md#water) · [0.4.0](GUIDE.md#runtime) · [0.5.0](GUIDE.md#graph)

## Licenze

Il repository contiene i tre testi di licenza riportati sotto. Include codice generato da IA. I componenti e i pacchetti di terze parti hanno licenze proprie. Rispettarne i termini e i requisiti di attribuzione.

- [0BSD](LICENSE-0bsd.md)
- [CC0 1.0](LICENSE-cc0.md)
- [MIT-0](LICENSE-mit-0.md)
