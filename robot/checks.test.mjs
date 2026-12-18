// @vitest-environment node
// 检查：base16 → 读伴皮肤的换算、书库的每一关、复查和下架的规矩。

import { describe, it, expect } from "./test/kit.mjs";
import { base16ToSkin } from "./checks/skin.mjs";
import { checkLibrary, inspectBook } from "./checks/library.mjs";
import { decide, GRACE_DAYS } from "./checks/recheck.mjs";
import { createNet } from "./lib/net.mjs";
import { createFakeFetch } from "./lib/offline.mjs";
import { makeZip } from "./lib/zip.mjs";
import { contrast, SKIN_VARS, skinProblems } from "./rules.mjs";

const pal = (a) => Object.fromEntries(a.map((c, i) => ["base0" + i.toString(16).toUpperCase(), c]));
const NIGHT = ["#1d1f24", "#262931", "#30343e", "#5c6370", "#a9afbc", "#dfe3ea", "#eef1f5", "#f7f9fb", "#e5737a", "#e6a06b", "#e8cf7d", "#9bcf8e", "#7fcbd3", "#82aef0", "#c29be6", "#b88466"];
const DAY = ["#f8f5ec", "#efeadd", "#e4ddca", "#a39a86", "#6e6656", "#2d2a24", "#1f1d19", "#141310", "#a8432f", "#a65f1c", "#8a6a00", "#3d6e2f", "#246c6c", "#2c5d93", "#6c4a8c", "#7a5a3a"];
// 对比度很低、强调色又刺眼的那种（base16 里真有类似的）
const FOG = ["#808080", "#888888", "#8a8a8a", "#909090", "#a0a0a0", "#b0b0b0", "#b8b8b8", "#c0c0c0", "#aa5555", "#aa7755", "#aaaa55", "#55aa55", "#55aaaa", "#5555aa", "#aa55aa", "#886644"];
// 背景、正文都没问题，可选区和强调色都很淡的
const PALE = ["#ffffff", "#fafafa", "#f5f5f5", "#bbbbbb", "#888888", "#222222", "#111111", "#000000", "#ffd0d0", "#ffe0c0", "#ffffc0", "#d0ffd0", "#d0ffff", "#d0d0ff", "#ffd0ff", "#e0d0c0"];

describe("base16 → 皮肤", () => {
  it("深色：纸面是 base00、正文挑对比度最高的、14 个颜色齐、过读伴的规矩", () => {
    const s = base16ToSkin(pal(NIGHT));
    expect(s.ok).toBe(true);
    expect(s.base).toBe("dark");
    expect(Object.keys(s.colors)).toEqual(SKIN_VARS);
    expect(s.colors.paper).toBe("#1d1f24");
    expect(contrast(s.colors.ink, s.colors.paper)).toBeGreaterThanOrEqual(7);
    expect(skinProblems(s.colors)).toEqual([]);
  });
  it("浅色", () => {
    const s = base16ToSkin(pal(DAY));
    expect(s.ok).toBe(true);
    expect(s.base).toBe("light");
    expect(s.colors.paper).toBe("#f8f5ec");
    expect(skinProblems(s.colors)).toEqual([]);
  });
  it("正文和纸面对比度不够的不收，说清原因", () => {
    const s = base16ToSkin(pal(FOG));
    expect(s.ok).toBe(false);
    expect(s.problems.join("")).toMatch("对比度");
  });
  it("强调色太淡：自动往深里调到够用，换算出来的仍然过规矩", () => {
    const s = base16ToSkin(pal(PALE));
    if (s.ok) expect(skinProblems(s.colors)).toEqual([]);
    else expect(s.problems.length).toBeGreaterThan(0);
  });
  it("颜色写错的不收", () => {
    const p = pal(DAY);
    p.base05 = "red";
    expect(base16ToSkin(p).ok).toBe(false);
  });
});

// —— 书库 ——
const ATOM = "application/atom+xml;profile=opds-catalog";
const atom = (body) => `<feed xmlns="http://www.w3.org/2005/Atom" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:opds="http://opds-spec.org/2010/catalog">${body}</feed>`;
const bookEntry = (n, year, href, type = "application/epub+zip", rel = "http://opds-spec.org/acquisition") =>
  `<entry><title>书${n}</title>${year ? `<dcterms:issued>${year}</dcterms:issued>` : ""}<dcterms:language>zh</dcterms:language><link rel="${rel}" type="${type}" href="${href}"/></entry>`;
