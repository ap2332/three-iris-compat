# ![Three.js Iris Shaderpack Compat Layer](docs/assets/threejs-iris-shaderpack-compat-layer.svg)

[English](README.md) · [繁體中文](README.zh-TW.md) · [简体中文](README.zh-CN.md) · [Español](README.es.md) · [Deutsch](README.de.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Français](README.fr.md) · [Português](README.pt.md) · [Русский](README.ru.md) · [Italiano](README.it.md) · [Nederlands](README.nl.md)

A versão 0.7.0 é uma biblioteca experimental TypeScript para Three.js. Ela executa programas selecionados de pacotes de shaders Iris em um renderizador WebGL 2. Lê arquivos ZIP e converte construções compatíveis de GLSL de desktop para GLSL ES. Conecta os programas à geometria, às texturas e aos dados de câmera da aplicação hospedeira. Não é um renderizador completo do Iris ou do Minecraft.

> Use apenas arquivos ZIP de fontes confiáveis. Um shader pode bloquear o navegador ou a GPU. Os limites de arquivos e o conversor GLSL não constituem uma sandbox.

## Requisitos

- Node.js 24 ou superior para desenvolvimento local. Use Node.js 26 para o scanner ZIP.
- Um navegador com suporte a WebGL 2.
- Three.js r188 como configuração de referência. A dependência peer é three >= 0.180.0.
- Um empacotador TypeScript e uma única instância de Three.js.

## Instalação e verificação

1. Abra um terminal no diretório do repositório.
2. Instale as dependências.

   ```sh
   npm ci
   ```

3. Verifique os tipos TypeScript.

   ```sh
   npx tsc --noEmit
   ```

4. Execute os testes de CPU.

   ```sh
   node --test test.mjs
   ```

## Usar a biblioteca

Use o exemplo a seguir em uma aplicação hospedeira. Forneça um objeto File e o WebGLRenderer, a cena e a câmera existentes. Carregue as texturas antes da primeira renderização. Chame render em cada quadro de animação. Informe o tempo decorrido em segundos e o tempo do mundo em ticks do Minecraft. Chame dispose ao remover o pipeline.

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

## Funções

- Varredura ZIP, opções de shader, perfis, condições de programas e seleção de etapas por mundo.
- Passes selecionados de terreno, entidades, sombras, mãos e água. O suporte depende do pacote de shaders e do tipo de malha.
- Passes selecionados begin, shadowcomp, prepare, deferred, composite e final.
- Múltiplos alvos de renderização (MRT), buffers de histórico selecionados e um pool de alvos.
- Uniforms selecionados, dados de câmera e mundo, texturas PNG e texturas 3D brutas.

## Limitações

- A biblioteca não executa shaders nativos de computação, geometria ou tesselação, SSBOs ou imagens de armazenamento. Não usa WebGPU.
- O conversor não aceita toda a sintaxe GLSL de desktop. A biblioteca não implementa todas as propriedades Iris, recursos Minecraft ou mapas de luz.
- Uma renderização bem-sucedida não confirma a execução de todos os programas. A equivalência visual com Iris não é garantida.

## Inspeção e solução de problemas

Examine arquivos confiáveis com o comando a seguir. Cada linha JSON contém o hash do arquivo e o inventário dos programas. Uma entrada não confirma a compilação. Inspecione pack.skipped, pipeline.stages e pipeline.onPass. Se a compilação falhar, verifique o log de shaders do navegador. Defina o quinto argumento do construtor como true para rejeitar determinados casos incompatíveis antes da alocação.

```sh
node scan.mjs DIRECTORY
```

## Catálogo de pacotes de shaders

O middleware Node opcional oferece suporte a Modrinth e CurseForge para desenvolvimento local. Mantenha CURSEFORGE_API_KEY no servidor. Respeite os termos e as permissões de distribuição dos provedores. Não redistribua os arquivos dos pacotes. Consulte o guia para endpoints e precauções de implantação.

## Guia detalhado

O guia descreve a API, a configuração de terreno e água, o grafo de renderização e as limitações de cada versão.

[GUIDE.md](GUIDE.md) · [0.2.0](GUIDE.md#geometry) · [0.3.0](GUIDE.md#water) · [0.4.0](GUIDE.md#runtime) · [0.5.0](GUIDE.md#graph)

## Licenças

O repositório contém os três textos de licença abaixo. Inclui código gerado por IA. Componentes e pacotes de shaders de terceiros têm licenças próprias. Cumpra seus termos e requisitos de atribuição.

- [0BSD](LICENSE-0bsd.md)
- [CC0 1.0](LICENSE-cc0.md)
- [MIT-0](LICENSE-mit-0.md)
