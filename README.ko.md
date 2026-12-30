# ![Three.js Iris Shaderpack Compat Layer](docs/assets/threejs-iris-shaderpack-compat-layer.svg)

[English](README.md) · [繁體中文](README.zh-TW.md) · [简体中文](README.zh-CN.md) · [Español](README.es.md) · [Deutsch](README.de.md) · [日本語](README.ja.md) · [한국어](README.ko.md) · [Français](README.fr.md) · [Português](README.pt.md) · [Русский](README.ru.md) · [Italiano](README.it.md) · [Nederlands](README.nl.md)

버전 0.7.0은 Three.js용 실험적인 TypeScript 라이브러리입니다. WebGL 2 렌더러에서 Iris 셰이더 팩의 일부 프로그램을 실행합니다. ZIP 파일을 읽고 지원하는 데스크톱 GLSL 구문을 GLSL ES로 변환합니다. 프로그램을 호스트 애플리케이션의 지오메트리, 텍스처 및 카메라 데이터와 연결합니다. 완전한 Iris 또는 Minecraft 렌더러가 아닙니다.

> 신뢰할 수 있는 출처의 ZIP 파일만 사용하십시오. 셰이더가 브라우저나 GPU의 응답을 중단시킬 수 있습니다. 파일 제한과 GLSL 변환기는 샌드박스를 제공하지 않습니다.

## 요구 사항

- 로컬 개발에는 Node.js 24 이상을 사용합니다. ZIP 스캐너에는 Node.js 26을 사용하십시오.
- WebGL 2를 지원하는 브라우저.
- 참조 구성은 Three.js r188입니다. 피어 종속성은 three >= 0.180.0입니다.
- TypeScript 번들러와 단일 Three.js 인스턴스.

## 설치 및 확인

1. 저장소 디렉터리에서 터미널을 엽니다.
2. 종속성을 설치합니다.

   ```sh
   npm ci
   ```

3. TypeScript 유형을 검사합니다.

   ```sh
   npx tsc --noEmit
   ```

4. CPU 테스트를 실행합니다.

   ```sh
   node --test test.mjs
   ```

## 라이브러리 사용

호스트 애플리케이션에서 다음 예제를 사용합니다. File 객체와 기존 WebGLRenderer, 장면 및 카메라를 제공합니다. 첫 렌더링 전에 텍스처를 로드합니다. 애니메이션 프레임마다 render를 호출합니다. 경과 시간은 초 단위로, 월드 시간은 Minecraft 틱 단위로 지정합니다. 파이프라인을 제거할 때 dispose를 호출합니다.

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

## 기능

- ZIP 검사, 셰이더 옵션, 프로필, 프로그램 조건 및 월드별 단계 선택.
- 일부 지형, 엔티티, 그림자, 손 및 물 패스. 지원 여부는 셰이더 팩과 메시 유형에 따라 달라집니다.
- 일부 begin, shadowcomp, prepare, deferred, composite 및 final 패스.
- 다중 렌더링 대상(MRT), 일부 기록 버퍼 및 렌더링 대상 풀.
- 일부 uniform, 카메라 및 월드 데이터, PNG 텍스처 및 원시 3D 텍스처.

## 제한 사항

- 네이티브 컴퓨트, 지오메트리, 테셀레이션 셰이더, SSBO 또는 스토리지 이미지를 실행하지 않습니다. WebGPU를 사용하지 않습니다.
- 변환기는 모든 데스크톱 GLSL 구문을 지원하지 않습니다. 모든 Iris 속성, Minecraft 에셋 또는 라이트맵을 구현하지 않습니다.
- 그리기가 성공해도 모든 프로그램이 실행되었다는 의미는 아닙니다. Iris와 동일한 시각 효과를 보장하지 않습니다.

## 검사 및 문제 해결

다음 명령으로 신뢰할 수 있는 아카이브를 검사합니다. 각 JSON 행에는 아카이브 해시와 프로그램 목록이 포함됩니다. 목록 항목이 컴파일을 보장하지는 않습니다. pack.skipped, pipeline.stages, pipeline.onPass를 확인합니다. 컴파일이 실패하면 브라우저 셰이더 로그를 확인합니다. 생성자의 다섯 번째 인수를 true로 설정하면 리소스 할당 전에 일부 미지원 사례를 거부합니다.

```sh
node scan.mjs DIRECTORY
```

## 셰이더 팩 카탈로그

선택 사항인 Node 미들웨어는 로컬 개발용으로 Modrinth와 CurseForge를 지원합니다. CURSEFORGE_API_KEY는 서버에 보관합니다. 제공자의 약관과 배포 권한을 준수하십시오. 팩 아카이브를 재배포하지 마십시오. 엔드포인트와 배포 시 주의 사항은 가이드를 참조하십시오.

## 상세 가이드

가이드는 API, 지형 및 물 설정, 렌더 그래프와 버전별 제한을 설명합니다.

[GUIDE.md](GUIDE.md) · [0.2.0](GUIDE.md#geometry) · [0.3.0](GUIDE.md#water) · [0.4.0](GUIDE.md#runtime) · [0.5.0](GUIDE.md#graph)

## 라이선스

저장소에는 아래 세 가지 라이선스 문서가 있습니다. AI가 생성한 코드가 포함되어 있습니다. 타사 구성 요소와 셰이더 팩에는 별도의 라이선스가 적용됩니다. 해당 조건과 저작자 표시 요건을 준수하십시오.

- [0BSD](LICENSE-0bsd.md)
- [CC0 1.0](LICENSE-cc0.md)
- [MIT-0](LICENSE-mit-0.md)
