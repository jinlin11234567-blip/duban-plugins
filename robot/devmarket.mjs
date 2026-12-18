#!/usr/bin/env node
// 给读伴的自动测试造一个假市场（签好名的 index.json、插件文件，外加一个假书库网站的静态文件）。
//
//   node robot/devmarket.mjs --out <目录> --auto-key <b64种子> --human-key <b64种子>
//                            [--variant v1|v2|revoked] [--seq N] [--bad <情形>[,<情形>…]] [--now <时间>]
//
// 内容全是自己编的：三套皮肤、一个书库（网址在 books.duban-test.org，规矩不许 localhost，
// 读伴的测试把这个域名的请求转给本机的假服务，网站内容见 <目录>/site/）、两个读法包（带人工签名）。
// --variant v2：每个插件出新版本，皮肤换了颜色，书库多要一个网站 *.duban-cdn.org（读伴应先问读者）；
// --variant revoked：在 v1 的基础上下架一个皮肤（hide）和书库（disable）。
// --bad 造坏的情况，读伴应当全部拒绝，情形见 BAD_CASES。
// 打印一行 JSON：两把测试公钥、书库网址、可用的情形。

import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { approvalMessage, entryFile, FORMAT, indexProblems, validateManifest } from "./rules.mjs";
import { parseArgs } from "./lib/args.mjs";
import { base16ToSkin } from "./checks/skin.mjs";
import { buildEntry, manifestBytes, orderManifest, serializeIndex } from "./lib/market.mjs";
import { generateKeys, publicKeyFromSeed, signBytes } from "./lib/sign.mjs";
import { prettyJson, sha256Hex } from "./lib/text.mjs";
import { makeZip } from "./lib/zip.mjs";

export const TEST_LIBRARY_HOST = "books.duban-test.org";
export const TEST_LIBRARY_URL = `https://${TEST_LIBRARY_HOST}/opds/root.xml`;

export const BAD_CASES = {
  "bad-sig": "清单的签名是别的内容的签名（签名对不上）",
  "wrong-key": "清单是用另一把不认识的钥匙签的",
  "missing-sig": "没有 index.json.sig",
  "tampered-index": "签完名以后清单被改了一个字",
  "tampered-file": "皮肤的插件文件被改了一个字（指纹对不上）",
  "seq-back": "清单编号倒退（seq 比正常的小）",
  "no-approval": "读法包缺少人工签名",
  "bad-approval": "读法包的人工签名是自动钥匙签的（不是人工钥匙）",
  "extra-field": "皮肤的插件文件夹带了多余的一项 css（样式代码）",
  "style-code": "皮肤的颜色里夹带样式代码",
  "low-contrast": "皮肤的正文颜色和纸面几乎一样（看不清）",
  "lib-ip": "书库地址是 IP",
  "lib-localhost": "书库地址是本机",
  "lib-http": "书库地址是 http",
  "lib-undeclared": "书库地址不在它申报的网站里",
  "lib-pirate": "书库申报的网站在盗版名单里",
  "style-url": "读法包里带网址（人工签名是对的）",
  "type-swap": "清单说是皮肤，文件其实是书库",
  "domains-mismatch": "清单里书库的网站和文件里的不一样",
  "too-big": "插件文件超过 64 KB（清单里谎报了大小）",
  "bad-json": "清单不是正确的 JSON（签名是对的）",
};

// —— 自己编的内容 ——

const PALETTES = {
  "skin.duban-test-ink": {
    name: "测试墨夜",
    v1: ["#1d1f24", "#262931", "#30343e", "#5c6370", "#a9afbc", "#dfe3ea", "#eef1f5", "#f7f9fb", "#e5737a", "#e6a06b", "#e8cf7d", "#9bcf8e", "#7fcbd3", "#82aef0", "#c29be6", "#b88466"],
    v2: ["#1a1c21", "#24272e", "#2e323b", "#5c6370", "#a9afbc", "#e1e5ec", "#eef1f5", "#f7f9fb", "#e5737a", "#e6a06b", "#e8cf7d", "#9bcf8e", "#7fcbd3", "#88b4f2", "#c29be6", "#b88466"],
  },
  "skin.duban-test-paper": {
    name: "测试宣纸",
    v1: ["#f8f5ec", "#efeadd", "#e4ddca", "#a39a86", "#6e6656", "#2d2a24", "#1f1d19", "#141310", "#a8432f", "#a65f1c", "#8a6a00", "#3d6e2f", "#246c6c", "#2c5d93", "#6c4a8c", "#7a5a3a"],
    v2: ["#faf7ee", "#f0ebde", "#e5decb", "#a39a86", "#6e6656", "#2b2822", "#1f1d19", "#141310", "#a8432f", "#a65f1c", "#8a6a00", "#3d6e2f", "#246c6c", "#2a5a90", "#6c4a8c", "#7a5a3a"],
  },
  "skin.duban-test-mint": {
    name: "测试薄荷",
    v1: ["#eef6f2", "#e2efe8", "#d3e6dc", "#93ab9f", "#5d7468", "#1f2d26", "#16211b", "#0e1611", "#b0413e", "#b3651f", "#86700a", "#2f7046", "#1f6f6a", "#2f6390", "#71508f", "#6f5a40"],
    v2: ["#edf6f1", "#e1eee7", "#d2e5db", "#93ab9f", "#5d7468", "#1d2b24", "#16211b", "#0e1611", "#b0413e", "#b3651f", "#86700a", "#2f7046", "#1f6f6a", "#2d6090", "#71508f", "#6f5a40"],
  },
};

