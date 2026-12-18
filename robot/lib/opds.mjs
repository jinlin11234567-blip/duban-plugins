// 读 OPDS 书目：OPDS 1（Atom XML）和 OPDS 2（JSON）读成同一个样子，给书库检查用。
// 只取检查要用的：导航链接、书（书名、作者、年份、语言、下载链接）、搜索、有没有声明“要登录”。

import { kid, kids, parseXml, textOf } from "./xml.mjs";

/** 加密锁（DRM）的类型：下载链接是这些、或者“间接获取”要经过这些的，读伴打不开 */
export const LOCK_TYPES = [
  "application/vnd.readium.lcp.license.v1.0+json",
  "application/vnd.readium.license.status.v1.0+json",
  "application/vnd.adobe.adept+xml",
  "application/x-adobe-adept",
  "application/vnd.librarysimplified.findaway.license+json",
  "application/vnd.librarysimplified.axisnow+json",
  "application/audiobook+lcp",
  "application/pdf+lcp",
  "application/x-mobi8-ebook-drm",
];

/** 要先登录拿“令牌”的类型 */
const TOKEN_TYPES = ["application/vnd.librarysimplified.bearer-token+json"];

/** 读伴能收的格式（顺序就是读伴挑的顺序：先 EPUB、再 PDF、再 TXT） */
export const BOOK_TYPES = { "application/epub+zip": "epub", "application/pdf": "pdf", "text/plain": "txt" };

const AUTH_REL = "http://opds-spec.org/auth/document";
const AUTH_TYPES = ["application/opds-authentication+json", "application/vnd.opds.authentication.v1.0+json"];

function baseType(t) {
  return String(t || "").split(";")[0].trim().toLowerCase();
}

function abs(href, base) {
  try {
    return new URL(href, base).href;
  } catch {
    return null;
  }
}

function isAuthLink(l) {
  return l.rel.includes(AUTH_REL) || AUTH_TYPES.includes(baseType(l.type));
}

/** 是不是“去下一层书目”的链接 */
function isCatalogType(t) {
  const s = String(t || "").toLowerCase();
  if (s.includes("type=entry")) return false;
  return s.includes("profile=opds-catalog") || baseType(s) === "application/atom+xml" || baseType(s) === "application/opds+json";
}

/** 一个下载链接是哪一种：open:epub / open:pdf / open:txt / locked / paid / sample / other */
export function acquisitionKind(a) {
  const rel = a.rel.find((r) => r.startsWith("http://opds-spec.org/acquisition")) || "";
  if (/\/(sample|preview)$/.test(rel)) return "sample";
  const types = [baseType(a.type), ...a.indirect.map(baseType)];
  if (types.some((t) => LOCK_TYPES.includes(t))) return "locked";
  if (types.some((t) => TOKEN_TYPES.includes(t))) return "paid";
  if (/\/(buy|borrow|subscribe)$/.test(rel)) return "paid";
  const fmt = BOOK_TYPES[baseType(a.type)];
  return fmt ? "open:" + fmt : "other";
}

// —— 年份：判断“是不是近 50 年的新书” ——

function yearIn(s) {
  const m = String(s || "").match(/\b(1[0-9]{3}|20[0-9]{2})\b/);
  return m ? Number(m[1]) : null;
}

/**
 * 从简介里猜出版年份（书目没写出版年份时）：先找“published in 1813”，再找作者生卒年“1775-1817”取卒年。
 * 古腾堡的书目里 published 是电子版上线的日子，不是出版年份，所以 Atom 的 <published> 一律不用。
 */
