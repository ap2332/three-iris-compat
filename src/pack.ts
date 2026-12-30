import { promote, scalarDefaults } from "./es.ts";
import { unzipSync, strFromU8 } from "fflate";
import preprocess, { expression } from "./macros.ts";
export type Settings = Record<string, string>;
export type Option = {
  name: string;
  values: string[];
  initial: string;
  label: string;
};
const declaration =
  /^[ \t]*(\/\/\s*)?#\s*define\s+(\w+)(?:[ \t]+([-+.\w]+))?[ \t]*(?:\/\/([^\n]*))?$/gm;
function props(text = ""): Settings {
  const pairs = text
    .replace(/\\\r?\n/g, " ")
    .split(/\r?\n/)
    .map((x) => x.trim().match(/^([^#!\s=]+)\s*=\s*(.*)$/))
    .filter((x) => x);
  return Object.fromEntries(
    pairs.map((m) => [m![1], m![2].replace(/\\u00a7/gi, "§")]),
  );
}
export class ShaderPack {
  files = new Map<string, string>();
  options = new Map<string, Option>();
  properties: Settings;
  labels: Settings;
  stages: string[];
  skipped: string[];
  images = new Map<string, Uint8Array>();
  volumes = new Map<
    string,
    { data: Uint8Array; w: number; h: number; d: number; format: string }
  >();
  noise?: Uint8Array;
  dimension: number;
  constructor(input: Uint8Array, locale = "en_US", dimension = 0) {
    if (!Number.isSafeInteger(dimension)) throw Error("Invalid dimension");
    this.dimension = dimension;
    if (input.length > 32 * 1024 ** 2) throw Error("ZIP over 32 MiB");
    let size = 0,
      count = 0;
    const entries = unzipSync(input, {
      filter(f) {
        if (
          !/(^|\/)shaders\//.test(f.name) ||
          !/\.(glsl|fsh|vsh|csh|gsh|tcs|tes|h|properties|lang|png|bin|dat)$/i.test(
            f.name,
          )
        )
          return false;
        if (
          f.name.includes("..") ||
          ++count > 5000 ||
          (size += f.originalSize) > 48 * 1024 ** 2
        )
          throw Error("Archive limits");
        return true;
      },
    });
    const root =
      Object.keys(entries)
        .find((p) => /(^|\/)shaders\//.test(p))
        ?.split("shaders/")[0] + "shaders/";
    for (const [key, data] of Object.entries(entries))
      if (key.startsWith(root) && !/\.(png|bin|dat)$/i.test(key))
        this.files.set(
          key.slice(root.length),
          strFromU8(data).replace(/\r/g, ""),
        );
    this.properties = props(this.files.get("shaders.properties"));
    this.labels = {
      ...props(this.files.get("lang/en_US.lang")),
      ...props(this.files.get(`lang/${locale}.lang`)),
    };
    const noise = this.properties["texture.noise"];
    if (noise) this.noise = entries[root + noise.replace(/^\//, "")];
    for (const [key, path] of Object.entries(this.properties)) {
      const volume =
        /^(\S+)\s+TEXTURE_3D\s+(R8|RGB8|RGB16F)\s+(\d+)\s+(\d+)\s+(\d+)\s+(RED UNSIGNED_BYTE|RGB UNSIGNED_BYTE|RGB HALF_FLOAT)$/.exec(
          path,
        );
      if (volume && /^texture\.\w+\.\w+(?:\.\d+)?$/.test(key)) {
        const [, file, format, x, y, z, pixel] = volume,
          w = +x,
          h = +y,
          d = +z;
        const data = entries[root + file.replace(/^\//, "")];
        if (!data) continue;
        if (
          Math.min(w, h, d) < 1 ||
          Math.max(w, h, d) > 512 ||
          data.length !==
            w * h * d * (format === "R8" ? 1 : format === "RGB8" ? 3 : 6) ||
          (format === "R8") !== pixel.startsWith("RED") ||
          (format === "RGB16F") !== pixel.endsWith("HALF_FLOAT")
        )
          throw Error("Invalid volume");
        this.volumes.set(key, { data, w, h, d, format });
        continue;
      }
      if (
        (!/^customTexture\.\w+$/.test(key) &&
          !/^texture\.(gbuffers|begin|shadowcomp|prepare|shadow|deferred|composite|final)\.\w+$/.test(
            key,
          )) ||
        !path.endsWith(".png")
      )
        continue;
      const data = entries[root + path.replace(/^\//, "")];
      if (data)
        this.images.set(
          key.replace(/^customTexture\./, "texture.global."),
          data,
        );
    }
    const all = [...this.files]
      .filter(([k]) => /\.(glsl|fsh|vsh|h)$/.test(k))
      .map((x) => x[1])
      .join("\n");
    const toggles = new Set(
      [...all.matchAll(/(?:#\s*ifn?def\s+|defined\s*\(?\s*)(\w+)/g)].map(
        (m) => m[1],
      ),
    );
    for (const [key, condition] of Object.entries(this.properties)) {
      if (!/^program\..+\.enabled$/.test(key)) continue;
      for (const token of condition.match(/[A-Za-z_]\w*/g) ?? [])
        if (token !== "true" && token !== "false") toggles.add(token);
    }
    for (const [, off, name, value, comment] of all.matchAll(declaration)) {
      const values = value
        ? comment
            ?.match(/\[([^\]]+)\]/)?.[1]
            .trim()
            .split(/\s+/)
        : toggles.has(name)
          ? ["false", "true"]
          : undefined;
      const initial = value ?? String(!off);
      if (
        values?.includes(initial) &&
        values.every((x) => /^[-+.\w]+$/.test(x))
      )
        this.options.set(name, {
          name,
          values,
          initial,
          label: this.labels["option." + name] || name,
        });
    }
    const prefix = `world${dimension}/`;
    const names = [...this.files.keys()].filter(
      (k) =>
        /^[^/]+\.(fsh|csh)$/.test(k.replace(prefix, "")) &&
        (!k.includes("/") || k.startsWith(prefix)),
    );
    this.stages = [
      ...new Set(
        names
          .filter((k) =>
            /^((begin|shadowcomp|prepare|composite|deferred)(?:[1-9]\d?)?|final)\.fsh$/.test(
              k.replace(prefix, ""),
            ),
          )
          .map((k) => k.replace(prefix, "").slice(0, -4)),
      ),
    ].sort((a, b) => rank(a) - rank(b));
    this.skipped = names.filter(
      (k) =>
        !this.stages.includes(k.replace(prefix, "").slice(0, -4)) ||
        k.endsWith(".csh"),
    );
    if (!this.stages.length && !this.hasPair("gbuffers_terrain"))
      throw Error("No fullscreen stages");
  }
  profile(name: string, stack: string[] = []): Settings {
    const line = this.properties["profile." + name];
    if (!line || stack.includes(name) || stack.length > 32)
      throw Error("Invalid profile: " + name);
    const out: Settings = Object.create(null);
    for (const token of line.split(/\s+/)) {
      if (token.startsWith("profile.")) {
        Object.assign(out, this.profile(token.slice(8), [...stack, name]));
        continue;
      }
      const [k, v] = token.replace(/^!/, "").split(/[:=]/);
      const val = v ?? String(!token.startsWith("!"));
      if (!this.options.get(k)?.values.includes(val))
        throw Error("Unsupported profile entry: " + token);
      out[k] = val;
    }
    return out;
  }
  private active?: { key: string; values: Settings };
  // Preserve property payloads literally. Only expand macros on directive lines.
  propertiesFor(settings: Settings = {}) {
    const key = JSON.stringify(settings);
    if (this.active?.key === key) return this.active.values;
    const raw = this.files.get("shaders.properties") ?? "";
    if (!/^\s*#if(?:def|ndef)?\b/m.test(raw)) return this.properties;
    const lines = raw.replace(/\\\n/g, " ").split("\n");
    const prefix = [
      "#define MC_VERSION 12104",
      "#define MC_RENDER_QUALITY 1.0",
    ];
    for (const [name, option] of this.options) {
      const v = Object.hasOwn(settings, name) ? settings[name] : option.initial;
      if (!option.values.includes(v)) throw Error("Invalid setting " + name);
      if (v !== "false")
        prefix.push("#define " + name + " " + (v === "true" ? "1" : v));
    }
    const directives = lines.map((line, i) =>
      /^\s*#(?:if|ifdef|ifndef|else|elif|endif|define|undef)\b/.test(line)
        ? line
        : String(i),
    );
    const selected = preprocess([...prefix, ...directives].join("\n"))
      .split("\n")
      .filter((x) => /^\d+$/.test(x))
      .map((i) => lines[+i]);
    const values = props(selected.join("\n"));
    this.active = { key, values };
    return values;
  }
  inventory(settings: Settings = {}) {
    return [...this.files.keys()].flatMap((file) => {
      const m = /^(?:(world-?\d+)\/)?(\w+)\.(vsh|fsh|csh|gsh|tes|tcs)$/.exec(
        file,
      );
      if (!m) return [];
      const [, dimension, program, stage] = m;
      const active = dimension
        ? dimension === `world${this.dimension}`
        : !this.files.has(`world${this.dimension}/` + file);
      const enabled = active
        ? this.condition(
            stage === "csh" ? program.replace(/_[a-z]$/, "") : program,
            settings,
          )
        : false;
      const reason =
        enabled === undefined
          ? "unknown"
          : !enabled
            ? "disabled"
            : !["vsh", "fsh"].includes(stage)
              ? "unsupported"
              : "discovered";
      return [{ file, program, stage, reason }];
    });
  }
  enabled(stage: string, settings: Settings = {}) {
    return this.condition(stage, settings) ?? true;
  }
  condition(stage: string, settings: Settings = {}) {
    const key = this.files.has(`world${this.dimension}/` + stage + ".fsh")
      ? `world${this.dimension}/` + stage
      : stage;
    const active = this.propertiesFor(settings);
    const condition =
      active["program." + key + ".enabled"] ??
      active["program." + stage + ".enabled"];
    if (!condition) return true;
    let unknown = false;
    const text = condition.replace(/\b[A-Za-z_]\w*\b/g, (k) => {
      const option = this.options.get(k);
      const v = ["true", "false"].includes(k)
        ? k
        : option
          ? Object.hasOwn(settings, k)
            ? settings[k]
            : option.initial
          : undefined;
      if (v === undefined) {
        unknown = true;
        return "0";
      }
      return v === "true" ? "1" : v === "false" ? "0" : v;
    });
    return unknown ? undefined : expression(text);
  }
  cache = new Map<string, { code: string; outputs: number[] }>();
  hasPair(stage: string) {
    return [".vsh", ".fsh"].every(
      (ext) =>
        this.files.has(stage + ext) ||
        this.files.has(`world${this.dimension}/` + stage + ext),
    );
  }
  source(stage: string, settings: Settings = {}, ext = ".fsh") {
    let budget = 4 * 1024 ** 2,
      includes = 0;
    const expand = (path: string, chain: string[]): string => {
      const text = this.files.get(path);
      if (
        text == null ||
        chain.includes(path) ||
        chain.length > 32 ||
        ++includes > 2048 ||
        (budget -= text.length) < 0
      )
        throw Error("Include: " + path);
      return text
        .replace(declaration, (line, off, key, value) => {
          if (!Object.hasOwn(settings, key)) return line;
          const v = settings[key];
          if (!this.options.get(key)?.values.includes(v))
            throw Error("Invalid setting " + key);
          return value
            ? "#define " + key + " " + v
            : v === "true"
              ? "#define " + key
              : "";
        })
        .replace(
          /^[ \t]*#\s*include[ \t]+["<]?([\w./-]+)[">]?[^\n]*/gm,
          (_, file) => {
            const parts = file.startsWith("/")
              ? []
              : path.split("/").slice(0, -1);
            for (const p of file.split("/"))
              if (p === "..") parts.pop();
              else if (p && p !== ".") parts.push(p);
            return expand(parts.join("/"), [...chain, path]);
          },
        );
    };
    const file = stage + ext;
    const key = JSON.stringify([file, settings]);
    const cached = this.cache.get(key);
    if (cached) return { ...cached, expand };
    const raw = expand(
      this.files.has(`world${this.dimension}/` + file)
        ? `world${this.dimension}/` + file
        : file,
      [],
    );
    const src = raw
      .replace(/^[ \t]*#\s*(version|extension)\b[^\n]*/gm, "")
      .replace(
        /\/\*\s*(DRAWBUFFERS|RENDERTARGETS)\s*:\s*([\d,\s]+)\*\//g,
        (_, kind, ids) => `\nIRIS_${kind}_${ids.replace(/\s/g, "")}\n`,
      );
    let code = preprocess(
      [
        "NONE",
        "SKY",
        "SUNSET",
        "CUSTOM_SKY",
        "SUN",
        "MOON",
        "STARS",
        "VOID",
        "TERRAIN_SOLID",
        "TERRAIN_CUTOUT_MIPPED",
        "TERRAIN_CUTOUT",
        "ENTITIES",
        "BLOCK_ENTITIES",
        "DESTROY",
        "OUTLINE",
        "DEBUG",
        "HAND_SOLID",
        "TERRAIN_TRANSLUCENT",
        "TRIPWIRE",
        "PARTICLES",
        "CLOUDS",
        "RAIN_SNOW",
        "WORLD_BORDER",
        "HAND_TRANSLUCENT",
      ]
        .map((n, i) => "#define MC_RENDER_STAGE_" + n + " " + i + "\n")
        .join("") +
        "#define MC_SHADOW_QUALITY 1.0\n#define MC_HAND_DEPTH 0.125\n#define MC_VERSION 12104\n#define MC_RENDER_QUALITY 1.0\n" +
        src +
        "\n",
    );
    const locations = [
      ...code.matchAll(/\blayout\s*\(\s*location\s*=\s*(\d+)\s*\)\s*out\b/g),
    ].map((m) => +m[1]);
    const maxLocation = Math.max(0, ...locations);
    if (maxLocation > 15) throw Error("Output location out of range");
    let outputs = Array.from({ length: maxLocation + 1 }, (_, i) => i);
    code = code.replace(
      /IRIS_(DRAWBUFFERS|RENDERTARGETS)_([\d,]+)/g,
      (_, kind, ids) => {
        outputs = ids.split(kind === "DRAWBUFFERS" ? "" : ",").map(Number);
        return "";
      },
    );
    if (stage === "final") outputs = [0];
    if (outputs.some((i) => i > 15) || new Set(outputs).size !== outputs.length)
      throw Error("Invalid MRT");
    if (this.cache.size >= 96) this.cache.clear();
    this.cache.set(key, { code, outputs });
    return { code, outputs, expand };
  }
  program(stage: string, settings: Settings = {}) {
    let { code, outputs, expand } = this.source(stage, settings);
    const defaults: Record<string, number | boolean> = Object.create(null);
    code = promote(scalarDefaults(code, defaults));
    if (/\bvarying\s+vec4\b/.test(code)) {
      const pair = stage + ".vsh",
        vertex = expand(
          this.files.has(`world${this.dimension}/` + pair)
            ? `world${this.dimension}/` + pair
            : pair,
          [],
        );
      code = code.replace(/\bvarying\s+vec4\s+(\w+)\s*;/g, (decl, name) => {
        const pass = new RegExp("\\b" + name + "\\s*=\\s*gl_Color\\s*;");
        return pass.test(vertex) ? "const vec4 " + name + "=vec4(1.0);" : decl;
      });
    }
    let vertexShader: string | undefined;
    if (
      /\b(?:flat\s+(?:in|varying)\s+|(?:varying|in)\s+(?:float|vec3|int|uint)\s+\w+\s*[,;])/.test(
        code,
      ) &&
      this.hasPair(stage)
    ) {
      const v = this.source(stage, settings, ".vsh").code;
      vertexShader =
        "precision highp float; precision highp int; precision highp sampler3D; in vec3 position; in vec2 uv;\n" +
        promote(scalarDefaults(v, defaults))
          .replace(/\buv\b/g, "irisVaryUV")
          .replace(/\btexture2D\b/g, "texture")
          .replace(/\btexture2DLod\b/g, "textureLod")
          .replace(
            /gl_ModelViewProjectionMatrix\s*\*\s*gl_Vertex\b/g,
            "vec4(position,1.)",
          )
          .replace(/\bvarying\b/g, "out")
          .replace(/\bgl_Vertex\b/g, "vec4(uv,0.,1.)")
          .replace(/\bgl_MultiTexCoord1\b/g, "vec4(0.,1.,0.,1.)")
          .replace(/\bgl_MultiTexCoord0\b/g, "vec4(uv,0.,1.)")
          .replace(/\bftransform\s*\(\s*\)/g, "vec4(position,1.)");
      code = code
        .replace(/\bvarying\b/g, "in")
        .replace(/\buv\b/g, "irisVaryUV");
    }
    const uv = new Set<string>();
    code = code
      .replace(/\b(varying|in)\s+vec2\s+(\w+)\s*;/g, (_, q, k) => {
        if (vertexShader) return _;
        uv.add(k);
        return "";
      })
      .replace(/\btexture2DLod\b/g, "textureLod")
      .replace(/\btexture2D\b/g, "texture")
      .replace(/\bgl_FragColor\b/g, "irisOut0")
      .replace(/gl_FragData\s*\[\s*(\d+)\s*\]/g, "irisOut$1")
      .replace(/(\d\.?\d*)[fF]\b/g, "$1");
    // ES does not implicitly promote integer literals in float arrays or mixed arithmetic.
    code = code.replace(/\bfloat\s*\[\d*\]\s*\([\d\s,.+-]+\)/g, (arr) =>
      arr.replace(/(?<=[(,]\s*)([+-]?\d+)(?=\s*[,)]|$)/g, "$1.0"),
    );
    let header =
      "precision highp float; precision highp int; precision highp sampler3D;precision highp sampler2D;\n";
    header += "precision highp sampler2DShadow;\n";
    if (/\bshadow2D\s*\(/.test(code)) {
      header +=
        "vec4 irisShadow(sampler2DShadow s,vec3 p){return vec4(texture(s,p));}\n";
      code = code.replace(/\bshadow2D\b/g, "irisShadow");
    }
    if (!vertexShader) header += "in vec2 irisUV;\n";
    for (const name of uv) header += `#define ${name} irisUV\n`;
    outputs.forEach((id, i) => {
      if (code.includes("irisOut" + i))
        header += `layout(location=${i}) out vec4 irisOut${i};\n`;
    });
    return {
      stage,
      outputs,
      defaults,
      vertexShader,
      fragmentShader: header + code,
    };
  }
}
function rank(n: string) {
  return (
    100 *
      [
        "begin",
        "shadowcomp",
        "prepare",
        "deferred",
        "composite",
        "final",
      ].indexOf(n.replace(/\d+$/, "")) +
    Number(n.match(/\d+$/)?.[0] || 0)
  );
}
