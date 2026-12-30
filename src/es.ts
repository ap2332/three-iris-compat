import { conversions } from "./types.ts";
// GLSL ES requires explicit casts for common desktop scalar promotions.
export function promote(code: string) {
  code = code
    .replace(/\btexture2DGrad(?:ARB)?\b/g, "textureGrad")
    .replace(/\btexture2DLod(?:ARB)?\b/g, "textureLod")
    .replace(/\btexelFetch2D\b/g, "texelFetch")
    .replace(/\bnoperspective\s+/g, "");
  code = deferGlobals(code).replace(/\buint\s+\w+\s*=\s*\d+(?=\s*;)/g, "$&u");
  code = code.replace(
    /for\s*\(\s*uint\s+(\w+)\s*=[^;]+;\s*\1\s*[<>]=?\s*\d+(?=\s*;)/g,
    "$&u",
  );
  if (/\b(?:float|vec[234])\s+round\s*\(/.test(code))
    code = code.replace(/\bround\b/g, "irisUserRound");
  return desktop(conversions(code));
}
// WebGL disallows global initializers which depend on uniforms.
function deferGlobals(code: string) {
  const dynamic = new Set(
    [...code.matchAll(/\buniform\s+\w+\s+([^;{}]+);/g)].flatMap((m) =>
      m[1].split(",").map((s) => s.trim().split(/\W/)[0]),
    ),
  );
  for (const m of code.matchAll(
    /\b(?:attribute|varying|in)\s+\w+\s+([^;{}()]+);/g,
  ))
    for (const name of m[1].split(",")) dynamic.add(name.trim());
  dynamic.add("gl_FragCoord");
  // Other non-const globals are not valid constant expressions either.
  for (const m of code.matchAll(
    /^[ \t]*(?:float|int|bool|[bi]?vec[234]|mat[234])\s+(\w+)\s*=/gm,
  ))
    dynamic.add(m[1]);
  const init: string[] = [];
  let depth = 0;
  code = code.replace(
    /[{}]|^[ \t]*((?:float|int|bool|[bi]?vec[234]|mat[234])\s+(\w+)(?:\s*\[\s*\w+\s*\])?)\s*=\s*([^;{}]+);/gm,
    (line, decl, name, expr) => {
      if (line === "{") depth++;
      else if (line === "}") depth--;
      else if (
        !depth &&
        (expr.match(/\w+/g)?.some((n: string) => dynamic.has(n)) ||
          /\b(?:texture\w*|dFdx|dFdy)\s*\(/.test(expr))
      ) {
        dynamic.add(name);
        init.push(name + "=" + expr + ";");
        // Keep comma-separated declarations in scope when moving assignments.
        let level = 0,
          names = "";
        for (let i = 0; i < expr.length; i++) {
          if ("([".includes(expr[i])) level++;
          if (")]".includes(expr[i])) level--;
          if (!level && expr[i] === ",") {
            const next = /^\s*(\w+)\s*=/.exec(expr.slice(i + 1));
            if (next) {
              names += "," + next[1];
              dynamic.add(next[1]);
            }
          }
        }
        return decl + names + ";";
      }
      return line;
    },
  );
  return !init.length
    ? code
    : code.replace(
        /\bvoid\s+main\s*\([^)]*\)\s*\{/,
        (m) => m + init.join("\n"),
      );
}

// GLSL ES does not accept desktop uniform initializers. Keep literal defaults per linked program.
export function scalarDefaults(
  code: string,
  defaults: Record<string, number | boolean>,
) {
  return code.replace(
    /\b(uniform\s+(bool|float|int)\s+(\w+))\s*=\s*(true|false|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?[fF]?)\s*;/g,
    (all, decl, type, name, literal) => {
      const value =
        literal === "true"
          ? true
          : literal === "false"
            ? false
            : Number(literal.replace(/[fF]$/, ""));
      if (
        (type === "bool") !== (typeof value === "boolean") ||
        (type === "int" && !Number.isInteger(value)) ||
        (typeof value === "number" && !Number.isFinite(value))
      )
        return all;
      if (Object.hasOwn(defaults, name) && defaults[name] !== value)
        throw Error("Conflicting uniform defaults: " + name);
      defaults[name] = value;
      return decl + ";";
    },
  );
}

// A WebGL texture cannot be both comparison-enabled and raw on different
// texture units. Keep the depth plane raw and lower named comparison reads.
function desktop(code: string) {
  let pre = "";
  for (const field of ["start", "end", "scale", "color", "density"]) {
    const key = "irisFog" + field;
    const match = new RegExp("\\bgl_Fog\\s*\\.\\s*" + field + "\\b", "g");
    if (match.test(code)) {
      pre += `uniform ${field === "color" ? "vec4" : "float"} ${key};\n`;
      code = code.replace(match, key);
    }
  }
  code = code.replace(/\bgl_TextureMatrix\s*\[\s*[01]\s*\]/g, "mat4(1.)");
  if (/\bfma\s*\(/.test(code) && !/\b(?:float|vec[234])\s+fma\s*\(/.test(code))
    pre += "#define fma(a,b,c) (((a)*(b))+(c))\n";
  if (/\bbitfield(?:Insert|Extract)\s*\(/.test(code))
    pre += `uint irisMask(int n){return n==32?~0u:(1u<<n)-1u;}
 uint bitfieldInsert(uint x,uint y,int i,int n){if(n==0)return x;uint m=irisMask(n)<<i;return (x&~m)|((y<<i)&m);}
 uint bitfieldExtract(uint x,int i,int n){return n==0?0u:(x>>i)&irisMask(n);}
 int bitfieldExtract(int x,int i,int n){return n==0?0:(x<<(32-i-n))>>(32-n);}\n`;
  const names = [...code.matchAll(/\bsampler2DShadow\s+(\w+)\b/g)].map(
    (m) => m[1],
  );
  if (names.length) {
    pre += `float irisCompare(highp sampler2D s,vec3 p){return step(p.z,texture(s,p.xy).r);}
 float irisCompare(highp sampler2D s,vec3 p,float lod){return step(p.z,textureLod(s,p.xy,lod).r);}
 vec4 irisCompare4(highp sampler2D s,vec3 p){return vec4(irisCompare(s,p));}\n`;
    code = code
      .replace(/\bsampler2DShadow\b/g, "sampler2D")
      .replace(
        /\b(texture|textureLod|shadow2D)(\s*\(\s*)(\w+)\b/g,
        (all, fn, space, name) =>
          names.includes(name)
            ? (fn !== "shadow2D" ? "irisCompare" : "irisCompare4") +
              space +
              name
            : all,
      );
  }
  if (/\btextureGather\s*\(/.test(code)) {
    // GLSL component order: upper left, upper right, lower right, lower left.
    pre += `vec4 irisGather(highp sampler2D s,vec2 uv,int c){
 ivec2 n=textureSize(s,0), p=ivec2(floor(uv*vec2(n)-0.5));
 return vec4(texelFetch(s,clamp(p+ivec2(0,1),ivec2(0),n-1),0)[c],
 texelFetch(s,clamp(p+ivec2(1,1),ivec2(0),n-1),0)[c],
 texelFetch(s,clamp(p+ivec2(1,0),ivec2(0),n-1),0)[c],
 texelFetch(s,clamp(p,ivec2(0),n-1),0)[c]);}
 vec4 irisGather(highp sampler2D s,vec2 uv){return irisGather(s,uv,0);}
 vec4 irisGather(highp sampler2D s,vec2 uv,float ref){return step(vec4(ref),irisGather(s,uv));}\n`;
    code = code.replace(/\btextureGather\b/g, "irisGather");
  }
  return pre + code;
}