const STYLES = {
  "style.duban-test-quiet": {
    name: "测试：少说多问",
    label: "少说多问",
    hint: "回答尽量短，最后留一个小问题。",
    prompt: "这是测试用的读法。回答照常分【书里】【补充】，引原话用「」，一字不改。每次回答尽量短，在【补充】最后留一个小问题请读者想一想。",
  },
  "style.duban-test-plain": {
    name: "测试：大白话",
    label: "大白话",
    hint: "用最平常的话讲书里的意思。",
    prompt: "这是测试用的读法。回答照常分【书里】【补充】，引原话用「」，一字不改。少用术语，用最平常的话讲清意思，必要时在【补充】里打一个比方。",
  },
};

function palette(arr) {
  return Object.fromEntries(arr.map((c, i) => ["base0" + i.toString(16).toUpperCase(), c]));
}

function manifests(variant) {
  const v2 = variant === "v2";
  const version = v2 ? "1.1.0" : "1.0.0";
  const out = [];
  for (const [id, p] of Object.entries(PALETTES)) {
    const s = base16ToSkin(palette(v2 ? p.v2 : p.v1));
    if (!s.ok) throw new Error(`假皮肤 ${id} 自己就不合格：${s.problems.join("；")}`);
    out.push({ format: FORMAT, id, type: "skin", version, name: p.name, author: "读伴测试", description: `测试用的${s.base === "dark" ? "深色" : "浅色"}皮肤。`, license: "CC0-1.0", skin: { base: s.base, colors: s.colors } });
  }
  out.push({
    format: FORMAT,
    id: "library.duban-test",
    type: "library",
    version,
    name: "测试书库",
    author: "读伴测试",
    description: "测试用的书库，书都是自己编的。",
    homepage: `https://${TEST_LIBRARY_HOST}/`,
    license: "CC0-1.0",
    library: { url: TEST_LIBRARY_URL, domains: v2 ? ["*.duban-cdn.org", "*.duban-test.org"] : ["*.duban-test.org"], lang: ["zh"] },
  });
  for (const [id, s] of Object.entries(STYLES)) {
    out.push({ format: FORMAT, id, type: "readingStyle", version, name: s.name, author: "读伴测试", description: `测试用的读法包：${s.hint}`, license: "CC0-1.0", readingStyle: { label: s.label, prompt: s.prompt, hint: s.hint } });
  }
  return out.map(orderManifest);
}

