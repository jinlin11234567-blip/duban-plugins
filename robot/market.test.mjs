// @vitest-environment node
// 整个机器人：签名（标准 Ed25519）、离线跑一遍、版本号、seq、人工签名带进清单、下架规矩、钥匙格式、人工签名工具、假市场。

import { afterAll, describe, it, expect } from "./test/kit.mjs";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createPublicKey, verify as nodeVerify } from "node:crypto";
import { approvalMessage, entryFile, entryMatchesManifest, entrySupported, indexProblems, validateManifest } from "./rules.mjs";
import { generateKeys, publicKeyFromSeed, signBytes, verifyBytes } from "./lib/sign.mjs";
import { createFakeFetch } from "./lib/offline.mjs";
import { makeZip } from "./lib/zip.mjs";
import { sha256Hex } from "./lib/text.mjs";
import { runRobot, RobotError } from "./run.mjs";
import { approve, describe as describePlugin, humanKey, prepare } from "./approve.mjs";
import { keygen, storeInKeychain } from "./keygen.mjs";
import { BAD_CASES, buildDevMarket, fontFiles, FUTURE_IDS, selfCheck, TEST_FONT_URLS, TEST_LIBRARY_URL } from "./devmarket.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const FIX = join(HERE, "fixtures", "offline");
const SOURCES = join(HERE, "..", "sources");
const AUTO = generateKeys();
const HUMAN = generateKeys();
const quiet = () => {};

const made = [];
// 跑完把临时目录删掉
afterAll(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});
function tmp() {
  const d = mkdtempSync(join(tmpdir(), "duban-robot-test-"));
  made.push(d);
  return d;
}

/** 准备一个市场目录（带 keys.json）和一份可以改的假数据 */
function setup() {
  const out = tmp();
  writeFileSync(join(out, "keys.json"), JSON.stringify({ auto: AUTO.publicKey, human: HUMAN.publicKey }));
  const table = JSON.parse(readFileSync(join(FIX, "fixtures.json"), "utf8"));
  const srcOverride = join(out, "_fixture-sources");
  cpSync(join(FIX, "sources"), srcOverride, { recursive: true });
  const srcRoot = join(out, "_sources");
  cpSync(SOURCES, srcRoot, { recursive: true });
  const run = (day, extra = {}) =>
    runRobot({
      out,
      fetch: createFakeFetch(extra.table || table),
      sleep: async () => {},
      sourcesOverride: srcOverride,
      sourcesRoot: srcRoot,
      env: { DUBAN_AUTO_KEY: AUTO.seed },
      now: new Date(`${day}T03:00:00Z`),
      log: quiet,
      minGapMs: 0,
      ...extra,
    });
  return { out, table, srcOverride, srcRoot, run };
}

const readIndex = (out) => JSON.parse(readFileSync(join(out, "index.json"), "utf8"));
const ids = (ix) => ix.plugins.map((e) => e.id);

describe("签名是标准的 Ed25519", () => {
  it("RFC 8032 的测试向量 1：同样的种子得出同样的公钥和签名", () => {
    const seed = Buffer.from("9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60", "hex").toString("base64");
    expect(Buffer.from(publicKeyFromSeed(seed), "base64").toString("hex")).toBe("d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a");
    expect(Buffer.from(signBytes(Buffer.alloc(0), seed), "base64").toString("hex")).toBe(
      "e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e065224901555fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b",
    );
  });
  it("公钥是 32 字节、签名是 64 字节；用标准做法（SPKI 公钥 + 原始字节）验得过", () => {
    const k = generateKeys();
    expect(Buffer.from(k.seed, "base64")).toHaveLength(32);
    expect(Buffer.from(k.publicKey, "base64")).toHaveLength(32);
    const msg = Buffer.from("清单的原始字节", "utf8");
    const sig = signBytes(msg, k.seed);
    expect(Buffer.from(sig, "base64")).toHaveLength(64);
    const spki = Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), Buffer.from(k.publicKey, "base64")]);
    expect(nodeVerify(null, msg, createPublicKey({ key: spki, format: "der", type: "spki" }), Buffer.from(sig, "base64"))).toBe(true);
    expect(verifyBytes(Buffer.concat([msg, Buffer.from(" ")]), sig, k.publicKey)).toBe(false);
  });
  it("别的库（@noble/ed25519，读伴的仓库里有的话）也验得过", async () => {
    let noble;
    try {
      noble = await import("@noble/ed25519");
    } catch {
      return; // 市场仓库单独跑时没有这个库，跳过
    }
    const k = generateKeys();
    const msg = new TextEncoder().encode("hello 读伴");
    const sig = signBytes(Buffer.from(msg), k.seed);
    const ok = await noble.verifyAsync(Buffer.from(sig, "base64"), msg, Buffer.from(k.publicKey, "base64"));
    expect(ok).toBe(true);
  });
});

