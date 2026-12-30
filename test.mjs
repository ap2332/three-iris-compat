import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { zipSync, strToU8 } from "fflate";
import { ShaderPack } from "./src/pack.ts";
import { catalog } from "./catalog.mjs";
const data = zipSync({
  "wrapper/shaders/composite.fsh": strToU8(`#include "options.glsl"
#if defined(EXTRA)
/* RENDERTARGETS:0,12 */
#else
/* DRAWBUFFERS:0 */
#endif
void main(){gl_FragColor=vec4(1.0);}`),
  "wrapper/shaders/options.glsl": strToU8("#define EXTRA\n"),
  "wrapper/shaders/shaders.properties": strToU8(
    "profile.Base=EXTRA\nprofile.Lite=profile.Base !EXTRA",
  ),
});
test("Conditional outputs, profile inheritance and option validation", () => {
  const p = new ShaderPack(data);
  assert.deepEqual(p.program("composite").outputs, [0, 12]);
  assert.deepEqual(p.program("composite", p.profile("Lite")).outputs, [0]);
  assert.throws(() => p.program("composite", { EXTRA: "other" }));
});
const call = async (handle, path) => {
  let body;
  const res = {
    statusCode: 200,
    setHeader() {},
    end(b) {
      body = b;
    },
  };
  await handle({ method: "GET", headers: {}, url: "/api/iris/" + path }, res);
  return [res.statusCode, body];
};
test("CurseForge mock: key isolation, permissions and integrity", async () => {
  let allow = true,
    corrupt = false,
    downloads = 0;
  const handle = catalog({
    key: "fixture",
    request: async (url, { headers }) => {
      if (String(url).startsWith("https://edge.forgecdn.net/")) {
        downloads++;
        assert(!headers["x-api-key"]);
        return new Response(corrupt ? "bad" : data);
      }
      assert.equal(headers["x-api-key"], "fixture");
      const p = {
        id: 7,
        links: { websiteUrl: "https://www.curseforge.com/" },
        gameId: 432,
        classId: 6552,
        allowModDistribution: allow,
      };
      return Response.json({
        data: url.includes("/search")
          ? [p]
          : url.includes("/files")
            ? [
                {
                  isAvailable: true,
                  fileName: "demo.zip",
                  downloadUrl: "https://edge.forgecdn.net/file.zip",
                  hashes: [
                    {
                      algo: 1,
                      value: createHash("sha1").update(data).digest("hex"),
                    },
                  ],
                },
              ]
            : p,
      });
    },
  });
  assert.equal(
    JSON.parse((await call(handle, "search?source=curseforge"))[1])[0].id,
    7,
  );
  const path = "zip?source=curseforge&id=7";
  assert.deepEqual((await call(handle, path))[1], Buffer.from(data));
  corrupt = true;
  assert.equal((await call(handle, path))[0], 400);
  allow = false;
  assert.equal((await call(handle, path))[0], 400);
  assert.equal(downloads, 2);
  assert.equal((await call(catalog({ key: "" }), path))[0], 400);
});
test("Geometry-only world0 ZIP uses settings in both stages", () => {
  const files = {
    "shaders/options.glsl": strToU8("#define GAIN 1.0 // [1.0 2.0]\n"),
    "shaders/world0/gbuffers_terrain.vsh": strToU8(
      '#include "/options.glsl"\nvoid main(){gl_Position=gl_Vertex*GAIN;}',
    ),
    "shaders/world0/gbuffers_terrain.fsh": strToU8(
      '#include "/options.glsl"\nvoid main(){gl_FragColor=vec4(GAIN);}',
    ),
  };
  const p = new ShaderPack(zipSync(files));
  assert.deepEqual(p.stages, []);
  for (const ext of [".vsh", ".fsh"])
    assert.match(
      p.source("gbuffers_terrain", { GAIN: "2.0" }, ext).code,
      /2\.0/,
    );
  delete files["shaders/world0/gbuffers_terrain.vsh"];
  assert.throws(() => new ShaderPack(zipSync(files)), /No fullscreen/);
});