const EPUB = { mimetype: "application/epub+zip", "META-INF/container.xml": "<container/>" };
const NOW = new Date("2026-12-18T03:00:00Z");

async function check(table, cand) {
  const f = createFakeFetch(table);
  const net = createNet({ fetch: f, sleep: async () => {} });
  const r = await checkLibrary({ curated: true, ...cand }, net, { now: NOW });
  return { r, calls: f.calls };
}

const A = "https://books.lib-test.org";
const okTable = (extra = {}) => ({
  [`${A}/opds/`]: { type: ATOM, body: atom(`<entry><title>Popular</title><link rel="subsection" type="${ATOM}" href="/opds/pop"/></entry>`) },
  [`${A}/opds/pop`]: { type: ATOM, body: atom(bookEntry(1, 1890, `${A}/b/1.epub`) + bookEntry(2, 1920, `${A}/b/2.epub`)) },
  [`${A}/b/1.epub`]: { type: "application/epub+zip", zip: EPUB },
  ...extra,
});

describe("书库检查", () => {
  it("正常的公版书库：每一关都过，网站归纳成 *.主域名，请求不超过 10 个", async () => {
    const { r, calls } = await check(okTable(), { url: `${A}/opds/` });
    expect(r.status).toBe("pass");
    expect(r.domains).toEqual(["*.lib-test.org"]);
    expect(r.checks.every((c) => c.ok)).toBe(true);
    expect(calls.length).toBeLessThanOrEqual(10);
    expect(r.lang).toEqual(["zh"]);
  });
  it("http、IP、本机、盗版名单的地址：不连就不收", async () => {
    for (const [url, sev] of [
      ["http://books.lib-test.org/opds/", "broken"],
      ["https://93.184.216.34/opds/", "broken"],
      ["https://localhost/opds/", "broken"],
      ["https://libgen.example-test.org/opds/", "harmful"],
    ]) {
      const { r, calls } = await check({}, { url });
      expect(r.status).toBe("fail");
      expect(r.severity).toBe(sev);
      expect(calls).toHaveLength(0);
    }
  });
  it("要登录（401 / 403 / 登录说明）", async () => {
    for (const spec of [{ status: 401 }, { status: 403 }, { type: "application/opds-authentication+json", json: { authentication: [{ type: "http://opds-spec.org/auth/basic" }] } }]) {
      const { r } = await check({ [`${A}/opds/`]: spec }, { url: `${A}/opds/` });
      expect(r.status).toBe("fail");
      expect(r.severity).toBe("login");
    }
  });
  it("连不上、超时、5xx 算临时问题；404 算坏了", async () => {
    for (const [spec, sev] of [[{ error: "network" }, "temporary"], [{ error: "timeout" }, "temporary"], [{ status: 503 }, "temporary"], [{ status: 404 }, "broken"]]) {
      const { r } = await check({ [`${A}/opds/`]: spec }, { url: `${A}/opds/` });
      expect(r.severity).toBe(sev);
    }
  });
  it("是网页不是书目", async () => {
    const { r } = await check({ [`${A}/opds/`]: { type: "text/html", body: "<!doctype html><html></html>" } }, { url: `${A}/opds/` });
    expect(r.status).toBe("fail");
    expect(r.reason).toMatch("网页");
  });
  it("走了几层找不到书", async () => {
    const t = { [`${A}/opds/`]: { type: ATOM, body: atom(`<title>空</title>`) } };
    const { r } = await check(t, { url: `${A}/opds/` });
    expect(r.status).toBe("fail");
    expect(r.reason).toMatch("没找到");
  });
  it("书目层数太多：10 个请求用完就停", async () => {
    const t = {};
    for (let i = 0; i < 20; i++) t[`${A}/n${i}`] = { type: ATOM, body: atom(`<entry><title>下一层</title><link rel="subsection" type="${ATOM}" href="/n${i + 1}"/></entry>`) };
    const { r, calls } = await check(t, { url: `${A}/n0` });
    expect(r.status).toBe("fail");
    expect(calls.length).toBeLessThanOrEqual(10);
  });
  it("只有加密锁（Adobe / LCP）的书", async () => {
    const t = { [`${A}/opds/`]: { type: ATOM, body: atom(bookEntry(1, 1890, `${A}/1.acsm`, "application/vnd.adobe.adept+xml") + bookEntry(2, 1890, `${A}/2.lcpl`, "application/vnd.readium.lcp.license.v1.0+json")) } };
    const { r } = await check(t, { url: `${A}/opds/` });
    expect(r.severity).toBe("drm");
  });
  it("要买的书", async () => {
    const t = { [`${A}/opds/`]: { type: ATOM, body: atom(bookEntry(1, 1890, `${A}/1.epub`, "application/epub+zip", "http://opds-spec.org/acquisition/buy")) } };
    const { r } = await check(t, { url: `${A}/opds/` });
    expect(r.severity).toBe("login");
  });
  it("下载下来的 EPUB 带加密锁（encryption.xml 里有真的加密）", async () => {
    const enc = `<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:enc="http://www.w3.org/2001/04/xmlenc#"><enc:EncryptedData><enc:EncryptionMethod Algorithm="http://www.w3.org/2001/04/xmlenc#aes256-cbc"/></enc:EncryptedData></encryption>`;
    const { r } = await check(okTable({ [`${A}/b/1.epub`]: { type: "application/epub+zip", zip: { ...EPUB, "META-INF/encryption.xml": enc } } }), { url: `${A}/opds/` });
    expect(r.severity).toBe("drm");
  });
  it("只有字体混淆的 EPUB 不算加密锁", async () => {
    const enc = `<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:enc="http://www.w3.org/2001/04/xmlenc#"><enc:EncryptedData><enc:EncryptionMethod Algorithm="http://www.idpf.org/2008/embedding"/></enc:EncryptedData></encryption>`;
    const { r } = await check(okTable({ [`${A}/b/1.epub`]: { type: "application/epub+zip", zip: { ...EPUB, "META-INF/encryption.xml": enc } } }), { url: `${A}/opds/` });
    expect(r.status).toBe("pass");
  });
  it("LCP 的 EPUB、加密的 PDF、不是书的文件", () => {
    expect(inspectBook(makeZip({ ...EPUB, "META-INF/license.lcpl": "{}" }), "epub").severity).toBe("drm");
    expect(inspectBook(makeZip({ mimetype: "application/zip" }), "epub").ok).toBe(false);
    expect(inspectBook(Buffer.from("%PDF-1.7\ntrailer<</Encrypt 5 0 R>>"), "pdf").severity).toBe("drm");
    expect(inspectBook(Buffer.from("%PDF-1.7\n%%EOF"), "pdf").ok).toBe(true);
    expect(inspectBook(Buffer.from("not pdf"), "pdf").ok).toBe(false);
    expect(inspectBook(Buffer.from("<!DOCTYPE html><html>"), "epub", "text/html").ok).toBe(false);
  });
  it("下载要登录", async () => {
    const { r } = await check(okTable({ [`${A}/b/1.epub`]: { status: 401 } }), { url: `${A}/opds/` });
    expect(r.severity).toBe("login");
  });
  it("下载跳到盗版网站", async () => {
    const { r } = await check(okTable({ [`${A}/b/1.epub`]: { redirect: "https://libgen.mirror-test.org/1.epub" } }), { url: `${A}/opds/` });
    expect(r.severity).toBe("harmful");
  });
  it("下载跳到别的网站：那个网站也算进要连的网站", async () => {
    const { r } = await check(okTable({ [`${A}/b/1.epub`]: { redirect: "https://files.cdn-test.net/1.epub" }, "https://files.cdn-test.net/1.epub": { type: "application/epub+zip", zip: EPUB } }), { url: `${A}/opds/` });
    expect(r.status).toBe("pass");
    expect(r.domains).toEqual(["*.cdn-test.net", "*.lib-test.org"]);
  });
  it("别人申报了网站：连到没申报的就不收", async () => {
    const t = okTable({ [`${A}/b/1.epub`]: { redirect: "https://files.cdn-test.net/1.epub" }, "https://files.cdn-test.net/1.epub": { type: "application/epub+zip", zip: EPUB } });
    const { r } = await check(t, { url: `${A}/opds/`, declaredDomains: ["*.lib-test.org"] });
    expect(r.status).toBe("fail");
    expect(r.reason).toMatch("没申报");
    const ok = await check(t, { url: `${A}/opds/`, declaredDomains: ["*.lib-test.org", "*.cdn-test.net"] });
    expect(ok.r.status).toBe("pass");
    expect(ok.r.domains).toEqual(["*.cdn-test.net", "*.lib-test.org"]);
  });
  it("要连的网站超过 8 个不收", async () => {
    const declared = Array.from({ length: 9 }, (_, i) => `*.site${i}-test.org`);
    declared[0] = "*.lib-test.org";
    const { r } = await check(okTable(), { url: `${A}/opds/`, declaredDomains: declared });
    expect(r.status).toBe("fail");
    expect(r.reason).toMatch("太多");
  });
  it("抽样大多是近 50 年的新书：待人工看", async () => {
    const t = okTable({ [`${A}/opds/pop`]: { type: ATOM, body: atom(bookEntry(1, 2015, `${A}/b/1.epub`) + bookEntry(2, 2020, `${A}/b/2.epub`) + bookEntry(3, 1900, `${A}/b/3.epub`)) } });
    const { r } = await check(t, { url: `${A}/opds/` });
    expect(r.status).toBe("review");
    expect(r.reason).toMatch("新书");
  });
  it("看不出年份：我们挑的照常过，别处来的待人工看", async () => {
    const t = okTable({ [`${A}/opds/pop`]: { type: ATOM, body: atom(bookEntry(1, null, `${A}/b/1.epub`)) } });
    expect((await check(t, { url: `${A}/opds/` })).r.status).toBe("pass");
    expect((await check(t, { url: `${A}/opds/`, curated: false })).r.status).toBe("review");
  });
  it("快查只看入口还在不在", async () => {
    const f = createFakeFetch(okTable());
    const net = createNet({ fetch: f, sleep: async () => {} });
    const r = await checkLibrary({ url: `${A}/opds/`, curated: true }, net, { now: NOW, quick: true });
    expect(r.status).toBe("pass");
    expect(f.calls).toHaveLength(1);
  });
});