export function yearFromText(s) {
  const t = String(s || "");
  const pub = t.match(/\bpublished in (1[0-9]{3}|20[0-9]{2})\b/i) || t.match(/(1[0-9]{3}|20[0-9]{2})\s*年(?:出版|初版|刊行)/);
  if (pub) return Number(pub[1]);
  const life = t.match(/\b(1[0-9]{3}|20[0-9]{2})\s*[-–—]\s*(1[0-9]{3}|20[0-9]{2})\b/);
  if (life && Number(life[2]) > Number(life[1]) && Number(life[2]) - Number(life[1]) < 120) return Number(life[2]);
  const open = t.match(/\b(1[0-9]{3}|20[0-9]{2})\s*[-–—]\s*(?=[^0-9]|$)/);
  if (open) return Number(open[1]) + 30;
  return null;
}

// —— OPDS 1 ——

function atomLinks(el, base) {
  return kids(el, "link").map((l) => {
    const indirect = [];
    const walk = (n) => {
      for (const c of kids(n, "indirectAcquisition")) {
        if (c.attrs.type) indirect.push(c.attrs.type);
        walk(c);
      }
    };
    walk(l);
    const len = Number(l.attrs.length);
    return {
      href: abs(l.attrs.href || "", base),
      rel: String(l.attrs.rel || "").split(/\s+/).filter(Boolean),
      type: l.attrs.type || "",
      title: l.attrs.title || "",
      length: Number.isFinite(len) && len > 0 ? len : null,
      indirect,
    };
  }).filter((l) => l.href);
}

function parseAtom(root, base) {
  const links = atomLinks(root, base);
  const navigation = [];
  const publications = [];
  const entries = root.local === "entry" ? [root] : kids(root, "entry");
  for (const e of entries) {
    const elinks = atomLinks(e, base);
    const title = textOf(kid(e, "title"));
    const acq = elinks.filter((l) => l.rel.some((r) => r.startsWith("http://opds-spec.org/acquisition")));
    if (acq.length) {
      const issued = kids(e, "issued")[0] || e.children.find((c) => c.name === "dc:date") || null;
      const summary = textOf(kid(e, "summary")) + " " + textOf(kid(e, "content"));
      publications.push({
        title,
        authors: kids(e, "author").map((a) => textOf(kid(a, "name"))).filter(Boolean),
        issuedYear: yearIn(textOf(issued)),
        summary: summary.trim(),
        lang: textOf(kid(e, "language")) || null,
        acquisitions: acq,
      });
    } else {
      const nav = elinks.find((l) => isCatalogType(l.type) && !l.rel.includes("alternate")) || elinks.find((l) => isCatalogType(l.type));
      if (nav) navigation.push({ href: nav.href, title, rel: nav.rel, type: nav.type, summary: textOf(kid(e, "summary")) + " " + textOf(kid(e, "content")) });
    }
  }
  return {
    kind: "opds1",
    title: textOf(kid(root, "title")),
    links,
    navigation,
    publications,
    auth: links.some(isAuthLink),
    search: links.find((l) => l.rel.includes("search"))?.href || null,
    next: links.find((l) => l.rel.includes("next"))?.href || null,
  };
}

// —— OPDS 2 ——

function arr(v) {
  return v == null ? [] : Array.isArray(v) ? v : [v];
}

function jsonLinks(list, base) {
  return arr(list)
    .filter((l) => l && typeof l === "object" && typeof l.href === "string")
    .map((l) => {
      const indirect = [];
      const walk = (xs) => {
        for (const x of arr(xs)) {
          if (x && typeof x === "object") {
            if (x.type) indirect.push(String(x.type));
            walk(x.child);
          }
        }
      };
      walk(l.properties?.indirectAcquisition);
      const len = Number(l.length ?? l.properties?.length);
      // 带模板的网址（{?query}）去掉模板部分，只为知道它在哪个网站
      const href = l.templated ? l.href.replace(/\{[^}]*\}/g, "") : l.href;
      return {
        href: abs(href, base),
        rel: arr(l.rel).map(String),
        type: String(l.type || ""),
        title: String(l.title || ""),
        length: Number.isFinite(len) && len > 0 ? len : null,
        indirect,
      };
    })
    .filter((l) => l.href);
}