describe("离线跑一遍", () => {
  it("第一次：上架主题和书库，读法包、字体、词典等人工看，清单签好名、合规矩", async () => {
    const { out, run } = setup();
    const r = await run("2026-12-18");
    const ix = readIndex(out);
    expect(ix.seq).toBe(1);
    expect(indexProblems(ix)).toEqual([]);
    const themes = readdirSync(join(SOURCES, "themes")).map((f) => JSON.parse(readFileSync(join(SOURCES, "themes", f), "utf8")).id);
    expect(themes.length).toBeGreaterThan(0);
    expect(ids(ix)).toEqual(["library.test-classics", "library.test-opds2", "library.test-wiki", "skin.sunrise-test", ...themes].sort());
    // 用了新东西的写 needs，没用的不写；主题的预览和插件文件一样
    expect(ix.plugins.find((e) => e.id === "library.test-wiki").needs).toBe(2);
    expect("needs" in ix.plugins.find((e) => e.id === "library.test-classics")).toBe(false);
    for (const e of ix.plugins) expect(entryMatchesManifest(e, JSON.parse(readFileSync(join(out, e.file), "utf8")))).toBe(true);
    // 维基文库：书单原样带进插件文件，网站只有它自己
    const wiki = JSON.parse(readFileSync(join(out, ix.plugins.find((e) => e.id === "library.test-wiki").file), "utf8"));
    expect(wiki.library.kind).toBe("wikisource");
    expect(wiki.library.shelves).toHaveLength(2);
    expect(wiki.library.domains).toEqual(["zh.wikisource.org"]);
    // 清单签名用标准 Ed25519 验得过
    const sig = readFileSync(join(out, "index.json.sig"), "utf8");
    expect(sig.endsWith("\n")).toBe(true);
    expect(sig.trim().includes("\n")).toBe(false);
    expect(verifyBytes(readFileSync(join(out, "index.json")), sig.trim(), AUTO.publicKey)).toBe(true);
    // 每个文件都在、指纹对、合规矩
    for (const e of ix.plugins) {
      const b = readFileSync(join(out, e.file));
      expect(sha256Hex(b)).toBe(e.sha256);
      expect(b.length).toBe(e.size);
      expect(validateManifest(JSON.parse(b.toString("utf8"))).ok).toBe(true);
    }
    // 书库的网站是归纳出来的
    const classics = ix.plugins.find((e) => e.id === "library.test-classics");
    expect(classics.permissions.domains).toEqual(["*.classics-files.net", "*.classics-test.org"]);
    // 读法包（我们写的几个 + GitHub 上 1 个）和新书多的书库等人工看
    const ours = readdirSync(join(SOURCES, "reading-styles")).map((f) => `style.${f.replace(/\.json$/, "")}`);
    const q = JSON.parse(readFileSync(join(out, "review-queue.json"), "utf8")).items.map((x) => x.id).sort();
    expect(q).toEqual(["dict.test-words", "font.test-block", "library.modern-shelf", "style.calm-test", ...ours].sort());
    // 词典真的下载、打开看过，待人工看那一项里写着怎么查的
    expect(readFileSync(join(out, "REPORT.md"), "utf8")).toMatch("13 条，每一条都解得开");
    // 报告
    const rep = readFileSync(join(out, "REPORT.md"), "utf8");
    expect(rep).toMatch("加锁测试书店");
    expect(rep).toMatch("找不到的：不存在的書");
    expect(rep).toMatch("这次连不上的：gcore.jsdelivr.net");
    expect(rep).not.toMatch("撤掉");
    expect(rep).toMatch("duban-nolicense");
    expect(r.stats.requests).toBeLessThan(50);
  });

  it("没有钥匙不跑（除非试跑）；钥匙和 keys.json 对不上也不跑", async () => {
    const { run, out } = setup();
    await expect(run("2026-12-18", { env: {} })).rejects.toThrow("DUBAN_AUTO_KEY");
    await expect(run("2026-12-18", { env: { DUBAN_AUTO_KEY: generateKeys().seed } })).rejects.toThrow("对不上");
    await run("2026-12-18", { env: {}, dry: true, only: ["own"] });
    expect(existsSync(join(out, "index.json"))).toBe(true);
    expect(existsSync(join(out, "index.json.sig"))).toBe(false);
  });

  it("第二天：seq 加 1；内容没变的版本号不变、文件不重写", async () => {
    const { out, run } = setup();
    await run("2026-12-18");
    const a = readIndex(out);
    await run("2026-12-19");
    const b = readIndex(out);
    expect(b.seq).toBe(a.seq + 1);
    for (const e of a.plugins) expect(b.plugins.find((x) => x.id === e.id).version).toBe(e.version);
    expect(indexProblems(b)).toEqual([]);
  });

  it("内容变了：换一天是新日期，同一天再变加 .1", async () => {
    const { out, run, srcRoot } = setup();
    await run("2026-12-18");
    const f = join(srcRoot, "reading-styles", "socratic.json");
    const j = JSON.parse(readFileSync(f, "utf8"));
    j.readingStyle.hint = "改了一点说明。";
    writeFileSync(f, JSON.stringify(j));
    await run("2026-12-18");
    let q = JSON.parse(readFileSync(join(out, "review-queue.json"), "utf8")).items.find((x) => x.id === "style.socratic");
    expect(q.version).toBe("2026.12.18.1");
    j.readingStyle.hint = "又改了一点。";
    writeFileSync(f, JSON.stringify(j));
    await run("2026-12-20");
    q = JSON.parse(readFileSync(join(out, "review-queue.json"), "utf8")).items.find((x) => x.id === "style.socratic");
    expect(q.version).toBe("2026.12.20");
  });

  it("人工签名：签对了带进清单；签错钥匙、文件改过的不上；新版本等人工看时留着上一版", async () => {
    const { out, run, srcRoot } = setup();
    await run("2026-12-18");
    // 签苏格拉底（人工钥匙）和费曼（错拿了自动钥匙）
    approve({ repo: out, id: "style.socratic", version: "2026.12.18", seed: HUMAN.seed });
    const fe = prepare(out, "style.feynman", "2026.12.18");
    mkdirSync(join(out, "approvals"), { recursive: true });
    writeFileSync(join(out, "approvals", "style.feynman@2026.12.18.sig"), signBytes(Buffer.from(fe.message), AUTO.seed) + "\n");
    await run("2026-12-19");
    let ix = readIndex(out);
    expect(indexProblems(ix)).toEqual([]);
    const so = ix.plugins.find((e) => e.id === "style.socratic");
    expect(so).toBeDefined();
    expect(verifyBytes(Buffer.from(approvalMessage(so)), so.approval.sig, HUMAN.publicKey)).toBe(true);
    expect(ids(ix)).not.toContain("style.feynman");
    const qf = JSON.parse(readFileSync(join(out, "review-queue.json"), "utf8")).items.find((x) => x.id === "style.feynman");
    expect(qf.reason).toMatch("对不上");

    // 改了内容：新版本等人工看，清单里先留着签过的上一版
    const f = join(srcRoot, "reading-styles", "socratic.json");
    const j = JSON.parse(readFileSync(f, "utf8"));
    j.readingStyle.hint = "新的说明。";
    writeFileSync(f, JSON.stringify(j));
    await run("2026-12-20");
    ix = readIndex(out);
    expect(ix.plugins.find((e) => e.id === "style.socratic").version).toBe("2026.12.18");
    const qs = JSON.parse(readFileSync(join(out, "review-queue.json"), "utf8")).items.find((x) => x.id === "style.socratic");
    expect(qs.version).toBe("2026.12.20");

    // 有人偷偷改了已经签过的那个文件：签名对不上，下架
    const file = join(out, entryFile("style.socratic", "2026.12.18"));
    writeFileSync(file, readFileSync(file, "utf8").replace("苏格拉底", "苏格拉底 "));
    await run("2026-12-21");
    ix = readIndex(out);
    expect(ids(ix)).not.toContain("style.socratic");
    expect(ix.revoked.find((v) => v.id === "style.socratic").level).toBe("hide");
  });

  it("新书多的书库：人工签过就上架", async () => {
    const { out, run } = setup();
    await run("2026-12-18");
    const q = JSON.parse(readFileSync(join(out, "review-queue.json"), "utf8")).items.find((x) => x.id === "library.modern-shelf");
    approve({ repo: out, id: q.id, version: q.version, seed: HUMAN.seed });
    await run("2026-12-19");
    const ix = readIndex(out);
    expect(ids(ix)).toContain("library.modern-shelf");
    expect(indexProblems(ix)).toEqual([]);
  });
});