describe("复查和下架", () => {
  const now = "2026-12-18T03:00:00Z";
  const later = (days) => new Date(Date.parse(now) + days * 86400000).toISOString();
  it("过了：上架，清掉以前的失败记录", () => {
    const item = { failingSince: now, lastProblem: "x" };
    expect(decide({ prevListed: true, result: { status: "pass" }, item, now }).action).toBe("list");
    expect(item.failingSince).toBeUndefined();
  });
  it("临时问题：连续 7 天才下架（hide），之前留着", () => {
    const item = {};
    const r = { status: "fail", severity: "temporary", reason: "连不上" };
    expect(decide({ prevListed: true, result: r, item, now }).action).toBe("keep");
    expect(decide({ prevListed: true, result: r, item, now: later(GRACE_DAYS - 2) }).action).toBe("keep");
    const d = decide({ prevListed: true, result: r, item, now: later(GRACE_DAYS - 1) });
    expect(d.action).toBe("revoke");
    expect(d.level).toBe("hide");
  });
  it("中间好了一次，重新计天", () => {
    const item = {};
    const bad = { status: "fail", severity: "temporary", reason: "连不上" };
    decide({ prevListed: true, result: bad, item, now });
    decide({ prevListed: true, result: { status: "pass" }, item, now: later(3) });
    expect(decide({ prevListed: true, result: bad, item, now: later(8) }).action).toBe("keep");
    expect(decide({ prevListed: true, result: bad, item, now: later(14) }).action).toBe("revoke");
  });
  it("盗版：当天停用（disable），记下来以后不再自动上架", () => {
    const item = {};
    const d = decide({ prevListed: true, result: { status: "fail", severity: "harmful", reason: "连到了盗版网站" }, item, now });
    expect(d).toEqual({ action: "revoke", level: "disable", reason: "连到了盗版网站" });
    expect(item.blocked.reason).toMatch("盗版");
    expect(decide({ prevListed: true, result: { status: "fail", severity: "blocked", reason: "以前查出盗版" }, item, now }).level).toBe("disable");
  });
  it("要登录：当天下架（hide）；加密锁：当天停用（disable），但不记成永久停用", () => {
    const d = decide({ prevListed: true, result: { status: "fail", severity: "login", reason: "x" }, item: {}, now });
    expect(d.action).toBe("revoke");
    expect(d.level).toBe("hide");
    const item = {};
    const d2 = decide({ prevListed: true, result: { status: "fail", severity: "drm", reason: "x" }, item, now });
    expect(d2.level).toBe("disable");
    expect(item.blocked).toBeUndefined();
  });
  it("变成大多是新书：当天下架等人工看", () => {
    const d = decide({ prevListed: true, result: { status: "review", severity: "review", reason: "新书" }, item: {}, now });
    expect(d.level).toBe("hide");
  });
  it("没上架过的：查不过就不上", () => {
    for (const sev of ["temporary", "broken", "login", "drm", "harmful", "review"]) expect(decide({ prevListed: false, result: { status: "fail", severity: sev, reason: "x" }, item: {}, now }).action).toBe("skip");
  });
});
