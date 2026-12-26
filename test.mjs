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
