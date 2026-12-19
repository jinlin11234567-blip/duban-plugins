// 来源二：我们自己挑的免费书库（sources/seeds.json）。人工挑过，都是公版书 / 开放获取，
// 所以“看不出出版年份”时不送人工看（其它来源的书库会送）。其余检查一项不少。

import { readJson } from "../lib/files.mjs";

export async function collectSeeds({ sourcesFile }) {
  const seeds = readJson(sourcesFile("seeds.json"));
  if (!seeds || !Array.isArray(seeds.libraries)) return { ok: false, error: "sources/seeds.json 读不出来", candidates: [], notes: [] };
  const candidates = seeds.libraries.map((s) => ({
    id: s.id,
    type: "library",
    source: { kind: "seed", url: s.url },
    meta: {
      name: s.name,
      author: s.author || "读伴插件机器人",
      description: s.description,
      homepage: s.homepage,
      license: "CC0-1.0",
    },
    // kind（维基文库）和 shelves（我们挑的书单）原样带进插件文件
    library: { url: s.url, lang: s.lang, curated: true, ...(s.kind ? { kind: s.kind } : {}), ...(s.shelves ? { shelves: s.shelves } : {}) },
  }));
  const notes = [...(Array.isArray(seeds.notes) ? seeds.notes : []), ...seeds.libraries.filter((s) => s.note).map((s) => `「${s.name}」：${s.note}`)];
  return { ok: true, candidates, notes };
}
