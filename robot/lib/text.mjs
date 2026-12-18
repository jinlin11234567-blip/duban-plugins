// 文字小工具：编号、截断、纯文字、指纹。机器人产出的东西要每次一样（内容没变就不换版本），所以 JSON 的写法固定。

import { createHash } from "node:crypto";

/** 方案名 → 插件编号里的一段：只留小写字母、数字和短横线（规矩要求编号是这个样子） */
export function slugify(s, max = 40) {
  const out = String(s || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, max)
    .replace(/-+$/, "");
  return out;
}

/** 截到 n 个字以内（规矩对名字、作者、简介都有长度上限） */
export function clip(s, n) {
  const t = String(s ?? "").trim();
  return t.length > n ? t.slice(0, n - 1) + "…" : t;
}

// 控制字符和改变文字方向的隐形字符：规矩不许出现，从外面收来的文字先去掉
const BAD_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;

export function cleanText(s) {
  return String(s ?? "").replace(BAD_CHARS, "").replace(/\s+/g, " ").trim();
}

export function sha256Hex(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

/** 插件文件、状态文件统一的写法：两格缩进、末尾换行。写法固定，内容没变字节就不变 */
export function prettyJson(obj) {
  return JSON.stringify(obj, null, 2) + "\n";
}
