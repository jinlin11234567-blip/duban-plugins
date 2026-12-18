// @vitest-environment node
// 共用规矩里两处后来补上的拦截：申报一整片公共后缀；清单上显示的文字和插件文件不一致。

import { describe, it, expect } from "./test/kit.mjs";
import { domainPatternOk, entryMatchesManifest, urlAllowed, validateManifest } from "./rules.mjs";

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
