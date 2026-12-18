// @vitest-environment node
// 小解析器和小工具：YAML、XML、zip、OPDS、域名归纳、版本号、联网的间隔和额度。

import { describe, it, expect } from "./test/kit.mjs";
import { parseBase16, parseSimpleYaml } from "./lib/yaml.mjs";
import { parseXml, kid, textOf } from "./lib/xml.mjs";
import { listZip, makeZip, readZipEntry } from "./lib/zip.mjs";
import { acquisitionKind, parseFeed, yearFromText } from "./lib/opds.mjs";
import { domainsFor, isSuffixWildcard, siteOf } from "./lib/domains.mjs";
import { dateVersion, nextVersion } from "./lib/version.mjs";
import { createNet, newScope, USER_AGENT } from "./lib/net.mjs";
import { createFakeFetch } from "./lib/offline.mjs";
import { domainPatternOk } from "./rules.mjs";
import { deflateRawSync } from "node:zlib";

describe("base16 的 YAML", () => {
  it("读 palette 块、去掉注释、颜色统一成小写带 #", () => {
    const src = `# 注释\nsystem: "base16"\nname: "Night Owl's Test"\nauthor: 'A. B (https://x.example)'\nvariant: "dark"\npalette:\n  base00: "#1D1F24" # 背景\n${Array.from({ length: 15 }, (_, i) => `  base0${(i + 1).toString(16).toUpperCase()}: "ABCDE${i.toString(16)}"`).join("\n")}\n`;
    const s = parseBase16(src);
    expect(s.problem).toBeUndefined();
    expect(s.name).toBe("Night Owl's Test");
    expect(s.palette.base00).toBe("#1d1f24");
    expect(s.palette.base0F).toBe("#abcdee");
  });
  it("旧写法（颜色在顶层、没有 #）也认", () => {
    const src = `scheme: "Old"\nauthor: "x"\n${Array.from({ length: 16 }, (_, i) => `base0${i.toString(16).toUpperCase()}: "10203${i.toString(16)}"`).join("\n")}\n`;
    const s = parseBase16(src);
    expect(s.name).toBe("Old");
    expect(s.palette.base0A).toBe("#10203a");
  });
  it("颜色不齐、不是 base16 的不收", () => {
    expect(parseBase16(`name: x\npalette:\n  base00: "#000000"\n`).problem).toMatch("base01");
    const all = Array.from({ length: 16 }, (_, i) => `  base0${i.toString(16).toUpperCase()}: "#000000"`).join("\n");
    expect(parseBase16(`system: "base24"\nname: x\npalette:\n${all}\n`).problem).toMatch("不是 base16");
  });
  it("简单 YAML：引号里的 # 不当注释", () => {
    expect(parseSimpleYaml(`a: "x # y" # z\nb: 'it''s'`)).toEqual({ a: "x # y", b: "it's" });
  });
});

describe("XML", () => {
  it("命名空间前缀、实体、CDATA、自闭合标签", () => {
    const r = parseXml(`<?xml version="1.0"?><!DOCTYPE feed [<!ENTITY bomb "x">]><feed xmlns:dc="x"><title>A &amp; B &#20013;</title><dc:issued>1850</dc:issued><x><![CDATA[<b>粗</b>]]></x><link href="a?b=1&amp;c=2" rel="next"/></feed>`);
    expect(r.local).toBe("feed");
    expect(textOf(kid(r, "title"))).toBe("A & B 中");
    expect(textOf(kid(r, "issued"))).toBe("1850");
    expect(textOf(kid(r, "x"))).toBe("<b>粗</b>");
    expect(kid(r, "link").attrs.href).toBe("a?b=1&c=2");
  });
  it("自定义实体不展开（防实体炸弹）", () => {
    const r = parseXml(`<!DOCTYPE a [<!ENTITY x "xxxxxxxx">]><a>&x;</a>`);
    expect(r.text).toBe("&x;");
  });
});

