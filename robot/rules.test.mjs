// @vitest-environment node
// 共用规矩里两处后来补上的拦截：申报一整片公共后缀；清单上显示的文字和插件文件不一致。

import { describe, it, expect } from "./test/kit.mjs";
import { domainPatternOk, entryMatchesManifest, entrySupported, indexProblems, manifestDomains, manifestNeeds, RULES_LEVEL, TRUST_BY_TYPE, urlAllowed, validateManifest } from "./rules.mjs";

const lib = (domains, url = "https://books.example-shelf.org/opds") => ({
  format: 1,
  id: "library.example-shelf",
  type: "library",
  version: "1.0.0",
  name: "示例书架",
  author: "测试",
  description: "测试用的书库",
  license: "CC0-1.0",
  library: { url, domains },
});

describe("申报的网站不能是一整片公共后缀", () => {
  it("*.co.uk、*.github.io、*.wmcloud.org、co.uk 本身不行", () => {
    for (const d of ["*.co.uk", "*.com.cn", "*.github.io", "*.wmcloud.org", "*.amazonaws.com", "*.s3.amazonaws.com", "co.uk"]) {
      expect(domainPatternOk(d)).toBe(false);
    }
  });
  it("具体到一个网站的可以", () => {
    for (const d of ["*.example.co.uk", "someone.github.io", "*.someone.github.io", "*.ws-export.wmcloud.org", "*.gutenberg.org"]) {
      expect(domainPatternOk(d)).toBe(true);
    }
  });
  it("书库申报 *.github.io：插件文件不合规矩，原因说“太宽”", () => {
    const v = validateManifest(lib(["*.github.io"], "https://someone.github.io/opds"));
    expect(v.ok).toBe(false);
    expect(v.problems.join("；")).toMatch("太宽");
  });
  it("申报得太宽的网站，连接时也不放行", () => {
    expect(urlAllowed("https://someone.github.io/x", ["*.github.io"])).toBe(false);
    expect(urlAllowed("https://someone.github.io/x", ["someone.github.io"])).toBe(true);
  });
});

describe("清单上显示的文字要和插件文件一样", () => {
  const m = lib(["*.example-shelf.org"]);
  const entry = { id: m.id, type: m.type, version: m.version, name: m.name, author: m.author, description: m.description, license: m.license, permissions: { domains: ["*.example-shelf.org"] } };
  it("一样的对得上", () => {
    expect(entryMatchesManifest(entry, m)).toBe(true);
  });
  it("清单里改了名字、简介、作者、许可证或主页，都对不上", () => {
    for (const [k, v] of [["name", "别的名字"], ["description", "改过的简介"], ["author", "别人"], ["license", "MIT"], ["homepage", "https://elsewhere.example.org/"]]) {
      expect(entryMatchesManifest({ ...entry, [k]: v }, m)).toBe(false);
    }
  });
});

// —— 第二级规矩：带字体行距的主题、字体、快问按钮、维基文库 ——

