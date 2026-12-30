# ![Three.js Iris Shaderpack Compat Layer](docs/assets/threejs-iris-shaderpack-compat-layer.svg)

[English](README.md) · [繁體中文](README.zh-TW.md) · [简体中文](README.zh-CN.md) · [Español](README.es.md) · [Deutsch](README.de.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Français](README.fr.md) · [Português](README.pt.md) · [Русский](README.ru.md) · [Italiano](README.it.md) · [Nederlands](README.nl.md)

0.7.0 版是適用於 Three.js 的實驗性 TypeScript 函式庫。它可在 WebGL 2 渲染器中執行 Iris 光影包的部分程式，讀取光影包 ZIP，並將支援的桌面 GLSL 語法轉換為 GLSL ES。它會將這些程式與主應用程式的幾何、紋理及相機資料連接。本函式庫不是完整的 Iris 或 Minecraft 渲染器。

> 僅使用來自可信任來源的 ZIP 檔案。著色器可能導致瀏覽器或 GPU 停止回應。檔案限制與 GLSL 轉換器不構成沙盒。

## 系統需求

- 本機開發需使用 Node.js 24 以上版本。ZIP 掃描工具請使用 Node.js 26。
- 支援 WebGL 2 的瀏覽器。
- 參考設定使用 Three.js r188。對等相依套件為 three >= 0.180.0。
- TypeScript 打包工具，以及單一 Three.js 執行個體。

## 安裝與檢查

1. 在儲存庫目錄開啟終端機。
2. 安裝相依套件。

   ```sh
   npm ci
   ```

3. 檢查 TypeScript 型別。

   ```sh
   npx tsc --noEmit
   ```

4. 執行 CPU 測試。

   ```sh
   node --test test.mjs
   ```

## 使用函式庫

在主應用程式中使用下列範例。提供 File 物件，以及既有的 WebGLRenderer、場景與相機。首次渲染前先載入紋理。每個動畫影格呼叫 render。經過時間以秒為單位，世界時間以 Minecraft 刻為單位。移除管線時呼叫 dispose。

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

## 功能

- ZIP 掃描、著色器選項、設定檔、程式條件及依世界選擇階段。
- 部分地形、實體、陰影、手部及水面渲染階段。支援程度取決於光影包與網格類型。
- 部分 begin、shadowcomp、prepare、deferred、composite 及 final 渲染階段。
- 多重渲染目標（MRT）、部分歷史緩衝區與渲染目標資源池。
- 部分 uniform 變數、相機與世界資料、PNG 紋理及原始 3D 紋理。

## 限制

- 函式庫無法執行原生計算、幾何或曲面細分著色器、SSBO 或儲存影像。不使用 WebGPU。
- GLSL 轉換器不支援所有桌面 GLSL 語法。函式庫未實作完整的 Iris 屬性、Minecraft 素材或光照貼圖。
- 成功繪製不表示所有程式均已執行。不保證與 Iris 的視覺效果一致。

## 檢查與疑難排解

使用下列命令掃描可信任的封存檔。每一行 JSON 提供封存檔雜湊與程式清單。清單項目不代表編譯成功。檢查 pack.skipped、pipeline.stages 與 pipeline.onPass。編譯失敗時請查看瀏覽器著色器記錄。建構函式的第五個引數設為 true，可在配置資源前拒絕部分不支援的情況。

```sh
node scan.mjs DIRECTORY
```

## 光影包目錄

選用的 Node 中介軟體支援 Modrinth 與 CurseForge，供本機開發使用。CURSEFORGE_API_KEY 必須保留在伺服器端。遵守來源平台條款及散布權限。請勿重新散布光影包封存檔。端點與部署注意事項請參考指南。

## 詳細指南

指南說明 API、地形與水面設定、渲染圖及各版本限制。

[GUIDE.md](GUIDE.md) · [0.2.0](GUIDE.md#geometry) · [0.3.0](GUIDE.md#water) · [0.4.0](GUIDE.md#runtime) · [0.5.0](GUIDE.md#graph)

## 授權

儲存庫包含下列三份授權條款文本。專案包含 AI 生成的程式碼。第三方元件與光影包適用各自的授權。請遵守其條款與署名要求。

- [0BSD](LICENSE-0bsd.md)
- [CC0 1.0](LICENSE-cc0.md)
- [MIT-0](LICENSE-mit-0.md)
