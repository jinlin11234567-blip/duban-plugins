// @vitest-environment node
// 词典：文件的写和查、规矩、机器人检查、给人看的样子。词条全是自己编的（devmarket.mjs 里的两本小词典）。
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe as explain, peekDict } from "./approve.mjs";
import { readCsv, splitParts } from "./builddict.mjs";
import { checkDict, openDictBytes } from "./checks/dict.mjs";
import { buildDevMarket, dictFiles, testDicts } from "./devmarket.mjs";
import { dictKey, foldMap, openDictFile, splitWord } from "./dictformat.mjs";
import { writeDict } from "./lib/dictwrite.mjs";
import { createNet } from "./lib/net.mjs";
import { createFakeFetch } from "./lib/offline.mjs";
import { generateKeys } from "./lib/sign.mjs";
import { sha256Hex } from "./lib/text.mjs";
import { entryMatchesManifest, entrySupported, manifestDomains, manifestNeeds, MAX_DICT_PART, validateManifest } from "./rules.mjs";
import { describe, expect, it } from "./test/kit.mjs";
import { T2S_PAIRS } from "./t2s-table.mjs";

const NOW = new Date("2026-12-19T03:00:00Z");
const manifest = (k = "zh", over = {}) => ({ format: 1, id: `dict.test-${k}`, type: "dict", version: "1.0.0", name: "试典", author: "测试", description: "测试用", license: "CC0-1.0", dict: { ...structuredClone(testDicts()[k].body), ...over } });
const bad = (m) => {
  const v = validateManifest(m);
  return v.ok ? "" : v.problems.join("；");
};
const words = async (d, w) => (await d.lookup(w)).map((h) => h.entry.w + (h.form ? "~" : ""));

describe("词典文件", () => {
  it("同样的词条写两遍一个字节都不差；写进去的原样读得出来", async () => {
    const info = { from: "zh", to: "zh", title: "甲", edition: "1", copyright: "测", licenseUrl: "https://example.org/l" };
    const entries = [{ w: "燈火", t: "燈的光。\n第二行 <b>" }, { w: "山", t: "高起來的地。", r: ["ㄕㄢ"], x: [["備註", "無"]] }];
    const a = writeDict({ info, entries, fold: T2S_PAIRS });
    expect(a.equals(writeDict({ info, entries, fold: T2S_PAIRS }))).toBe(true);
    const d = await openDictBytes(a);
    expect(d.info.entries).toBe(2);
    expect((await d.lookup("灯火"))[0].entry).toEqual({ w: "燈火", t: "燈的光。\n第二行 <b>" });
    expect((await d.lookup("山"))[0].entry.x).toEqual([["備註", "無"]]);
  });
  it("简体、繁体都查得到；一个简体字对着好几个繁体字的都列出来，一模一样的排最前", async () => {
    const d = await openDictBytes(testDicts().zh.bytes);
    expect(await words(d, "灯塔")).toEqual(["燈塔"]);
    expect(await words(d, "燈塔")).toEqual(["燈塔"]);
    expect((await words(d, "后")).sort()).toEqual(["后", "後"].sort());
    expect((await words(d, "后"))[0]).toBe("后");
    expect((await words(d, "後"))[0]).toBe("後");
    expect(await words(d, "干")).toHaveLength(3);
    expect(await words(d, "「磨坊」，")).toEqual(["磨坊"]);
    expect(await words(d, "没有的词")).toEqual([]);
    expect(await words(d, "，")).toEqual([]);
  });
  it("英文：大小写、首尾标点不碍事；变形指到原形，自己也有释义时两条都给、自己的在前", async () => {
    const d = await openDictBytes(testDicts().en.bytes);
    expect(await words(d, "Ran,")).toEqual(["run~"]);
    expect(await words(d, "companies")).toEqual(["company~"]);
    expect(await words(d, "left")).toEqual(["left", "leave~"]);
    expect(dictKey("“Don’t ”", "en")).toBe("don't");
    expect(dictKey("八仙過海，各顯神通", "zh", foldMap(T2S_PAIRS))).toBe("八仙过海各显神通");
  });
  it("拆开来查：中文取最长的一段段、不重复；英文去掉所有格、按连字符分开；多了说明还有", async () => {
    const zh = await openDictBytes(testDicts().zh.bytes);
    const en = await openDictBytes(testDicts().en.bytes);
    expect(await splitWord(zh, "不亦")).toEqual({ parts: ["不", "亦"], more: false });
    expect(await splitWord(zh, "灯塔老人不不")).toEqual({ parts: ["灯塔", "老人", "不"], more: false });
    expect(await splitWord(zh, "灯塔老人不", 2)).toEqual({ parts: ["灯塔", "老人"], more: true });
    expect(await splitWord(zh, "囧囧")).toEqual({ parts: [], more: false });
    expect((await splitWord(en, "lamp’s")).parts).toEqual(["lamp"]);
    expect((await splitWord(en, "lighthouse-keeper")).parts).toEqual(["lighthouse", "keeper"]);
  });
  it("查一个词只读几小段；缺了一截、改了一个字节都认得出，抛的是“词典坏了”", async () => {
    const bytes = testDicts().zh.bytes;
    const opened = (b) => openDictBytes(b).then((d) => d.lookup("灯塔"));
    const name = async (p) => p.then(() => "", (e) => e.name);
    expect(await name(opened(bytes.subarray(0, bytes.length - 1)))).toBe("DictError");
    for (const at of [0, 20, bytes.length - 3]) {
      const b = Buffer.from(bytes);
      b[at] ^= 1;
      expect(await name(opened(b))).toBe("DictError");
    }
    // 读不了（磁盘出错）不是词典坏了：原来的错照抛，不能因此停用
    const io = openDictFile({ size: 10, read: () => Promise.reject(new Error("磁盘忙")), inflate: () => null });
    expect(await io.catch((e) => e.message)).toBe("磁盘忙");
  });
});