describe("退休的来源", () => {
  /** 在一份跑过的市场里塞进两套旧配色：清单、文件、记录都有，另外一套是当年没查过关、只有记录的 */
  async function withOld() {
    const s = setup();
    await s.run("2026-12-18");
    const ix = readIndex(s.out);
    const st = JSON.parse(readFileSync(join(s.out, "state", "robot-state.json"), "utf8"));
    const like = ix.plugins.find((e) => e.id === "skin.sunrise-test");
    for (const n of ["night", "day"]) {
      const id = `skin.base16-test-${n}`;
      const file = entryFile(id, "2026.12.18");
      mkdirSync(dirname(join(s.out, file)), { recursive: true });
      cpSync(join(s.out, like.file), join(s.out, file));
      ix.plugins.push({ ...like, id, version: "2026.12.18", file, source: { kind: "base16", url: "https://example.org/" } });
      st.items[id] = { sourceKind: "base16", version: "2026.12.18" };
    }
    st.items["skin.base16-test-fog"] = { lastProblem: "看不清" };
    writeFileSync(join(s.out, "index.json"), JSON.stringify(ix));
    writeFileSync(join(s.out, "state", "robot-state.json"), JSON.stringify(st));
    return s;
  }
  it("清单、文件、记录都清掉，不写进下架列表，报告里写一行；第二次就什么也不说", async () => {
    const { out, run } = await withOld();
    await run("2026-12-19");
    const ix = readIndex(out);
    expect(ids(ix).some((id) => id.startsWith("skin.base16-"))).toBe(false);
    expect(ids(ix)).toContain("skin.sunrise-test");
    expect(ix.revoked).toEqual([]);
    expect(readdirSync(join(out, "plugins")).some((d) => d.startsWith("skin.base16-"))).toBe(false);
    expect(readFileSync(join(out, "state", "robot-state.json"), "utf8").includes("base16")).toBe(false);
    expect(readFileSync(join(out, "REPORT.md"), "utf8")).toMatch("撤掉旧配色 2 套");
    await run("2026-12-20");
    expect(readFileSync(join(out, "REPORT.md"), "utf8")).not.toMatch("撤掉");
  });
  it("只跑别的来源时也清", async () => {
    const { out, run } = await withOld();
    await run("2026-12-19", { only: ["seeds"] });
    expect(ids(readIndex(out)).some((id) => id.startsWith("skin.base16-"))).toBe(false);
    expect(readIndex(out).revoked).toEqual([]);
  });
});

