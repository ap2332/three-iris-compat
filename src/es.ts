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
  const floats = new Set(
    [...code.matchAll(/\bfloat\s+(\w+)/g)].map((m) => m[1]),
  );
  const ints = new Set(
    [...code.matchAll(/\b(?:int|ivec[234])\s+(\w+)/g)].map((m) => m[1]),
  );
  const vectors = new Set(
    [...code.matchAll(/\bvec[234]\s+(\w+)/g)].map((m) => m[1]),
  );
  code = code.replace(
    /\b(\w+)(\.[xyzwrgba])?(\s*(?:==|!=|[<>]=?|=)\s*)(-?\d+)\b(?!\.)/g,
    (all, id, sw) =>
      ((!sw && floats.has(id)) || (sw && vectors.has(id))) && !ints.has(id)
        ? all + ".0"
        : all,
  );
  code = code.replace(/\babs\(\s*(\w+)\s*\)\s*\*\s*\d+\b(?!\.)/g, (all, id) =>
    vectors.has(id) || floats.has(id) ? all + ".0" : all,
  );
  code = code.replace(
    /(\d+\.\d+\s*\)?\s*[-+*/]\s*)([a-zA-Z_]\w*)\b(?!\s*[.(\[])/g,
    (all, left, id) =>
      ints.has(id) && !floats.has(id) ? left + "float(" + id + ")" : all,
  );
  code = code.replace(
    /(\(\s*(\w+)\s*[-+]\s*(\w+)\s*\)\s*\/\s*)([A-Za-z_]\w*)\b(?!\s*[.(\[])/g,
    (all, left, a, b, id) =>
      vectors.has(a) &&
      vectors.has(b) &&
      !ints.has(a) &&
      !ints.has(b) &&
      ints.has(id) &&
      !floats.has(id) &&
      !vectors.has(id) &&
      new RegExp("\\bint\\s+" + id + "\\b").test(code)
        ? left + "float(" + id + ")"
        : all,
  );
  const integral = new Map(
    [...code.matchAll(/\b(int|ivec[234])\s+(\w+)/g)].map((m) => [m[2], m[1]]),
  );
  code = code.replace(
    /\b(\w+)(\.[xyzwrgba]+)?(\s*[*/]\s*)([A-Za-z_]\w*)\b(?!\s*[(.\[])/g,
    (all, id, sw, op, arg) => {
      const type = integral.get(arg);
      if (
        !type ||
        ints.has(id) ||
        (!floats.has(id) && !vectors.has(id)) ||
        floats.has(arg) ||
        vectors.has(arg)
      )
        return all;
      return (
        id +
        (sw ?? "") +
        op +
        (type === "int" ? "float" : type.slice(1)) +
        "(" +
        arg +
        ")"
      );
    },
  );
  code = code.replace(
    /\(\s*(\w+)\s*-\s*(\w+)\s*\)\s*\*\s*\d+\b(?!\.)/g,
    (all, a, b) => (floats.has(a) && floats.has(b) ? all + ".0" : all),
  );
  // A loop-local index may shadow a float with the same name in another function.
  code = code.replace(
    /\bfor\s*\(\s*int\s+(\w+)[^{}]*\{[^{}]*\}/g,
    (body, index) =>
      body.replace(
        /\b(\w+)(\.[xyzwrgba]+)?(\s*[-+*/]\s*)(\w+)\b(?![.(\[])/g,
        (all, a, sw, op, b) => {
          if (b === index && (vectors.has(a) || floats.has(a)))
            return a + (sw ?? "") + op + "float(" + b + ")";
          if (a === index && floats.has(b)) return "float(" + a + ")" + op + b;
          return all;
        },
      ),
  );
  code = code.replace(
    /(?<!\.)\b(\w+)(\s*[-+]\s*)(\d+\.\d+)(\s*\)\s*\/\s*\d+\b(?!\.))?/g,
    (all, id, op, x, tail) =>
      ints.has(id) && !vectors.has(id)
        ? "float(" + id + ")" + op + x + (tail ? tail + ".0" : "")
        : all,
  );
  const floatFn = new Set(
    [...code.matchAll(/\b\w+\s+(\w+)\s*\(\s*float\s+\w+\s*\)\s*\{/g)].map(
      (m) => m[1],
    ),
  );
  for (const m of code.matchAll(
    /\b\w+\s+(\w+)\s*\(\s*(?:u?int|bool)\s+\w+\s*\)/g,
  ))
    floatFn.delete(m[1]);
  code = code
    .replace(/\b(\w+)\(\s*(\w+)\s*\)/g, (all, fn, x) =>
      floatFn.has(fn) && integral.get(x) === "int"
        ? fn + "(float(" + x + "))"
        : all,
    )
    .replace(/(?<!\.)\b(\w+)(\s*[-+]\s*)(\w+)\b(?![.(\[])/g, (all, a, op, b) =>
      integral.get(a) === "int" && floats.has(b) && !ints.has(b)
        ? "float(" + a + ")" + op + b
        : all,
    )
    .replace(/(\*\s*(\w+)\s*\*\s*)(\w+)\b(?![.(\[])/g, (all, left, a, b) =>
      floats.has(a) && integral.get(b) === "int"
        ? left + "float(" + b + ")"
        : all,
    );
  const signatures = new Map<string, string[]>();
  for (const m of code.matchAll(/\b\w+\s+(\w+)\s*\(([^(){};]*)\)\s*\{/g)) {
    const params = m[2]
      .split(",")
      .map((p) => p.trim().split(/\s+/).at(-2) ?? "");
    signatures.set(m[1], signatures.has(m[1]) ? [] : params);
  }
  code = code
    .replace(/\b(\w+)\(([^(){};]+)\)/g, (all, fn, args) => {
      const types = signatures.get(fn);
      if (!types?.length) return all;
      const parts = args.split(",");
      if (parts.length !== types.length) return all;
      return (
        fn +
        "(" +
        parts
          .map((p: string, i: number) =>
            types[i] === "float" ? p.replace(/^(\s*-?\d+)(\s*)$/, "$1.0$2") : p,
          )
          .join(",") +
        ")"
      );
    })
    .replace(
      /\b((?:min|max)\(\s*(\w+)\s*\/\s*\w+\s*,\s*)(\w+)(\s*\)\s*\+\s*\d+)\b(?!\.)/g,
      (all, left, a, b, tail) =>
        floats.has(a) && ints.has(b)
          ? left + "float(" + b + ")" + tail + ".0"
          : all,
    )
    .replace(/(\b(\w+)\s*\*\s*\2\s*\)\s*[<>]\s*\d+)\b(?!\.)/g, (all, _, id) =>
      floats.has(id) ? all + ".0" : all,
    );
  code = code.replace(
    /(\b(?:floor|ceil|round|fract)\([^;()]*\)\s*\/\s*\d+)\b(?!\.)/g,
    "$1.0",
  );
  const unsigned = new Set(
    [...code.matchAll(/\buint\s+(\w+)/g)].map((m) => m[1]),
  );
  code = code
    .replace(/\bpow\(\s*(\d+)\s*,\s*(\d+)\s*\)/g, "pow($1.0,$2.0)")
    .replace(
      /(\btextureLod\(\s*\w+,\s*(?:[^();\n]|\((?:[^();]|\([^();]*\))*\))+?,\s*)(\d+)(\s*\))/g,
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
      /(?<!\.)\b(\w+)(\.[xyzw])?(\s*(?:[*\/]|==|!=|[<>]=?)\s*)(\d+\.\d+|[a-zA-Z_]\w*)/g,
      (all, id, sw, op, rhs) =>
        ints.has(id) && id !== rhs && (floats.has(rhs) || /^\d/.test(rhs))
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
    /[{}]|^[ \t]*((?:float|int|bool|[bi]?vec[234]|mat[234])\s+(\w+))\s*=\s*([^;{}]+);/gm,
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