import { fast, expression } from "./src/macros.ts";
import { Properties } from "./src/uniforms.ts";
import { promote } from "./src/es.ts";
test("macro scopes, nested calls, precedence and inactive branches", () => {
  assert.equal(
    fast(`#define ADD(a,b) (a+b)
#define THREE 3
#ifdef WRONG
#error inactive
#elif defined(THREE) && ((THREE<<1)==6) && !defined WRONG
ADD(THREE,
ADD(2,1))
#else
#error inactive
#endif
#undef THREE
#ifndef THREE
ok
#endif`),
    "(3+(2+1))\nok",
  );
  assert.equal(expression("1 + 2 * 4 == 9 && (8 >> 1) == 4"), true);
  assert.throws(() => fast("#if 1\nX"), /endif/);
  assert.throws(() => fast("#error bad"), /bad/);
});
test("stage conditions depend on selected settings; cache is isolated", () => {
  const p = new ShaderPack(data);
  p.properties["program.composite.enabled"] = "EXTRA && !false";
  assert.equal(p.enabled("composite"), true);
  assert.equal(p.enabled("composite", { EXTRA: "false" }), false);
  p.program("composite");
  p.program("composite", { EXTRA: "false" });
  assert.equal(p.cache.size, 2);
  assert.deepEqual(p.program("composite").outputs, [0, 12]);
});
test("properties bind vectors and matrix components, isolate unsupported and cyclic inputs", () => {
  const p = new Properties({
    "variable.float.t": "frameCounter % 2",
    "uniform.vec2.jitter": "vec2(if(t==0,0.5,-0.5)/width, m.1.0)",
    "uniform.float.level": "smooth(1, brightness, 2, 2)",
    "uniform.float.loop": "loop",
    "uniform.float.bad": "unknown(3)",
  });
  const a = {
    frameCounter: 1,
    width: 4,
    m: { elements: [0, 0, 0, 0, 7] },
    brightness: 0,
    frameTime: 1,
  };
  p.apply(a);
  assert.deepEqual(a.jitter.toArray(), [-0.125, 7]);
  assert.equal(a.level, 0);
  assert(!("loop" in a));
  assert(!("bad" in a));
  const b = { brightness: 1, frameTime: 1 };
  p.apply(b);
  assert(b.level > 0 && b.level < 1);
});
test("desktop GLSL promotions preserve scientific literals and defer uniforms", () => {
  const s = promote(
    "uniform float clock;\nfloat phase=clock*0.2;\nvoid main(){vec3 v;v=4e-1 * v;}",
  );
  assert.match(s, /4e-1 \* v/);
  assert.match(s, /main\(\)\{phase=clock/);
});

import { plan, skyClock } from "./src/graph.ts";
const pass = (id, ...reads) => ({ stage: "composite", outputs: [id], reads });
test("reuse only after last read, including aliases, current-frame writes and presentation", () => {
  const slots = plan(
    [pass(4), pass(0), pass(2, "gaux1"), pass(3), pass(1)],
    [0],
    false,
  ).map((x) => x.slot);
  assert.deepEqual(slots, [0, 1, 2, 0, 0]);
  const frame = plan(
    [pass(0, "colortex9"), pass(9), pass(9, "colortex9")],
    [0],
    false,
  );
  assert.deepEqual(
    frame.map((x) => x.history),
    [[], [], [9]],
  );
  const d = { ...pass(5), stage: "deferred" };
  assert.notEqual(
    plan([d, { ...d, outputs: [6] }, pass(0)], [0], true)[1].slot,
    0,
  );
});
test("world clock wraps at day boundaries", () => {
  assert.equal(skyClock(6000).sunAngle, 0.25);
  assert.equal(skyClock(18000).sunAngle, 0.75);
  assert.equal(skyClock(-1).worldTime, 23999);
  assert.equal(skyClock(24000).worldDay, 1);
});
test("conditional properties keep payloads and honor overrides", () => {
  const p = new ShaderPack(
    zipSync({
      "shaders/shaders.properties": strToU8(
        "#if QUALITY == -1\nprogram.shadow.enabled=false\n#elif QUALITY == 2\nuniform.float.q=QUALITY\n#endif",
      ),
      "shaders/final.fsh": strToU8(
        "#define QUALITY 2 // [-1 2]\nvoid main(){}",
      ),
    }),
  );
  assert.equal(p.enabled("shadow"), true);
  assert.equal(p.propertiesFor()["uniform.float.q"], "QUALITY");
  assert.equal(p.enabled("shadow", { QUALITY: "-1" }), false);
  assert.equal(p.enabled("shadow"), true);
});
import { scalarDefaults } from "./src/es.ts";
test("desktop literal defaults keep false and zero and reject conflicting stages", () => {
  const d = Object.create(null);
  assert.equal(
    scalarDefaults(
      "uniform float fog=1e-2; uniform bool wet=false; uniform int count=0;",
      d,
    ),
    "uniform float fog; uniform bool wet; uniform int count;",
  );
  assert.deepEqual({ ...d }, { fog: 0.01, wet: false, count: 0 });
  assert.throws(
    () => scalarDefaults("uniform float fog=1.;", d),
    /Conflicting/,
  );
});
test("LOD with nested UV and explicit numeric arguments", () => {
  const input =
    "vec4 f(int n,float w){return vec4(w);} void main(){vec4 a=f(1,2);vec4 b=textureLod(s,mix(uv,vec2(.5),t),0);}";
  assert.match(promote(input), /f\(1,2\.0\).*t\),0\.0\)/);
});
test("numeric fullscreen order and effective capabilities", () => {
  const files = Object.fromEntries(
    [
      "prepare99",
      "prepare10",
      "prepare2",
      "prepare1",
      "prepare",
      "begin",
      "shadowcomp",
      "final",
      "final1",
      "prepare100",
    ].map((k) => ["shaders/" + k + ".fsh", strToU8("void main(){}")]),
  );
  const pack = new ShaderPack(
    zipSync({
      ...files,
      "shaders/shaders.properties": strToU8(
        "program.prepare1.enabled=false\nprogram.prepare2.enabled=UNKNOWN",
      ),
      "shaders/setup.csh": strToU8(""),
      "shaders/shadow.gsh": strToU8(""),
    }),
  );
  assert.deepEqual(pack.stages, [
    "begin",
    "shadowcomp",
    "prepare",
    "prepare1",
    "prepare2",
    "prepare10",
    "prepare99",
    "final",
  ]);
  const reasons = Object.fromEntries(
    pack.inventory().map((p) => [p.file, p.reason]),
  );
  assert.equal(reasons["prepare1.fsh"], "disabled");
  assert.equal(reasons["prepare2.fsh"], "unknown");
  assert.equal(reasons["setup.csh"], "unsupported");
  assert.equal(reasons["shadow.gsh"], "unsupported");
});
test("dimension selection and a property-only switch", () => {
  const input = zipSync({
    "shaders/world-1/prepare.fsh": strToU8(
      "/* DRAWBUFFERS:4 */ void main(){gl_FragColor=vec4(1.);}",
    ),
    "shaders/world0/prepare2.fsh": strToU8("void main(){}"),
    "shaders/final.fsh": strToU8("void main(){}"),
    "shaders/config.glsl": strToU8("#define ENABLE\n"),
    "shaders/shaders.properties": strToU8(
      "program.world-1/prepare.enabled=ENABLE",
    ),
  });
  const pack = new ShaderPack(input, "en_US", -1);
  assert.deepEqual(pack.stages, ["prepare", "final"]);
  assert.deepEqual(pack.source("prepare").outputs, [4]);
  assert.equal(pack.enabled("prepare", { ENABLE: "false" }), false);
  assert.deepEqual(new ShaderPack(input).stages, ["prepare2", "final"]);
});

