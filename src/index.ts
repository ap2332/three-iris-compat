import { cloudMask } from "./clouds.ts";
import { Properties } from "./uniforms.ts";
import { attachment, plan, skyClock, biomeIds } from "./graph.ts";
import { Geometry } from "./geometry.ts";
import * as T from "three";
import { ShaderPack, type Settings } from "./pack.ts";
export * from "./pack.ts";
const vertexShader = `precision highp float;
in vec3 position; out vec2 irisUV;
void main(){irisUV=position.xy*.5+.5;gl_Position=vec4(position.xy,0.,1.);}`;
type RT = T.WebGLRenderTarget;
type Pass = {
  defaults: Record<string, number | boolean>;
  stage: string;
  outputs: number[];
  volumeInputs: Set<string>;
  mat: T.RawShaderMaterial;
  targets: RT[];
  history: number[];
};
export class IrisPipeline {
  private geometry?: Geometry;
  // Optional submission trace. Texture ids identify physical reuse; frame and sequence identify versions.
  onPass?: (event: {
    frame: number;
    sequence: number;
    program: string;
    reads: Record<string, number>;
    writes: Record<string, number>;
  }) => void;
  private props: Properties;
  private early: Pass[] = [];
  get stages() {
    const names = this.early.map((p) => p.stage);
    return [
      ...names.filter((k) => k.startsWith("begin")),
      ...(this.geometry?.stages.filter((k) => k === "shadow") ?? []),
      ...names.filter((k) => !k.startsWith("begin")),
      ...(this.geometry?.stages.filter((k) => k !== "shadow") ?? []),
      ...this.passes
        .map((p) => p.stage)
        .filter((k) => k.startsWith("deferred")),
      ...(this.geometry?.water ? ["gbuffers_water"] : []),
      ...this.passes
        .map((p) => p.stage)
        .filter((k) => !k.startsWith("deferred")),
    ];
  }
  readonly declaredClears = new Map<number, RT>();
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
    strict = false,
  ) {
    if (strict) {
      const issue = pack
        .inventory(settings)
        .find((x) => x.reason === "unknown" || x.reason === "unsupported");
      if (issue) throw Error(issue.reason + ": " + issue.file);
    }
    this.props = new Properties(pack.propertiesFor(settings));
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

    for (const k of pack.stages) {
      if (!pack.enabled(k, settings)) continue;
      const {
        stage,
        outputs,
        defaults,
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
      const shaders = (custom ?? "") + "\n" + fragment;
      const used = new Set(
        shaders.replace(/\buniform\s+\w+\s+[^;{}]+;/g, "").match(/\b\w+\b/g),
      );
      if (
        outputs.length > gl.getParameter(gl.MAX_DRAW_BUFFERS) ||
        outputs.length > gl.getParameter(gl.MAX_COLOR_ATTACHMENTS)
      )
        throw Error("MRT budget exceeded");
      const uniforms: Record<string, T.IUniform> = Object.create(null);
      const volumeInputs = new Set<string>();
      for (const m of shaders.matchAll(/\buniform\s+(?:\w+\s+)([^;{}]+);/g))
        for (const part of m[1].split(",")) {
          const name = part.trim().split(/[\s[=]/)[0];
          if (!/^\w+$/.test(name)) continue;
          if (used.has(name)) {
            uniforms[name] = { value: null };
            if (/^uniform\s+sampler3D\b/.test(m[0])) volumeInputs.add(name);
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
      this.passes.push({
        stage,
        defaults,
        outputs,
        volumeInputs,
        mat,
        targets: [],
        history: [],
      });
    }
    this.early = this.passes.filter((p) =>
      /^(begin|prepare|shadowcomp)/.test(p.stage),
    );
    this.passes = this.passes.filter((p) => !this.early.includes(p));
    if (
      mode === "post" &&
      this.early.some((p) => p.stage.startsWith("shadowcomp"))
    )
      throw Error("shadowcomp needs geometry mode");
    if (mode === "post" && !this.passes.length)
      throw Error("No post-processing stages");
    if (mode === "geometry" && !pack.hasPair("gbuffers_terrain"))
      throw Error("No terrain stage pair");
    const shadow =
      mode !== "post" &&
      (this.early.some((p) => p.stage.startsWith("shadowcomp")) ||
        this.inputs.has("shadowcolor1") ||
        this.inputs.has("shadowcolor0") ||
        this.inputs.has("shadowcolor") ||
        this.inputs.has("shadowtex0") ||
        this.inputs.has("shadowtex1") ||
        ["gbuffers_terrain", "gbuffers_water"].some(
          (k) =>
            pack.hasPair(k) &&
            pack.enabled(k, settings) &&
            [".vsh", ".fsh"].some((ext) =>
              /\bshadow(?:tex[01]|ModelView|Projection|color[01])\b/.test(
                pack.source(k, settings, ext).code,
              ),
            ),
        )) &&
      pack.enabled("shadow", settings) &&
      pack.hasPair("shadow");
    if (!shadow && this.early.some((p) => p.stage.startsWith("shadowcomp")))
      throw Error("shadowcomp needs shadow pair");
    for (const p of this.early) {
      const n = p.stage.startsWith("shadowcomp") ? 2048 : 1;
      p.targets = [
        new T.WebGLRenderTarget(n, n, {
          count: p.outputs.length,
          type,
          depthBuffer: false,
        }),
      ];
    }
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
    // Shaderpacks can put format metadata in block comments. Only allocate requested,
    // explicitly declared color planes with a known zero-clear policy and no active writer.
    const written = new Set([
      0,
      1,
      2,
      ...(this.geometry?.terrain?.outputs ?? []),
      ...(this.geometry?.hand?.outputs ?? []),
      ...(this.geometry?.water?.outputs ?? []),
      ...this.early
        .filter((p) => !p.stage.startsWith("shadowcomp"))
        .flatMap((p) => p.outputs),
      ...this.passes.flatMap((p) => p.outputs),
    ]);
    const metadata = [...pack.files]
      .filter(([key]) => /\.(?:glsl|fsh)$/.test(key))
      .map(
        ([, v]) =>
          v
            .match(
              /const\s+\w+\s+colortex\d+(?:Format|Clear|ClearColor)\s*=\s*[^;\n]+;/g,
            )
            ?.join("\n") ?? "",
      )
      .join("\n");
    for (const key of new Set([
      ...this.inputs,
      ...(this.geometry?.sampledPlanes() ?? []),
    ])) {
      const id = attachment(key);
      if (id === undefined || id > 15 || written.has(id)) continue;
      const name = "colortex" + id;
      // A sampled but unwritten color plane has the Iris default RGBA8 format.
      // Allocate once at resize; persistent planes retain their initial value.
      const format =
        metadata.match(new RegExp(name + "Format\\s*=\\s*(\\w+)"))?.[1] ??
        "RGBA8";
      if (
        !/^(?:R|RG|RGB|RGBA)(?:8|16|16F|32F)$/.test(format) ||
        new RegExp(name + "ClearColor").test(metadata)
      )
        continue;
      this.declaredClears.set(
        id,
        new T.WebGLRenderTarget(1, 1, {
          depthBuffer: false,
          type: format.endsWith("8") ? T.UnsignedByteType : type,
        }),
      );
      written.add(id);
    }
    const pool = new Map<number, RT>();
    const layout = plan(
      this.passes.map((p) => ({ ...p, reads: Object.keys(p.mat.uniforms) })),
      [
        0,
        ...(this.geometry?.terrain?.outputs ?? []),
        ...(this.geometry?.hand?.outputs ?? []),
      ],
      !!water,
    );
    this.passes.forEach((p, i) => {
      const { slot, history } = layout[i];
      p.history = history;
      const create = () => {
        const rt = new T.WebGLRenderTarget(1, 1, {
          count: p.outputs.length,
          type,
          depthBuffer: false,
        });
        for (const tex of rt.textures) {
          tex.generateMipmaps = true;
          tex.minFilter = T.LinearMipMapLinearFilter;
        }
        return rt;
      };
      if (slot < 0) p.targets = [create(), create()];
      else {
        if (!pool.has(slot)) pool.set(slot, create());
        p.targets = [pool.get(slot)!];
      }
    });
  }
  private get pool() {
    return new Set(this.passes.flatMap((p) => p.targets));
  }
  get attachmentStats() {
    return {
      logical: this.passes.reduce((n, p) => n + p.outputs.length, 0),
      physical: [...this.pool].reduce((n, t) => n + t.textures.length, 0),
    };
  }
  private images: Record<string, Record<string, T.Texture>> =
    Object.create(null);
  private decoded = new Map<Uint8Array, T.Texture>();
  private clouds?: T.Texture;
  async loadNoise() {
    for (const [key, path] of Object.entries(this.pack.properties)) {
      const m =
        /^texture\.(gbuffers|shadow|begin|prepare|shadowcomp|deferred|composite|final)\.(\w+)$/.exec(
          key,
        );
      if (m && path === "minecraft:textures/environment/clouds.png")
        (this.images[m[1]] ??= Object.create(null))[m[2]] = this.clouds ??=
          cloudMask();
    }
    let pixels = 0;
    for (const [key, { data, w, h, d, format }] of this.pack.volumes) {
      const [, group, name] = key.split(".");
      let tex = this.decoded.get(data);
      if (!tex) {
        const half = format === "RGB16F",
          color = format !== "R8";
        let pixels: Uint16Array | Uint8Array = data;
        if (color) {
          const rgb = half ? new Uint16Array(data.slice().buffer) : data;
          pixels = half
            ? new Uint16Array(w * h * d * 4)
            : new Uint8Array(w * h * d * 4);
          for (let i = 0, j = 0; i < rgb.length; i += 3, j += 4) {
            pixels[j] = rgb[i];
            pixels[j + 1] = rgb[i + 1];
            pixels[j + 2] = rgb[i + 2];
            pixels[j + 3] = half ? 0x3c00 : 255;
          }
        }
        const v = new T.Data3DTexture(pixels, w, h, d);
        v.format = color ? T.RGBAFormat : T.RedFormat;
        v.type = half ? T.HalfFloatType : T.UnsignedByteType;
        v.minFilter = v.magFilter = T.LinearFilter;
        v.wrapR = v.wrapS = v.wrapT = T.RepeatWrapping;
        v.needsUpdate = true;
        tex = v;
        this.decoded.set(data, v);
      }
      (this.images[group] ??= Object.create(null))[name] = tex;
    }
    for (const [key, data] of this.pack.images) {
      const [, group, name] = key.split(".");
      let tex = this.decoded.get(data);
      if (!tex) {
        const hdr = new DataView(data.buffer, data.byteOffset, data.byteLength);
        const w = hdr.getUint32(16),
          h = hdr.getUint32(20);
        if (
          hdr.getUint32(0) !== 0x89504e47 ||
          hdr.getUint32(12) !== 0x49484452 ||
          w > 4096 ||
          h > 4096 ||
          (pixels += w * h) > 16777216
        )
          throw Error("Pack image budget exceeded");
        const img = await createImageBitmap(
          new Blob([data.slice()], { type: "image/png" }),
          { colorSpaceConversion: "none", premultiplyAlpha: "none" },
        );
        tex = new T.Texture(img);
        tex.wrapS = tex.wrapT = T.RepeatWrapping;
        tex.needsUpdate = true;
        this.decoded.set(data, tex);
      }
      (this.images[group] ??= Object.create(null))[name] = tex;
    }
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
            (this.attachmentStats.physical +
              this.early.reduce((n, p) => n + p.outputs.length, 0) +
              this.declaredClears.size +
              3 +
              (this.geometry?.terrain?.outputs.length ?? 0) +
              (this.geometry?.water?.outputs.length ?? 0) +
              (this.geometry?.hand?.outputs.length ?? 0)) >
          64000000
        )
          throw Error("Framebuffer budget exceeded");
        for (const rt of [
          this.base,
          this.normals,
          this.lights,
          ...this.early
            .filter((p) => !p.stage.startsWith("shadowcomp"))
            .flatMap((p) => p.targets),
          ...this.pool,
          ...this.declaredClears.values(),
        ])
          rt.setSize(w, h);
        const color = r.getClearColor(new T.Color()),
          alpha = r.getClearAlpha();
        try {
          r.setClearColor(0, 0);
          for (const rt of this.declaredClears.values()) {
            r.setRenderTarget(rt);
            r.clear(true, false, false);
          }
        } finally {
          r.setClearColor(color, alpha);
        }
        for (const { outputs, targets, history } of this.passes)
          if (targets.length > 1) {
            r.setRenderTarget(targets[1 - (this.frame % 2)]);
            r.clear();
            outputs.forEach(
              (id, i) =>
                history.includes(id) &&
                this.history.set(id, targets[1 - (this.frame % 2)].textures[i]),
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
        ...biomeIds,
        ...Object.fromEntries(
          "NONE TAIGA EXTREME_HILLS JUNGLE MESA PLAINS SAVANNA ICY BEACH FOREST OCEAN DESERT RIVER SWAMP MUSHROOM NETHER THE_END UNDERGROUND MOUNTAIN"
            .split(" ")
            .map((n, i) => ["CAT_" + n, i]),
        ),
        biome_category: 5,
        normals: this.geometry?.flat,
        specular: this.geometry?.matte,
        is_sneaking: false,
        is_hurt: false,
        is_on_ground: true,
        is_sprinting: false,
        is_burning: false,
        heavyFog: false,
        pi: Math.PI,
        PPT_NONE: 0,
        PPT_RAIN: 1,
        PPT_SNOW: 2,
        biome_precipitation: 1,
        eyePosition: camera.position,
        thunderStrength: 0,
        lightningBoltPosition: new T.Vector4(0, 0, 0, 0),
        bedrockLevel: -64,
        rainfall: 0.4,
        temperature: 0.8,
        renderStage: 0,
        irisImages: this.images,
        playerMood: 0,
        lightningFlash: 0,
        hideGUI: false,
        relativeEyePosition: new T.Vector3(0, 1.62, 0),
        playerBodyVector: camera
          .getWorldDirection(new T.Vector3())
          .setY(0)
          .normalize(),
        biome: 1,
        biome_temperature: 0.8,
        biome_rainfall: 0.4,
        playerHealth: 20,
        playerMaxHealth: 20,
        playerHunger: 20,
        playerMaxHunger: 20,
        playerAir: 300,
        playerMaxAir: 300,
        isSneaking: false,
        isSprinting: false,
        isSwimming: false,
        isInvisible: false,
        isBurning: false,
        isOnGround: true,
        isSpectator: false,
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
        dhPreviousProjection: this.first
          ? camera.projectionMatrix
          : this.prevProjection,
        dhProjection: camera.projectionMatrix,
        dhProjectionInverse: camera.projectionMatrixInverse,
        dhNearPlane: camera.near,
        dhFarPlane: camera.far,
        depthtex0: this.base.depthTexture,
        depthtex1: this.base.depthTexture,
        depthtex2: this.base.depthTexture,
        noisetex: this.noise,
        viewWidth: w,
        viewHeight: h,
        aspectRatio: w / h,
        near: camera.near,
        far: camera.far,
        ...skyClock(worldTime),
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
        const logs = [
          g.getShaderInfoLog(f),
          g.getShaderInfoLog(v),
          g.getProgramInfoLog(p),
        ]
          .filter(Boolean)
          .join("\n");
        error =
          logs.split("\n").find((line) => /^ERROR:/i.test(line)) ||
          g.getProgramInfoLog(p) ||
          logs ||
          "GLSL link error";
      };
      let sequence = 0;
      const trace = (
        program: string,
        reads: Record<string, number>,
        writes: Record<string, number>,
      ) =>
        this.onPass?.({
          frame: this.frame,
          sequence: sequence++,
          program,
          reads,
          writes,
        });
      state.irisFogstart = state.fogStart;
      state.irisFogend = state.fogEnd;
      state.irisFogscale = 1 / Math.max(1e-6, state.fogEnd - state.fogStart);
      state.irisFogdensity =
        scene.fog instanceof T.FogExp2 ? scene.fog.density : 0;
      state.irisFogcolor = new T.Vector4(
        state.fogColor.r,
        state.fogColor.g,
        state.fogColor.b,
        1,
      );
      const buffers = new Map(this.history);
      for (const [id, rt] of this.declaredClears) buffers.set(id, rt.texture);
      const run = ({
        stage,
        defaults,
        outputs,
        volumeInputs,
        mat,
        targets,
        history,
      }: Pass) => {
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
        const missing: string[] = [];
        for (const [key, u] of Object.entries(mat.uniforms)) {
          const id = attachment(key);
          const image = this.images[stage.replace(/\d+$/, "")]?.[key];
          u.value =
            (image instanceof T.Data3DTexture && !volumeInputs.has(key)
              ? undefined
              : image) ??
            this.images.global?.[key] ??
            (id === undefined
              ? (state[key] ?? defaults[key])
              : buffers.get(id));
          if (u.value === undefined) {
            missing.push(key);
            delete mat.uniforms[key];
          }
        }
        this.quad.material = mat;
        r.setRenderTarget(target);
        r.render(this.quad, this.screen);
        if (missing.length) {
          // Local variables may shadow uniforms. Only linked uniforms require a binding.
          const linked = (
            r.properties.get(mat) as {
              currentProgram?: { getUniforms(): { map: object } };
            }
          ).currentProgram?.getUniforms().map;
          for (const key of missing) {
            if (!linked || Object.hasOwn(linked, key))
              throw Error(stage + ": missing " + key);
          }
        }
        const glError = this.first ? gl.getError() : 0;
        if (error || glError !== gl.NO_ERROR)
          throw Error(stage + ": " + (error || "WebGL error"));
        if (this.onPass) {
          const reads: Record<string, number> = {},
            writes: Record<string, number> = {};
          for (const [name, u] of Object.entries(mat.uniforms))
            if (u.value?.isTexture) reads[name] = u.value.id;
          outputs.forEach(
            (id, i) =>
              (writes[
                (stage.startsWith("shadowcomp") ? "shadowcolor" : "colortex") +
                  id
              ] = target.textures[i].id),
          );
          trace(stage, reads, writes);
        }
        outputs.forEach((id, i) => {
          if (stage.startsWith("shadowcomp")) {
            state["shadowcolor" + id] = target.textures[i];
            if (!id) state.shadowcolor = target.textures[i];
          } else buffers.set(id, target.textures[i]);
          if (history.includes(id)) this.history.set(id, target.textures[i]);
        });
      };
      const early = (group: string) => {
        for (const p of this.early) if (p.stage.startsWith(group)) run(p);
        for (const [id, t] of buffers) {
          state["colortex" + id] = t;
          if (id >= 4 && id <= 7) state["gaux" + (id - 3)] = t;
        }
      };
      if (!this.geometry || this.early.some((p) => p.stage.startsWith("begin")))
        this.props.apply(state);
      early("begin");
      const afterShadow = () => {
        state.atlasSize ??= new T.Vector2(1, 1);
        if (this.onPass) {
          const writes: Record<string, number> = {};
          for (const key of ["shadowcolor0", "shadowcolor1"])
            if (state[key]) writes[key] = state[key].id;
          if (Object.keys(writes).length) trace("shadow", {}, writes);
        }
        early("shadowcomp");
        early("prepare");
      };
      if (this.geometry) {
        this.geometry.draw(r, scene, camera, this.base, state, afterShadow);
        const err = this.first ? gl.getError() : 0;
        if (error || err)
          throw Error("Geometry: " + (error || "WebGL error " + err));
      } else {
        afterShadow();
        r.setRenderTarget(this.base);
        r.render(scene, camera);
      }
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
      if (this.geometry?.hand) {
        const hand = this.geometry.hand;
        hand.outputs.forEach((id, i) =>
          buffers.set(id, hand.target.textures[i]),
        );
        state.depthtex0 = state.depthtex1 = hand.target.depthTexture;
      }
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
      if (this.onPass) trace("opaque", {}, { colortex0: buffers.get(0)!.id });
      let pending = !!this.geometry?.water;
      const water = () => {
        if (!pending) return;
        pending = false;
        this.geometry!.drawWater(r, scene, camera, this.base, buffers, state);
        const err = this.first ? gl.getError() : 0;
        if (this.onPass)
          trace(
            "gbuffers_water",
            {},
            Object.fromEntries(
              this.geometry!.water!.outputs.map((id) => [
                "colortex" + id,
                buffers.get(id)!.id,
              ]),
            ),
          );
        if (error || err) throw Error("Water: " + (error || err));
      };
      for (const p of this.passes) {
        if (!p.stage.startsWith("deferred")) water();
        run(p);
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
    for (const tex of this.decoded.values()) {
      if (tex.image instanceof ImageBitmap) tex.image.close();
      tex.dispose();
    }
    this.decoded.clear();
    this.focus?.targets.forEach((t) => t.dispose());
    this.focus?.mat.dispose();
    this.geometry?.dispose();
    for (const p of this.early) {
      p.targets[0].dispose();
      p.mat.dispose();
    }
    for (const p of this.passes) {
      p.mat.dispose();
    }
    this.clouds?.dispose();
    this.declaredClears.forEach((t) => t.dispose());
    this.pool.forEach((t) => t.dispose());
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
