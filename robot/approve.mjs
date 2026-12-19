#!/usr/bin/env node
// 人工审核签名：在 Mac 上看过一个插件（读法包、字体、词典）没问题以后，用人工钥匙签名。
//
//   node robot/approve.mjs --repo <市场目录> <编号> <版本> [--yes] [--dict-file <做好的词典文件>]
//
// 先把插件文件的全部内容和机器检查结果打印出来给人看，确认后签 approvalMessage（编号、种类、版本、文件指纹、会连的网站），
// 签名写到 approvals/<编号>@<版本>.sig。机器人下次跑的时候核对签名、带进清单。文件改过一个字，签名就对不上。
//
// 私钥从钥匙串读（security find-generic-password -s duban-plugins-human -w）；测试时可以用环境变量 DUBAN_HUMAN_KEY。

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { approvalMessage, entryFile, manifestDomains, MAX_PLUGIN_BYTES, validateManifest } from "./rules.mjs";
import { parseArgs } from "./lib/args.mjs";
import { readJson, writeFileAtomic } from "./lib/files.mjs";
import { approvalPath } from "./lib/market.mjs";
import { openDictBytes } from "./checks/dict.mjs";
import { bytesProblem } from "./checks/pinned.mjs";
import { publicKeyFromSeed, signBytes, verifyBytes } from "./lib/sign.mjs";
import { sha256Hex } from "./lib/text.mjs";

export const HUMAN_KEYCHAIN = "duban-plugins-human";

/** 人工私钥：先看环境变量 DUBAN_HUMAN_KEY（测试用），再去钥匙串取 */
export function humanKey({ env = process.env, service = HUMAN_KEYCHAIN, run } = {}) {
  if (env.DUBAN_HUMAN_KEY) return env.DUBAN_HUMAN_KEY.trim();
  const r = run ? run(["find-generic-password", "-s", service, "-w"]) : spawnSync("security", ["find-generic-password", "-s", service, "-w"], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`钥匙串里没有“${service}”。先运行 node robot/keygen.mjs --keychain ${service}`);
  return String(r.stdout).trim();
}

/** 词典随机抽几条打出来给人看 */
const DICT_PEEK = 10;

/**
 * 词典的内容：从本机做好的文件读，没给就从登记的地址一段段下载。指纹和登记的一样才打开，
 * 所以人看到的就是读者会下到的那一份。返回 [{ 词条 }] 随机几条；random 可以换（测试用）
 */
export async function peekDict(m, { file = "", fetch = globalThis.fetch, random = Math.random, count = DICT_PEEK } = {}) {
  const f = m.dict.file;
  let bytes = null;
  if (file) bytes = readFileSync(file);
  else {
    const parts = [];
    for (const p of f.parts) {
      let got = null;
      for (const u of p.urls) {
        try {
          const r = await fetch(u);
          const b = r.ok ? Buffer.from(await r.arrayBuffer()) : null;
          if (b && !bytesProblem(b, p)) got = b;
        } catch {
          /* 换下一个地址 */
        }
        if (got) break;
      }
      if (!got) throw new Error("词典的文件没下载下来（或者指纹不对），可以用 --dict-file 指给我本机做好的那一份");
      parts.push(got);
    }
    bytes = Buffer.concat(parts);
  }
  const why = bytesProblem(bytes, f);
  if (why) throw new Error(`词典文件${why}`);
  const dict = await openDictBytes(bytes);
  const out = [];
  for (let i = 0; i < Math.min(count, dict.info.entries); i++) out.push(await dict.entry(Math.floor(random() * dict.info.entries)));
  return out;
}

/** 准备要签的东西：读插件文件、核对、算出清单里会有的那几项 */
export function prepare(repo, id, version) {
  const file = join(repo, entryFile(id, version));
  if (!existsSync(file)) throw new Error(`找不到插件文件 ${file}（机器人跑过以后，待人工看的插件文件才会在这里）`);
  const bytes = readFileSync(file);
  if (bytes.length > MAX_PLUGIN_BYTES) throw new Error("插件文件超过 64 KB");
  let m;
  try {
    m = JSON.parse(bytes.toString("utf8"));
  } catch {
    throw new Error("插件文件不是正确的 JSON");
  }
  const v = validateManifest(m);
  if (!v.ok) throw new Error(`插件文件不合规矩，不能签：${v.problems.join("；")}`);
  if (m.id !== id || m.version !== version) throw new Error(`插件文件里写的是 ${m.id}@${m.version}，和要签的 ${id}@${version} 对不上`);
  const entry = { id, type: m.type, version, sha256: sha256Hex(bytes), permissions: { domains: manifestDomains(m).sort() } };
  const queue = readJson(join(repo, "review-queue.json"), { items: [] });
  const pending = (queue.items || []).find((q) => q.id === id && q.version === version) || null;
  return { file, bytes, manifest: m, entry, pending, message: approvalMessage(entry) };
}

/** 签名并写进 approvals/。返回签名 */
export function approve({ repo, id, version, seed }) {
  const p = prepare(repo, id, version);
  const pub = publicKeyFromSeed(seed);
  const keys = readJson(join(repo, "keys.json"), {}) || {};
  if (keys.human && keys.human !== pub) throw new Error("这把钥匙不是 keys.json 里登记的人工钥匙，签了读伴也不认");
  const sig = signBytes(Buffer.from(p.message, "utf8"), seed);
  if (!verifyBytes(Buffer.from(p.message, "utf8"), sig, pub)) throw new Error("签完名自己验不过（不该发生）");
  writeFileAtomic(approvalPath(repo, id, version), sig + "\n");
  return { sig, path: approvalPath(repo, id, version), ...p };
}