describe("我们自己做的", () => {
  it("有一个文件写坏了：它不上，同一个来源别的照旧，谁也不会被当成“删掉了”", async () => {
    const { out, run, srcRoot } = setup();
    await run("2026-12-18", { only: ["own"] });
    const before = ids(readIndex(out));
    const f = join(srcRoot, "themes", readdirSync(join(srcRoot, "themes"))[0]);
    writeFileSync(f, "{ 少了一半");
    await run("2026-12-19", { only: ["own"] });
    expect(ids(readIndex(out))).toEqual(before);
    expect(readIndex(out).revoked).toEqual([]);
    expect(readFileSync(join(out, "REPORT.md"), "utf8")).toMatch("出错了");
  });
  it("放错文件夹的（主题文件夹里放了读法包）不收", async () => {
    const { out, run, srcRoot } = setup();
    cpSync(join(srcRoot, "reading-styles", "socratic.json"), join(srcRoot, "themes", "socratic.json"));
    rmSync(join(srcRoot, "reading-styles", "socratic.json"));
    await run("2026-12-18", { only: ["own"] });
    expect(readFileSync(join(out, "review-queue.json"), "utf8").includes("style.socratic")).toBe(false);
    expect(readFileSync(join(out, "REPORT.md"), "utf8")).toMatch("这个文件夹只放 skin");
  });
  it("字体：人工签过就上架，清单里有样字；approve 会把名字、版权、地址、指纹、大小念出来", async () => {
    const { out, run } = setup();
    await run("2026-12-18", { only: ["own"] });
    const p = prepare(out, "font.test-block", "2026.12.18");
    const text = describePlugin(p);
    for (const x of ["测试方块", "读伴测试自己造的字体", p.manifest.font.file.sha256, String(p.manifest.font.file.size), ...p.manifest.font.file.urls]) expect(text).toMatch(x);
    expect(text.includes(p.manifest.font.sample.path)).toBe(false);
    approve({ repo: out, id: "font.test-block", version: "2026.12.18", seed: HUMAN.seed });
    await run("2026-12-19", { only: ["own"] });
    const e = readIndex(out).plugins.find((x) => x.id === "font.test-block");
    expect(e.trust).toBe("human");
    expect(e.needs).toBe(2);
    expect(e.preview.sample.text).toBe("读书测试");
    expect(indexProblems(readIndex(out))).toEqual([]);
  });
  it("改了书库的简介或书单：当天就换新，不等下一次完整检查", async () => {
    const { out, run, srcOverride } = setup();
    await run("2026-12-18", { only: ["seeds"] });
    const f = join(srcOverride, "seeds.json");
    const s = JSON.parse(readFileSync(f, "utf8"));
    s.libraries.find((x) => x.id === "library.test-classics").description = "换了一句介绍。";
    writeFileSync(f, JSON.stringify(s));
    await run("2026-12-19", { only: ["seeds"] });
    expect(readIndex(out).plugins.find((x) => x.id === "library.test-classics").description).toBe("换了一句介绍。");
  });
});