test("numeric promotion respects blocks, signatures and unsigned vector widths", () => {
  const text = promote(`float sampleValue(float v){return v;}
  void main(){float f=1.0;{int f=1;int y=f+1;}float x=f+1;
  int k=3;float y=sampleValue(k);uvec2 z=uvec2(3u)+ivec2(k);}`);
  assert.ok(text.includes("int y=f+1;"));
  assert.ok(text.includes("float x=f+1.0;"));
  assert.ok(text.includes("sampleValue(float(k))"));
  assert.ok(text.includes("uvec2(3u)+uvec2(ivec2(k))"));
});
test("defer arrays and multiple uniform-dependent globals before the first use", () => {
  const text = promote(`uniform float t;
vec2 x[2]=vec2[2](vec2(t),vec2(1.));
float a=t,b=t*2.0;
void main(){float v=a+b;}`);
  assert.ok(text.includes("vec2 x[2];"));
  assert.ok(text.includes("float a,b;"));
  assert.ok(text.indexOf("x=vec2[2]") > text.indexOf("main()"));
  assert.ok(text.indexOf("b=t*2.0") < text.indexOf("float v="));
});
test("shadow helper parameters and gather use raw depth", () => {
  const text = promote(`uniform sampler2DShadow shadowtex0;
 float lookup(sampler2DShadow s,vec3 p){return texture(s,p);}
 void main(){vec4 v=textureGather(shadowtex0,vec2(0.5),0.2);}`);
  assert.ok(!text.includes("sampler2DShadow"));
  assert.ok(text.includes("irisCompare(s,p)"));
  assert.ok(text.includes("irisGather(shadowtex0,"));
});
test("volume byte counts, channel formats and numbered bindings", () => {
  const pack = (format, layout, n) =>
    new ShaderPack(
      zipSync({
        "shaders/shaders.properties": strToU8(
          `texture.deferred.colortex6.1=vol.dat TEXTURE_3D ${format} 2 2 2 ${layout}`,
        ),
        "shaders/final.fsh": strToU8("void main(){}"),
        "shaders/vol.dat": new Uint8Array(n),
      }),
    );
  for (const [format, layout, n] of [
    ["RGB16F", "RGB HALF_FLOAT", 48],
    ["RGB8", "RGB UNSIGNED_BYTE", 24],
    ["R8", "RED UNSIGNED_BYTE", 8],
  ]) {
    assert.equal(
      pack(format, layout, n).volumes.get("texture.deferred.colortex6.1").data
        .length,
      n,
    );
    assert.throws(() => pack(format, layout, n - 1), /Invalid volume/);
  }
  assert.throws(() => pack("RGB8", "RGB HALF_FLOAT", 24), /Invalid volume/);
});

test("retain the instance name after a struct declaration", () => {
  const code = promote(
    "struct Params {int divisor;} params; void f(uint v){v /= params.divisor;}",
  );
  assert.ok(code.includes("v /= uint(params.divisor)"));
});