/** 插件文件全文。样字是几千个坐标，打出来会把要紧的内容冲走，只写有多少个（规矩已经核对过里面只有坐标） */
function readableText(p) {
  const s = p.manifest.font?.sample?.path;
  const all = p.bytes.toString("utf8");
  return s ? all.replace(JSON.stringify(s), () => JSON.stringify(`（样字的坐标，${s.length} 个字符，这里省略）`)) : all;
}

/** 一条词典词条写成一段文字（纯文字，原样） */
function dictEntryText(e) {
  return [`  【${e.w}】${(e.r || []).join(" ")}`, ...e.t.split("\n").map((s) => `    ${s}`), ...(e.x || []).map(([k, v]) => `    ${k}：${v}`)].join("\n");
}

export function describe(p, { entries = null } = {}) {
  const L = [];
  L.push(`插件：${p.manifest.name}（${p.entry.id}@${p.entry.version}，${p.manifest.type}）`);
  L.push(`文件：${p.file}`);
  L.push(`指纹：${p.entry.sha256}`);
  L.push(`会连的网站：${p.entry.permissions.domains.join("、") || "不联网"}`);
  if (p.pending) {
    L.push(`待人工看的原因：${p.pending.reason}`);
    L.push("机器检查：");
    for (const c of p.pending.checks || []) L.push(`  ${c.ok ? "过" : "没过"}  ${c.name}${c.detail ? `：${c.detail}` : ""}`);
  } else L.push("（review-queue.json 里没有这一项的检查记录）");
  if (p.manifest.font) {
    const f = p.manifest.font;
    L.push("—— 字体（请打开许可证和下载地址看一眼：是不是官方仓库、许可证是不是真的允许转发）——");
    L.push(`显示的名字：${f.family}`);
    L.push(`版权：${f.copyright}`);
    L.push(`许可证：${p.manifest.license}，全文 ${f.licenseUrl}`);
    L.push(`字体文件：${f.file.format} 格式，${(f.file.size / 1024 / 1024).toFixed(1)} MB（${f.file.size} 字节）`);
    L.push(`字体文件的指纹（SHA-256）：${f.file.sha256}`);
    L.push("下载地址：");
    for (const u of f.file.urls) L.push(`  ${u}`);
    L.push(`样字：${f.sample.text}`);
  }
  if (p.manifest.dict) {
    const d = p.manifest.dict;
    L.push("—— 词典（请打开出处和许可证看一眼：是不是官方发布的那一份、授权是不是真的允许转发、要求保留的说明有没有带全）——");
    L.push(`书名：${d.title}（${d.from === "en" ? "英译中" : "中文"}）`);
    L.push(`版本：${d.edition}`);
    L.push(`版权 / 署名：${d.copyright}`);
    L.push(`许可证：${p.manifest.license}，全文 ${d.licenseUrl}`);
    if (p.manifest.license.includes("-ND-")) L.push("这个授权不许改内容：词条要和原文一字不差，显示时也不许转成简体");
    L.push(`词条数：${d.entries}`);
    L.push(`词典文件：${(d.file.size / 1024 / 1024).toFixed(1)} MB（${d.file.size} 字节），分 ${d.file.parts.length} 段`);
    L.push(`词典文件的指纹（SHA-256）：${d.file.sha256}`);
    L.push("下载地址：");
    for (const x of d.file.parts) for (const u of x.urls) L.push(`  ${u}`);
    if (d.notice) L.push("—— 使用说明全文 ——", d.notice);
    if (entries) L.push(`—— 随机 ${entries.length} 条 ——`, ...entries.map(dictEntryText));
  }
  L.push("—— 插件文件全文 ——");
  L.push(readableText(p));
  if (p.manifest.readingStyle) {
    L.push("—— 读法说明（会接在伙伴的提示词后面，请逐字看完：有没有引导读者去别处、套读者的话、让伙伴不守【书里】【补充】的规矩）——");
    L.push(p.manifest.readingStyle.prompt);
    const asks = p.manifest.readingStyle.asks || [];
    if (asks.length) L.push("—— 快问按钮（读者点一下就会替读者问出去的话）——");
    for (const a of asks) L.push(`  [${a.label}] ${a.ask}`);
  }
  L.push("—— 要签的内容 ——");
  L.push(p.message);
  return L.join("\n");
}

async function main() {
  const { opts, rest } = parseArgs(process.argv.slice(2), ["yes"]);
  const [id, version] = rest;
  if (!opts.repo || !id || !version) throw new Error("用法：node robot/approve.mjs --repo <市场目录> <编号> <版本> [--yes] [--dict-file <文件>]");
  const repo = resolve(opts.repo);
  const p = prepare(repo, id, version);
  console.log(describe(p, { entries: p.manifest.dict ? await peekDict(p.manifest, { file: opts["dict-file"] }) : null }));
  if (!opts.yes) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const a = (await rl.question("\n看完了、确认没问题，输入 yes 签名：")).trim();
    rl.close();
    if (a !== "yes") {
      console.log("没签。");
      return;
    }
  }
  const seed = humanKey({ service: opts["keychain-service"] || HUMAN_KEYCHAIN });
  const r = approve({ repo, id, version, seed });
  console.log(`签好了：${r.path}。提交这个文件，机器人下次跑的时候就会上架。`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(`出错了：${e.message}`);
    process.exit(1);
  });
}