const COLORS = {
  paper: "#f9f5ec", ink: "#2a2620", "ink-soft": "#68645d", "ink-faint": "#87837c", line: "#e0dcd4", surface: "#f0ece3", "surface-2": "#e7e3db",
  accent: "#a5382a", "accent-soft": "#edddd1", sel: "#e3e6dc", hl: "#f6e3a3", ok: "#2b6549", bad: "#a13a28", "on-accent": "#ffffff",
};
const theme = (typography) => ({ format: 1, id: "skin.test-paper", type: "skin", version: "1.0.0", name: "试纸", author: "测试", description: "测试用的主题", license: "CC0-1.0", skin: { base: "light", colors: COLORS, ...(typography ? { typography } : {}) } });
const font = (over = {}, file = {}) => ({
  format: 1, id: "font.test-kai", type: "font", version: "1.0.0", name: "试楷", author: "测试", description: "测试用的字体", license: "OFL-1.1",
  font: {
    family: "试楷",
    copyright: "Copyright 2026 测试",
    licenseUrl: "https://raw.githubusercontent.com/example/test-kai/v1/OFL.txt",
    file: { urls: ["https://cdn.jsdelivr.net/gh/example/test-kai@v1/a.ttf"], sha256: "a".repeat(64), size: 9_000_000, format: "truetype", ...file },
    sample: { text: "试", width: 200, height: 208, path: "M10 10L20 20Z" },
    ...over,
  },
});
const style = (asks) => ({ format: 1, id: "style.test", type: "readingStyle", version: "1.0.0", name: "试读", author: "测试", description: "测试用的读法", license: "CC0-1.0", readingStyle: { label: "试读", prompt: "先说书里的意思，再补一句。", ...(asks ? { asks } : {}) } });
const wiki = (over = {}) => ({
  format: 1, id: "library.test-wiki", type: "library", version: "1.0.0", name: "试文库", author: "测试", description: "测试用的文库", license: "CC0-1.0",
  library: { kind: "wikisource", url: "https://zh.wikisource.org/", domains: ["zh.wikisource.org"], lang: ["zh"], shelves: [{ title: "诸子", pages: ["論語"] }], ...over },
});
const bad = (m) => validateManifest(m).problems.join("；");

describe("主题配的字体和行距", () => {
  it("自带字体的编号和 1.4～2.4 的行距可以；只有颜色的旧皮肤照旧", () => {
    expect(validateManifest(theme()).ok).toBe(true);
    expect(validateManifest(theme({ font: "kaiti", lineHeight: 2 })).ok).toBe(true);
    expect(validateManifest(theme({ lineHeight: 1.7 })).ok).toBe(true);
  });
  it("字体名、样式代码、离谱的行距、多出来的设置都不行", () => {
    expect(bad(theme({ font: "Comic Sans" }))).toMatch("自带");
    expect(bad(theme({ font: "kaiti; background:url(https://x)" }))).toMatch("自带");
    expect(bad(theme({ lineHeight: 5 }))).toMatch("行距");
    expect(bad(theme({ lineHeight: 1.85 }))).toMatch("一位小数");
    expect(bad(theme({ lineHeight: "2" }))).toMatch("行距");
    expect(bad(theme({ font: "kaiti", css: "x" }))).toMatch("不认识的一项");
    expect(bad(theme({}))).toMatch("空的");
  });
});

describe("字体", () => {
  it("开源许可、固定网站、写明指纹和大小的可以；一律要人工钥匙", () => {
    expect(validateManifest(font()).ok).toBe(true);
    expect(TRUST_BY_TYPE.font).toBe("human");
  });
  it("别的网站、没有指纹、太大、不认识的格式、不开源的不行", () => {
    expect(bad(font({}, { urls: ["https://fonts.example.org/a.ttf"] }))).toMatch("只能从");
    expect(bad(font({}, { urls: ["http://cdn.jsdelivr.net/a.ttf"] }))).toMatch("只能从");
    expect(bad(font({}, { sha256: "xyz" }))).toMatch("指纹");
    expect(bad(font({}, { size: 99_000_000 }))).toMatch("太大");
    expect(bad(font({}, { format: "svg" }))).toMatch("格式");
    expect(bad({ ...font(), license: "IPA" })).toMatch("许可证");
  });
  it("样字里只能有画线的坐标：标签、样式、网址都混不进来", () => {
    const s = { text: "试", width: 200, height: 208 };
    for (const path of ['M0 0"/><script>x</script>', "url(https://x.example/a)", "M0 0&#x3c;", ""]) expect(bad(font({ sample: { ...s, path } }))).toMatch("画线的坐标");
  });
  it("申报的网站就是下载地址的那几个", () => {
    expect(manifestDomains(font())).toEqual(["cdn.jsdelivr.net"]);
  });
});

