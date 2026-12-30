import { Properties } from "./uniforms.ts";
import { promote, scalarDefaults } from "./es.ts";
import { Layer, select } from "./layer.ts";
import * as T from "three";
import type { ShaderPack, Settings } from "./pack.ts";
const precision =
  "precision highp float; precision highp int; precision highp sampler3D;precision highp sampler2D; precision highp sampler2DShadow;\n";
function convert(code: string, vertex: boolean) {
  return promote(code)
    .replace(/\bgl_FogFragCoord\b/g, "irisFogCoord")
    .replace(/\bposition\b/g, "irisPackPosition")
    .replace(/\bvarying\b/g, vertex ? "out" : "in")
    .replace(/\battribute\s+vec4\s+mc_Entity\s*;/g, "uniform vec4 mc_Entity;")
    .replace(
      /\battribute\s+int\s+(blockEntityId|entityId)\s*;/g,
      "uniform int $1;",
    )
    .replace(/\battribute\b/g, "in")
    .replace(/\btexture\b(?!\s*\()/g, "irisAlbedo")
    .replace(/\bshadow2D\b/g, "irisShadow")
    .replace(/\btexture2D\b/g, "texture");
}
function program(pack: ShaderPack, stage: string, options: Settings) {
  const v = pack.source(stage, options, ".vsh"),
    f = pack.source(stage, options);
  const defaults: Record<string, number | boolean> = Object.create(null);
  let vert = convert(scalarDefaults(v.code, defaults), true)
    .replace(/\buv\b/g, "irisPackUV")
    .replace(/\bnormal\b/g, "irisUserNormal")
    .replace(/gl_TextureMatrix\s*\[[01]\]/g, "mat4(1.)")
    .replace(
      /\bftransform\s*\(\s*\)/g,
      "(gl_ModelViewProjectionMatrix * gl_Vertex)",
    );
  let frag = convert(scalarDefaults(f.code, defaults), false)
    .replace(/\buv\b/g, "irisPackUV")
    .replace(/\bnormal\b/g, "irisUserNormal")
    .replace(
      /gl_FragColor|gl_FragData\s*\[\s*(\d+)\s*\]/g,
      (_, i) => "irisTarget" + (i ?? 0),
    );
  if (vert.includes("irisFogCoord")) vert = "out float irisFogCoord;\n" + vert;
  if (frag.includes("irisFogCoord")) frag = "in float irisFogCoord;\n" + frag;
  // WebGL needs an active output even when the pack only writes depth.
  if (stage === "shadow")
    for (const [decl, type, name] of frag.matchAll(
      /\blayout\s*\([^)]*location[^)]*\)\s*out\s+(vec[234]|float)\s+(\w+)\s*;/g,
    )) {
      if (!new RegExp("\\b" + name + "\\b").test(frag.replace(decl, "")))
        frag = frag.replace(
          /void\s+main\s*\([^)]*\)\s*\{/,
          (m) => m + name + "=" + type + "(0.);",
        );
    }
  if (stage === "shadow" && !/\bout\s+(?:vec[234]|float)|irisTarget/.test(frag))
    frag =
      "layout(location=0) out vec4 irisDepthOnly;\n" +
      frag.replace(
        /void\s+main\s*\([^)]*\)\s*\{/,
        "void main(){irisDepthOnly=vec4(0.);",
      );
  f.outputs.forEach((_, i) => {
    if (frag.includes("irisTarget" + i))
      frag = `layout(location=${i}) out vec4 irisTarget${i};\n` + frag;
  });
  if (/\birisShadow\s*\(/.test(frag))
    frag =
      "vec4 irisShadow(highp sampler2DShadow s,vec3 p){return vec4(texture(s,p));}\n" +
      frag;
  return { vert, frag, defaults, outputs: f.outputs };
}
function solid(r = 255, g = 255, b = 255, a = 255) {
  const t = new T.DataTexture(new Uint8Array([r, g, b, a]), 1, 1);
  t.needsUpdate = true;
  return t;
}
export class Geometry {
  terrain?: Layer;
  water?: Layer;
  sampledPlanes() {
    const keys = new Set<string>();
    for (const { vert, frag } of this.programs.values())
      for (const [key] of (vert + "\n" + frag).matchAll(
        /\b(?:colortex\d+|gaux[1-4])\b/g,
      ))
        keys.add(key);
    return keys;
  }
  private programs = new Map<string, ReturnType<typeof program>>();
  private materials = new Map<string, T.RawShaderMaterial>();
  private props: Properties;
  private waterID = 0;
  private white = solid();
  private lamp = solid();
  readonly flat = solid(128, 128, 255);
  readonly matte = solid(0, 0, 0, 0);
  private sun = new T.OrthographicCamera(-42, 42, 42, -42, 0.1, 200);
  private shadow?: T.WebGLRenderTarget;
  hand?: Layer;
  readonly stages: string[] = [];
  constructor(
    private pack: ShaderPack,
    private options: Settings,
    shadow: boolean,
    terrain: boolean,
    water: boolean,
    type: T.TextureDataType,
    limit: number,
  ) {
    this.props = new Properties(pack.propertiesFor(options));
    const blocks = pack.files.get("block.properties") ?? "";
    const waterMatch = blocks.match(
      /^\s*block\.(\d+)\s*=\s*(?:[^#\n]*?\s)?(?:minecraft:)?water(?:\s|$)/m,
    );
    this.waterID = Number(waterMatch?.[1] ?? 0);
    if (water) {
      const w = program(pack, "gbuffers_water", options);
      this.programs.set("gbuffers_water", w);
      this.water = new Layer(w.outputs, type, limit);
    }
    if (terrain) {
      const t = program(pack, "gbuffers_terrain", options);
      if (t.outputs.join() !== "0")
        this.terrain = new Layer(t.outputs, type, limit);
      this.programs.set("gbuffers_terrain", t);
      this.stages.push("gbuffers_terrain");
      if (
        pack.hasPair("gbuffers_hand") &&
        pack.enabled("gbuffers_hand", options)
      ) {
        const h = program(pack, "gbuffers_hand", options);
        this.hand = new Layer(h.outputs, type, limit);
        this.programs.set("gbuffers_hand", h);
      }
    }
    if (shadow) {
      const shader = program(pack, "shadow", options);
      if (shader.outputs.length > limit || shader.outputs.some((id) => id > 1))
        throw Error("Unsupported shadow MRT");
      this.programs.set("shadow", shader);
      this.stages.unshift("shadow");
      this.shadow = new T.WebGLRenderTarget(2048, 2048, {
        count: shader.outputs.length,
        depthTexture: new T.DepthTexture(2048, 2048),
      });
    }
  }
  private material(mesh: T.Mesh, stage: string, state: Record<string, any>) {
    const source = mesh.material as T.MeshStandardMaterial,
      inst = mesh as T.InstancedMesh;
    const key = [
      stage,
      source.uuid,
      mesh.userData.iris?.blockEntityId,
      mesh.userData.irisEntityId,
      mesh.userData.iris?.entityId,
      mesh.userData.irisBlockId,
      !!inst.isInstancedMesh,
      !!inst.instanceColor,
      !!mesh.geometry.attributes.color,
    ].join(":");
    let m = this.materials.get(key);
    if (!m) {
      const { vert, frag } = this.programs.get(stage)!;
      const uses = new Set(
        (vert + "\n" + frag)
          .replace(/\buniform\s+\w+\s+[^;{}]+;/g, "")
          .match(/\b\w+\b/g),
      );
      const uniforms: Record<string, T.IUniform> = Object.create(null);
      for (const [, names] of (vert + "\n" + frag).matchAll(
        /\buniform\s+\w+\s+([^;{}]+);/g,
      ))
        for (const part of names.split(",")) {
          const name = part.trim();
          if (uses.has(name) && /^\w+$/.test(name))
            uniforms[name] = { value: null };
        }
      uniforms.irisTint = { value: source.color };
      uniforms.irisEye = { value: state.cameraPosition };
      const vertexShader =
        precision +
        `in vec3 position,normal; in vec2 uv;
 uniform mat4 modelMatrix,viewMatrix,projectionMatrix;
 uniform vec3 irisEye,irisTint;
 #define gl_Normal normal
 #define gl_NormalMatrix transpose(inverse(mat3(viewMatrix*irisModel)))
 ${inst.isInstancedMesh ? "in mat4 instanceMatrix;" : ""}
 ${inst.instanceColor ? "in vec3 instanceColor;" : ""}
 ${mesh.geometry.attributes.color ? "in vec3 color;" : ""}
 #define irisModel (modelMatrix ${inst.isInstancedMesh ? "*instanceMatrix" : ""})
 #define gl_Vertex vec4((irisModel*vec4(position,1.)).xyz-irisEye,1.)
 #define gl_ModelViewMatrix mat4(mat3(viewMatrix))
 #define gl_ModelViewProjectionMatrix (projectionMatrix*gl_ModelViewMatrix)
 #define gl_ProjectionMatrix projectionMatrix
 #define gl_Color vec4(irisTint ${inst.instanceColor ? "*instanceColor" : ""} ${mesh.geometry.attributes.color ? "*color" : ""},1.)
 #define gl_MultiTexCoord0 vec4(uv,0.,1.)
 #define gl_MultiTexCoord1 vec4(0.,1.,0.,1.)
 ` +
        vert;
      // GLSL ES reserves gl_ identifiers even for macro definitions.
      m = new T.RawShaderMaterial({
        vertexShader: vertexShader.replace(
          /\bgl_(Normal|NormalMatrix|Vertex|ModelViewMatrix|ModelViewProjectionMatrix|ProjectionMatrix|Color|MultiTexCoord[01])\b/g,
          "iris_$1",
        ),
        fragmentShader: precision + frag,
        glslVersion: T.GLSL3,
        uniforms,
        side: source.side,
        transparent: stage === "gbuffers_water",
        depthWrite: true,
      });
      this.materials.set(key, m);
    }
    const image = source.map?.image as
      { width: number; height: number } | undefined;
    const values = {
      ...this.programs.get(stage)!.defaults,
      ...state,
      blockEntityId:
        mesh.userData.iris?.blockEntityId ?? state.blockEntityId ?? 0,
      entityId:
        mesh.userData.iris?.entityId ??
        mesh.userData.irisEntityId ??
        state.entityId,
      renderStage:
        stage === "gbuffers_hand" ? 16 : stage === "gbuffers_water" ? 17 : 8,
      atlasSize: new T.Vector2(image?.width ?? 1, image?.height ?? 1),
      mc_Entity: new T.Vector4(
        mesh.userData.irisBlockId ??
          (stage === "gbuffers_water" ? this.waterID : 0),
        0,
        0,
        0,
      ),
      irisEye: state.cameraPosition,
      irisTint: source.color ?? new T.Color(),
      irisAlbedo: source.map ?? this.white,
      alphaTestRef: source.alphaTest,
      normals: source.normalMap ?? state.normals ?? this.flat,
      specular:
        (source as T.MeshPhysicalMaterial).specularIntensityMap ??
        state.specular ??
        this.matte,
      tex: source.map ?? this.white,
      gcolor:
        stage !== "gbuffers_water" ? (source.map ?? this.white) : state.gcolor,
      gtexture: source.map ?? this.white,
      lightmap: state.lightmap ?? this.lamp,
      ...state.irisImages?.global,
      ...state.irisImages?.gbuffers,
      ...(stage === "shadow" ? state.irisImages?.shadow : {}),
    };
    for (const [name, u] of Object.entries(m.uniforms)) {
      if (
        !Object.hasOwn(values, name) ||
        values[name as keyof typeof values] == null
      )
        throw Error(`${stage}: missing ${name}`);
      u.value = values[name as keyof typeof values];
    }
    return m;
  }
  draw(
    r: T.WebGLRenderer,
    scene: T.Scene,
    camera: T.PerspectiveCamera,
    base: T.WebGLRenderTarget,
    state: Record<string, any>,
    afterShadow: () => void,
  ) {
    const saved = new Map<T.Mesh, T.Material>(),
      bg = scene.background;
    const arms = new Set<T.Object3D>();
    const terrainMeshes = new Set<T.Object3D>(),
      waterMeshes = new Set<T.Object3D>();
    const drawOpaque = () => {
      r.setRenderTarget(base);
      select(
        scene,
        (o) =>
          !arms.has(o) &&
          !waterMeshes.has(o) &&
          (!this.terrain || !terrainMeshes.has(o)),
        () => r.render(scene, camera),
      );
      this.terrain?.render(
        r,
        scene,
        camera,
        base,
        new Map([[0, base.texture]]),
        (o) => terrainMeshes.has(o),
      );
    };
    const level = Math.round(
      255 *
        (0.16 +
          0.84 * Math.max(0, Math.sin((state.worldTime * Math.PI) / 12000))),
    );
    if (this.lamp.image.data![0] !== level) {
      this.lamp.image.data!.fill(level, 0, 3);
      this.lamp.needsUpdate = true;
    }
    let sun: T.DirectionalLight | undefined;
    scene.traverseVisible((obj) => {
      if (obj instanceof T.DirectionalLight) sun = obj;
      if (
        obj instanceof T.Mesh &&
        !Array.isArray(obj.material) &&
        !obj.material.isShaderMaterial &&
        (!obj.material.transparent ||
          obj.userData.irisStage === "gbuffers_water") &&
        !(obj instanceof T.SkinnedMesh) &&
        obj.userData.irisStage !== false
      ) {
        saved.set(obj, obj.material);
        const image = obj.material.map?.image;
        if (!state.atlasSize && image?.width && image?.height)
          state.atlasSize = new T.Vector2(image.width, image.height);
        if (this.water && obj.userData.irisStage === "gbuffers_water")
          waterMeshes.add(obj);
      }
    });
    if (sun) {
      const light = sun
        .getWorldPosition(new T.Vector3())
        .sub(sun.target.getWorldPosition(new T.Vector3()))
        .transformDirection(camera.matrixWorldInverse)
        .multiplyScalar(100);
      state.sunPosition ??= light;
      state.shadowLightPosition ??= light;
      state.moonPosition ??= light.clone().negate();
    }
    state.upPosition = new T.Vector3(0, 1, 0)
      .transformDirection(camera.matrixWorldInverse)
      .multiplyScalar(100);
    if (!this.shadow) this.props.apply(state);
    try {
      if (this.shadow) {
        if (!sun) throw Error("shadow: missing directional light");
        const c = this.sun;
        c.position
          .subVectors(
            sun.getWorldPosition(new T.Vector3()),
            sun.target.getWorldPosition(new T.Vector3()),
          )
          .setLength(90)
          .add(camera.position);
        c.lookAt(camera.position);
        c.updateMatrixWorld();
        state.shadowProjection = c.projectionMatrix;
        state.shadowProjectionInverse = c.projectionMatrixInverse;
        state.shadowModelViewInverse = c.matrixWorld;
        state.shadowModelView = c.matrixWorldInverse;
        if (
          [...this.programs.values()].some((p) =>
            /sampler2DShadow\s+shadowtex/.test(p.frag),
          )
        )
          this.shadow.depthTexture!.compareFunction = T.LessEqualCompare;
        state.shadowtex1 = state.shadowtex0 = this.shadow.depthTexture;
        this.programs.get("shadow")!.outputs.forEach((id, i) => {
          state["shadowcolor" + id] = this.shadow!.textures[i];
          if (id === 0) state.shadowcolor = state.shadowcolor0;
        });
        this.props.apply(state);
        scene.background = null;
        const hidden: T.Object3D[] = [];
        try {
          scene.traverseVisible((o) => {
            if (
              o instanceof T.Mesh &&
              (waterMeshes.has(o) ||
                !saved.has(o) ||
                o.userData.irisStage === "gbuffers_hand")
            )
              hidden.push(o);
          });
          hidden.forEach((o) => (o.visible = false));
          for (const [obj] of saved)
            if (obj.visible)
              obj.material = this.material(obj, "shadow", {
                ...state,
                cameraPosition: c.position,
              });
          r.setRenderTarget(this.shadow);
          r.render(scene, c);
        } finally {
          hidden.forEach((o) => (o.visible = true));
          scene.background = bg;
        }
      }
      afterShadow();
      for (const [obj, original] of saved) {
        obj.material = original;
        if (waterMeshes.has(obj)) continue;
        let stage =
          obj.userData.irisStage === "gbuffers_water" || !obj.userData.irisStage
            ? "gbuffers_terrain"
            : obj.userData.irisStage;
        if (obj.userData.iris?.category === "entity")
          stage = "gbuffers_entities";
        const chain = [
          "gbuffers_entities",
          "gbuffers_textured_lit",
          "gbuffers_textured",
          "gbuffers_basic",
        ];
        if (chain.includes(stage)) {
          const resolved = chain
            .slice(chain.indexOf(stage))
            .find(
              (k) => this.pack.hasPair(k) && this.pack.enabled(k, this.options),
            );
          if (!resolved) throw Error(stage + ": no fallback pair");
          stage = resolved;
          if (!this.programs.has(stage)) {
            const shader = program(this.pack, stage, this.options);
            if (
              shader.outputs.join() !== "0" &&
              shader.outputs.join() !== this.terrain?.outputs.join()
            )
              throw Error(stage + ": incompatible MRT");
            this.programs.set(stage, shader);
          }
          if (this.programs.get(stage)!.outputs.join() !== "0")
            terrainMeshes.add(obj);
        }
        if (this.hand && stage === "gbuffers_hand") arms.add(obj);
        if (stage === "gbuffers_terrain") terrainMeshes.add(obj);
        if (this.programs.has(stage) && stage.startsWith("gbuffers_"))
          obj.material = this.material(obj, stage, state);
      }
      drawOpaque();
      if (this.hand) {
        const buffers = new Map([[0, base.texture]]);
        this.terrain?.outputs.forEach((id, i) =>
          buffers.set(id, this.terrain!.target.textures[i]),
        );
        this.hand.render(
          r,
          scene,
          camera,
          this.terrain?.target ?? base,
          buffers,
          (o) => arms.has(o),
        );
      }
    } finally {
      for (const [obj, original] of saved) obj.material = original;
      scene.background = bg;
    }
  }
  drawWater(
    r: T.WebGLRenderer,
    scene: T.Scene,
    camera: T.Camera,
    base: T.WebGLRenderTarget,
    buffers: Map<number, T.Texture>,
    state: Record<string, any>,
  ) {
    if (!this.water) return;
    const inputs = { ...state };
    for (const [id, t] of buffers) {
      inputs["colortex" + id] = t;
      if (id === 0) inputs.gcolor = t;
      if (id >= 4 && id <= 7) inputs["gaux" + (id - 3)] = t;
    }
    const saved = new Map<T.Mesh, T.Material>();
    try {
      scene.traverseVisible((o) => {
        if (
          o instanceof T.Mesh &&
          o.userData.irisStage === "gbuffers_water" &&
          !Array.isArray(o.material) &&
          !o.material.isShaderMaterial &&
          !(o instanceof T.SkinnedMesh)
        ) {
          saved.set(o, o.material);
          o.material = this.material(o, "gbuffers_water", inputs);
        }
      });
      this.water.render(
        r,
        scene,
        camera,
        this.hand?.target ?? this.terrain?.target ?? base,
        buffers,
        (o) => o instanceof T.Mesh && saved.has(o),
      );
      state.depthtex0 = this.water.target.depthTexture;
    } finally {
      for (const [o, m] of saved) o.material = m;
    }
  }
  dispose() {
    this.terrain?.dispose();
    this.water?.dispose();
    this.hand?.dispose();
    this.white.dispose();
    this.lamp.dispose();
    this.matte.dispose();
    this.flat.dispose();
    this.shadow?.dispose();
    for (const m of this.materials.values()) m.dispose();
  }
}
