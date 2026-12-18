// 来源二：EDRLab 的 OPDS 书库登记（https://edrlab.github.io/catalog-registry ）。
// 它本身是一份 OPDS 2 的“书库目录”（application/opds-registry+json），线上地址是 registry.thoriumreader.com。
// 只收：标为 open（公版 / 开放获取）的、有机器能读的 OPDS 书目地址的。公共图书馆要借书证，只有网页的读伴用不了，都不收，写进报告。
// 登记里的书库不是我们挑的，“看不出出版年份”时送人工看。

import { slugify, cleanText, clip } from "../lib/text.mjs";

export const REGISTRY_URL = "https://registry.thoriumreader.com/";
const OPDS_TYPES = ["application/opds+json", "application/atom+xml"];

export async function collectRegistry({ net }) {
  const res = await net.get(REGISTRY_URL, {
    accept: "application/opds-registry+json, application/opds+json;q=0.9, application/json;q=0.8",
    headers: { "accept-language": "zh-CN, zh;q=0.9, en;q=0.8" },
    maxBytes: 2 * 1024 * 1024,
  });
  if (!res.ok) return { ok: false, error: `书库登记取不到（${res.status || res.kind}）`, candidates: [], notes: [] };
  let j;
  try {
    j = JSON.parse(res.body.toString("utf8"));
  } catch {
    return { ok: false, error: "书库登记不是 JSON", candidates: [], notes: [] };
  }
  const notes = [];
  const candidates = [];
  for (const c of Array.isArray(j.catalogs) ? j.catalogs : []) {
    const md = c?.metadata || {};
    const title = cleanText(typeof md.title === "string" ? md.title : "");
    if (!title) continue;
    const kinds = Array.isArray(md.kind) ? md.kind : [];
    if (!kinds.includes("open")) {
      notes.push(`登记里的「${title}」是图书馆（要借书证），不收`);
      continue;
    }
    const links = Array.isArray(c.links) ? c.links : [];
    const cat = links.find((l) => l && l.rel === "catalog" && OPDS_TYPES.some((t) => String(l.type || "").startsWith(t)));
    if (!cat || typeof cat.href !== "string") {
      notes.push(`登记里的「${title}」只有网页，没有机器能读的书目，不收`);
      continue;
    }
    const slug = slugify(title, 30) || "catalog";
    const langs = Array.isArray(md.supportedLanguages) ? md.supportedLanguages.filter((x) => typeof x === "string" && /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(x)).slice(0, 10) : undefined;
    candidates.push({
      id: `library.${slug}`,
      type: "library",
      source: { kind: "opds-registry", url: REGISTRY_URL },
      meta: {
        name: clip(title, 40),
        author: "读伴插件机器人",
        description: clip(`EDRLab 书库登记里的公开书库「${title}」。`, 300),
        license: "CC0-1.0",
      },
      library: { url: cat.href, lang: langs, curated: false },
    });
  }
  return { ok: true, candidates, notes };
}
