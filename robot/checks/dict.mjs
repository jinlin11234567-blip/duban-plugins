// 词典检查：读者点“安装”时，读伴会从插件文件里写的地址一段一段下载词典，所以机器人要先真的下一遍——
//   每一段的地址能用、大小和指纹对得上 → 拼起来整个文件的指纹也对得上 → 打得开，词条数、出处、版本和插件文件里写的一样
//   → 每一条都解得开、没有隐形的怪字符 → 抽几个词真的查得到 → 许可证全文打得开、在名单里。
// 词典固定在某一次提交上，同一个指纹 7 天内核对过就不重下，只看地址还通不通（pinned.mjs，和字体共用）。

import { inflateRawSync } from "node:zlib";
import { DICT_LICENSES_OK, MAX_DICT_PART } from "../rules.mjs";
import { openDictFile } from "../dictformat.mjs";
import { bytesProblem, checkLicensePage, checkPinned, mb, recentlyChecked } from "./pinned.mjs";

export const DICT_CHECK_NAMES = { address: "下载地址", file: "词典文件", words: "词条", license: "许可证" };

// 控制字符、改变文字方向的隐形字符、解坏了的字：词条里不该有
const ODD = /[\u0000-\u0008\u000b-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069\ufffd]/;

/** 认得出是哪种许可证的一句话 */
const LICENSE_LOOKS = [
  [/^MIT$/, /Permission is hereby granted, free of charge/i, "MIT 许可证"],
  [/^CC/, /Creative\s*Commons|創用\s*CC/i, "创用 CC 的许可证"],
];

/** 内存里的一整本词典 → 打开（机器人、人工审核都是整本在手里） */
export function openDictBytes(bytes) {
  return openDictFile({ size: bytes.length, read: (at, n) => bytes.subarray(at, Math.min(bytes.length, at + n)), inflate: (z, raw) => inflateRawSync(z, { maxOutputLength: raw + 1 }) });
}

/** 打开一本词典，从头到尾看一遍。没问题返回 { problem: "", info }，有问题 problem 是一句话 */
export async function inspectDict(bytes, d) {
  const dict = await openDictBytes(bytes);
  const { info } = dict;
  if (info.entries !== d.entries) return { problem: `词条数对不上（写的是 ${d.entries} 条，文件里是 ${info.entries} 条）` };
  for (const k of ["from", "to", "title", "edition", "copyright", "licenseUrl", "notice"]) if ((info[k] ?? "") !== (d[k] ?? "")) return { problem: `文件里写的“${k}”和插件文件里的不一样` };
  // 一共就几百块，整本看一遍只要一两秒：坏的、空的、夹着怪字符的词条一条都不放过
  for (let n = 0; n < info.entries; n++) {
    const e = await dict.entry(n);
    const all = [e.w, e.t, ...(e.r || []), ...(e.x || []).flat()];
    if (!e.w.trim() || !e.t.trim()) return { problem: `第 ${n + 1} 条是空的` };
    if (all.some((s) => typeof s !== "string" || ODD.test(s))) return { problem: `“${e.w.slice(0, 20)}”这一条里有不该有的隐形字符` };
  }
  // 抽几个词走一遍读伴查词的路：头、中、尾各一条，加上卡片上的样例
  const words = [0, 0.25, 0.5, 0.75, 1].map((x) => Math.round(x * (info.entries - 1)));
  for (const n of words) {
    const e = await dict.entry(n);
    if (dict.keyOf(e.w) && !(await dict.lookup(e.w)).some((h) => h.entry.w === e.w)) return { problem: `“${e.w.slice(0, 20)}”在词典里却查不到` };
  }
  for (const s of d.samples || []) {
    if (!(await dict.lookup(s.word)).some((h) => h.entry.t.startsWith(s.text))) return { problem: `样例“${s.word}”和词典里的不一样` };
  }
  return { problem: "", info };
}

/** 检查一本词典。返回的样子和 checkFont 一样 */
export async function checkDict(m, net, { now = new Date(), item = {}, full = false } = {}) {
  const checks = [{ name: "格式", ok: true }];
  let requests = 0;
  const d = m.dict;
  const { file } = d;
  const fail = (name, severity, detail) => {
    checks.push({ name, ok: false, detail });
    return { status: "fail", severity, reason: detail, checks, requests };
  };
  if (!DICT_LICENSES_OK.includes(m.license)) return fail(DICT_CHECK_NAMES.license, "broken", `许可证“${m.license}”不在允许转发的名单里`);

  const reused = !full && recentlyChecked(item.dictCheck, file.sha256, now);
  const bodies = [];
  const notes = [];
  for (const [i, part] of file.parts.entries()) {
    const which = file.parts.length > 1 ? `第 ${i + 1} 段` : "";
    const r = await checkPinned({ urls: part.urls, what: `词典${which}`, maxBytes: MAX_DICT_PART, problem: (b) => bytesProblem(b, part), verified: reused, net });
    requests += r.requests;
    if (!r.ok) return fail(DICT_CHECK_NAMES[r.what], r.severity, r.detail);
    notes.push(`${which && `${which}：`}${r.detail}`);
    if (r.body) bodies.push(r.body);
  }
  checks.push({ name: DICT_CHECK_NAMES.address, ok: true, detail: notes.join("；") });

  if (!reused) {
    const whole = Buffer.concat(bodies);
    const why = bytesProblem(whole, file);
    if (why) return fail(DICT_CHECK_NAMES.file, "broken", `拼起来的词典${why}`);
    let problem;
    try {
      ({ problem } = await inspectDict(whole, d));
    } catch (e) {
      problem = e.message;
    }
    if (problem) return fail(DICT_CHECK_NAMES.words, "broken", problem);
    item.dictCheck = { sha256: file.sha256, at: new Date(now).toISOString() };
  }
  const when = reused ? `（${item.dictCheck.at.slice(0, 10)} 下载核对过）` : "";
  checks.push({ name: DICT_CHECK_NAMES.file, ok: true, detail: `${mb(file.size)}，分 ${file.parts.length} 段，大小、指纹都对得上${when}` });
  checks.push({ name: DICT_CHECK_NAMES.words, ok: true, detail: `${d.entries} 条，每一条都解得开，抽查的词都查得到${when}` });

  const [, looks, name] = LICENSE_LOOKS.find(([re]) => re.test(m.license)) || [];
  requests++;
  const lic = await checkLicensePage(d.licenseUrl, m.license, net, looks, name);
  if (!lic.ok) return fail(DICT_CHECK_NAMES.license, lic.severity, lic.detail);
  checks.push({ name: DICT_CHECK_NAMES.license, ok: true, detail: lic.detail });
  return { status: "pass", severity: null, reason: "", checks, requests };
}
