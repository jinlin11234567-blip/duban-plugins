// 来源一：我们自己做的插件，分三个文件夹，一个文件夹只放一种：
//   sources/themes          阅读主题（颜色 + 字体 + 行距），自动钥匙就能上架
//   sources/fonts           字体，要人工钥匙
//   sources/dicts           词典，要人工钥匙；文件由 builddict.mjs 做，放在单独的 dicts 分支
//   sources/reading-styles  读法包，要人工钥匙（它改的是 AI 怎么和读者说话，就算是我们自己写的也一样）
// 每个文件是一个插件文件去掉 format 和 version（这两项由机器人填）。

import { readdirSync } from "node:fs";
import { readJson } from "../lib/files.mjs";

export const OWN_DIRS = [
  { dir: "themes", type: "skin" },
  { dir: "fonts", type: "font" },
  { dir: "dicts", type: "dict" },
  { dir: "reading-styles", type: "readingStyle" },
];
const REPO_URL = "https://github.com/jinlin11234567-blip/duban-plugins/blob/main/sources";

export async function collectOwn({ sourcesFile }) {
  const candidates = [];
  const errors = [];
  for (const { dir, type } of OWN_DIRS) {
    const root = sourcesFile(dir);
    let files;
    try {
      files = readdirSync(root).filter((f) => f.endsWith(".json")).sort();
    } catch {
      errors.push(`sources/${dir} 读不出来`);
      continue;
    }
    for (const f of files) {
      let m;
      try {
        m = readJson(`${root}/${f}`);
      } catch {
        m = null;
      }
      const source = { kind: "own", url: `${REPO_URL}/${dir}/${f}` };
      if (!m || typeof m !== "object" || typeof m.id !== "string" || m.type !== type) {
        // 读不出来的文件不知道编号是什么：让整个来源算“出错了”，清单里我们自己的那些照旧，不会因为一个手误被当成“删掉了”
        errors.push(`sources/${dir}/${f} 不是正确的插件文件（这个文件夹只放 ${type}）`);
        continue;
      }
      const { id, name, author, description, homepage, license } = m;
      candidates.push({ id, type, source, meta: { name, author, description, homepage, license }, body: { [type]: m[type] }, ...(type === "font" ? { font: m.font } : {}) });
    }
  }
  return { ok: !errors.length, error: errors.join("；") || undefined, candidates, notes: [] };
}