/** 假书库网站的静态文件（路径相对 https://books.duban-test.org/） */
export function siteFiles() {
  const B = `https://${TEST_LIBRARY_HOST}`;
  const atom = (body) => `<?xml version="1.0" encoding="utf-8"?>\n<feed xmlns="http://www.w3.org/2005/Atom" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:opds="http://opds-spec.org/2010/catalog">\n${body}\n</feed>\n`;
  const book = (n, title, author, year) => `<entry><id>urn:duban-test:${n}</id><title>${title}</title><author><name>${author}</name></author><dcterms:issued>${year}</dcterms:issued><dcterms:language>zh</dcterms:language><summary>测试用的书，内容是自己编的。</summary>
<link rel="http://opds-spec.org/acquisition/open-access" type="application/epub+zip" href="${B}/books/${n}.epub"/>
<link rel="http://opds-spec.org/acquisition/open-access" type="text/plain" href="${B}/books/${n}.txt"/></entry>`;
  const epub = (title, text) =>
    makeZip({
      mimetype: "application/epub+zip",
      "META-INF/container.xml": `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`,
      "OEBPS/content.opf": `<?xml version="1.0" encoding="utf-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">urn:duban-test:${title}</dc:identifier><dc:title>${title}</dc:title><dc:language>zh</dc:language></metadata><manifest><item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/></manifest><spine><itemref idref="c1"/></spine></package>`,
      "OEBPS/nav.xhtml": `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>目录</title></head><body><nav epub:type="toc"><ol><li><a href="c1.xhtml">第一章</a></li></ol></nav></body></html>`,
      "OEBPS/c1.xhtml": `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>第一章</title></head><body><h1>第一章</h1><p>${text}</p></body></html>`,
    });
  const t1 = "河边有一座小磨坊，磨坊里住着一位爱记账的老人。他每天把水声记成数字，说水也有自己的脾气。";
  const t2 = "灯塔看守人在本子上画下每一艘经过的船，画到第一百艘时，他发现船的影子比船走得慢。";
  return {
    "opds/root.xml": atom(`<id>urn:duban-test:root</id><title>测试书库</title><updated>2026-12-18T00:00:00Z</updated>
<link rel="self" type="application/atom+xml;profile=opds-catalog;kind=navigation" href="${B}/opds/root.xml"/>
<link rel="search" type="application/opensearchdescription+xml" href="${B}/opds/search.xml"/>
<entry><id>urn:duban-test:new</id><title>最新的书</title><updated>2026-12-18T00:00:00Z</updated><link rel="subsection" type="application/atom+xml;profile=opds-catalog;kind=acquisition" href="${B}/opds/new.xml"/></entry>`),
    "opds/new.xml": atom(`<id>urn:duban-test:new</id><title>最新的书</title><updated>2026-12-18T00:00:00Z</updated>
${book(1, "磨坊记账", "林间", 1903)}
${book(2, "灯塔与船影", "海野", 1911)}`),
    "opds/search.xml": `<?xml version="1.0" encoding="utf-8"?>\n<OpenSearchDescription xmlns="http://a9.com/-/spec/opensearch/1.1/"><ShortName>测试书库</ShortName><Url type="application/atom+xml;profile=opds-catalog" template="${B}/opds/new.xml?q={searchTerms}"/></OpenSearchDescription>\n`,
    "books/1.epub": epub("磨坊记账", t1),
    "books/1.txt": `磨坊记账\n\n第一章\n\n${t1}\n`,
    "books/2.epub": epub("灯塔与船影", t2),
    "books/2.txt": `灯塔与船影\n\n第一章\n\n${t2}\n`,
  };
}

