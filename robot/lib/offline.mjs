// 假网络：测试和 --offline 用。一张“网址 → 回什么”的表：
//   { "https://…": { "status": 200, "type": "application/atom+xml", "body": "…" } }
// 回的内容可以是 body（文字）、json（对象）、file（假数据目录里的文件）、zip（{ 文件名: 内容 }，现场打包），
// 也可以是 redirect（302 跳到别处）、error: "network" | "timeout"（连不上 / 超时）。表里没有的网址回 404。

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { makeZip } from "./zip.mjs";

export function createFakeFetch(table, { baseDir = ".", log = null } = {}) {
  const calls = [];
  async function fakeFetch(url, init = {}) {
    calls.push({ url, headers: init.headers || {} });
    if (log) log(url);
    const spec = table[url] ?? table[url.replace(/\/$/, "")] ?? null;
    if (!spec) return new Response("not found", { status: 404, headers: { "content-type": "text/plain" } });
    if (spec.error === "network") throw new TypeError("fetch failed");
    if (spec.error === "timeout") {
      const e = new Error("The operation was aborted due to timeout");
      e.name = "TimeoutError";
      throw e;
    }
    if (spec.redirect) return new Response(null, { status: spec.status || 302, headers: { location: spec.redirect } });
    let body;
    let type = spec.type;
    if (spec.json !== undefined) {
      body = JSON.stringify(spec.json);
      type ??= "application/json";
    } else if (spec.zip) {
      const files = {};
      for (const [k, v] of Object.entries(spec.zip)) files[k] = typeof v === "string" ? v : JSON.stringify(v);
      body = makeZip(files);
      type ??= "application/zip";
    } else if (spec.file) body = readFileSync(join(baseDir, spec.file));
    else if (spec.base64) body = Buffer.from(spec.base64, "base64");
    else body = spec.body ?? "";
    const headers = { "content-type": type || "text/plain", ...(spec.headers || {}) };
    return new Response(body, { status: spec.status || 200, headers });
  }
  fakeFetch.calls = calls;
  return fakeFetch;
}
