import * as T from "three";
// Tileable, deterministic host asset. No game textures are bundled.
export function cloudMask() {
  const data = new Uint8Array(256 * 256 * 4);
  for (let y = 0; y < 256; y++)
    for (let x = 0; x < 256; x++) {
      let v = 0;
      for (let n = 8; n <= 64; n *= 2) {
        const u = (x * n) / 256,
          w = (y * n) / 256,
          i = Math.floor(u),
          j = Math.floor(w);
        const f = (a: number, b: number) =>
          (Math.imul(((a % n) + 257 * (b % n)) ^ 13579, 0x9e3779b1) >>> 0) /
          4294967296;
        const row = (b: number) =>
          T.MathUtils.lerp(f(i, b), f(i + 1, b), u - i);
        v += ((T.MathUtils.lerp(row(j), row(j + 1), w - j) - 0.5) * 8) / n;
      }
      const k = (y * 256 + x) * 4;
      data.fill(255, k, k + 3);
      data[k + 3] = v > 0.08 ? 255 : 0;
    }
  const tex = new T.DataTexture(data, 256, 256);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = T.LinearMipMapLinearFilter;
  tex.needsUpdate = true;
  return tex;
}
