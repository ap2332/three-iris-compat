# ![Three.js Iris Shaderpack Compat Layer](docs/assets/threejs-iris-shaderpack-compat-layer.svg)

[English](README.md) · [繁體中文](README.zh-TW.md) · [简体中文](README.zh-CN.md) · [Español](README.es.md) · [Deutsch](README.de.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Français](README.fr.md) · [Português](README.pt.md) · [Русский](README.ru.md) · [Italiano](README.it.md) · [Nederlands](README.nl.md)

バージョン 0.7.0 は Three.js 用の実験的な TypeScript ライブラリです。WebGL 2 レンダラーで Iris シェーダーパックの一部のプログラムを実行します。ZIP を読み込み、対応するデスクトップ GLSL の構文を GLSL ES に変換します。プログラムをホストアプリケーションのジオメトリ、テクスチャ、カメラデータに接続します。完全な Iris または Minecraft レンダラーではありません。

> 信頼できるソースの ZIP ファイルのみ使用してください。シェーダーによってブラウザーや GPU が応答しなくなる場合があります。ファイル制限と GLSL コンバーターはサンドボックスではありません。

## 必要条件

- ローカル開発には Node.js 24 以降。ZIP スキャナーには Node.js 26 を使用してください。
- WebGL 2 対応ブラウザー。
- 参照構成は Three.js r188。ピア依存関係は three >= 0.180.0。
- TypeScript バンドラーと単一の Three.js インスタンス。

## インストールと確認

1. リポジトリのディレクトリでターミナルを開きます。
2. 依存関係をインストールします。

   ```sh
   npm ci
   ```

3. TypeScript の型を確認します。

   ```sh
   npx tsc --noEmit
   ```

4. CPU テストを実行します。

   ```sh
   node --test test.mjs
   ```

## ライブラリの使用

ホストアプリケーションで次の例を使用します。File オブジェクトと既存の WebGLRenderer、シーン、カメラを渡します。初回描画前にテクスチャを読み込みます。アニメーションの各フレームで render を呼び出します。経過時間は秒、ワールド時間は Minecraft の tick 単位です。パイプラインを取り除くときは dispose を呼び出します。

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

## 機能

- ZIP スキャン、シェーダー設定、プロファイル、プログラム条件、ワールド別のステージ選択。
- 地形、エンティティ、影、手、水面の一部のパス。対応状況はシェーダーパックとメッシュの種類によります。
- begin、shadowcomp、prepare、deferred、composite、final の一部のパス。
- 複数のレンダーターゲット（MRT）、一部の履歴バッファ、レンダーターゲットプール。
- 一部の uniform、カメラとワールドデータ、PNG テクスチャ、生の 3D テクスチャ。

## 制限事項

- ネイティブのコンピュート、ジオメトリ、テッセレーションシェーダー、SSBO、ストレージイメージは実行できません。WebGPU は使用しません。
- コンバーターはすべてのデスクトップ GLSL 構文に対応しません。Iris の全プロパティ、Minecraft の素材、ライトマップは実装していません。
- 描画の成功は全プログラムの実行を意味しません。Iris と同じ見た目は保証しません。

## 検査とトラブルシューティング

次のコマンドで信頼できるアーカイブをスキャンします。各 JSON 行にアーカイブのハッシュとプログラム一覧が含まれます。一覧への掲載はコンパイル成功を意味しません。pack.skipped、pipeline.stages、pipeline.onPass を確認します。コンパイル失敗時はブラウザーのシェーダーログを確認します。コンストラクターの第5引数を true にすると、一部の非対応ケースをリソース割り当て前に拒否します。

```sh
node scan.mjs DIRECTORY
```

## シェーダーパックカタログ

任意の Node ミドルウェアはローカル開発用で、Modrinth と CurseForge に対応します。CURSEFORGE_API_KEY はサーバー側に保持します。プロバイダーの利用規約と配布権限を守ってください。パックのアーカイブを再配布しないでください。エンドポイントと公開時の注意事項はガイドを参照してください。

## 詳細ガイド

ガイドでは API、地形と水面の設定、レンダーグラフ、各バージョンの制限を説明します。

[GUIDE.md](GUIDE.md) · [0.2.0](GUIDE.md#geometry) · [0.3.0](GUIDE.md#water) · [0.4.0](GUIDE.md#runtime) · [0.5.0](GUIDE.md#graph)

## ライセンス

リポジトリには以下の3つのライセンス文書があります。AI が生成したコードを含みます。サードパーティーのコンポーネントとシェーダーパックには固有のライセンスがあります。利用条件と帰属表示の要件を守ってください。

- [0BSD](LICENSE-0bsd.md)
- [CC0 1.0](LICENSE-cc0.md)
- [MIT-0](LICENSE-mit-0.md)
