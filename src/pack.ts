import { promote } from "./es.ts";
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
  noise?: Uint8Array;
  constructor(input: Uint8Array, locale = "en_US") {
    if (input.length > 32 * 1024 ** 2) throw Error("ZIP over 32 MiB");
    let size = 0,
      count = 0;
    const entries = unzipSync(input, {
      filter(f) {
        if (
          !/(^|\/)shaders\//.test(f.name) ||
          !/\.(glsl|fsh|vsh|csh|h|properties|lang|png)$/i.test(f.name)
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
      if (key.startsWith(root) && !key.endsWith(".png"))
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
    const all = [...this.files]
      .filter(([k]) => /\.(glsl|fsh|vsh|h)$/.test(k))
      .map((x) => x[1])
      .join("\n");
    const toggles = new Set(
      [...all.matchAll(/(?:#\s*ifn?def\s+|defined\s*\(?\s*)(\w+)/g)].map(
        (m) => m[1],
      ),
    );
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
    const names = [...this.files.keys()].filter((k) =>
      /^(?:world0\/)?[^/]+\.(fsh|csh)$/.test(k),
    );
    this.stages = [
      ...new Set(
        names
          .filter((k) =>
            /^(world0\/)?((composite|deferred)\d*|final)\.fsh$/.test(k),
          )
          .map((k) => k.replace("world0/", "").slice(0, -4)),
      ),
    ].sort((a, b) => rank(a) - rank(b));
    this.skipped = names.filter(
      (k) =>
        !this.stages.includes(k.replace("world0/", "").slice(0, -4)) ||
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
  enabled(stage: string, settings: Settings = {}) {
    const key = this.files.has("world0/" + stage + ".fsh")
      ? "world0/" + stage
      : stage;
    const condition =
      this.properties["program." + key + ".enabled"] ??
      this.properties["program." + stage + ".enabled"];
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
    return unknown || expression(text);
  }
  cache = new Map<string, { code: string; outputs: number[] }>();
  hasPair(stage: string) {
    return [".vsh", ".fsh"].every(
      (ext) =>
        this.files.has(stage + ext) || this.files.has("world0/" + stage + ext),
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
      this.files.has("world0/" + file) ? "world0/" + file : file,
      [],
    );
    const src = raw
      .replace(/^[ \t]*#\s*(version|extension)\b[^\n]*/gm, "")
      .replace(
        /\/\*\s*(DRAWBUFFERS|RENDERTARGETS)\s*:\s*([\d,\s]+)\*\//g,
        (_, kind, ids) => `\nIRIS_${kind}_${ids.replace(/\s/g, "")}\n`,
      );
    let code = preprocess(
      "#define MC_VERSION 12104\n#define MC_RENDER_QUALITY 1.0\n" + src + "\n",
    );
    let outputs = [0];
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
    code = promote(code);
    if (/\bvarying\s+vec4\b/.test(code)) {
      const pair = stage + ".vsh",
        vertex = expand(
          this.files.has("world0/" + pair) ? "world0/" + pair : pair,
          [],
        );
      code = code.replace(/\bvarying\s+vec4\s+(\w+)\s*;/g, (decl, name) => {
        const pass = new RegExp("\\b" + name + "\\s*=\\s*gl_Color\\s*;");
        return pass.test(vertex) ? "const vec4 " + name + "=vec4(1.0);" : decl;
      });
    }
    let vertexShader: string | undefined;
    if (/\bflat\s+(?:in|varying)\s+/.test(code) && this.hasPair(stage)) {
      const v = this.source(stage, settings, ".vsh").code;
      vertexShader =
        "precision highp float; precision highp int; in vec3 position; in vec2 uv;\n" +
        promote(v)
          .replace(/\bvarying\b/g, "out")
          .replace(/\bgl_Vertex\b/g, "vec4(uv,0.,1.)")
          .replace(/\bgl_MultiTexCoord0\b/g, "vec4(uv,0.,1.)")
          .replace(/\bftransform\s*\(\s*\)/g, "vec4(position,1.)");
      code = code.replace(/\bvarying\b/g, "in");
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
    const floats = new Set(
      [...code.matchAll(/\b(?:float|vec[234])\s+(\w+)\b/g)].map((m) => m[1]),
    );
    code = code.replace(
      /(?<![\w.])(?<![eE][+-])(\d+)(\s*[-+*/]\s*\(?\s*)(\w+)/g,
      (whole, n, op, v) => (floats.has(v) ? n + ".0" + op + v : whole),
    );
    code = code.replace(/\bmod\(([^,()]+),\s*([+-]?\d+)\s*\)/g, "mod($1,$2.0)");
    // Promote literals only in floating-point expressions, not indices or loop bounds.
    for (const name of uv) floats.add(name);
    code = code
      .replace(
        /\b([a-zA-Z_]\w*)(\.[xyzwrgba]+)?(\s*(?:[-+*/><]|[+\-*/]?=)\s*)(\d+)\b(?!\.)/g,
        (whole, n, sw, op, x) => (floats.has(n) ? whole + ".0" : whole),
      )
      .replace(
        /\bfloat\s+(\w+)\s*=\s*(\w+\s*\*\s*\d+)\s*;/g,
        "float $1=float($2);",
      )
      .replace(
        /(?<![\w.])(?<![eE][+-])(\d+)(\s*[-+*/]\s*(?:min|max|clamp|float)\s*\()/g,
        "$1.0$2",
      )
      .replace(/(\d+\.\d+\s*[-+]\s*)(\d+)\b(?!\.)/g, "$1$2.0")
      .replace(/(\d+\.\d+\s*[-+]\s*)int\(([^()]+)\)/g, "$1float(int($2))")
      .replace(/(?<![\w.])(?<![eE][+-])(\d+)(\s*\*\s*\d+\.\d+)/g, "$1.0$2")
      .replace(/(\)\s*\*\s*)(\d+)(\s*[-+]\s*int\()/g, "$1$2.0$3");
    const ints = new Set([...code.matchAll(/\bint\s+(\w+)/g)].map((m) => m[1]));
    code = code
      .replace(
        /(\bfloat\s+\w+\s*=\s*[^;\n]*\)\s*[-+]\s*)(\w+)\s*;/g,
        (whole, expr, k) => (ints.has(k) ? expr + "float(" + k + ");" : whole),
      )
      .replace(/(\bfloat\s+\w+\s*=\s*[^;\n]*\)\s*\/\s*)(\d+)\s*;/g, "$1$2.0;")
      .replace(
        /(?<![\w.])(?<![eE][+-])(\d+)(\s*[-+]\s*)(\w+)\./g,
        (whole, n, op, k) => (floats.has(k) ? n + ".0" + op + k + "." : whole),
      )
      .replace(/(\d+\.\d+\s*[-+]\s*)int\(([^()]+)\)/g, "$1float(int($2))");
    code = code.replace(
      /(\b(\w+)\[\d+\]\s*\)\s*\/\s*)(\d+)\b(?!\.)/g,
      (whole, expr, k, d) => (floats.has(k) ? expr + d + ".0" : whole),
    );
    code = code.replace(
      /\b(max|min)\(\s*(\w+)\s*,\s*([+-]?\d+)\s*\)/g,
      (whole, fn, k, n) =>
        floats.has(k) ? fn + "(" + k + "," + n + ".0)" : whole,
    );
    let header =
      "precision highp float; precision highp int; precision highp sampler2D;\n";
    if (!vertexShader) header += "in vec2 irisUV;\n";
    for (const name of uv) header += `#define ${name} irisUV\n`;
    outputs.forEach((id, i) => {
      if (code.includes("irisOut" + i))
        header += `layout(location=${i}) out vec4 irisOut${i};\n`;
    });
    return { stage, outputs, vertexShader, fragmentShader: header + code };
  }
}
function rank(n: string) {
  return (
    (n.startsWith("deferred") ? 0 : n.startsWith("composite") ? 1000 : 2000) +
    Number(n.match(/\d+$/)?.[0] || 0)
  );
}
