#!/usr/bin/env node
// 人工审核签名：在 Mac 上看过一个插件（主要是读法包）没问题以后，用人工钥匙签名。
//
//   node robot/approve.mjs --repo <市场目录> <编号> <版本> [--yes]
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

export function describe(p) {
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
  L.push("—— 插件文件全文 ——");
  L.push(p.bytes.toString("utf8"));
  if (p.manifest.readingStyle) {
    L.push("—— 读法说明（会接在伙伴的提示词后面，请逐字看完：有没有引导读者去别处、套读者的话、让伙伴不守【书里】【补充】的规矩）——");
    L.push(p.manifest.readingStyle.prompt);
  }
  L.push("—— 要签的内容 ——");
  L.push(p.message);
  return L.join("\n");
}

async function main() {
  const { opts, rest } = parseArgs(process.argv.slice(2), ["yes"]);
  const [id, version] = rest;
  if (!opts.repo || !id || !version) throw new Error("用法：node robot/approve.mjs --repo <市场目录> <编号> <版本> [--yes]");
  const repo = resolve(opts.repo);
  const p = prepare(repo, id, version);
  console.log(describe(p));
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
