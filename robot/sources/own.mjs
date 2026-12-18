// 来源五：我们自己写的读法包（sources/reading-styles/*.json）。每个文件是一个插件文件去掉 format 和 version
// （这两项由机器人填）。读法包改的是 AI 怎么和读者说话，就算是我们自己写的，也要人工钥匙签过才上架。

import { readdirSync } from "node:fs";
import { readJson } from "../lib/files.mjs";

export async function collectOwn({ sourcesDir }) {
  const dir = sourcesDir("reading-styles");
  let files = [];
  try {
    files = readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
  } catch {
    return { ok: false, error: "sources/reading-styles 读不出来", candidates: [], notes: [] };
  }
  const candidates = files.map((f) => {
    const m = readJson(`${dir}/${f}`);
    const { id, type, name, author, description, homepage, license, readingStyle } = m || {};
    return {
      id,
      type,
      source: { kind: "own", url: `https://github.com/jinlin11234567-blip/duban-plugins/blob/main/sources/reading-styles/${f}` },
      meta: { name, author, description, homepage, license },
      body: { readingStyle },
    };
  });
  return { ok: true, candidates, notes: [] };
}
