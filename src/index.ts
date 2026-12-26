import { Geometry } from "./geometry.ts";
import * as T from "three";
import { ShaderPack, type Settings } from "./pack.ts";
export * from "./pack.ts";
const vertexShader = `precision highp float;
in vec3 position; out vec2 irisUV;
void main(){irisUV=position.xy*.5+.5;gl_Position=vec4(position.xy,0.,1.);}`;
type RT = T.WebGLRenderTarget;
type Pass = {
  stage: string;
  outputs: number[];
  mat: T.RawShaderMaterial;
  targets: RT[];
};
export class IrisPipeline {
  private geometry?: Geometry;
  get stages() {
    return [
      ...(this.geometry?.stages ?? []),
      ...this.passes
        .map((p) => p.stage)
        .filter((k) => k.startsWith("deferred")),
      ...(this.geometry?.water ? ["gbuffers_water"] : []),
      ...this.passes
        .map((p) => p.stage)
        .filter((k) => !k.startsWith("deferred")),
    ];
  }
  private base: RT;
  private normals: RT;
  private lights: RT;
  private normal = new T.MeshNormalMaterial();
  private light = new T.MeshLambertMaterial();
  private display = new T.MeshBasicMaterial({
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  private quad = new T.Mesh<T.PlaneGeometry, T.Material>(
    new T.PlaneGeometry(2, 2),
    this.display,
  );
  private screen = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private history = new Map<number, T.Texture>();
  private lastTime = 0;
  private focus?: { targets: RT[]; mat: T.RawShaderMaterial };
  private frame = 0;
  private noise: T.Texture;
  private passes: Pass[] = [];
  private first = true;
  private prevProjection = new T.Matrix4();
  private prevView = new T.Matrix4();
  private prevPosition = new T.Vector3();
  private inputs = new Set<string>();
  constructor(
    private renderer: T.WebGLRenderer,
    readonly pack: ShaderPack,
    settings: Settings = {},
    mode: "auto" | "geometry" | "post" = "auto",
  ) {
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const type = renderer.extensions.has("EXT_color_buffer_float")
      ? T.HalfFloatType
      : T.UnsignedByteType;
    const data = crypto.getRandomValues(new Uint8Array(128 * 128 * 4));
    this.noise = new T.DataTexture(data, 128, 128);
    this.noise.wrapS = this.noise.wrapT = T.RepeatWrapping;
    this.noise.needsUpdate = true;
    this.base = new T.WebGLRenderTarget(1, 1, {
      type,
      depthTexture: new T.DepthTexture(1, 1),
    });
    this.normals = new T.WebGLRenderTarget();
    this.lights = new T.WebGLRenderTarget();
    this.quad.frustumCulled = false;
    let total = 0;
    for (const k of pack.stages) {
      if (!pack.enabled(k, settings)) continue;
      const {
        stage,
        outputs,
        fragmentShader,
        vertexShader: custom,
      } = pack.program(k, settings);
      let fragment = fragmentShader;
      if (/uniform\s+float\s+centerDepthSmooth\s*;/.test(fragment)) {
        if (!renderer.extensions.has("EXT_color_buffer_float"))
          throw Error("Focus needs float attachments");
        fragment = fragment.replace(
          /uniform\s+float\s+centerDepthSmooth\s*;/,
          "uniform sampler2D irisFocus;\n#define centerDepthSmooth texelFetch(irisFocus,ivec2(0),0).x\n",
        );
        this.focus ??= {
          targets: [0, 1].map(
            () =>
              new T.WebGLRenderTarget(1, 1, {
                type: T.FloatType,
                format: T.RedFormat,
                depthBuffer: false,
                minFilter: T.NearestFilter,
                magFilter: T.NearestFilter,
              }),
          ),
          mat: new T.RawShaderMaterial({
            glslVersion: T.GLSL3,
            vertexShader,
            uniforms: {
              depth: { value: null },
              prev: { value: null },
              weight: { value: 1 },
            },
            fragmentShader:
              "precision highp float; uniform highp sampler2D depth,prev; uniform float weight;out float result;void main(){float d=texelFetch(depth,textureSize(depth,0)/2,0).x;result=mix(texelFetch(prev,ivec2(0),0).x,d,weight);}",
          }),
        };
      }
      const shaders = (custom ?? "") + fragment;
      if (
        outputs.length > gl.getParameter(gl.MAX_DRAW_BUFFERS) ||
        (total += outputs.length) > 24
      )
        throw Error("MRT budget exceeded");
      const uniforms: Record<string, T.IUniform> = Object.create(null);
      for (const m of shaders.matchAll(/\buniform\s+(?:\w+\s+)([^;{}]+);/g))
        for (const part of m[1].split(",")) {
          const name = part.trim().split(/[\s[=]/)[0];
          if (!/^\w+$/.test(name)) continue;
          if (
            shaders.match(new RegExp("\\b" + name + "\\b", "g"))!.length > 1
          ) {
            uniforms[name] = { value: null };
            this.inputs.add(name);
          }
        }
      const mat = new T.RawShaderMaterial({
        vertexShader: custom ?? vertexShader,
        fragmentShader: fragment,
        uniforms,
        glslVersion: T.GLSL3,
        depthTest: false,
        depthWrite: false,
      });
      if (fragment.includes("uniform sampler2D irisFocus;"))
        uniforms.irisFocus = { value: null };
      const targets = [
        new T.WebGLRenderTarget(1, 1, {
          count: outputs.length,
          type,
          depthBuffer: false,
        }),
      ];
      if (outputs.some((i) => i !== 0 && this.inputs.has("colortex" + i)))
        targets.push(targets[0].clone());
      for (const rt of targets)
        for (const tex of rt.textures) {
          tex.generateMipmaps = true;
          tex.minFilter = T.LinearMipMapLinearFilter;
        }
      this.passes.push({ stage, outputs, mat, targets });
    }
    if (mode === "post" && !this.passes.length)
      throw Error("No post-processing stages");
    if (mode === "geometry" && !pack.hasPair("gbuffers_terrain"))
      throw Error("No terrain stage pair");
    const shadow =
      mode !== "post" &&
      (this.inputs.has("shadowtex0") ||
        this.inputs.has("shadowtex1") ||
        ["gbuffers_terrain", "gbuffers_water"].some(
          (k) =>
            pack.hasPair(k) &&
            pack.enabled(k, settings) &&
            /\bshadowtex[01]\b/.test(pack.source(k, settings).code),
        )) &&
      pack.enabled("shadow", settings) &&
      pack.hasPair("shadow");
    const multi =
      mode === "auto" &&
      pack.hasPair("gbuffers_terrain") &&
      pack.source("gbuffers_terrain", settings).outputs.length > 1;
    const terrain =
      pack.hasPair("gbuffers_terrain") &&
      (mode === "geometry" || !this.passes.length || shadow || multi);
    const water =
      terrain &&
      pack.enabled("gbuffers_water", settings) &&
      pack.hasPair("gbuffers_water");
    if (shadow || terrain) {
      this.geometry = new Geometry(
        pack,
        settings,
        shadow,
        terrain,
        water,
        type,
        Math.min(
          gl.getParameter(gl.MAX_DRAW_BUFFERS),
          gl.getParameter(gl.MAX_COLOR_ATTACHMENTS),
        ),
      );
    }
  }
  async loadNoise() {
    if (!this.pack.noise) return;
    const img = await createImageBitmap(
      new Blob([this.pack.noise.slice()], { type: "image/png" }),
    );
    if (img.width * img.height > 4096 ** 2) {
      img.close();
      throw Error("Noise image too large");
    }
    this.noise.dispose();
    this.noise = new T.Texture(img);
    this.noise.wrapS = this.noise.wrapT = T.RepeatWrapping;
    this.noise.needsUpdate = true;
  }
  render(
    scene: T.Scene,
    camera: T.PerspectiveCamera,
    time: number,
    worldTime = 6000,
    extra: Record<string, unknown> = {},
  ) {
    const r = this.renderer,
      old = r.getRenderTarget(),
      override = scene.overrideMaterial,
      bg = scene.background;
    const { x: w, y: h } = r.getDrawingBufferSize(new T.Vector2());
    const debug = r.debug.onShaderError;
    const gl = r.getContext();
    let error = "";
    try {
      if (this.base.width !== w || this.base.height !== h) {
        this.history.clear();
        this.first = true;
      }
      if (this.first) {
        if (
          w *
            h *
            this.passes.reduce(
              (n, p) => n + p.outputs.length * p.targets.length,
              1 +
                (this.geometry?.terrain?.outputs.length ?? 0) +
                (this.geometry?.water?.outputs.length ?? 0) +
                (this.geometry?.handTarget?.textures.length ?? 0),
            ) >
          64000000
        )
          throw Error("Framebuffer budget exceeded");
        for (const rt of [
          this.base,
          this.normals,
          this.lights,
          ...this.passes.flatMap((p) => p.targets),
        ])
          rt.setSize(w, h);
        for (const { outputs, targets } of this.passes)
          if (targets.length > 1) {
            r.setRenderTarget(targets[1]);
            r.clear();
            outputs.forEach((id, i) =>
              this.history.set(id, targets[1].textures[i]),
            );
          }
      }
      camera.updateMatrixWorld();
      const state: Record<string, any> = {
        blockEntityId: -1,
        currentRenderedItemId: 0,
        heldBlockLightValue2: 0,
        firstPersonCamera: true,
        blindness: 0,
        darknessFactor: 0,
        darknessLightFactor: 0,
        worldDay: 0,
        eyeAltitude: camera.position.y,
        eyeBrightness: new T.Vector2(0, 240),
        cameraPositionFract: camera.position
          .clone()
          .sub(camera.position.clone().floor()),
        screenBrightness: 1,
        rainStrength: 0,
        wetness: 0,
        heldItemId: 0,
        heldItemId2: 0,
        entityId: 0,
        entityColor: new T.Vector4(0, 0, 0, 0),
        eyeBrightnessSmooth: new T.Vector2(0, 240),
        fogStart:
          scene.fog instanceof T.Fog ? scene.fog.near : camera.far * 0.25,
        fogEnd: scene.fog instanceof T.Fog ? scene.fog.far : camera.far,
        skyColor:
          scene.background instanceof T.Color
            ? scene.background
            : new T.Color(0x8ecaff),
        fogColor: scene.fog?.color ?? new T.Color(),
        playerLookVector: camera.getWorldDirection(new T.Vector3()),
        heldBlockLightValue: 0,
        moonPhase: 0,
        nightVision: 0,
        isEyeInWater: 0,
        renderDistance: camera.far,
        gbufferPreviousProjection: this.first
          ? camera.projectionMatrix
          : this.prevProjection,
        gbufferPreviousModelView: this.first
          ? camera.matrixWorldInverse
          : this.prevView,
        previousCameraPosition: this.first
          ? camera.position
          : this.prevPosition,
        depthtex0: this.base.depthTexture,
        depthtex1: this.base.depthTexture,
        depthtex2: this.base.depthTexture,
        noisetex: this.noise,
        viewWidth: w,
        viewHeight: h,
        aspectRatio: w / h,
        near: camera.near,
        far: camera.far,
        worldTime,
        frameCounter: this.frame,
        frameTimeCounter: time,
        frameTime: this.first ? 1 / 60 : Math.max(0, time - this.lastTime),
        cameraPosition: camera.position,
        gbufferProjection: camera.projectionMatrix,
        gbufferProjectionInverse: camera.projectionMatrixInverse,
        gbufferModelView: camera.matrixWorldInverse,
        gbufferModelViewInverse: camera.matrixWorld,
        ...extra,
      };
      r.debug.onShaderError = (g, p, v, f) => {
        error =
          g.getShaderInfoLog(f) ||
          g.getShaderInfoLog(v) ||
          g.getProgramInfoLog(p) ||
          "GLSL link error";
      };
      if (this.geometry) {
        this.geometry.draw(r, scene, camera, this.base, state);
        const err = this.first ? gl.getError() : 0;
        if (error || err)
          throw Error("Geometry: " + (error || "WebGL error " + err));
      } else {
        r.setRenderTarget(this.base);
        r.render(scene, camera);
      }
      const buffers = new Map(this.history);
      buffers.set(0, this.base.texture);
      const terrainLayer = this.geometry?.terrain;
      if (terrainLayer) {
        terrainLayer.outputs.forEach((id, i) =>
          buffers.set(id, terrainLayer.target.textures[i]),
        );
        state.depthtex0 =
          state.depthtex1 =
          state.depthtex2 =
            terrainLayer.target.depthTexture;
      }
      this.geometry?.hand.forEach((id, i) =>
        buffers.set(id, this.geometry!.handTarget!.textures[i + 1]),
      );
      for (const [id, target, mat] of [
        [1, this.normals, this.normal],
        [2, this.lights, this.light],
      ] as const) {
        if (!this.inputs.has("colortex" + id) || buffers.has(id)) continue;
        scene.overrideMaterial = mat;
        scene.background = null;
        r.setRenderTarget(target);
        r.render(scene, camera);
        buffers.set(id, target.texture);
      }
      scene.background = bg;
      scene.overrideMaterial = override;
      let pending = !!this.geometry?.water;
      const water = () => {
        if (!pending) return;
        pending = false;
        this.geometry!.drawWater(r, scene, camera, this.base, buffers, state);
        const err = this.first ? gl.getError() : 0;
        if (error || err) throw Error("Water: " + (error || err));
      };
      for (const { stage, outputs, mat, targets } of this.passes) {
        if (!stage.startsWith("deferred")) water();
        if (this.focus && mat.uniforms.irisFocus && !state.irisFocus) {
          const { targets: focus, mat: m } = this.focus,
            idx = this.frame % 2;
          m.uniforms.depth.value = state.depthtex0;
          m.uniforms.prev.value = focus[1 - idx].texture;
          m.uniforms.weight.value = this.first
            ? 1
            : 1 - Math.pow(0.5, Math.max(0, time - this.lastTime) / 1);
          if (this.first) {
            r.setRenderTarget(focus[1 - idx]);
            r.clear();
          }
          this.quad.material = m;
          r.setRenderTarget(focus[idx]);
          r.render(this.quad, this.screen);
          state.irisFocus = focus[idx].texture;
        }
        const target = targets[this.frame % targets.length];
        for (const [key, u] of Object.entries(mat.uniforms)) {
          const m = /^colortex(\d+)$/.exec(key);
          const id = m
            ? Number(m[1])
            : (
                { gcolor: 0, gaux1: 4, gaux2: 5, gaux3: 6, gaux4: 7 } as Record<
                  string,
                  number
                >
              )[key];
          u.value = id === undefined ? state[key] : buffers.get(id);
          if (u.value === undefined) throw Error(`${stage}: missing ${key}`);
        }
        this.quad.material = mat;
        r.setRenderTarget(target);
        r.render(this.quad, this.screen);
        const glError = this.first ? gl.getError() : 0;
        if (error || glError !== gl.NO_ERROR)
          throw Error(stage + ": " + (error || "WebGL error"));
        outputs.forEach((id, i) => {
          buffers.set(id, target.textures[i]);
          if (targets.length > 1) this.history.set(id, target.textures[i]);
        });
      }
      water();
      this.display.map = buffers.get(0)!;
      this.quad.material = this.display;
      r.setRenderTarget(old);
      r.render(this.quad, this.screen);
      this.prevProjection.copy(camera.projectionMatrix);
      this.prevPosition.copy(camera.position);
      this.prevView.copy(camera.matrixWorldInverse);
      this.first = false;
      this.lastTime = time;
      this.frame++;
    } finally {
      scene.overrideMaterial = override;
      scene.background = bg;
      r.debug.onShaderError = debug;
      r.setRenderTarget(old);
    }
  }
  dispose() {
    this.focus?.targets.forEach((t) => t.dispose());
    this.focus?.mat.dispose();
    this.geometry?.dispose();
    for (const p of this.passes) {
      p.mat.dispose();
      p.targets.forEach((t) => t.dispose());
    }
    if (this.noise.image instanceof ImageBitmap) this.noise.image.close();
    for (const item of [
      this.normal,
      this.light,
      this.noise,
      this.display,
      this.quad.geometry,
      this.base,
      this.normals,
      this.lights,
    ])
      item.dispose();
  }
}
