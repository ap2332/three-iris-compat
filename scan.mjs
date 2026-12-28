import { ShaderPack } from "./src/pack.ts";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
for (const dir of process.argv.slice(2))
  for (const file of readdirSync(dir).filter((x) => x.endsWith(".zip"))) {
    const data = readFileSync(join(dir, file));
    const row = {
      sha256: createHash("sha256").update(data).digest("hex"),
      dimension: 0,
      settings: {},
    };
    try {
      row.programs = new ShaderPack(data).inventory();
    } catch (e) {
      row.error = e.message;
      process.exitCode = 1;
    }
    console.log(JSON.stringify(row));
  }
