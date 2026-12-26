// Evaluate preprocessor expressions without JS evaluation or access to page globals.
const precedence = [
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
];
const ops = new Map(
  precedence.flatMap((s, i) => s.split(" ").map((t) => [t, i + 1] as const)),
);
function binary(a: number, t: string, b: number) {
  switch (t) {
    case "||":
      return +(!!a || !!b);
    case "^^":
      return +(!!a !== !!b);
    case "&&":
      return +(!!a && !!b);
    case "|":
      return a | b;
    case "^":
      return a ^ b;
    case "&":
      return a & b;
    case "==":
      return +(a === b);
    case "!=":
      return +(a !== b);
    case "<":
      return +(a < b);
    case ">":
      return +(a > b);
    case "<=":
      return +(a <= b);
    case ">=":
      return +(a >= b);
    case "<<":
      return a << b;
    case ">>":
      return a >> b;
    case "+":
      return a + b;
    case "-":
      return a - b;
    case "*":
      return a * b;
    case "/":
      return Math.trunc(a / b);
    case "%":
      return a % b;
    default:
      throw Error("Unexpected operator " + t);
  }
}
class Unsupported extends Error {}
export function expression(text: string) {
  const ts =
    text.match(
      /0x[\da-f]+u?|(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?[fu]?|[a-z_]\w*|\|\||&&|\^\^|==|!=|<=|>=|<<|>>|\S/gi,
    ) ?? [];
  let i = 0;
  function parse(min = 0): number {
    const token = ts[i++];
    let n: number;
    if (!token) throw new Unsupported("Missing operand " + text);
    if (token === "(") {
      n = parse();
      if (ts[i++] !== ")") throw new Unsupported("Unclosed expression " + text);
    } else if (["!", "~", "-", "+"].includes(token)) {
      const a = parse(11);
      n = token === "!" ? +!a : token === "~" ? ~a : token === "-" ? -a : a;
    } else if (/^[a-z_]/i.test(token)) n = 0;
    else {
      n = Number(
        token
          .replace(/^0x([a-f\d]+)u$/i, "0x$1")
          .replace(/^(?!0x)(.*)[fu]$/i, "$1"),
      );
      if (Number.isNaN(n)) throw new Unsupported("Bad literal");
    }
    while ((ops.get(ts[i]) ?? -1) >= min) {
      const op = ts[i++];
      n = binary(n, op, parse(ops.get(op)! + 1));
    }
    if (min === 0 && ts[i] === "?") {
      i++;
      const yes = parse();
      if (ts[i++] !== ":") throw new Unsupported("Ternary");
      const no = parse();
      n = n ? yes : no;
    }
    return n;
  }
  const result = parse();
  if (i !== ts.length) throw new Unsupported("Unknown expression " + text);
  return !!result;
}
type Macro = { body: string; args?: string[] };
export function fast(source: string) {
  const macros = new Map<string, Macro>(),
    stack: { parent: boolean; matched: boolean; otherwise: boolean }[] = [];
  let enabled = true,
    visits = 0,
    size = 0;
  function expand(s: string, blocked: string[] = []): string {
    if (blocked.length > 64) throw Error("Macro depth limit");
    const pattern = /\b[A-Za-z_]\w*\b/g;
    let cursor = 0,
      out = "",
      m;
    while ((m = pattern.exec(s))) {
      const k = m[0],
        macro = macros.get(k);
      if (!macro || blocked.includes(k)) continue;
      if (++visits > 250000) throw Error("Macro expansion limit");
      let body = macro.body;
      if (macro.args) {
        let j = pattern.lastIndex;
        while (/\s/.test(s.charAt(j))) j++;
        if (s[j] !== "(") continue;
        const params: string[] = [];
        let start = ++j,
          depth = 0;
        for (; j < s.length; j++) {
          const c = s[j];
          if (depth === 0 && (c === "," || c === ")")) {
            params.push(s.slice(start, j).trim());
            start = j + 1;
            if (c === ")") break;
          }
          if (c === "(") depth++;
          if (c === ")") depth--;
        }
        if (j === s.length) throw new Unsupported("Multiline call");
        pattern.lastIndex = j + 1;
        if (macro.args.length === 0 && params[0] === "") params.pop();
        if (params.length !== macro.args.length)
          throw Error("Invalid macro call " + k);
        const bindings = new Map(
          macro.args.map((a, i) => [a, expand(params[i], blocked)]),
        );
        body = body
          .replace(/\b[A-Za-z_]\w*\b/g, (id) => bindings.get(id) ?? id)
          .replace(/\s*##\s*/g, "");
      }
      out +=
        s.slice(cursor, m.index) +
        (/\b[A-Za-z_]\w*/.test(body) ? expand(body, [...blocked, k]) : body);
      cursor = pattern.lastIndex;
      if (out.length > 4194304) throw Error("Macro output limit");
    }
    return out + s.slice(cursor);
  }
  function condition(s: string) {
    return expression(
      expand(
        s.replace(/\bdefined\s*(?:\(\s*(\w+)\s*\)|(\w+))/g, (_, k, v) =>
          macros.has(k ?? v) ? "1" : "0",
        ),
      ),
    );
  }
  const lines = source
    .replace(/\\\r?\n/g, "")
    .replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, " ")
    .split("\n");
  const output = [];
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    const d = /^\s*#\s*(\w+)\s*(.*)$/.exec(line);
    if (!d) {
      if (enabled) {
        let value;
        for (let retry = 0; ; retry++) {
          try {
            value = expand(line);
            break;
          } catch (e) {
            if (
              !(e instanceof Unsupported) ||
              e.message !== "Multiline call" ||
              i + 1 === lines.length ||
              retry >= 128
            )
              throw e;
            line += "\n" + lines[++i];
          }
        }
        if ((size += value.length) > 4194304)
          throw Error("Source output limit");
        output.push(value);
      }
      continue;
    }
    const [, cmd, args] = d,
      top = stack.at(-1),
      arg = args.trim();
    switch (cmd) {
      case "define":
        if (enabled) {
          const m = /^(\w+)(?:\(([^)]*)\))?\s*(.*)$/.exec(arg);
          if (!m) throw new Unsupported("Malformed macro");
          macros.set(m[1], {
            args:
              m[2] === undefined
                ? undefined
                : m[2]
                    .split(",")
                    .map((x) => x.trim())
                    .filter(Boolean),
            body: m[3],
          });
        }
        break;
      case "undef":
        if (enabled) macros.delete(arg);
        break;
      case "if":
      case "ifdef":
      case "ifndef": {
        const yes: boolean =
          enabled &&
          (cmd === "if"
            ? condition(arg)
            : macros.has(arg) === (cmd === "ifdef"));
        stack.push({ parent: enabled, matched: yes, otherwise: false });
        enabled = yes;
        break;
      }
      case "else":
      case "elif":
        if (!top || top.otherwise) throw Error("Invalid #" + cmd);
        top.otherwise = cmd === "else";
        enabled =
          top.parent && !top.matched && (top.otherwise || condition(arg));
        top.matched ||= enabled;
        break;
      case "endif":
        if (!top) throw Error("Unexpected #endif");
        enabled = top.parent;
        stack.pop();
        break;
      case "line":
      case "pragma":
        break;
      case "error":
        if (enabled) throw Error(arg);
        break;
      default:
        if (enabled) throw new Unsupported("Directive " + cmd);
    }
  }
  if (stack.length) throw Error("Missing #endif");
  return output.join("\n");
}
export default fast;
