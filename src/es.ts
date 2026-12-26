// GLSL ES requires explicit casts for common desktop scalar promotions.
export function promote(code: string) {
  code = deferGlobals(code).replace(/\buint\s+\w+\s*=\s*\d+(?=\s*;)/g, "$&u");
  code = code.replace(
    /for\s*\(\s*uint\s+(\w+)\s*=[^;]+;\s*\1\s*[<>]=?\s*\d+(?=\s*;)/g,
    "$&u",
  );
  const floats = new Set(
    [...code.matchAll(/\bfloat\s+(\w+)/g)].map((m) => m[1]),
  );
  const ints = new Set(
    [...code.matchAll(/\b(?:int|ivec[234])\s+(\w+)/g)].map((m) => m[1]),
  );
  const vectors = new Set(
    [...code.matchAll(/\bvec[234]\s+(\w+)/g)].map((m) => m[1]),
  );
  const unsigned = new Set(
    [...code.matchAll(/\buint\s+(\w+)/g)].map((m) => m[1]),
  );
  code = code
    .replace(/\bpow\(\s*(\d+)\s*,\s*(\d+)\s*\)/g, "pow($1.0,$2.0)")
    .replace(
      /(\btextureLod\(\s*\w+,\s*(?:[^();\n]|\([^()]*\))+?,\s*)(\d+)(\s*\))/g,
      "$1$2.0$3",
    )
    .replace(
      /(\b(?:round\(\w+\)|\w+)\s*[*\/]=?\s*)(\w+)\b/g,
      (all, left, right) =>
        unsigned.has(right) &&
        (left.startsWith("round(") || vectors.has(left.match(/\w+/)[0]))
          ? left + "float(" + right + ")"
          : all,
    );
  code = code.replace(/\b(\w+)(\s*[*\/]\s*)(\w+)\b/g, (all, id, op, arg) =>
    vectors.has(id) && unsigned.has(arg) ? id + op + "float(" + arg + ")" : all,
  );
  code = code.replace(
    /(\b(\w+)\s*\/=\s*)((?:max|min)\(\s*(\w+)\s*,\s*\d+)(\s*\))/g,
    (all, start, id, fn, arg, end) =>
      unsigned.has(arg) && (floats.has(id) || vectors.has(id))
        ? start + "float(" + fn + "u" + end + ")"
        : all,
  );
  code = code
    .replace(/(\bvec2\s+\w+\s*=\s*)(textureSize\([^;]+\))\s*;/g, "$1vec2($2);")
    .replace(
      /(\btextureLod\(\s*\w+\s*,\s*[\w.]+\s*,\s*)(\w+)(\s*\))/g,
      (all, start, n, end) =>
        /^\d+$/.test(n) || ints.has(n) ? start + "float(" + n + ")" + end : all,
    )
    .replace(
      /(?<![\w.])(?<![eE][+-])(\d+)(\s*[-+*/]\s*)([a-zA-Z_]\w*)/g,
      (all, n, op, v) =>
        vectors.has(v) && !ints.has(v) ? n + ".0" + op + v : all,
    )
    .replace(
      /\b(\w+)(\.[xyzwrgba]+)?(\s*[-+*/]\s*)(\d+)\b(?!\.)/g,
      (all, v, sw, op, n) =>
        vectors.has(v) && !ints.has(v) ? all + ".0" : all,
    );
  const first = new Set(
    [
      ...code.matchAll(/\b\w+\s+(\w+)\s*\(\s*float\s+\w+\s*,\s*vec[234]\s+/g),
    ].map((m) => m[1]),
  );
  code = code
    .replace(/\b(\w+)\s*\(\s*\d+(?=\s*,\s*vec[234]\s*\()/g, (all, id) =>
      first.has(id) ? all + ".0" : all,
    )
    .replace(/\bpow\([^()]*\)\s*[*\/]\s*\d+\b(?!\.)/g, "$&.0");
  const second = new Set(
    [
      ...code.matchAll(
        /\b\w+\s+(\w+)\s*\(\s*(?:vec\d|float)\s+\w+\s*,\s*float\s+\w+\s*\)/g,
      ),
    ].map((m) => m[1]),
  );
  if (/\b(?:float|vec[234])\s+round\s*\(/.test(code))
    code = code.replace(/\bround\b/g, "irisUserRound");
  return code
    .replace(/(?<![\w.])(?<![eE][+-])(\d+)(\s*[-+*\/]\s*\d+\.\d+)/g, "$1.0$2")
    .replace(/(\b\d+\.\d+\s*[*\/]\s*)(\d+)\b(?!\.)/g, "$1$2.0")
    .replace(
      /\b(\w+)(\.[xyzw])?(\s*(?:[*\/]|==|!=|[<>]=?)\s*)(\d+\.\d+|[a-zA-Z_]\w*)/g,
      (all, id, sw, op, rhs) =>
        ints.has(id) && (floats.has(rhs) || /^\d/.test(rhs))
          ? `float(${id}${sw ?? ""})${op}${rhs}`
          : all,
    )
    .replace(
      /\b(\w+)(\s*\((?:\w+|\w+\([^()]*\))\s*,\s*)(\d+)(\s*\))/g,
      (all, id, mid, n, end) =>
        second.has(id) ? id + mid + n + ".0" + end : all,
    );
}
// WebGL disallows global initializers which depend on uniforms.
function deferGlobals(code: string) {
  const dynamic = new Set(
    [...code.matchAll(/\buniform\s+\w+\s+([^;{}]+);/g)].flatMap((m) =>
      m[1].split(",").map((s) => s.trim().split(/\W/)[0]),
    ),
  );
  const init: string[] = [];
  let depth = 0;
  code = code.replace(
    /[{}]|^[ \t]*((?:float|int|bool|[bi]?vec[234]|mat[234])\s+(\w+))\s*=\s*([^;{}\n]+);/gm,
    (line, decl, name, expr) => {
      if (line === "{") depth++;
      else if (line === "}") depth--;
      else if (
        !depth &&
        expr.match(/\w+/g)?.some((n: string) => dynamic.has(n))
      ) {
        dynamic.add(name);
        init.push(name + "=" + expr + ";");
        return decl + ";";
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
