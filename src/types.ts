// Infer numeric conversions on expanded GLSL. Keep original source spans: comments,
// directives and line numbers must survive for the driver's diagnostics.
type Expr = { start: number; end: number; t: string };
const ranks = new Map(
  [
    "= += -= *= /=",
    "?",
    "||",
    "^^",
    "&&",
    "|",
    "^",
    "&",
    "== !=",
    "< > <= >=",
    "<< >>",
    "+ -",
    "* / %",
  ].flatMap((s, i) => s.split(" ").map((k) => [k, i + 1] as const)),
);
const integral = (t: string) => /^(?:u?int|[iu]vec[234])$/.test(t);
const floating = (t: string) =>
  /^(?:float|vec[234]|mat[234](?:x[234])?)$/.test(t);
const lift = (t: string) =>
  integral(t) ? (t.endsWith("int") ? "float" : t.slice(1)) : t;
const numeric = (t: string) => integral(t) || floating(t);
const type = (s: string) =>
  numeric(s) || /^(?:void|bool|bvec[234]|[iu]?sampler\w+)$/.test(s);
export function conversions(src: string) {
  const tokens = [
    ...src.matchAll(
      /\/\/[^\n]*|\/\*[\s\S]*?\*\/|#[^\n]*|\b0[xX][\da-fA-F]+[uU]?|(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?[uUfF]?|[a-zA-Z_]\w*|\+\+|--|&&|\|\||\^\^|<<|>>|[=!<>+*/-]=|\S/g,
    ),
  ].filter((m) => !/^#|^\/[/*]/.test(m[0]));
  const a = tokens.map((m) => m[0]);
  const env = [new Map<string, string>()],
    funcs = new Map<string, { params: string[]; ret: string }[]>(),
    fields = new Map<string, Map<string, string>>();
  const edits = new Map<number, string>();
  let i = 0,
    ret = "";
  function cast(x: Expr, to: string) {
    if (
      x.end === x.start + 1 &&
      x.t === "int" &&
      /^\d+$/.test(a[x.start]) &&
      (floating(to) || to === "uint")
    ) {
      const e = tokens[x.start].index! + a[x.start].length;
      edits.set(e, (to === "uint" ? "u" : ".0") + (edits.get(e) ?? ""));
      x.t = to === "uint" ? "uint" : "float";
      return;
    }
    const unsigned =
      (x.t === "int" && to === "uint") ||
      (x.t.startsWith("ivec") && to === "u" + x.t.slice(1));
    if (!unsigned && (!integral(x.t) || !floating(to))) return;
    const target = unsigned ? to : lift(x.t);
    const b = tokens[x.start].index!,
      e = tokens[x.end - 1].index! + a[x.end - 1].length;
    edits.set(b, target + "(" + (edits.get(b) ?? ""));
    edits.set(e, (edits.get(e) ?? "") + ")");
    x.t = target;
  }
  function join(x: Expr, y: Expr) {
    if (x.t.startsWith("uvec")) cast(y, x.t);
    if (y.t.startsWith("uvec")) cast(x, y.t);
    if (x.t === "uint" && y.t === "int") cast(y, x.t);
    if (y.t === "uint" && x.t === "int") cast(x, y.t);
    if (floating(x.t)) cast(y, x.t);
    else if (floating(y.t)) cast(x, y.t);
    return /vec|mat/.test(y.t) ? y.t : x.t || y.t;
  }
  function call(name: string, args: Expr[]) {
    if (type(name) || fields.has(name)) return name;
    const matches = (funcs.get(name) ?? []).filter(
      (f) =>
        f.params.length === args.length &&
        f.params.every(
          (p, k) =>
            !args[k].t ||
            p === args[k].t ||
            p === lift(args[k].t) ||
            (p === "uint" && args[k].t === "int"),
        ),
    );
    if (matches.length) {
      const f =
        matches.find((f) => f.params.every((p, k) => p === args[k].t)) ??
        (matches.length === 1 ? matches[0] : null);
      if (!f) return "";
      args.forEach((x, k) => cast(x, f.params[k]));
      return f.ret;
    }
    if (!args.length) return "";
    if (
      /^(min|max|clamp)$/.test(name) &&
      args.some((x) => x.t === "uint") &&
      !args.some((x) => floating(x.t))
    )
      for (const x of args) cast(x, "uint");
    if (/^(texture|texture2D|textureLod|texture2DLod)$/.test(name) && args[2])
      cast(args[2], "float");
    if (/^(dot|length|distance|determinant)$/.test(name)) return "float";
    if (/^(texture2D|texture|textureLod|texelFetch|texture2DLod)$/.test(name))
      return /Shadow/.test(args[0].t) ? "float" : "vec4";
    if (/^bitfield(Insert|Extract)$/.test(name)) return args[0].t;
    if (name === "textureSize") return "ivec2";
    if (
      /^(mod|mix|pow|smoothstep|step|sin|cos|sqrt|exp|log|floor|ceil|fract|normalize|atan|tan|round|exp2|log2)$/.test(
        name,
      ) ||
      (/^(min|max|clamp)$/.test(name) && args.some((x) => floating(x.t)))
    ) {
      for (const x of args) cast(x, "float");
      return args.find((x) => x.t.startsWith("vec"))?.t ?? "float";
    }
    if (/^(abs|min|max|clamp|sign|cross|reflect|refract)$/.test(name))
      return args[0].t;
    return "";
  }
  function expr(min = 1, depth = 0): Expr {
    if (depth > 160) throw Error("GLSL expression too deep");
    const start = i,
      s = a[i++];
    let t = "";
    if (s === "(") {
      t = expr(1, depth + 1).t;
      if (a[i] === ")") i++;
    } else if (["!", "-", "+", "~", "++", "--"].includes(s)) {
      t = expr(15, depth + 1).t;
      if (s === "!") t = "bool";
    } else if (/^\d|^\.\d/.test(s))
      t = /u$/i.test(s)
        ? "uint"
        : !/^0x/i.test(s) && /[.ef]/i.test(s)
          ? "float"
          : "int";
    else if (a[i] === "(") {
      i++;
      const args: Expr[] = [];
      while (i < a.length && a[i] !== ")") {
        args.push(expr(1, depth + 1));
        if (a[i] !== ",") break;
        i++;
      }
      if (a[i] === ")") i++;
      t = call(s, args);
    } else {
      for (let k = env.length - 1; k >= 0 && !t; k--) t = env[k].get(s) ?? "";
      if (s === "true" || s === "false") t = "bool";
    }
    while (i < a.length) {
      const op = a[i];
      if (op === ".") {
        const sw = a[i + 1];
        if (
          t === "float" &&
          /^[xrs]$/.test(sw) &&
          a[i - 1] === ")" &&
          funcs.has(s)
        ) {
          edits.set(tokens[i].index!, "/*");
          edits.set(
            tokens[i + 1].index! + 1,
            "*/" + (edits.get(tokens[i + 1].index! + 1) ?? ""),
          );
          i += 2;
          continue;
        }
        i += 2;
        if (sw === "length" && a[i] === "(" && a[i + 1] === ")") {
          t = "int";
          i += 2;
          continue;
        }
        if (fields.has(t)) t = fields.get(t)!.get(sw) ?? "";
        else if (/vec/.test(t) && sw) {
          const p = t.split("vec")[0];
          t =
            sw.length === 1
              ? p === "i"
                ? "int"
                : p === "u"
                  ? "uint"
                  : p === "b"
                    ? "bool"
                    : "float"
              : p + "vec" + sw.length;
        } else t = "";
        continue;
      }
      if (op === "[") {
        i++;
        if (a[i] !== "]") expr(1, depth + 1);
        if (a[i] === "]") i++;
        t = t.endsWith("[]")
          ? t.slice(0, -2)
          : t.startsWith("mat")
            ? "vec" + t.at(-1)
            : t.startsWith("ivec")
              ? "int"
              : t.startsWith("uvec")
                ? "uint"
                : t.startsWith("vec")
                  ? "float"
                  : "";
        continue;
      }
      if (op === "++" || op === "--") {
        i++;
        continue;
      }
      const rank = ranks.get(op);
      if (!rank || rank < min) break;
      const left = { start, end: i, t };
      i++;
      if (op === "?") {
        const yes = expr(1, depth + 1);
        if (a[i] !== ":") break;
        i++;
        t = join(yes, expr(2, depth + 1));
        continue;
      }
      const rhs = expr(rank + (rank === 1 ? 0 : 1), depth + 1);
      if (rank === 1) {
        cast(rhs, t);
        continue;
      }
      if (rank >= 6 && rank !== 11) t = join(left, rhs);
      if ((rank >= 3 && rank <= 5) || rank === 9 || rank === 10) t = "bool";
    }
    return { start, end: i, t };
  }
  const switches = new Map<number, string>();
  while (i < a.length) {
    const s = a[i],
      name = a[i + 1];
    if (s === "switch" && name === "(") {
      i++;
      switches.set(env.length + 1, expr().t);
      continue;
    }
    if (s === "case") {
      i++;
      cast(expr(), switches.get(env.length) ?? "");
      continue;
    }
    if (s === "for" && name === "(") {
      i += 2;
      continue;
    }
    if (s === "struct" && a[i + 2] === "{") {
      const f = new Map<string, string>();
      fields.set(name, f);
      i += 3;
      while (i < a.length && a[i] !== "}") {
        if (type(a[i])) f.set(a[i + 1], a[i]);
        i++;
      }
      i++;
      if (a[i] && /^[a-zA-Z_]\w*$/.test(a[i])) env.at(-1)!.set(a[i], name);
      continue;
    }
    if (s === "{") {
      env.push(new Map());
      i++;
      continue;
    }
    if (s === "}") {
      if (env.length > 1) env.pop();
      if (env.length === 1) ret = "";
      i++;
      continue;
    }
    if ((type(s) || fields.has(s)) && /^\w+$/.test(name) && name) {
      i += 2;
      if (a[i] === "(") {
        i++;
        const params: string[] = [],
          locals = new Map<string, string>();
        while (i < a.length && a[i] !== ")") {
          if ((type(a[i]) || fields.has(a[i])) && a[i] !== "void") {
            params.push(a[i]);
            locals.set(a[i + 1], a[i]);
          }
          i++;
        }
        i++;
        const list = funcs.get(name) ?? [];
        if (!list.some((f) => f.params.join() === params.join()))
          list.push({ params, ret: s });
        funcs.set(name, list);
        if (a[i] === "{") {
          i++;
          env.push(locals);
          ret = s;
        }
        continue;
      }
      let id = name;
      do {
        env.at(-1)!.set(id, s + (a[i] === "[" ? "[]" : ""));
        while (a[i] === "[") {
          while (i < a.length && a[i] !== "]") i++;
          i++;
        }
        if (a[i] === "=") {
          i++;
          cast(expr(), s);
        }
        if (a[i] !== ",") break;
        i++;
        id = a[i++];
      } while (i < a.length);
      continue;
    }
    if (s === "return" && name !== ";") {
      i++;
      cast(expr(), ret);
      continue;
    }
    if (
      [
        "if",
        "while",
        "for",
        "else",
        "const",
        "in",
        "out",
        "inout",
        "uniform",
        "varying",
        "attribute",
        "flat",
        "lowp",
        "mediump",
        "highp",
        "precision",
        "smooth",
        "centroid",
      ].includes(s) ||
      !/^\w|^[(!+-]/.test(s)
    ) {
      i++;
      continue;
    }
    expr();
  }
  let out = "",
    last = 0;
  for (const [pos, text] of [...edits].sort(([a], [b]) => a - b)) {
    out += src.slice(last, pos) + text;
    last = pos;
  }
  return out + src.slice(last);
}