describe("快问按钮", () => {
  it("最多 4 个，按钮上的字和问的话都有长度限制", () => {
    expect(validateManifest(style([{ label: "翻成白话", ask: "把这一句翻成白话。" }])).ok).toBe(true);
    expect(bad(style([]))).toMatch("1～4 个");
    expect(bad(style(Array.from({ length: 5 }, (_, i) => ({ label: `问${i}`, ask: "什么意思？" }))))).toMatch("1～4 个");
    expect(bad(style([{ label: "这个按钮上的字实在太长了", ask: "什么意思？" }]))).toMatch("按钮上的字");
    expect(bad(style([{ label: "问", ask: "长".repeat(200) }]))).toMatch("问的话");
    expect(bad(style(["翻成白话"]))).toMatch("1～4 个");
  });
  it("按钮里也不许带网址、邮箱", () => {
    expect(bad(style([{ label: "看更多", ask: "去 https://x.example 看看" }]))).toMatch("网址");
  });
});

describe("维基文库", () => {
  it("只能是 xx.wikisource.org，只能申报它自己", () => {
    expect(validateManifest(wiki()).ok).toBe(true);
    expect(bad(wiki({ url: "https://zh.wikisource.org.evil.example/" }))).toMatch("wikisource.org");
    expect(bad(wiki({ url: "https://zh.wikisource.org/w/index.php" }))).toMatch("只写到网站为止");
    expect(bad(wiki({ domains: ["zh.wikisource.org", "ws-export.wmcloud.org"] }))).toMatch("这一个网站");
  });
  it("书单里的页面名不能带怪字符；普通书库不能带书单", () => {
    expect(bad(wiki({ shelves: [{ title: "诸子", pages: ["論語|孟子"] }] }))).toMatch("页面名");
    expect(bad(wiki({ shelves: [{ title: "诸子", pages: ["<b>"] }] }))).toMatch("页面名");
    expect(bad({ ...lib(["*.example-shelf.org"]), library: { url: "https://books.example-shelf.org/opds", domains: ["*.example-shelf.org"], shelves: [{ title: "x", pages: ["y"] }] } })).toMatch("书单");
  });
});

describe("以后再加新种类，旧版读伴不会整个打不开市场", () => {
  const old = { id: "skin.a", type: "skin", version: "1.0.0", name: "甲", author: "测", description: "测试", license: "CC0-1.0", checks: [], checkedAt: "2026-12-19T00:00:00Z", source: { kind: "own", url: "https://example.org/a" }, file: "plugins/skin.a/1.0.0/plugin.json", sha256: "b".repeat(64), size: 900, trust: "auto", permissions: { domains: [] } };
  it("不认识的种类、要求更高的项：跳过，不算整份清单的问题", () => {
    const future = [{ ...old, id: "voice.b", type: "voice", trust: "human", needs: 3 }, { ...old, id: "skin.c", needs: RULES_LEVEL + 1 }];
    const ix = { format: 1, seq: 1, generatedAt: "2026-12-19T00:00:00Z", plugins: [old, ...future], revoked: [] };
    expect(indexProblems(ix)).toEqual([]);
    expect(ix.plugins.map(entrySupported)).toEqual([true, false, false]);
  });
  it("认识的项照样逐条核对", () => {
    const ix = { format: 1, seq: 1, generatedAt: "2026-12-19T00:00:00Z", plugins: [{ ...old, sha256: "x" }], revoked: [] };
    expect(indexProblems(ix)).not.toEqual([]);
  });
  it("清单上写的 needs 要和插件文件实际需要的一样", () => {
    const m = theme({ font: "kaiti" });
    const e = { id: m.id, type: m.type, version: m.version, name: m.name, author: m.author, description: m.description, license: m.license, permissions: { domains: [] } };
    expect(manifestNeeds(m)).toBe(2);
    expect(entryMatchesManifest(e, m)).toBe(false);
    expect(entryMatchesManifest({ ...e, needs: 2 }, m)).toBe(true);
    expect(manifestNeeds(theme())).toBe(1);
  });
});
