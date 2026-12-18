// 由检查时实际碰到的网站归纳出书库要申报的网站：一般是“*.主域名”。
// 两点要小心：
// 1. co.uk、com.cn 这类后缀本身不是一个网站，要多留一级（*.example.co.uk，不能是 *.co.uk）；
// 2. github.io、wmcloud.org 这类“很多人共用的托管域名”，*.github.io 等于放行所有人的网站，也要多留一级。
// 两张后缀表放在共用规矩 rules.mjs 里：读伴装插件时用同一份表拦“整片后缀”的申报。

import { MULTI_SUFFIXES as MULTI_LIST, SHARED_SUFFIXES, isPublicSuffix } from "../rules.mjs";

const MULTI_SUFFIXES = new Set(MULTI_LIST);

/** 一个网站名归到哪一个“主域名” */
export function siteOf(host) {
  const h = String(host || "").toLowerCase().replace(/\.$/, "");
  const labels = h.split(".");
  for (const s of SHARED_SUFFIXES) {
    if (h === s) return h;
    if (h.endsWith("." + s)) {
      const n = s.split(".").length + 1;
      return labels.slice(-n).join(".");
    }
  }
  if (labels.length >= 3 && MULTI_SUFFIXES.has(labels.slice(-2).join("."))) return labels.slice(-3).join(".");
  return labels.slice(-2).join(".");
}

/** 一组碰到的网站 → 申报写法（排好序、去重） */
export function domainsFor(hosts) {
  const set = new Set();
  for (const h of hosts) if (h) set.add("*." + siteOf(h));
  return [...set].sort();
}

/**
 * 申报的网站是不是“一整片公共后缀”（*.co.uk、*.com.cn、*.github.io……）。
 * 规矩（rules.mjs 的 domainPatternOk）现在也拦这些；这里留着，是为了在检查报告里单独说明“申报得太宽”。
 */
export function isSuffixWildcard(pattern) {
  const p = String(pattern || "").toLowerCase();
  return isPublicSuffix(p.startsWith("*.") ? p.slice(2) : p);
}