describe("下架", () => {
  it("连不上：连续 7 天才下架（hide），之前留着上一版", async () => {
    const { out, run, table } = setup();
    await run("2026-12-18", { only: ["seeds"] });
    const t2 = { ...table, "https://books.classics-test.org/opds/": { error: "network" } };
    for (let d = 19; d <= 24; d++) {
      await run(`2026-12-${d}`, { only: ["seeds"], table: t2 });
      expect(ids(readIndex(out))).toContain("library.test-classics");
    }
    await run("2026-12-25", { only: ["seeds"], table: t2 });
    const ix = readIndex(out);
    expect(ids(ix)).not.toContain("library.test-classics");
    expect(ix.revoked.find((v) => v.id === "library.test-classics").level).toBe("hide");
    expect(readFileSync(join(out, "REPORT.md"), "utf8")).toMatch("今天下架");
    // 好了以后重新上架，下架列表里去掉
    await run("2026-12-26", { only: ["seeds"] });
    const ix2 = readIndex(out);
    expect(ids(ix2)).toContain("library.test-classics");
    expect(ix2.revoked.some((v) => v.id === "library.test-classics")).toBe(false);
  });

  it("查出连到盗版网站：当天停用（disable），以后也不自动上架", async () => {
    const { out, run, table } = setup();
    await run("2026-12-18", { only: ["seeds"] });
    const t2 = { ...table, "https://books.classics-test.org/get/1.epub": { redirect: "https://dl.libgen-test.org/1.epub" } };
    await run("2026-12-19", { only: ["seeds"], table: t2, full: true });
    let ix = readIndex(out);
    expect(ix.revoked.find((v) => v.id === "library.test-classics").level).toBe("disable");
    await run("2026-12-20", { only: ["seeds"], full: true });
    ix = readIndex(out);
    expect(ids(ix)).not.toContain("library.test-classics");
    expect(ix.revoked.find((v) => v.id === "library.test-classics").level).toBe("disable");
  });

  it("变成要登录：当天下架", async () => {
    const { out, run, table } = setup();
    await run("2026-12-18", { only: ["seeds"] });
    await run("2026-12-19", { only: ["seeds"], table: { ...table, "https://books.classics-test.org/opds/": { status: 401 } } });
    expect(readIndex(out).revoked.find((v) => v.id === "library.test-classics").level).toBe("hide");
  });

  it("来源里没有了：下架；来源这次没跑或者出错：照旧", async () => {
    const { out, run, srcOverride, table } = setup();
    await run("2026-12-18");
    // GitHub 这次出错（搜索 503）：上面的皮肤照旧
    const t2 = { ...table, "https://api.github.com/search/repositories?q=topic%3Aduban-plugin&sort=updated&order=desc&per_page=30": { status: 503 } };
    await run("2026-12-19", { table: t2 });
    expect(ids(readIndex(out))).toContain("skin.sunrise-test");
    // 只跑书库：皮肤照旧
    await run("2026-12-20", { only: ["seeds"] });
    expect(ids(readIndex(out))).toContain("skin.sunrise-test");
    // 我们挑的书库里删掉一个
    const f = join(srcOverride, "seeds.json");
    const s = JSON.parse(readFileSync(f, "utf8"));
    s.libraries = s.libraries.filter((x) => x.id !== "library.test-opds2");
    writeFileSync(f, JSON.stringify(s));
    await run("2026-12-21", { only: ["seeds"] });
    const ix = readIndex(out);
    expect(ids(ix)).not.toContain("library.test-opds2");
    expect(ix.revoked.find((v) => v.id === "library.test-opds2").level).toBe("hide");
  });

  it("GitHub 上的插件：内容变了版本号没改，新的不收、旧的留着", async () => {
    const { out, run, table } = setup();
    await run("2026-12-18", { only: ["github"] });
    const raw = "https://raw.githubusercontent.com/someone-test/duban-skin-sunrise/1111111111111111111111111111111111111111/duban-plugin.json";
    const m = JSON.parse(JSON.stringify(table[raw].json));
    m.description = "改了说明，但没改版本号。";
    await run("2026-12-19", { only: ["github"], table: { ...table, [raw]: { json: m } } });
    const e = readIndex(out).plugins.find((x) => x.id === "skin.sunrise-test");
    expect(e.version).toBe("0.3.0");
    expect(e.description).toBe("暖色的浅色皮肤，测试用。");
  });

  it("GitHub 上的书库：申报一整片公共后缀（*.github.io）不收", async () => {
    const { out, run, table } = setup();
    const raw = "https://raw.githubusercontent.com/someone-test/duban-skin-sunrise/1111111111111111111111111111111111111111/duban-plugin.json";
    const m = { format: 1, id: "library.wide-test", type: "library", version: "1.0.0", name: "宽书库", author: "x", description: "测试", license: "MIT", library: { url: "https://someone.github.io/opds/", domains: ["*.github.io"] } };
    await run("2026-12-18", { only: ["github"], table: { ...table, [raw]: { json: m } } });
    expect(ids(readIndex(out))).not.toContain("library.wide-test");
    expect(readFileSync(join(out, "REPORT.md"), "utf8")).toMatch("太宽");
  });

  it("GitHub 上的插件：皮肤夹带多余的东西（样式代码）不收", async () => {
    const { out, run, table } = setup();
    const raw = "https://raw.githubusercontent.com/someone-test/duban-skin-sunrise/1111111111111111111111111111111111111111/duban-plugin.json";
    const m = JSON.parse(JSON.stringify(table[raw].json));
    m.css = "body{}";
    await run("2026-12-18", { only: ["github"], table: { ...table, [raw]: { json: m } } });
    expect(ids(readIndex(out))).not.toContain("skin.sunrise-test");
    expect(readFileSync(join(out, "REPORT.md"), "utf8")).toMatch("不合规矩");
  });
});