function str(v) {
  if (typeof v === "string") return v;
  if (v && typeof v === "object") {
    if (typeof v.name === "string") return v.name;
    if (typeof v.name === "object") return str(v.name);
    const first = Object.values(v).find((x) => typeof x === "string");
    return first || "";
  }
  return "";
}

function parseJsonFeed(j, base) {
  const links = jsonLinks(j.links, base);
  const navigation = [];
  const publications = [];
  const takeNav = (list) => {
    for (const l of jsonLinks(list, base)) navigation.push({ href: l.href, title: l.title, rel: l.rel, type: l.type, summary: "" });
  };
  const takePubs = (list) => {
    for (const p of arr(list)) {
      if (!p || typeof p !== "object") continue;
      const md = p.metadata || {};
      const plinks = jsonLinks(p.links, base);
      const acq = plinks.filter((l) => l.rel.some((r) => r.startsWith("http://opds-spec.org/acquisition")));
      publications.push({
        title: str(md.title),
        authors: arr(md.author).map(str).filter(Boolean),
        issuedYear: yearIn(md.published),
        summary: str(md.description),
        lang: arr(md.language).map(String)[0] || null,
        acquisitions: acq,
      });
    }
  };
  takeNav(j.navigation);
  takePubs(j.publications);
  for (const g of arr(j.groups)) {
    if (g && typeof g === "object") {
      takeNav(g.navigation);
      takePubs(g.publications);
      // 只露出几本、要点进去看全部的分组：它自己的 self 链接也算一个可以去的地方
      const self = jsonLinks(g.links, base).find((l) => l.rel.includes("self"));
      if (self) navigation.push({ href: self.href, title: str(g.metadata?.title), rel: ["subsection"], type: self.type, summary: "" });
    }
  }
  return {
    kind: "opds2",
    title: str(j.metadata?.title),
    links,
    navigation,
    publications,
    auth: links.some(isAuthLink) || Array.isArray(j.authentication),
    search: links.find((l) => l.rel.includes("search"))?.href || null,
    next: links.find((l) => l.rel.includes("next"))?.href || null,
  };
}

/**
 * 解析一份书目。返回 { kind: "opds1" | "opds2", … }；不是书目返回 { kind: null, why }。
 * why 是给人看的原因（拿到的是网页 / 看不懂）
 */
export function parseFeed(body, contentType, baseUrl) {
  const text = Buffer.isBuffer(body) ? body.toString("utf8") : String(body);
  const head = text.replace(/^\uFEFF/, "").trimStart();
  const ct = baseType(contentType);
  if (head.startsWith("{")) {
    let j;
    try {
      j = JSON.parse(head);
    } catch {
      return { kind: null, why: "书目的 JSON 写坏了" };
    }
    if (!j || typeof j !== "object") return { kind: null, why: "看不懂的书目" };
    if (Array.isArray(j.authentication) && !j.publications && !j.navigation) return { kind: null, why: "要登录", authDoc: true };
    if (j.metadata && (j.links || j.navigation || j.publications || j.groups)) return parseJsonFeed(j, baseUrl);
    return { kind: null, why: "是 JSON，但不是 OPDS 书目" };
  }
  if (head.startsWith("<")) {
    if (/^<!doctype html|^<html/i.test(head) || ct === "text/html") return { kind: null, why: "拿到的是网页，不是 OPDS 书目", html: true };
    const root = parseXml(head);
    if (!root) return { kind: null, why: "看不懂的书目" };
    if (root.local === "html") return { kind: null, why: "拿到的是网页，不是 OPDS 书目", html: true };
    if (root.local === "feed" || root.local === "entry") return parseAtom(root, baseUrl);
    return { kind: null, why: `是 XML，但不是 Atom 书目（${root.local}）` };
  }
  return { kind: null, why: "看不懂的书目" };
}