describe("词典的规矩", () => {
  it("写全了的可以；要人工签名、第 3 级；网站就是各段下载地址的那几个", () => {
    expect(bad(manifest())).toBe("");
    expect(manifestNeeds(manifest())).toBe(3);
    expect(manifestDomains(manifest())).toEqual(["cdn.jsdelivr.net", "fastly.jsdelivr.net", "gcore.jsdelivr.net", "raw.githubusercontent.com"]);
  });
  it("地址、段数、大小、许可证、多出来的东西都查", () => {
    const file = testDicts().zh.body.file;
    const [p] = file.parts;
    const parts = (ps, size) => manifest("zh", { file: { ...file, parts: ps, ...(size ? { size } : {}) } });
    expect(bad(parts([{ ...p, urls: ["https://dicts.example/x"] }]))).toMatch("只能从");
    expect(bad(parts(Array(5).fill(p)))).toMatch("1～4 段");
    expect(bad(parts([p]))).toMatch("对不上");
    expect(bad(parts([{ ...p, size: MAX_DICT_PART + 1 }]))).toMatch("19 MB");
    expect(bad({ ...manifest(), license: "OFL-1.1" })).toMatch("许可证");
    expect(bad(manifest("zh", { notice: "长".repeat(3001) }))).toMatch("使用说明");
    expect(bad(manifest("zh", { script: "x" }))).not.toBe("");
    expect(bad(manifest("zh", { from: "fr" }))).toMatch("英文");
  });
  it("清单的预览带着出处、使用说明全文、词条数、样例和大小；和插件文件对不上就不认", () => {
    const keys = { a: generateKeys(), h: generateKeys() };
    const m = buildDevMarket({ autoKey: keys.a.seed, humanKey: keys.h.seed });
    const e = m.index.plugins.find((x) => x.id === "dict.duban-test-zh");
    expect(entrySupported(e)).toBe(true);
    expect(e.trust).toBe("human");
    expect(e.preview.dict.notice).toBe(testDicts().zh.body.notice);
    expect(e.preview.dict.samples).toHaveLength(1);
    expect(e.preview.size).toBe(testDicts().zh.bytes.length);
    const pm = JSON.parse(m.files[e.file].toString("utf8"));
    expect(entryMatchesManifest(e, pm)).toBe(true);
    expect(entryMatchesManifest({ ...e, needs: 2 }, pm)).toBe(false);
  });
});

