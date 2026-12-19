#!/usr/bin/env node
// 从原始数据做出两本词典文件（布局见 dictformat.mjs），并按 jsDelivr 的单个文件上限切成几段。
// 零依赖，Node 20 能跑。原始数据和做好的文件都不进主分支：原始数据几十 MB；做好的文件放公开仓库单独的 dicts 分支
//（jsDelivr 按“仓库某个版本的总大小 ≤ 50 MB”放行，放进主分支整个市场的备用地址都会打不开）。
//
// 用法：
//   node robot/builddict.mjs ecdict      --src <ecdict.csv>  --notice <LICENSE> --out <目录>
//   node robot/builddict.mjs moe-revised --src <下载的 zip>  --notice <使用說明.odt> --out <目录>
//
// 原始数据从哪来（下载下来指纹要和这里一样，不一样就停下：换了版本要人重新看过出处、授权和内容再改这里）：
//   ecdict.csv   https://raw.githubusercontent.com/skywind3000/ECDICT/39cfb9672c0906b63569e0453c2e6abfb9ab182a/ecdict.csv （MIT）
//   LICENSE      同一个提交里的 LICENSE
//   教育部的两个文件在“教育部國語辭典公眾授權網”（CC BY-ND 3.0 TW）
//                https://language.moe.gov.tw/001/Upload/Files/site_content/M0001/respub/index.html
//                资料 …/respub/download/dict_revised_2015_20260929.zip（里面是 Excel）、使用說明 …/respub/reviseddict_10312.odt
//
// 同样的原始数据、同一版 Node 做出来一个字节都不差，可以重做一遍来核对。压缩由 Node 自带的 zlib 做，
// 换了 Node 大版本压出来的字节可能不同（内容一样），所以最后打印里写明是哪一版做的。

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { listZip, readZipEntry } from "./lib/zip.mjs";
import { writeDict } from "./lib/dictwrite.mjs";
import { MAX_DICT_PART } from "./rules.mjs";
import { T2S_PAIRS } from "./t2s-table.mjs";

const sha = (b) => createHash("sha256").update(b).digest("hex");
const SOURCES = {
  "ecdict.csv": "d1ecbdf9ee2b920afb6f430ca6b6bb9f559588cf0dff86e04bd255f9390843cc",
  // MIT 要求转发时带上版权声明和许可全文，所以当“使用说明”放进词典和插件文件
  "ecdict LICENSE": "f8552dd246f61a4e064569eae6194a01c6b3d63b03bf27c6ca863593c549ed0f",
  "dict_revised_2015_20260929.zip": "65a24fff76d0fbfa078541f39761bb9f302bdf7ad6bb48be4ce1052d1b49f609",
  "使用說明.odt": "ea1086d297ac5a7a795246f088cc49fd950f816ea508ed903fee936c4f8718ef",
};
function source(path, name) {
  const b = readFileSync(path);
  if (sha(b) !== SOURCES[name]) throw new Error(`${name} 的指纹对不上，不是登记过的那一份：${sha(b)}`);
  return b;
}

// —— ECDICT ——

const ECDICT = {
  from: "en",
  to: "zh",
  title: "ECDICT 英汉词典",
  edition: "39cfb9672c0906b63569e0453c2e6abfb9ab182a",
  copyright: "Copyright (c) 2025 Linwei。ECDICT：https://github.com/skywind3000/ECDICT",
  licenseUrl: "https://raw.githubusercontent.com/skywind3000/ECDICT/39cfb9672c0906b63569e0453c2e6abfb9ab182a/LICENSE",
};

/** 逐行读 CSV（带引号的格子里可以有逗号、换行、两个引号代表一个引号） */
export function* readCsv(text) {
  let row = [];
  let i = 0;
  const n = text.length;
  while (i < n) {
    let cell;
    if (text[i] === '"') {
      let out = "";
      let j = i + 1;
      for (;;) {
        const q = text.indexOf('"', j);
        if (q < 0) throw new Error("CSV 里有没收尾的引号");
        out += text.slice(j, q);
        if (text[q + 1] !== '"') {
          j = q + 1;
          break;
        }
        out += '"';
        j = q + 2;
      }
      cell = out;
      i = j;
    } else {
      let j = i;
      while (j < n && text[j] !== "," && text[j] !== "\n" && text[j] !== "\r") j++;
      cell = text.slice(i, j);
      i = j;
    }
    row.push(cell);
    if (text[i] === ",") {
      i++;
      if (i === n) row.push("");
      continue;
    }
    if (text[i] === "\r") i++;
    if (text[i] === "\n") i++;
    yield row;
    row = [];
  }
  if (row.length) yield row;
}

