// @vitest-environment node
// 检查：书库的每一关、字体、维基文库、复查和下架的规矩。

import { describe, it, expect } from "./test/kit.mjs";
import { checkFont, FONT_RECHECK_DAYS } from "./checks/font.mjs";
import { checkLibrary, inspectBook } from "./checks/library.mjs";
import { checkWikisource, readPages, subpages, TITLES_PER_REQUEST, wikiPageUrl, wikiQueryUrl } from "./checks/wikisource.mjs";
import { decide, GRACE_DAYS } from "./checks/recheck.mjs";
import { createNet } from "./lib/net.mjs";
import { createFakeFetch } from "./lib/offline.mjs";
import { makeZip } from "./lib/zip.mjs";
import { sha256Hex } from "./lib/text.mjs";
import { makeTinyFont } from "./lib/tinyfont.mjs";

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

// —— 字体 ——
const FONT = makeTinyFont({ family: "Check Test", chars: "字体测试" });
const F = [`https://cdn.jsdelivr.net/gh/a-test/f@1/F.ttf`, `https://fastly.jsdelivr.net/gh/a-test/f@1/F.ttf`, `https://raw.githubusercontent.com/a-test/f/1/F.ttf`];
const LIC = "https://example-license.org/OFL.txt";
const fontManifest = (file = {}) => ({ license: "OFL-1.1", font: { family: "测试", licenseUrl: LIC, file: { urls: F, sha256: sha256Hex(FONT), size: FONT.length, format: "truetype", ...file } } });
const fontOk = { type: "font/ttf", base64: FONT.toString("base64") };
const fontTable = (extra = {}) => ({ ...Object.fromEntries(F.map((u) => [u, fontOk])), [LIC]: { body: "SIL OPEN FONT LICENSE Version 1.1" }, ...extra });

async function font(table, { manifest = fontManifest(), item = {}, now = NOW, full } = {}) {
  const f = createFakeFetch(table);
  const net = createNet({ fetch: f, sleep: async () => {} });
  return { r: await checkFont(manifest, net, { now, item, full }), calls: f.calls, item };
}
const isRange = (c) => !!c.headers.range;

describe("字体检查", () => {
  it("都对：第一个地址整个下载核对，其余地址只要开头几个字节", async () => {
    const { r, calls, item } = await font(fontTable());
    expect(r.status).toBe("pass");
    expect(calls.map((c) => [c.url, isRange(c)])).toEqual([[F[0], false], [F[1], true], [F[2], true], [LIC, false]]);
    expect(item.fontCheck.sha256).toBe(sha256Hex(FONT));
  });
  it("第一个地址连不上：换下一个核对，连不上的写进说明，不算不过", async () => {
    const { r, calls } = await font(fontTable({ [F[0]]: { error: "network" } }));
    expect(r.status).toBe("pass");
    expect(isRange(calls[1])).toBe(false);
    expect(r.checks.find((c) => c.name === "下载地址").detail).toMatch("连不上的：cdn.jsdelivr.net");
  });
  it("全连不上是临时问题；全是 404 是坏了", async () => {
    const all = (spec) => Object.fromEntries(F.map((u) => [u, spec]));
    expect((await font(fontTable(all({ error: "network" })))).r.severity).toBe("temporary");
    expect((await font(fontTable(all({ status: 404 })))).r.severity).toBe("broken");
    expect((await font(fontTable({ ...all({ status: 404 }), [F[2]]: { status: 503 } }))).r.severity).toBe("temporary");
  });
  it("大小、指纹、格式有一样不对就不过", async () => {
    const cases = [[{ size: FONT.length + 1 }, "大小不对"], [{ sha256: "0".repeat(64) }, "指纹对不上"], [{ format: "woff2" }, "不是 woff2"]];
    for (const [file, why] of cases) {
      const { r, item } = await font(fontTable(), { manifest: fontManifest(file) });
      expect(r.status).toBe("fail");
      expect(r.severity).toBe("broken");
      expect(r.reason).toMatch(why);
      if (why !== "不是 woff2") expect(item.fontCheck).toBeUndefined();
    }
  });
  it("跳到名单以外的网站、地址不在名单里：不收", async () => {
    const { r } = await font(fontTable(Object.fromEntries(F.map((u) => [u, { redirect: "https://elsewhere-test.org/F.ttf" }]))));
    expect(r.status).toBe("fail");
    const b = await font({}, { manifest: fontManifest({ urls: ["https://elsewhere-test.org/F.ttf"] }) });
    expect(b.r.status).toBe("fail");
    expect(b.calls).toHaveLength(0);
  });
  it("许可证打不开、里面不是 OFL：不过", async () => {
    expect((await font(fontTable({ [LIC]: { status: 404 } }))).r.reason).toMatch("许可证全文");
    expect((await font(fontTable({ [LIC]: { body: "All rights reserved" } }))).r.reason).toMatch("不是 SIL Open Font License");
  });
  it("7 天内核对过同一个指纹就不重下，只看地址；过期、指纹变了、要求全查就重下", async () => {
    const { item } = await font(fontTable());
    const day = (n) => new Date(NOW.getTime() + n * 86400000);
    const big = (o) => o.calls.filter((c) => c.url !== LIC && !isRange(c)).length;
    expect(big(await font(fontTable(), { item: { ...item }, now: day(FONT_RECHECK_DAYS - 1) }))).toBe(0);
    expect(big(await font(fontTable(), { item: { ...item }, now: day(FONT_RECHECK_DAYS) }))).toBe(1);
    expect(big(await font(fontTable(), { item: { ...item }, full: true }))).toBe(1);
    expect(big(await font(fontTable(), { item: { fontCheck: { ...item.fontCheck, sha256: "x" } } }))).toBe(1);
    const down = Object.fromEntries(F.map((u) => [u, { error: "network" }]));
    expect((await font(fontTable(down), { item: { ...item }, now: day(1) })).r.severity).toBe("temporary");
  });
});

