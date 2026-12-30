import { Vector2, Vector3, Vector4 } from "three";
import type { Settings } from "./pack.ts";
type Read = (name: string) => number;
type Scalar = (read: Read) => number;
const functions = new Map<string, (...args: number[]) => number>([
  ["in", (n, ...args) => +args.includes(n)],
  ["between", (n, a, b) => +(a <= n && n <= b)],
  ["abs", Math.abs],
  ["equals", (a, b, tolerance) => +(Math.abs(a - b) <= tolerance)],
  ["floor", Math.floor],
  ["ceil", Math.ceil],
  ["round", Math.round],
  ["sqrt", Math.sqrt],
  ["sin", Math.sin],
  ["atan", Math.atan],
  ["random", Math.random],
  ["cos", Math.cos],
  ["min", Math.min],
  ["max", Math.max],
  ["pow", Math.pow],
  ["exp", Math.exp],
  ["log", Math.log],
  ["sign", Math.sign],
  ["frac", (x) => x - Math.floor(x)],
  ["fmod", (x, y) => x % y],
  ["clamp", (x, a, b) => Math.min(b, Math.max(a, x))],
  ["mix", (x, y, t) => x + (y - x) * t],
]);
const levels = ["||", "&&", "== !=", "< > <= >=", "+ -", "* / %"];
const ops = new Map(
  levels.flatMap((s, i) => s.split(" ").map((k) => [k, i] as const)),
);
function calc(op: string, a: number, b: number) {
  switch (op) {
    case "||":
      return +(!!a || !!b);
    case "&&":
      return +(!!a && !!b);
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
    case "+":
      return a + b;
    case "-":
      return a - b;
    case "*":
      return a * b;
    case "/":
      return a / b;
    case "%":
      return a % b;
    default:
      throw Error(op);
  }
}
let nextSmooth = 0;
function compile(
  text: string,
  type: string,
  smooth: (...p: number[]) => number,
) {
  const tokens =
    text.match(
      /[a-z_]\w*(?:\.(?:[xyzwrgba]|[0-3]\.[0-3]))?|(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?|==|!=|<=|>=|&&|\|\||\S/gi,
    ) ?? [];
  if (tokens.length > 2048) throw Error("Property expression limit");
  let i = 0;
  function expect(t: string) {
    if (tokens[i++] !== t) throw Error("Expected " + t);
  }
  function args() {
    expect("(");
    if (tokens[i] === ")") {
      i++;
      return [];
    }
    const list = [parse()];
    while (tokens[i] === ",") {
      i++;
      list.push(parse());
    }
    expect(")");
    return list;
  }
  function parse(min = 0): Scalar {
    const t = tokens[i++];
    let value: Scalar;
    if (t === "(") {
      value = parse();
      expect(")");
    } else if (t === "!" || t === "-" || t === "+") {
      const n = parse(6);
      value = (r) => (t === "!" ? +!n(r) : t === "-" ? -n(r) : n(r));
    } else if (tokens[i] === "(") {
      const params = args();
      if (t === "if" && params.length % 2) {
        value = (r) => {
          for (let j = 0; j < params.length - 1; j += 2)
            if (params[j](r)) return params[j + 1](r);
          return params.at(-1)!(r);
        };
      } else {
        const key = --nextSmooth;
        const fn =
          t === "smooth"
            ? params.length === 4
              ? smooth
              : (...a: number[]) => smooth(key, ...a)
            : functions.get(t);
        if (!fn) throw Error("Unknown function");
        value = (r) => fn(...params.map((p) => p(r)));
      }
    } else if (t && /^[a-z_]/i.test(t)) value = (r) => r(t);
    else {
      const n = Number(t);
      if (!Number.isFinite(n)) throw Error("Invalid literal");
      value = () => n;
    }
    while ((ops.get(tokens[i]) ?? -1) >= min) {
      const op = tokens[i++],
        left = value,
        right = parse(ops.get(op)! + 1);
      value = (r) => calc(op, left(r), right(r));
    }
    return value;
  }
  const count = Number(type.at(-1)) || 1;
  if (count > 1) expect(type);
  const parts = count === 1 ? [parse()] : args();
  if (parts.length !== count || tokens.length !== i)
    throw Error("Invalid expression");
  return (r: Read) => {
    const a = parts.map((x) => x(r));
    if (!a.every(Number.isFinite)) throw Error("Invalid value");
    switch (type) {
      case "vec2":
        return new Vector2(...a);
      case "vec3":
        return new Vector3(...a);
      case "vec4":
        return new Vector4(...a);
      case "int":
        return Math.trunc(a[0]);
      case "bool":
        return !!a[0];
      default:
        return a[0];
    }
  };
}
// Only resolve declared numeric dependencies. Do not evaluate JavaScript or arbitrary object paths.
export class Properties {
  private history = new Map<number, number>();
  private dt = 0;
  private smooth = (id: number, value: number, up = 1, down = up) => {
    const old = this.history.get(id) ?? value,
      duration = value > old ? up : down;
    const result =
      duration <= 0
        ? value
        : old + (value - old) * (1 - Math.exp(-this.dt / duration));
    if (Number.isFinite(result)) this.history.set(id, result);
    return result;
  };
  private programs = new Map<string, ReturnType<typeof compile>>();
  private names: string[] = [];
  constructor(props: Settings) {
    for (const [key, value] of Object.entries(props)) {
      const m = /^(uniform|variable)\.(float|int|bool|vec[234])\.(\w+)$/.exec(
        key,
      );
      if (!m) continue;
      try {
        this.programs.set(
          m[3],
          compile(value.replace(/;\s*$/, ""), m[2], this.smooth),
        );
        if (m[1] === "uniform") this.names.push(m[3]);
      } catch {
        /* Leave unsupported values unbound. */
      }
    }
  }
  apply(state: Record<string, any>) {
    this.dt = state.frameTime ?? 0;
    const memo = new Map<string, unknown>();
    const get = (name: string): any => {
      if (Object.hasOwn(state, name)) return state[name];
      if (!memo.has(name)) {
        memo.set(name, undefined);
        const v = this.programs.get(name)?.(read);
        memo.set(name, v);
      }
      return memo.get(name);
    };
    const read: Read = (path) => {
      if (path === "true") return 1;
      if (path === "false") return 0;
      const [name, c, row] = path.split(".");
      let v = get(name);
      if (row) v = v?.elements?.[+c * 4 + +row];
      else if (c) v = v?.[c];
      if (typeof v !== "number" && typeof v !== "boolean")
        throw Error("Unbound " + name);
      return +v;
    };
    for (const name of this.names) {
      try {
        const v = get(name);
        if (v !== undefined && !Object.hasOwn(state, name))
          Object.defineProperty(state, name, {
            value: v,
            enumerable: true,
            writable: true,
            configurable: true,
          });
      } catch {
        /* The renderer reports missing required inputs. */
      }
    }
  }
}