describe("钥匙和人工签名工具（不碰真的钥匙串）", () => {
  it("keygen：不存钥匙串时打印种子和公钥，格式对", () => {
    const lines = [];
    const k = keygen({ print: (s) => lines.push(s) });
    expect(Buffer.from(k.seed, "base64")).toHaveLength(32);
    expect(publicKeyFromSeed(k.seed)).toBe(k.publicKey);
    expect(lines).toContain(k.seed);
    expect(lines).toContain(k.publicKey);
  });
  it("keygen --keychain：私钥经标准输入交给 security，不在参数里；已有的不覆盖", () => {
    const calls = [];
    const run = (args, input) => {
      calls.push({ args, input });
      return { status: args[0] === "find-generic-password" ? 44 : 0, stdout: "", stderr: "" };
    };
    const lines = [];
    const k = keygen({ keychain: "duban-plugins-test", run, print: (s) => lines.push(s) });
    expect(k.seed).toBeUndefined();
    const add = calls.find((c) => c.args[0] === "-i");
    expect(add.input).toMatch(/^add-generic-password -a duban -s duban-plugins-test /);
    expect(calls.every((c) => c.args.join(" ").includes("add-generic-password -w") === false)).toBe(true);
    expect(lines.join("\n")).toMatch(k.publicKey);
    const exists = () => ({ status: 0, stdout: "", stderr: "" });
    expect(() => storeInKeychain("duban-plugins-test", "x", { run: exists })).toThrow("--replace");
    expect(() => storeInKeychain("bad name; rm", "x", { run: exists })).toThrow();
  });
  it("approve：人工私钥先看环境变量，再问钥匙串（这里用假的）", () => {
    expect(humanKey({ env: { DUBAN_HUMAN_KEY: "abc" } })).toBe("abc");
    const asked = [];
    expect(humanKey({ env: {}, run: (a) => (asked.push(a), { status: 0, stdout: "seed\n" }) })).toBe("seed");
    expect(asked[0]).toEqual(["find-generic-password", "-s", "duban-plugins-human", "-w"]);
    expect(() => humanKey({ env: {}, run: () => ({ status: 44, stdout: "" }) })).toThrow("keygen");
  });
  it("approve：不是 keys.json 里的人工钥匙不签；文件和版本对不上不签", async () => {
    const { out, run } = setup();
    await run("2026-12-18", { only: ["own"] });
    expect(() => approve({ repo: out, id: "style.socratic", version: "2026.12.18", seed: AUTO.seed })).toThrow("不是 keys.json");
    expect(() => approve({ repo: out, id: "style.socratic", version: "2026.12.17", seed: HUMAN.seed })).toThrow("找不到");
    const r = approve({ repo: out, id: "style.socratic", version: "2026.12.18", seed: HUMAN.seed });
    expect(readFileSync(r.path, "utf8").trim()).toBe(r.sig);
  });
});