/**
 * 收哪些词：有中文释义，而且（有柯林斯星级 / 牛津 3000 / 考试标签 / 语料库词频之一，或者有变形，或者是带音标的单个词）。
 * 剩下五十来万条多是生僻的专名和词组，收进来文件大一倍，读书时几乎用不到
 */
function ecdictEntries(text) {
  const rows = readCsv(text.replace(/^\ufeff/, ""));
  const head = rows.next().value;
  const col = (n) => {
    const i = head.indexOf(n);
    if (i < 0) throw new Error(`ecdict.csv 里没有“${n}”这一列`);
    return i;
  };
  const [word, phonetic, translation, collins, oxford, tag, bnc, frq, exchange] = ["word", "phonetic", "translation", "collins", "oxford", "tag", "bnc", "frq", "exchange"].map(col);
  const num = (v) => v !== "" && v !== "0";
  const entries = [];
  const lemmas = [];
  for (const r of rows) {
    const t = r[translation] || "";
    if (!t.trim()) continue;
    const single = !!(r[phonetic] || "").trim() && !/\s/.test(r[word]);
    if (!(num(r[collins]) || num(r[oxford]) || r[tag] || num(r[bnc]) || num(r[frq]) || r[exchange] || single)) continue;
    // 释义原样放，只把写成“反斜杠 n”两个字符的换行换成真的换行
    const e = { w: r[word], t: t.replace(/\\r\\n|\\n|\\r/g, "\n") };
    if ((r[phonetic] || "").trim()) e.r = [r[phonetic].trim()];
    const forms = [];
    for (const part of (r[exchange] || "").split("/")) {
      const [k, v] = [part.slice(0, part.indexOf(":")), part.slice(part.indexOf(":") + 1).trim()];
      // p 过去式、d 过去分词、i 现在分词、3 第三人称单数、r 比较级、t 最高级、s 复数；0 是“我是谁的变形”，1 是哪种变形
      if (v && "pdi3rts".includes(k) && k) forms.push(v);
      if (v && k === "0") lemmas.push([r[word], v]);
    }
    if (forms.length) e.forms = forms;
    entries.push(e);
  }
  // “0:run”写在变形那一边：原形那一条没列它的时候补上（went 的原形是 go，go 那边也列了就不重复）
  const by = new Map(entries.map((e) => [e.w, e]));
  for (const [form, lemma] of lemmas) {
    const e = by.get(lemma);
    if (e && form !== lemma && !(e.forms || []).includes(form)) (e.forms ||= []).push(form);
  }
  // 自己指自己的变形（run 的过去分词是 run）不用建
  for (const e of entries) if (e.forms) e.forms = e.forms.filter((f) => f.toLowerCase() !== e.w.toLowerCase());
  return entries;
}

// —— 教育部《重編國語辭典修訂本》 ——

const MOE = {
  from: "zh",
  to: "zh",
  title: "重編國語辭典修訂本",
  edition: "2015_20260929",
  copyright: "中華民國教育部（Ministry of Education, R.O.C.）。《重編國語辭典修訂本》（版本編號：2015_20260929）網址：http://dict.revised.moe.edu.tw/",
  licenseUrl: "https://creativecommons.org/licenses/by-nd/3.0/tw/legalcode",
};