describe("词典检查", () => {
  const LIC = testDicts().zh.body.licenseUrl;
  const table = (extra = {}) => ({ ...Object.fromEntries(Object.entries(dictFiles()).map(([u, b]) => [u, { type: "application/octet-stream", base64: b.toString("base64") }])), [LIC]: { body: "Creative Commons CC0 1.0 Universal" }, ...extra });
  const check = async (t, { m = manifest(), item = {}, now = NOW, full } = {}) => {
    const f = createFakeFetch(t);
    return { r: await checkDict(m, createNet({ fetch: f, sleep: async () => {} }), { now, item, full }), calls: f.calls, item };
  };
  const whole = (o) => o.calls.filter((c) => c.url !== LIC && !c.headers.range).length;

  it("都对：每段整个下载一次，别的地址只要开头；7 天内不重下", async () => {
    const a = await check(table());
    expect(a.r.status).toBe("pass");
    expect(whole(a)).toBe(2);
    expect(a.calls).toHaveLength(9);
    expect(a.item.dictCheck.sha256).toBe(sha256Hex(testDicts().zh.bytes));
    const day = (n) => new Date(NOW.getTime() + n * 86400000);
    expect(whole(await check(table(), { item: { ...a.item }, now: day(6) }))).toBe(0);
    expect(whole(await check(table(), { item: { ...a.item }, now: day(7) }))).toBe(2);
    expect(whole(await check(table(), { item: { ...a.item }, full: true }))).toBe(2);
  });
  it("一段的指纹不对、段的次序反了、词条数不对、样例对不上、文件里夹着怪字符：都不过", async () => {
    const m = manifest();
    const [p1, p2] = m.dict.file.parts;
    const why = async (mm, t = table()) => {
      const { r, item } = await check(t, { m: mm });
      expect(r.status).toBe("fail");
      expect(r.severity).toBe("broken");
      expect(item.dictCheck).toBeUndefined();
      return r.reason;
    };
    const file = m.dict.file;
    expect(await why(manifest("zh", { file: { ...file, parts: [{ ...p1, sha256: "0".repeat(64) }, p2] } }))).toMatch("第 1 段指纹对不上");
    expect(await why(manifest("zh", { file: { ...file, parts: [p2, p1] } }))).toMatch("拼起来的词典指纹对不上");
    expect(await why(manifest("zh", { entries: 99 }))).toMatch("词条数对不上");
    expect(await why(manifest("zh", { notice: "改过的说明" }))).toMatch("notice");
    expect(await why(manifest("zh", { samples: [{ word: "灯塔", text: "別的話" }] }))).toMatch("样例");
    const odd = writeDict({ info: { from: "en", to: "zh", title: "t", edition: "1", copyright: "c", licenseUrl: LIC }, entries: [{ w: "a", t: "反\u202e转" }] });
    const u = "https://cdn.jsdelivr.net/gh/a-test/d@1/x.dict";
    const om = manifest("en", { title: "t", edition: "1", copyright: "c", licenseUrl: LIC, entries: 1, samples: undefined, file: { format: "duban-dict-1", size: odd.length, sha256: sha256Hex(odd), parts: [{ urls: [u], size: odd.length, sha256: sha256Hex(odd) }] } });
    expect(await why(om, table({ [u]: { base64: odd.toString("base64") } }))).toMatch("隐形字符");
  });
  it("某一段的地址全连不上是临时问题；许可证不在名单里、全文打不开都不过", async () => {
    const down = Object.fromEntries(testDicts().zh.body.file.parts[1].urls.map((u) => [u, { error: "network" }]));
    expect((await check(table(down))).r.severity).toBe("temporary");
    expect((await check(table({ [LIC]: { status: 404 } }))).r.reason).toMatch("许可证全文");
    expect((await check(table(), { m: { ...manifest(), license: "OFL-1.1" } })).r.reason).toMatch("名单");
  });
});

describe("给人看词典、做词典", () => {
  it("人工审核看得到出处、授权、使用说明全文和抽出来的词条；文件不是登记的那一份就不给看", async () => {
    const m = manifest();
    const dir = mkdtempSync(join(tmpdir(), "duban-dict-"));
    const path = join(dir, "a.dict");
    writeFileSync(path, testDicts().zh.bytes);
    let i = 0;
    const entries = await peekDict(m, { file: path, random: () => (i++ % 10) / 10 });
    expect(entries).toHaveLength(10);
    const text = explain({ manifest: m, bytes: Buffer.from(JSON.stringify(m)), entry: { sha256: "0".repeat(64), permissions: { domains: [] } }, pending: null, message: "" }, { entries });
    for (const s of [m.dict.copyright, m.dict.edition, m.dict.notice, "词条数：13", m.dict.file.sha256, m.dict.file.parts[1].urls[0], `【${entries[0].w}】`]) expect(text).toMatch(s);
    writeFileSync(path, testDicts().en.bytes);
    expect(await peekDict(m, { file: path }).catch((e) => e.message)).toMatch("不对");
    // 没给本机文件：从登记的地址下，第一个地址坏了换下一个
    const files = dictFiles();
    const fetch = async (u) => (u.includes("cdn.") ? { ok: false } : { ok: true, arrayBuffer: async () => files[u] });
    expect(await peekDict(m, { fetch })).toHaveLength(10);
  });
  it("读表格：引号里的逗号、换行、两个引号；分段接起来和原来一样", () => {
    expect([...readCsv('a,"b,c","d ""e"""\n1,"二\n三",\n')]).toEqual([["a", "b,c", 'd "e"'], ["1", "二\n三", ""]]);
    const b = Buffer.from("一二三四五六七八");
    expect(Buffer.concat(splitParts(b)).equals(b)).toBe(true);
  });
});