describe("给读伴测试用的假市场", () => {
  it("v1 / v2 / revoked 都合规矩，签名验得过，读法包带人工签名", () => {
    for (const variant of ["v1", "v2", "revoked"]) {
      const m = buildDevMarket({ autoKey: AUTO.seed, humanKey: HUMAN.seed, variant });
      expect(selfCheck(m)).toEqual([]);
      expect(verifyBytes(m.files["index.json"], m.files["index.json.sig"].toString().trim(), AUTO.publicKey)).toBe(true);
      for (const e of m.index.plugins.filter((x) => x.trust === "human")) expect(verifyBytes(Buffer.from(approvalMessage(e)), e.approval.sig, HUMAN.publicKey)).toBe(true);
    }
    const v1 = buildDevMarket({ autoKey: AUTO.seed, humanKey: HUMAN.seed });
    // 第二步的几样：都在；给更新的读伴准备的两项，现在的规矩要跳过
    for (const id of ["skin.duban-test-theme", "font.duban-test", "style.duban-test-asks", "library.duban-test-wiki", ...FUTURE_IDS]) expect(ids(v1.index)).toContain(id);
    expect(v1.index.plugins.filter((e) => !entrySupported(e)).map((e) => e.id)).toEqual(FUTURE_IDS);
    const font = v1.index.plugins.find((e) => e.id === "font.duban-test");
    const ff = JSON.parse(v1.files[font.file].toString("utf8")).font.file;
    expect(ff.urls).toEqual(TEST_FONT_URLS);
    for (const u of ff.urls) expect(sha256Hex(fontFiles()[u])).toBe(ff.sha256);
    const v2 = buildDevMarket({ autoKey: AUTO.seed, humanKey: HUMAN.seed, variant: "v2" });
    expect(v2.index.seq).toBeGreaterThan(v1.index.seq);
    expect(v2.index.plugins.find((e) => e.id === "library.duban-test").permissions.domains).toEqual(["*.duban-cdn.org", "*.duban-test.org"]);
    expect(TEST_LIBRARY_URL).toBe("https://books.duban-test.org/opds/root.xml");
    expect(v1.files["site/opds/root.xml"].toString()).toMatch("new.xml");
  });
  it("假书库网站本身能过机器人的书库检查", async () => {
    const { checkLibrary } = await import("./checks/library.mjs");
    const { createNet } = await import("./lib/net.mjs");
    const m = buildDevMarket({ autoKey: AUTO.seed, humanKey: HUMAN.seed });
    const table = {};
    for (const [p, b] of Object.entries(m.files)) if (p.startsWith("site/")) table[`https://books.duban-test.org/${p.slice(5)}`] = { type: p.endsWith(".xml") ? "application/atom+xml;profile=opds-catalog" : p.endsWith(".epub") ? "application/epub+zip" : "text/plain", base64: b.toString("base64") };
    const r = await checkLibrary({ url: TEST_LIBRARY_URL, curated: true }, createNet({ fetch: createFakeFetch(table), sleep: async () => {} }));
    expect(r.status).toBe("pass");
    expect(r.domains).toEqual(["*.duban-test.org"]);
  });
  it("每一种坏情况都确实是坏的（签名、指纹、seq 或者规矩至少一样过不了）", () => {
    const good = buildDevMarket({ autoKey: AUTO.seed, humanKey: HUMAN.seed });
    for (const c of Object.keys(BAD_CASES)) {
      const m = buildDevMarket({ autoKey: AUTO.seed, humanKey: HUMAN.seed, bad: [c] });
      const sig = m.files["index.json.sig"]?.toString().trim();
      const sigOk = !!sig && verifyBytes(m.files["index.json"], sig, AUTO.publicKey);
      let ix = null;
      try {
        ix = JSON.parse(m.files["index.json"].toString("utf8"));
      } catch {}
      const problems = [];
      if (!sigOk) problems.push("签名");
      if (!ix) problems.push("JSON");
      else {
        if (ix.seq < good.index.seq) problems.push("seq");
        problems.push(...indexProblems(ix));
        for (const e of ix.plugins) {
          if (!entrySupported(e)) continue;
          const b = m.files[e.file];
          if (sha256Hex(b) !== e.sha256 || b.length !== e.size) problems.push(`${e.id} 指纹`);
          let mm = null;
          try {
            mm = JSON.parse(b.toString("utf8"));
          } catch {}
          const v = mm ? validateManifest(mm) : { ok: false };
          if (!v.ok) problems.push(`${e.id} 规矩`);
          else if (!entryMatchesManifest(e, mm)) problems.push(`${e.id} 对不上`);
          else if (mm.type !== e.type) problems.push(`${e.id} 种类`);
          else if (JSON.stringify((e.permissions?.domains || []).slice().sort()) !== JSON.stringify((mm.library?.domains || []).slice().sort())) problems.push(`${e.id} 网站`);
          if (e.trust === "human" && !(e.approval && verifyBytes(Buffer.from(approvalMessage(e)), e.approval.sig, HUMAN.publicKey))) problems.push(`${e.id} 人工签名`);
        }
      }
      expect(problems.length > 0 ? c : `${c} 居然没问题`).toBe(c);
    }
  });
});
