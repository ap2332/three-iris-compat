# ![Three.js Iris Shaderpack Compat Layer](docs/assets/threejs-iris-shaderpack-compat-layer.svg)

[English](README.md) · [繁體中文](README.zh-TW.md) · [简体中文](README.zh-CN.md) · [Español](README.es.md) · [Deutsch](README.de.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Français](README.fr.md) · [Português](README.pt.md) · [Русский](README.ru.md) · [Italiano](README.it.md) · [Nederlands](README.nl.md)

0.7.0 版是适用于 Three.js 的实验性 TypeScript 库。它可在 WebGL 2 渲染器中运行 Iris 光影包的部分程序，读取光影包 ZIP，并将受支持的桌面 GLSL 语法转换为 GLSL ES。它将这些程序与宿主应用的几何体、纹理及相机数据连接。本库不是完整的 Iris 或 Minecraft 渲染器。

> 仅使用来自可信来源的 ZIP 文件。着色器可能导致浏览器或 GPU 停止响应。文件限制与 GLSL 转换器不构成沙箱。

## 系统要求

- 本地开发使用 Node.js 24 或更高版本。ZIP 扫描工具使用 Node.js 26。
- 支持 WebGL 2 的浏览器。
- 参考配置使用 Three.js r188。对等依赖为 three >= 0.180.0。
- TypeScript 打包工具及单一 Three.js 实例。

## 安装与检查

1. 在仓库目录打开终端。
2. 安装依赖。

   ```sh
   npm ci
   ```

3. 检查 TypeScript 类型。

   ```sh
   npx tsc --noEmit
   ```

4. 运行 CPU 测试。

   ```sh
   node --test test.mjs
   ```

## 使用库

在宿主应用中使用以下示例。提供 File 对象以及现有的 WebGLRenderer、场景和相机。首次渲染前加载纹理。每帧动画调用 render。经过时间以秒为单位，世界时间以 Minecraft 刻为单位。移除管线时调用 dispose。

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

- ZIP 扫描、着色器选项、配置文件、程序条件和按世界选择阶段。
- 部分地形、实体、阴影、手部和水面阶段。支持程度取决于光影包与网格类型。
- 部分 begin、shadowcomp、prepare、deferred、composite 和 final 阶段。
- 多渲染目标（MRT）、部分历史缓冲区和渲染目标资源池。
- 部分 uniform 变量、相机及世界数据、PNG 纹理和原始 3D 纹理。

## 限制

- 本库不运行原生计算、几何或曲面细分着色器、SSBO 或存储图像。不使用 WebGPU。
- GLSL 转换器不支持所有桌面 GLSL 语法。本库未实现全部 Iris 属性、Minecraft 素材或光照贴图。
- 绘制成功不表示所有程序已运行。本库不保证与 Iris 的视觉效果一致。

## 检查与故障排查

使用以下命令扫描可信归档。每行 JSON 提供归档哈希与程序清单。清单不代表编译成功。检查 pack.skipped、pipeline.stages 和 pipeline.onPass。编译失败时查看浏览器着色器日志。构造函数第五个参数设为 true，可在分配资源前拒绝部分不支持的情况。

```sh
node scan.mjs DIRECTORY
```

## 光影包目录

可选的 Node 中间件支持 Modrinth 和 CurseForge，供本地开发使用。CURSEFORGE_API_KEY 必须保留在服务器端。遵守平台条款和分发权限。不要重新分发光影包归档。端点与部署注意事项见指南。

## 详细指南

指南说明 API、地形与水面配置、渲染图和各版本限制。

[GUIDE.md](GUIDE.md) · [0.2.0](GUIDE.md#geometry) · [0.3.0](GUIDE.md#water) · [0.4.0](GUIDE.md#runtime) · [0.5.0](GUIDE.md#graph)

## 许可证

仓库包含以下三份许可证文本。项目包含 AI 生成的代码。第三方组件与光影包适用各自的许可证。请遵守其条款和署名要求。

- [0BSD](LICENSE-0bsd.md)
- [CC0 1.0](LICENSE-cc0.md)
- [MIT-0](LICENSE-mit-0.md)