describe("zip", () => {
  it("自己写的 zip 能列出、能取出", () => {
    const z = makeZip({ mimetype: "application/epub+zip", "META-INF/a.xml": "<a>你好</a>" });
    const es = listZip(z);
    expect(es.map((e) => e.name)).toEqual(["mimetype", "META-INF/a.xml"]);
    expect(readZipEntry(z, es[1]).toString("utf8")).toBe("<a>你好</a>");
  });
  it("压缩过的条目（deflate）也能取出", () => {
    const z = Buffer.from(makeZip({ "a.txt": "x" }));
    // 手工拼一个 deflate 条目：改写方法和大小
    const data = deflateRawSync(Buffer.from("hello hello hello"));
    const name = Buffer.from("b.txt");
    const loc = Buffer.alloc(30);
    loc.writeUInt32LE(0x04034b50, 0);
    loc.writeUInt16LE(8, 8);
    loc.writeUInt32LE(data.length, 18);
    loc.writeUInt32LE(17, 22);
    loc.writeUInt16LE(name.length, 26);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(8, 10);
    cen.writeUInt32LE(data.length, 20);
    cen.writeUInt32LE(17, 24);
    cen.writeUInt16LE(name.length, 28);
    cen.writeUInt32LE(0, 42);
    const cd = Buffer.concat([cen, name]);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(1, 8);
    end.writeUInt16LE(1, 10);
    end.writeUInt32LE(cd.length, 12);
    end.writeUInt32LE(30 + name.length + data.length, 16);
    const zz = Buffer.concat([loc, name, data, cd, end]);
    const es = listZip(zz);
    expect(readZipEntry(zz, es[0]).toString()).toBe("hello hello hello");
    expect(listZip(z)).toHaveLength(1);
  });
  it("不是 zip 抛错", () => {
    expect(() => listZip(Buffer.from("not a zip at all, definitely not"))).toThrow("不是 zip");
  });
});

describe("OPDS", () => {
  it("OPDS 1：导航、书、年份、加密锁的间接获取", () => {
    const f = parseFeed(
      `<feed xmlns="http://www.w3.org/2005/Atom" xmlns:opds="http://opds-spec.org/2010/catalog" xmlns:dcterms="http://purl.org/dc/terms/">
      <link rel="search" type="application/opensearchdescription+xml" href="/osd.xml"/>
      <entry><title>新书</title><link rel="subsection" type="application/atom+xml;profile=opds-catalog" href="/new"/></entry>
      <entry><title>书一</title><dcterms:issued>1850-01-01</dcterms:issued><published>2001-01-01T00:00:00Z</published>
        <link rel="http://opds-spec.org/acquisition" type="application/epub+zip" href="/1.epub" length="100"/>
        <link rel="http://opds-spec.org/acquisition/buy" type="application/vnd.adobe.adept+xml" href="/1.acsm"><opds:indirectAcquisition type="application/epub+zip"/></link></entry></feed>`,
      "application/atom+xml",
      "https://a.example-test.org/opds/",
    );
    expect(f.kind).toBe("opds1");
    expect(f.search).toBe("https://a.example-test.org/osd.xml");
    expect(f.navigation[0].href).toBe("https://a.example-test.org/new");
    expect(f.publications[0].issuedYear).toBe(1850);
    expect(acquisitionKind(f.publications[0].acquisitions[0])).toBe("open:epub");
    expect(acquisitionKind(f.publications[0].acquisitions[1])).toBe("locked");
  });
  it("OPDS 2：分组里的书、作者对象、模板网址", () => {
    const f = parseFeed(
      JSON.stringify({ metadata: { title: "x" }, links: [{ rel: "search", href: "/s{?q}", templated: true }], groups: [{ metadata: { title: "g" }, publications: [{ metadata: { title: "t", author: { name: "某人" }, published: "1901" }, links: [{ rel: "http://opds-spec.org/acquisition/open-access", href: "/b.pdf", type: "application/pdf" }] }] }] }),
      "application/opds+json",
      "https://b.example-test.org/x/",
    );
    expect(f.kind).toBe("opds2");
    expect(f.search).toBe("https://b.example-test.org/s");
    expect(f.publications[0].authors).toEqual(["某人"]);
    expect(acquisitionKind(f.publications[0].acquisitions[0])).toBe("open:pdf");
  });
  it("网页、登录说明不算书目", () => {
    expect(parseFeed("<!DOCTYPE html><html></html>", "text/html", "https://x.example-test.org/").kind).toBeNull();
    expect(parseFeed(JSON.stringify({ authentication: [{ type: "http://opds-spec.org/auth/basic" }] }), "application/opds-authentication+json", "https://x.example-test.org/").authDoc).toBe(true);
  });
  it("从简介里猜出版年份", () => {
    expect(yearFromText("a novel published in 1813. It follows")).toBe(1813);
    expect(yearFromText("Author: Austen, Jane, 1775-1817 Published: Jun 1, 1998")).toBe(1817);
    expect(yearFromText("没有年份")).toBeNull();
  });
});