// —— 维基文库 ——
const WIKI = "zh.wikisource.org";
const wikiPages = (titles, missing = [], versions = []) => ({ json: { query: { pages: titles.map((title) => ({ title, ...(missing.includes(title) ? { missing: true } : {}), ...(versions.includes(title) ? { pageprops: { disambiguation: "" } } : {}) })) } } });
/** 一部书：首页列着两章，第一章是 text */
const wikiBook = (title, text) => ({
  [wikiPageUrl(WIKI, title)]: { type: "text/html", body: `<body><a rel="mw:WikiLink" href="./${encodeURIComponent(title)}/%E5%85%A8%E8%A6%BD">全覽</a><a rel="mw:WikiLink" href="./${title}/第一章#頭">一</a><a rel="mw:WikiLink" href="./${title}/第二章">二</a></body>` },
  [wikiPageUrl(WIKI, `${title}/第一章`)]: { type: "text/html", body: `<head><title>不算</title></head><body><p>${text}</p></body>` },
});
const LONG = "山里的雾散了以后，磨坊的水车又慢慢转起来。".repeat(12);

async function wiki(titles, table, { opts, spec } = {}) {
  const waits = [];
  const f = createFakeFetch(table);
  // 429 用得上次数：第几次回什么
  const fetch = async (u, i) => (spec?.[u]?.length ? createFakeFetch({ [u]: spec[u].shift() })(u, i) : f(u, i));
  const net = createNet({ fetch, sleep: async (ms) => void waits.push(ms), minGapMs: 0 });
  const r = await checkWikisource({ url: `https://${WIKI}/`, shelves: [{ title: "组", pages: titles }] }, net, opts);
  return { r, calls: f.calls, waits };
}