const XML = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
// XML 的规矩：文件里的 \r\n 读出来就是一个换行
const unxml = (s) => s.replace(/\r\n?/g, "\n").replace(/&(?:#x([0-9a-fA-F]+)|#(\d+)|(\w+));/g, (m, h, d, n) => (h ? String.fromCodePoint(parseInt(h, 16)) : d ? String.fromCodePoint(Number(d)) : (XML[n] ?? m)));

/** 读 xlsx 的第一张表，一行一个 { 列字母: 文字 } */
export function* readXlsx(buf) {
  const files = listZip(buf);
  const get = (name) => {
    const f = files.find((x) => x.name === name);
    return f ? readZipEntry(buf, f, 400 * 1024 * 1024).toString("utf8") : "";
  };
  const shared = [];
  const ss = get("xl/sharedStrings.xml");
  for (const m of ss.matchAll(/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>|<si\/>/g)) {
    let t = "";
    for (const x of (m[1] || "").matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) t += x[1];
    shared.push(unxml(t));
  }
  const sheet = get("xl/worksheets/sheet1.xml");
  for (const row of sheet.matchAll(/<row(?:\s[^>]*)?>([\s\S]*?)<\/row>/g)) {
    const out = {};
    for (const c of row[1].matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const at = /\br="([A-Z]+)\d+"/.exec(c[1])[1];
      const type = (/\bt="(\w+)"/.exec(c[1]) || [])[1];
      const v = /<v>([\s\S]*?)<\/v>/.exec(c[2] || "");
      if (type === "inlineStr") out[at] = unxml([...(c[2] || "").matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((x) => x[1]).join(""));
      else if (v) out[at] = type === "s" ? shared[Number(v[1])] : unxml(v[1]);
    }
    yield out;
  }
}

/** 从 odt（zip 里的 content.xml）取出全文：一段一行，不改一个字 */
export function readOdt(buf) {
  const f = listZip(buf).find((x) => x.name === "content.xml");
  const xml = readZipEntry(buf, f).toString("utf8");
  return unxml(
    xml
      .slice(xml.indexOf("<office:text"))
      .replace(/<\/text:(?:p|h)>/g, "\n")
      .replace(/<text:(?:tab|s)\b[^>]*\/>/g, " ")
      .replace(/<text:line-break\/>/g, "\n")
      .replace(/<[^>]+>/g, ""),
  ).trim();
}

/**
 * 同一个字，大陆习惯写另一个字、字表又不能那样换的（“乾坤”不能写成“干坤”，“慰藉”不能写成“慰借”……所以字表里没有它们）。
 * 只用来多建一个查找的键：“餅乾”用“饼乾”和“饼干”都查得到，词条本身还是“餅乾”
 */
const ALIAS =
  "乾干着着著着藉借瞭了濛蒙矇蒙衹只祇只甦苏嶽岳痲麻硃朱鍼针铇刨彫雕鵰雕麹曲鞦秋韆千勦剿剉挫痺痹菴庵廕荫傚效脩修雠仇沈沉钜巨牠它妳你鑪炉罏垆遶绕邨村偪逼叡睿堃坤" +
  "妬妒晳皙桠丫毘毗犛牦猨猿甎砖矽硅碁棋祐佑穉稚糉粽耑专虵蛇衒炫裌夹觔斤諠喧跕踮逈迥雰氛穨颓瘖喑犇奔淩凌帐账黏粘";
/** 整个词在大陆写法不同的（台湾写“身分”“想像”） */
const ALIAS_WORDS = [["身分", "身份"], ["想像", "想象"], ["部分", "部份"], ["成分", "成份"], ["本分", "本份"]];

/** 词头里有这些字的，另外能用哪些写法查到（最多三处，免得组合太多） */
function aliasesOf(word) {
  let list = [""];
  let places = 0;
  for (const ch of word) {
    const i = ALIAS_MAP.get(ch);
    if (i && places < 3) {
      places++;
      list = list.flatMap((s) => [s + ch, s + i]);
    } else list = list.map((s) => s + ch);
  }
  for (const [a, b] of ALIAS_WORDS) if (word.includes(a)) list.push(word.replace(a, b));
  return list.filter((s) => s !== word);
}
const ALIAS_MAP = new Map();
{
  const cs = [...ALIAS];
  for (let i = 0; i + 1 < cs.length; i += 2) if (cs[i] !== cs[i + 1]) ALIAS_MAP.set(cs[i], cs[i + 1]);
}
const T2S = new Map();
{
  const cs = [...T2S_PAIRS];
  for (let i = 0; i + 1 < cs.length; i += 2) T2S.set(cs[i], cs[i + 1]);
}

/** 词条里除了词目、注音、拼音、释义以外的栏目，按原表的顺序。字數不放：就是词目有几个字，数得出来 */
const MOE_EXTRA = ["辭條別名", "相似詞", "相反詞", "多音參見訊息", "變體類型", "變體注音", "變體漢語拼音", "異體字", "部首字", "總筆畫數", "部首外筆畫數", "字詞號"];

function moeEntries(zip) {
  const inner = listZip(zip).filter((f) => f.name.endsWith(".xlsx")).sort((a, b) => b.size - a.size)[0];
  const rows = readXlsx(readZipEntry(zip, inner, 100 * 1024 * 1024));
  const head = rows.next().value;
  const at = {};
  for (const [k, v] of Object.entries(head)) at[v.split(" ")[0]] = k;
  for (const n of ["字詞名", "注音一式", "漢語拼音", "釋義", "多音排序", ...MOE_EXTRA]) if (!at[n]) throw new Error(`表里没有“${n}”这一列`);
  const entries = [];
  for (const r of rows) {
    // _x000D_ 是 Excel 写换行符的办法，去掉它只是格式转换；除此以外一个字都不动（授权不许改）
    const get = (n) => (r[at[n]] ?? "").replace(/_x000D_/g, "");
    const w = get("字詞名").trim();
    if (!w) continue;
    const e = { w, t: get("釋義") };
    const sound = [get("注音一式").trim(), get("漢語拼音").trim()].filter(Boolean);
    if (sound.length) e.r = sound;
    const n = get("多音排序").trim();
    if (n && n !== "0") e.n = n;
    const x = MOE_EXTRA.map((name) => [name, get(name).trim()]).filter(([, v]) => v);
    if (x.length) e.x = x;
    const alias = aliasesOf([...w].map((c) => T2S.get(c) || c).join(""));
    if (alias.length) e.alias = alias;
    entries.push(e);
  }
  return entries;
}

// —— 写出来 ——

export function splitParts(file, max = MAX_DICT_PART) {
  const n = Math.ceil(file.length / max);
  // 切得差不多大：哪一段都不会贴着上限
  const size = Math.ceil(file.length / n);
  return Array.from({ length: n }, (_, i) => file.subarray(i * size, Math.min(file.length, (i + 1) * size)));
}

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  if (i < 0 || !process.argv[i + 1]) throw new Error(`缺少 --${name}`);
  return process.argv[i + 1];
}

function main() {
  const which = process.argv[2];
  const out = arg("out");
  let info;
  let entries;
  let fold = "";
  let name;
  if (which === "ecdict") {
    info = { ...ECDICT, notice: source(arg("notice"), "ecdict LICENSE").toString("utf8").trim() };
    name = `ecdict-${ECDICT.edition.slice(0, 7)}`;
    entries = ecdictEntries(source(arg("src"), "ecdict.csv").toString("utf8"));
  } else if (which === "moe-revised") {
    info = { ...MOE, notice: readOdt(source(arg("notice"), "使用說明.odt")) };
    name = `moe-revised-${MOE.edition}`;
    entries = moeEntries(source(arg("src"), "dict_revised_2015_20260929.zip"));
    // 只放这本词典的词头里真的出现过的字：够用了，文件头也小一点
    const used = new Set(entries.flatMap((e) => [...e.w]));
    const cs = [...T2S_PAIRS];
    for (let i = 0; i + 1 < cs.length; i += 2) if (used.has(cs[i])) fold += cs[i] + cs[i + 1];
  } else throw new Error("要做哪一本：ecdict 或 moe-revised");
  const file = writeDict({ info, entries, fold });
  const parts = splitParts(file);
  mkdirSync(out, { recursive: true });
  const { notice, ...rest } = info;
  const desc = { ...rest, entries: entries.length, file: { format: "duban-dict-1", size: file.length, sha256: sha(file), parts: [] } };
  writeFileSync(join(out, `${name}.dict`), file);
  parts.forEach((p, i) => {
    const f = `${name}.dict.${i + 1}`;
    writeFileSync(join(out, f), p);
    desc.file.parts.push({ name: f, size: p.length, sha256: sha(p) });
  });
  console.log(JSON.stringify({ ...desc, notice: notice ? `${notice.length} 字` : undefined, node: process.version, zlib: process.versions.zlib }, null, 2));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (e) {
    console.error(`没做成：${e.message}`);
    process.exitCode = 1;
  }
}