describe("申报的网站归纳", () => {
  it("一般取 *.主域名", () => {
    expect(domainsFor(["www.gutenberg.org", "gutenberg.org", "cdn.files-test.net"])).toEqual(["*.cdn.files-test.net".replace("cdn.", ""), "*.gutenberg.org"].sort());
  });
  it("co.uk、com.cn、org.cn 多留一级", () => {
    expect(siteOf("books.example.co.uk")).toBe("example.co.uk");
    expect(siteOf("www.shuku.com.cn")).toBe("shuku.com.cn");
    expect(siteOf("a.b.wenku.org.cn")).toBe("wenku.org.cn");
    expect(siteOf("bl.uk")).toBe("bl.uk");
  });
  it("github.io、wmcloud.org 这种共用托管域名多留一级", () => {
    expect(siteOf("someone.github.io")).toBe("someone.github.io");
    expect(siteOf("ws-export.wmcloud.org")).toBe("ws-export.wmcloud.org");
    expect(siteOf("a.ws-export.wmcloud.org")).toBe("ws-export.wmcloud.org");
  });
  it("一整片公共后缀（规矩拦不住的）认得出来", () => {
    for (const d of ["*.co.uk", "*.com.cn", "*.github.io", "*.io", "*.amazonaws.com", "*.s3.amazonaws.com"]) expect(isSuffixWildcard(d)).toBe(true);
    for (const d of ["*.gutenberg.org", "*.someone.github.io", "*.example.co.uk", "*.ws-export.wmcloud.org"]) expect(isSuffixWildcard(d)).toBe(false);
  });
  it("归纳出来的写法都合规矩", () => {
    for (const d of domainsFor(["x.example.co.uk", "y.github.io", "z.gutenberg.org"])) expect(domainPatternOk(d)).toBe(true);
  });
});

describe("版本号", () => {
  const d = new Date("2026-12-18T03:00:00Z");
  it("第一次、换了一天", () => {
    expect(dateVersion(d)).toBe("2026.12.18");
    expect(nextVersion(undefined, d)).toBe("2026.12.18");
    expect(nextVersion("2026.12.17", d)).toBe("2026.12.18");
    expect(nextVersion("1.0.0", d)).toBe("2026.12.18");
  });
  it("同一天再变加一位，一直往上加", () => {
    expect(nextVersion("2026.12.18", d)).toBe("2026.12.18.1");
    expect(nextVersion("2026.12.18.1", d)).toBe("2026.12.18.2");
  });
  it("上一个版本比今天还新：在后面接一位", () => {
    expect(nextVersion("2027.01.01", d)).toBe("2027.01.01.1");
  });
});

describe("联网", () => {
  it("同一个网站两次请求之间隔 2 秒，不同网站不用等；User-Agent 不带个人信息", async () => {
    let t = 0;
    const waits = [];
    const f = createFakeFetch({ "https://a.example-test.org/1": { body: "1" }, "https://a.example-test.org/2": { body: "2" }, "https://b.example-test.org/": { body: "3" } });
    const net = createNet({ fetch: f, now: () => t, sleep: async (ms) => { waits.push(ms); t += ms; } });
    await net.get("https://a.example-test.org/1");
    await net.get("https://b.example-test.org/");
    await net.get("https://a.example-test.org/2");
    expect(waits).toEqual([2000]);
    expect(f.calls[0].headers["user-agent"]).toBe(USER_AGENT);
    expect(USER_AGENT).toBe("duban-plugin-robot/1");
  });
  it("GitHub 令牌只发给 api.github.com", async () => {
    const f = createFakeFetch({ "https://api.github.com/x": { body: "1" }, "https://raw.githubusercontent.com/x": { body: "1" } });
    const net = createNet({ fetch: f, githubToken: "tok", sleep: async () => {} });
    await net.get("https://api.github.com/x");
    await net.get("https://raw.githubusercontent.com/x");
    expect(f.calls[0].headers.authorization).toBe("Bearer tok");
    expect(f.calls[1].headers.authorization).toBeUndefined();
  });
  it("跟跳转、算额度、超过大小上限就停", async () => {
    const f = createFakeFetch({ "https://a.example-test.org/r": { redirect: "https://b.example-test.org/x" }, "https://b.example-test.org/x": { body: "x".repeat(100) } });
    const net = createNet({ fetch: f, sleep: async () => {} });
    const scope = newScope(10);
    const r = await net.get("https://a.example-test.org/r", { scope });
    expect(r.ok).toBe(true);
    expect(r.url).toBe("https://b.example-test.org/x");
    expect(scope.used).toBe(2);
    expect([...scope.hosts].sort()).toEqual(["a.example-test.org", "b.example-test.org"]);
    const big = await net.get("https://b.example-test.org/x", { maxBytes: 50 });
    expect(big.kind).toBe("too-big");
    const s1 = newScope(1);
    const r2 = await net.get("https://a.example-test.org/r", { scope: s1 });
    expect(r2.kind).toBe("budget");
  });
  it("连不上、超时分得清", async () => {
    const f = createFakeFetch({ "https://a.example-test.org/n": { error: "network" }, "https://a.example-test.org/t": { error: "timeout" } });
    const net = createNet({ fetch: f, sleep: async () => {} });
    expect((await net.get("https://a.example-test.org/n")).kind).toBe("network");
    expect((await net.get("https://a.example-test.org/t")).kind).toBe("timeout");
    expect((await net.get("https://a.example-test.org/404")).status).toBe(404);
  });
});