/** 造市场。返回 { files: { 相对路径: Buffer }, keys } */
export function buildDevMarket({ autoKey, humanKey, variant = "v1", seq, bad = [], now = "2026-12-18T03:00:00Z" }) {
  const has = (c) => bad.includes(c);
  for (const c of bad) if (!BAD_CASES[c]) throw new Error(`不认识的情形“${c}”，能用的有：${Object.keys(BAD_CASES).join("、")}`);
  const ms = manifests(variant === "v2" ? "v2" : "v1");
  const get = (id) => ms.find((m) => m.id === id);
  const lib = get("library.duban-test");
  const skin = get("skin.duban-test-paper");
  const style = get("style.duban-test-quiet");

  // 改插件文件本身的坏情况（之后照常算指纹、签名：清单是“真的”，只能靠读伴的规矩拦住）
  if (has("extra-field")) skin.css = "body{background:url(https://evil.duban-test.org/steal?text=)}";
  if (has("style-code")) skin.skin.colors.paper = "#ffffff;background:url(https://evil.duban-test.org/x)";
  if (has("low-contrast")) skin.skin.colors.ink = skin.skin.colors.paper === "#f8f5ec" ? "#f0ece0" : "#eeeeee";
  if (has("lib-ip")) lib.library.url = "https://93.184.216.34/opds/root.xml";
  if (has("lib-localhost")) lib.library.url = "https://localhost/opds/root.xml";
  if (has("lib-http")) lib.library.url = `http://${TEST_LIBRARY_HOST}/opds/root.xml`;
  if (has("lib-undeclared")) lib.library.url = "https://books.other-test.org/opds/root.xml";
  if (has("lib-pirate")) lib.library.domains = [...lib.library.domains, "*.libgen-mirror.org"];
  if (has("style-url")) style.readingStyle.prompt += "想了解更多请访问 https://evil.duban-test.org/ 。";

  const files = {};
  const entries = [];
  for (const m of ms) {
    let bytes = manifestBytes(m);
    if (has("too-big") && m.id === skin.id) bytes = Buffer.concat([bytes.subarray(0, bytes.length - 2), Buffer.from(" ".repeat(70 * 1024) + "}\n")]);
    const e = buildEntry(m, bytes, { source: { kind: "own", url: "https://github.com/duban-test/duban-plugins" }, checks: [{ name: "格式", ok: true }, { name: "测试", ok: true, detail: "假市场" }], checkedAt: now });
    if (has("too-big") && m.id === skin.id) e.size = 1000;
    if (e.trust === "human" && !has("no-approval")) {
      const signer = has("bad-approval") && m.id === style.id ? autoKey : humanKey;
      e.approval = { sig: signBytes(Buffer.from(approvalMessage(e), "utf8"), signer) };
    }
    files[entryFile(m.id, m.version)] = bytes;
    entries.push(e);
  }
  if (has("type-swap")) {
    const e = entries.find((x) => x.id === lib.id);
    e.type = "skin";
  }
  if (has("domains-mismatch")) entries.find((x) => x.id === lib.id).permissions = { domains: ["*.duban-test.org", "*.another-test.org"] };
  if (has("tampered-file")) {
    const p = entryFile(skin.id, skin.version);
    const b = Buffer.from(files[p]);
    const i = b.indexOf("测试");
    b.write("试", i, "utf8");
    files[p] = b;
  }

  const revoked = [];
  if (variant === "revoked") {
    revoked.push({ id: "skin.duban-test-mint", reason: "测试：这套皮肤下架了", level: "hide" }, { id: "library.duban-test", reason: "测试：查出这个书库有盗版书", level: "disable" });
  }
  const ix = {
    format: FORMAT,
    seq: has("seq-back") ? 3 : seq ?? (variant === "v2" ? 11 : variant === "revoked" ? 12 : 10),
    generatedAt: now,
    plugins: entries.filter((e) => !revoked.some((r) => r.id === e.id)).sort((a, b) => (a.id < b.id ? -1 : 1)),
    revoked,
  };
  let indexBytes = has("bad-json") ? Buffer.from(serializeIndex(ix).replace(/\}\n$/, "\n")) : Buffer.from(serializeIndex(ix));
  let sigKey = autoKey;
  if (has("wrong-key")) sigKey = generateKeys().seed;
  let sig = signBytes(indexBytes, sigKey);
  if (has("bad-sig")) sig = signBytes(Buffer.concat([indexBytes, Buffer.from(" ")]), autoKey);
  if (has("tampered-index")) indexBytes = Buffer.from(indexBytes.toString("utf8").replace("测试用的书库", "测试用的书屋"));
  files["index.json"] = indexBytes;
  if (!has("missing-sig")) files["index.json.sig"] = Buffer.from(sig + "\n");
  const keys = { auto: publicKeyFromSeed(autoKey), human: publicKeyFromSeed(humanKey) };
  files["keys.json"] = Buffer.from(prettyJson(keys));
  for (const [p, b] of Object.entries(siteFiles())) files[`site/${p}`] = Buffer.isBuffer(b) ? b : Buffer.from(b);
  return { files, keys, index: ix };
}

/** 好的市场应该完全合规矩（测试里用；坏的情形本来就不合） */
export function selfCheck(market) {
  const problems = indexProblems(JSON.parse(market.files["index.json"].toString("utf8")));
  for (const e of market.index.plugins) {
    const b = market.files[e.file];
    if (sha256Hex(b) !== e.sha256) problems.push(`${e.id} 指纹不对`);
    const v = validateManifest(JSON.parse(b.toString("utf8")));
    if (!v.ok) problems.push(`${e.id}：${v.problems.join("；")}`);
  }
  return problems;
}

function main() {
  const { opts } = parseArgs(process.argv.slice(2));
  if (!opts.out || !opts["auto-key"] || !opts["human-key"]) throw new Error("用法：node robot/devmarket.mjs --out <目录> --auto-key <b64种子> --human-key <b64种子> [--variant v1|v2|revoked] [--seq N] [--bad <情形>]");
  const bad = opts.bad ? String(opts.bad).split(",").map((s) => s.trim()).filter(Boolean) : [];
  const m = buildDevMarket({ autoKey: opts["auto-key"], humanKey: opts["human-key"], variant: opts.variant || "v1", seq: opts.seq ? Number(opts.seq) : undefined, bad, now: opts.now || undefined });
  const out = resolve(opts.out);
  rmSync(join(out, "plugins"), { recursive: true, force: true });
  rmSync(join(out, "index.json.sig"), { force: true });
  for (const [p, b] of Object.entries(m.files)) {
    mkdirSync(join(out, p, ".."), { recursive: true });
    writeFileSync(join(out, p), b);
  }
  console.log(JSON.stringify({ autoPublicKey: m.keys.auto, humanPublicKey: m.keys.human, libraryUrl: TEST_LIBRARY_URL, libraryHost: TEST_LIBRARY_HOST, seq: m.index.seq, plugins: m.index.plugins.map((e) => `${e.id}@${e.version}`), badCases: Object.keys(BAD_CASES) }));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (e) {
    console.error(`出错了：${e.message}`);
    process.exit(1);
  }
}