describe("维基文库检查", () => {
  const T = ["甲書", "乙書", "丙書", "丁書"];
  it("书单都在、取得到正文：过；版本页允许，但不拿它试；只连它自己，一共 3 个请求", async () => {
    const { r, calls } = await wiki(T, { [wikiQueryUrl(WIKI, T)]: wikiPages(T, [], ["甲書"]), ...wikiBook("乙書", LONG) });
    expect(r.status).toBe("pass");
    expect(r.domains).toEqual([WIKI]);
    expect(calls).toHaveLength(3);
    expect(calls.every((c) => c.headers["user-agent"] === "duban-plugin-robot/1")).toBe(true);
    expect(r.checks.find((c) => c.name === "取正文").detail).toMatch("乙書/第一章");
  });
  it("缺 1 本：照样过，写清缺哪本；缺超过三分之一：不过", async () => {
    const t = { ...wikiBook("甲書", LONG) };
    const a = (await wiki(T, { ...t, [wikiQueryUrl(WIKI, T)]: wikiPages(T, ["丁書"]) })).r;
    expect(a.status).toBe("pass");
    expect(a.missing).toEqual(["丁書"]);
    expect(a.checks.find((c) => c.name === "书单").detail).toMatch("找不到的：丁書");
    const b = (await wiki(T, { ...t, [wikiQueryUrl(WIKI, T)]: wikiPages(T, ["丙書", "丁書"]) })).r;
    expect(b.status).toBe("fail");
    expect(b.severity).toBe("broken");
  });
  it("标题规整、繁简互换、重定向一层层找过去；互相指也不会卡住", () => {
    const j = { query: { normalized: [{ from: "a_b", to: "a b" }], converted: [{ from: "a b", to: "c" }], redirects: [{ from: "c", to: "d" }, { from: "x", to: "y" }, { from: "y", to: "x" }], pages: [{ title: "d" }] } };
    expect(readPages(j, ["a_b", "x"]).map((p) => [p.title, p.ok])).toEqual([["d", true], ["x", false]]);
    expect(readPages({}, ["a"])).toBe(null);
  });
  it("书单很长：一次最多问 50 个", async () => {
    const many = Array.from({ length: 120 }, (_, i) => `書${i}`);
    const t = { ...wikiBook("書0", LONG) };
    for (let i = 0; i < 120; i += TITLES_PER_REQUEST) t[wikiQueryUrl(WIKI, many.slice(i, i + TITLES_PER_REQUEST))] = wikiPages(many.slice(i, i + TITLES_PER_REQUEST));
    const { r, calls } = await wiki(many, t);
    expect(r.status).toBe("pass");
    expect(calls).toHaveLength(5);
  });
  it("429：按说的时间等一等再试；一直 429 算临时问题", async () => {
    const q = wikiQueryUrl(WIKI, T);
    const t = { [q]: wikiPages(T), ...wikiBook("甲書", LONG) };
    const busy = { status: 429, headers: { "retry-after": "7" } };
    const a = await wiki(T, t, { spec: { [q]: [busy] } });
    expect(a.r.status).toBe("pass");
    expect(a.waits).toContain(7000);
    const b = await wiki(T, t, { spec: { [q]: [busy, busy, busy, busy] } });
    expect(b.r.status).toBe("fail");
    expect(b.r.severity).toBe("temporary");
    const c = await wiki(T, t, { spec: { [q]: [{ status: 429, headers: { "retry-after": "9999" } }] } });
    expect(c.r.severity).toBe("temporary");
  });
  it("没有正文、没有分章：换一部再试；两部都不行才不过，不会一直试下去", async () => {
    const q = { [wikiQueryUrl(WIKI, T)]: wikiPages(T) };
    const one = await wiki(T, { ...q, ...wikiBook("甲書", "空"), ...wikiBook("乙書", LONG) });
    expect(one.r.status).toBe("pass");
    const flat = { [wikiPageUrl(WIKI, "乙書")]: { type: "text/html", body: "<p>一整页</p>" } };
    const two = await wiki(T, { ...q, ...wikiBook("甲書", "空"), ...flat, ...wikiBook("丙書", LONG) });
    expect(two.r.status).toBe("fail");
    expect(two.r.severity).toBe("broken");
    expect(two.calls).toHaveLength(4);
  });
  it("子页面：只认自己底下的，去掉重复的和“全覽”", () => {
    const html = '<a href="./%E7%94%B2/%E4%B8%80">1</a><a class="x" href="./甲/一#b">1</a><a href="./甲/二_下">2</a><a href="./乙/一">别的</a><a href="./甲/全覽">全</a><a href="./%E4">坏</a>';
    expect(subpages(html, "甲")).toEqual(["甲/一", "甲/二 下"]);
  });
  it("快查只问书单，不抽书；接口回的不是 JSON 就不过", async () => {
    const { r, calls } = await wiki(T, { [wikiQueryUrl(WIKI, T)]: wikiPages(T) }, { opts: { quick: true } });
    expect(r.status).toBe("pass");
    expect(calls).toHaveLength(1);
    expect((await wiki(T, { [wikiQueryUrl(WIKI, T)]: { type: "text/html", body: "<html>" } })).r.status).toBe("fail");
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
