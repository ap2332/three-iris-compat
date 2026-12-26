// Node only. Do not bundle provider credentials with the WebGL application.
import { createHash } from "node:crypto";
const mod = "https://api.modrinth.com/v2",
  curse = "https://api.curseforge.com/v1";
const agent =
  "ap2332/three-iris-compat/0.1.0 (github.com/ap2332/three-iris-compat)";
export function catalog({
  key = process.env.CURSEFORGE_API_KEY,
  request = fetch,
} = {}) {
  async function api(url) {
    const headers = { "User-Agent": agent };
    if (url.startsWith(curse + "/")) {
      if (!key) throw Error("CurseForge: server API key required");
      headers["x-api-key"] = key;
    }
    const r = await request(url, {
      headers,
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
    if (!r.ok) throw Error(`Provider HTTP ${r.status}`);
    return r.json();
  }
  return async function handle(req, res, next) {
    const { pathname, searchParams: q } = new URL(req.url, "http://localhost");
    if (!pathname.startsWith("/api/iris/")) return next();
    const json = (data) => {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(data));
    };
    try {
      if (
        req.method !== "GET" ||
        req.headers["sec-fetch-site"] === "cross-site"
      )
        throw Error("Local GET only");
      const cf = q.get("source") === "curseforge",
        term = (q.get("q") || "").slice(0, 96),
        id = q.get("id") || "";
      if (pathname === "/api/iris/search") {
        if (cf) {
          const { data } = await api(
            curse +
              "/mods/search?" +
              new URLSearchParams({
                gameId: "432",
                classId: "6552",
                searchFilter: term,
                pageSize: "12",
              }),
          );
          return json(
            data.map((p) => ({
              id: p.id,
              name: p.name,
              downloads: p.downloadCount,
              allowed: p.allowModDistribution !== false,
              page: p.links.websiteUrl,
            })),
          );
        }
        const { hits } = await api(
          mod +
            "/search?" +
            new URLSearchParams({
              query: term,
              facets: '[["project_type:shader"],["categories:iris"]]',
              limit: "12",
            }),
        );
        return json(
          hits.map((p) => ({
            id: p.project_id,
            name: p.title,
            downloads: p.downloads,
            allowed: true,
            page: "https://modrinth.com/shader/" + p.slug,
          })),
        );
      }
      if (
        pathname !== "/api/iris/zip" ||
        !(cf ? /^\d+$/ : /^[\w-]{1,72}$/).test(id)
      )
        throw Error("Invalid project");
      let url, algo, digest;
      if (cf) {
        const project = (await api(`${curse}/mods/${id}`)).data;
        if (
          project.gameId !== 432 ||
          project.classId !== 6552 ||
          project.allowModDistribution === false
        )
          throw Error("Use provider page");
        const file = (
          await api(`${curse}/mods/${id}/files?pageSize=50`)
        ).data.find(
          (x) => x.isAvailable && /\.zip$/i.test(x.fileName) && x.downloadUrl,
        );
        url = file?.downloadUrl;
        algo = "sha1";
        digest = file?.hashes.find((h) => h.algo === 1)?.value;
      } else {
        const versions = await api(
          `${mod}/project/${id}/version?loaders=%5B%22iris%22%5D`,
        );
        const file = versions
          .find((v) => v.loaders.includes("iris"))
          ?.files.filter((f) => /\.zip$/i.test(f.filename))
          .sort((a, b) => Number(b.primary) - Number(a.primary))[0];
        url = file?.url;
        algo = "sha512";
        digest = file?.hashes.sha512;
      }
      if (!url || !digest) throw Error("No permitted ZIP with checksum");
      const u = new URL(url);
      if (
        u.protocol !== "https:" ||
        u.port ||
        !(
          cf
            ? [
                "edge.forgecdn.net",
                "mediafilez.forgecdn.net",
                "media.forgecdn.net",
              ]
            : ["cdn.modrinth.com"]
        ).includes(u.hostname)
      )
        throw Error("Unknown CDN");
      const response = await request(u, {
        headers: { "User-Agent": agent },
        signal: AbortSignal.timeout(30000),
        redirect: "error",
      });
      if (!response.ok) throw Error("Download HTTP " + response.status);
      let size = 0;
      const chunks = [];
      for await (const chunk of response.body) {
        if ((size += chunk.length) > 32 * 1024 ** 2)
          throw Error("ZIP too large");
        chunks.push(chunk);
      }
      const bytes = Buffer.concat(chunks);
      if (createHash(algo).update(bytes).digest("hex") !== digest.toLowerCase())
        throw Error("Checksum mismatch");
      res.setHeader("Content-Type", "application/zip");
      res.end(bytes);
    } catch (e) {
      res.statusCode = 400;
      json({ error: e.message });
    }
  };
}
