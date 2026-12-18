// 版本号：内容没变就不变；变了换成当天日期（2026.12.18），同一天再变加一位（2026.12.18.1）。
// 用日期当版本号，读者在插件页一眼看得出是哪天的东西；比较大小用规矩里的 compareVersions。

import { compareVersions } from "../rules.mjs";

export function dateVersion(date) {
  const d = new Date(date);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}.${p(d.getUTCMonth() + 1)}.${p(d.getUTCDate())}`;
}

/** 内容变了以后的新版本号：一定比 prev 大 */
export function nextVersion(prev, date) {
  const today = dateVersion(date);
  if (!prev || compareVersions(today, prev) > 0) return today;
  if (prev === today) return `${today}.1`;
  if (prev.startsWith(today + ".")) {
    const parts = prev.split(".");
    if (parts.length === 4) {
      parts[3] = String(Number(parts[3]) + 1);
      return parts.join(".");
    }
  }
  // 上一个版本比今天还“新”（钟拨过、或者是别人用的版本号）：在它后面接一位，保证往前走
  const parts = prev.split(".");
  if (parts.length < 4) return `${prev}.1`;
  parts[parts.length - 1] = String(Number(parts[parts.length - 1]) + 1);
  return parts.join(".");
}
