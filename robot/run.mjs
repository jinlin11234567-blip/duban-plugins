#!/usr/bin/env node
// 插件机器人：每天跑一次（.github/workflows/robot.yml）。
//
//   node robot/run.mjs --out <市场目录> [--offline <假数据目录>] [--only own,seeds,...] [--dry] [--full] [--now <时间>]
//
// 流程（docs/plugins.md“机器人这边”）：读上一份清单和 state/robot-state.json → 从各来源收候选 → 逐项检查
// → 合格的转成插件文件（validateManifest 必须过）→ 内容没变保留原版本、变了换日期版本 → 写 plugins/<id>/<version>/plugin.json
// → 生成 index.json（seq 加一，indexProblems 必须为空）→ 用自动钥匙签名 → 写 REPORT.md 和 review-queue.json。
//
// 没有 DUBAN_AUTO_KEY 时不签名、报错退出（--dry 试跑时可以不签）。

import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { approvalMessage, compareVersions, contrast, FORMAT, hostAllowed, indexProblems, manifestDomains, MAX_PLUGIN_BYTES, validateManifest } from "./rules.mjs";
import { isSuffixWildcard } from "./lib/domains.mjs";
import { parseArgs } from "./lib/args.mjs";
import { readJson, writeFileAtomic } from "./lib/files.mjs";
import { buildEntry, buildManifest, checkApproval, contentHash, manifestBytes, orderManifest, serializeIndex, signIndex } from "./lib/market.mjs";
import { createNet } from "./lib/net.mjs";
import { createFakeFetch } from "./lib/offline.mjs";
import { countByType, renderReport } from "./lib/report.mjs";
import { publicKeyFromSeed, verifyBytes } from "./lib/sign.mjs";
import { prettyJson, sha256Hex } from "./lib/text.mjs";
import { nextVersion } from "./lib/version.mjs";
import { checkDict } from "./checks/dict.mjs";
import { checkFont } from "./checks/font.mjs";
import { checkLibrary } from "./checks/library.mjs";
import { checkWikisource, WIKI_CHECK_NAMES } from "./checks/wikisource.mjs";
import { decide } from "./checks/recheck.mjs";
import { retiredEntry, retiredState } from "./retired.mjs";
import { collectGithub } from "./sources/github.mjs";
import { collectOwn } from "./sources/own.mjs";
import { collectRegistry } from "./sources/opds-registry.mjs";
import { collectSeeds } from "./sources/seeds.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
export const MARKET_ROOT = resolve(HERE, "..");

/** 来源的顺序就是优先级：编号撞了，排在前面的算数（别人在 GitHub 上不能冒用我们的编号） */
export const SOURCES = ["own", "seeds", "opds-registry", "github"];
const KIND_OF = { own: "own", seeds: "seed", "opds-registry": "opds-registry", github: "github" };
const COLLECT = { own: collectOwn, seeds: collectSeeds, "opds-registry": collectRegistry, github: collectGithub };
/** 完整检查（含下载一本书）最多隔几天做一次；中间几天只看入口能不能打开（对书库少打扰） */
const FULL_CHECK_DAYS = 7;
const DAY = 24 * 3600 * 1000;
/** 主题能配的系统字体叫什么（检查记录里给人看） */
const THEME_FONT_NAMES = { songti: "宋体", kaiti: "楷体", fangsong: "仿宋", heiti: "黑体", yuanti: "圆体" };

export class RobotError extends Error {}

function isoSec(d) {
  return new Date(d).toISOString().replace(/\.\d{3}Z$/, "Z");
}

/**
 * 跑一遍机器人。opts：
 *   out        市场目录（读上一份清单和状态，写新的）
 *   fetch      换成假的网络（测试、--offline）
 *   sourcesOverride  假数据目录里的 sources/（有同名文件就用它的）
 *   only       只跑哪些来源
 *   env        { DUBAN_AUTO_KEY, DUBAN_HUMAN_PUB, GITHUB_TOKEN }
 *   dry        试跑：没有钥匙也不报错，只是不签名
 *   full       已上架的书库也做完整检查
 *   now        当作现在的时间
 */
export async function runRobot(opts) {
  const {
    out,
    sourcesRoot = join(MARKET_ROOT, "sources"),
    sourcesOverride = null,
    only = SOURCES,
    fetch = globalThis.fetch,
    sleep,
    env = process.env,
    dry = false,
    full = false,
    now: nowOpt = new Date(),
    log = (s) => process.stderr.write(s + "\n"),
    minGapMs = 2000,
  } = opts;
  const started = Date.now();
  const now = new Date(nowOpt);
  const nowIso = isoSec(now);

  // —— 钥匙 ——
  const autoSeed = String(env.DUBAN_AUTO_KEY || "").trim();
  if (!autoSeed && !dry) throw new RobotError("没有自动钥匙（环境变量 DUBAN_AUTO_KEY），清单没法签名，不跑了。试跑请加 --dry。");
  const keys = readJson(join(out, "keys.json"), {}) || {};
  if (autoSeed) {
    let pub;
    try {
      pub = publicKeyFromSeed(autoSeed);
    } catch (e) {
      throw new RobotError(`自动钥匙的格式不对：${e.message}`);
    }
    if (keys.auto && keys.auto !== pub) throw new RobotError("DUBAN_AUTO_KEY 和 keys.json 里的自动公钥对不上（是不是放错了钥匙？）");
  }
  const humanPub = String(env.DUBAN_HUMAN_PUB || keys.human || "").trim();

  // —— 上一份清单和状态 ——
  const prevIndex = readJson(join(out, "index.json"), null);
  const statePath = join(out, "state", "robot-state.json");
  const state = readJson(statePath, null) || { format: 1, seq: 0, items: {} };
  state.items ||= {};
  // 退休来源的（见 retired.mjs）从这里就当没有：清单里直接拿掉、不写进下架列表，文件和记录最后一并清掉
  const retired = new Map();
  for (const e of prevIndex?.plugins || []) {
    const r = retiredEntry(e);
    if (r) retired.set(e.id, r);
  }
  for (const [id, item] of Object.entries(state.items)) {
    const r = retiredState(id, item);
    if (!r) continue;
    if (!retired.has(id)) retired.set(id, r);
    delete state.items[id];
  }
  const retiredListed = (prevIndex?.plugins || []).filter((e) => retired.has(e.id)).map((e) => ({ id: e.id, rule: retired.get(e.id) }));
  const prevById = new Map((prevIndex?.plugins || []).filter((e) => !retired.has(e.id)).map((e) => [e.id, e]));

  const net = createNet({ fetch, sleep, githubToken: env.GITHUB_TOKEN || "", minGapMs });
  const sourcesFile = (name) => (sourcesOverride && existsSync(join(sourcesOverride, name)) ? join(sourcesOverride, name) : join(sourcesRoot, name));
  const ctx = { net, sourcesFile, now };

  // —— 收候选 ——
  const sources = {};
  const cands = [];
  for (const name of SOURCES) {
    const kind = KIND_OF[name];
    if (!only.includes(name)) {
      sources[kind] = { ran: false };
      continue;
    }
    log(`收候选：${name}`);
    let r;
    try {
      r = await COLLECT[name](ctx);
    } catch (e) {
      r = { ok: false, error: String(e?.message || e), candidates: [], notes: [] };
    }
    sources[kind] = { ran: true, ok: r.ok, error: r.error, notes: r.notes || [], count: r.candidates.length };
    cands.push(...r.candidates);
  }

  // 同一个编号只认第一个；登记里和我们挑的重复的书库不再收
  const seenId = new Set();
  const seedHosts = new Set(cands.filter((c) => c.source.kind === "seed").map((c) => hostOf(c.library?.url)));
  const results = [];
  const work = [];
  for (const c of cands) {
    if (c.source.kind === "opds-registry" && seedHosts.has(hostOf(c.library?.url))) {
      sources["opds-registry"].notes.push(`登记里的「${c.meta.name}」和我们挑的书库是同一个网站，不重复收`);
      continue;
    }
    if (c.id && seenId.has(c.id)) {
      results.push(failResult(c, "broken", `编号 ${c.id} 已经被别的插件用了`));
      continue;
    }
    if (c.id) seenId.add(c.id);
    work.push(c);
  }

  // —— 逐项检查 ——
  const listed = new Map();
  const revokedToday = [];
  const reviewQueue = [];
  const toWrite = new Map(); // 文件路径 → 字节
  let n = 0;
  for (const c of work) {
    n++;
    if (c.type === "library" || n % 50 === 0) log(`检查 ${n}/${work.length}：${c.id || c.repo}`);
    const res = await processCandidate(c, { net, state, prevById, now, nowIso, full, out, humanPub });
    const id = c.id;
    const prevEntry = id ? prevById.get(id) : null;
    const item = id ? (state.items[id] ||= {}) : {};
    const row = { id, type: c.type, name: res.manifest?.name || c.meta?.name || c.rawManifest?.name || id || c.repo, sourceKind: c.source.kind, repo: c.repo, version: res.entry?.version, checks: res.checks, requests: res.requests, reason: res.reason };
    results.push(row);
    if (!id) {
      row.status = "fail";
      continue;
    }

    // 要人工签名的（读法包、字体、词典、抽样像新书的书库）：没签 / 签名不对 → 进待人工看；上一版签过的照旧留着
    if (res.status === "review") {
      reviewQueue.push({ id, type: c.type, name: row.name, version: res.entry.version, file: res.entry.file, sha256: res.entry.sha256, size: res.entry.size, permissions: res.entry.permissions, reason: res.reason, checks: res.checks, source: c.source, approvalMessage: approvalMessage(res.entry) });
      toWrite.set(join(out, res.entry.file), res.bytes);
      if (res.newnessReview) {
        const d = decide({ prevListed: !!prevEntry, result: { status: "review", severity: "review", reason: res.reason }, item, now });
        applyDecision(d, row, { id, prevEntry, listed, revokedToday });
        if (d.action === "skip") row.status = "review";
        continue;
      }
      if (prevEntry && prevEntry.approval && prevStillApproved(out, prevEntry, humanPub)) {
        listed.set(id, prevEntry);
        row.status = "kept";
        row.reason = `新版本 ${res.entry.version} 等人工看；先留着上一版 ${prevEntry.version}`;
      } else if (prevEntry) {
        revokedToday.push({ id, name: row.name, level: "hide", reason: "人工签名对不上（文件改过，或者不是人工钥匙签的）" });
        row.status = "revoked";
      } else row.status = "review";
      continue;
    }

    const d = decide({ prevListed: !!prevEntry, result: res, item, now });
    if (d.action === "list") {
      listed.set(id, res.entry);
      if (!res.reused) toWrite.set(join(out, res.entry.file), res.bytes);
      row.status = !prevEntry ? "new" : prevEntry.version !== res.entry.version ? "updated" : "same";
      item.listedVersion = res.entry.version;
      if (prevEntry && prevEntry.version !== res.entry.version) item.prevListedVersion = prevEntry.version;
    } else applyDecision(d, row, { id, prevEntry, listed, revokedToday });
  }

  // 上一份清单里有、这次没出现的：来源没跑或者整个来源出错 → 照旧；来源跑了却没有它 → 下架
  for (const [id, e] of prevById) {
    if (listed.has(id) || revokedToday.some((v) => v.id === id) || results.some((x) => x.id === id)) continue;
    const s = sources[e.source?.kind];
    if (!s || !s.ran || !s.ok) {
      listed.set(id, e);
      results.push({ id, type: e.type, name: e.name, sourceKind: e.source?.kind, status: "carried", reason: "" });
      continue;
    }
    revokedToday.push({ id, name: e.name, level: "hide", reason: "来源里已经没有它了（被作者删掉、或者不再打标签）" });
    results.push({ id, type: e.type, name: e.name, sourceKind: e.source?.kind, status: "revoked", reason: "来源里已经没有它了" });
  }

  // —— 下架列表：以前的留着（重新上架的去掉），加上今天的 ——
  const revoked = (prevIndex?.revoked || []).filter((v) => !listed.has(v.id) && !revokedToday.some((t) => t.id === v.id));
  for (const v of revokedToday) revoked.push({ id: v.id, reason: v.reason, level: v.level });

  // —— 清单 ——
  const seq = Math.max(prevIndex?.seq || 0, state.seq || 0) + 1;
  const index = {
    format: FORMAT,
    seq,
    generatedAt: nowIso,
    plugins: [...listed.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
    revoked: revoked.sort((a, b) => (a.id < b.id ? -1 : 1)),
  };
  const problems = indexProblems(index);
  if (problems.length) throw new RobotError(`生成的清单不合规矩（机器人有毛病，没写出去）：${problems.slice(0, 5).join("；")}`);

  // —— 写文件 ——
  for (const [p, bytes] of toWrite) {
    if (!existsSync(p) || !readFileSync(p).equals(bytes)) writeFileAtomic(p, bytes);
  }
  // 清单里每一项的文件都要在、指纹要对（防止机器人自己写错）
  for (const e of index.plugins) {
    const p = join(out, e.file);
    if (!existsSync(p) || sha256Hex(readFileSync(p)) !== e.sha256) throw new RobotError(`清单里 ${e.id}@${e.version} 的文件不在或者指纹不对，没写出去`);
  }
  const indexBytes = Buffer.from(serializeIndex(index), "utf8");
  writeFileAtomic(join(out, "index.json"), indexBytes);
  if (autoSeed) {
    const sig = signIndex(indexBytes, autoSeed);
    if (!verifyBytes(indexBytes, sig.trim(), publicKeyFromSeed(autoSeed))) throw new RobotError("签完名自己验不过（不该发生）");
    writeFileAtomic(join(out, "index.json.sig"), sig);
  } else if (existsSync(join(out, "index.json.sig"))) {
    // 试跑没签名：旧签名对不上新清单，删掉免得误导
    rmSync(join(out, "index.json.sig"));
  }
  cleanOldVersions(out, index, reviewQueue);
  cleanRetired(out, retired, index, reviewQueue);
  state.seq = seq;
  state.lastRun = nowIso;
  writeFileAtomic(statePath, prettyJson(state));
  writeFileAtomic(join(out, "review-queue.json"), prettyJson({ generatedAt: nowIso, items: reviewQueue }));
  const report = { nowIso, dry: !autoSeed, index, results, revokedToday, retired: retiredListed, reviewQueue, sources, stats: net.stats, elapsedMs: Date.now() - started };
  writeFileAtomic(join(out, "REPORT.md"), renderReport(report));
  log(`写好了：上架 ${index.plugins.length} 个，seq ${seq}${autoSeed ? "，已签名" : "，没签名（试跑）"}`);
  return report;
}

function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
}

function failResult(c, severity, reason, checks = []) {
  return { id: c.id, type: c.type, name: c.meta?.name || c.id, sourceKind: c.source.kind, repo: c.repo, status: "fail", reason, checks };
}

function applyDecision(d, row, { id, prevEntry, listed, revokedToday }) {
  if (d.action === "keep") {
    listed.set(id, prevEntry);
    row.status = "kept";
    row.reason = d.days != null ? `${row.reason}（第 ${d.days + 1} 天，连续 7 天才下架）` : `${row.reason}；先留着上一版 ${prevEntry.version}`;
  } else if (d.action === "revoke") {
    revokedToday.push({ id, name: row.name, level: d.level, reason: d.reason });
    row.status = "revoked";
    row.reason = d.reason;
  } else row.status = row.status || "fail";
}

/** 上一版的人工签名还对不对得上：文件还在、指纹没变、签名验得过 */
function prevStillApproved(out, e, humanPub) {
  const p = join(out, e.file);
  if (!humanPub || !existsSync(p)) return false;
  if (sha256Hex(readFileSync(p)) !== e.sha256) return false;
  return verifyBytes(Buffer.from(approvalMessage(e), "utf8"), e.approval.sig, humanPub);
}

/** 检查一个候选，返回 { status: "pass" | "fail" | "review", severity, reason, checks, entry, bytes, manifest, requests } */
async function processCandidate(c, { net, state, prevById, now, nowIso, full, out, humanPub }) {
  const fail = (severity, reason, checks = [], extra = {}) => ({ status: "fail", severity, reason, checks, ...extra });
  if (!c.id) return fail(c.presetFail?.severity || "broken", c.presetFail?.reason || "插件没有编号", c.presetFail?.checks || []);
  const item = (state.items[c.id] ||= {});
  if (item.blocked) return fail("blocked", `以前查出过问题、已经停用：${item.blocked.reason}（要人工解除）`);
  if (c.presetFail) return fail(c.presetFail.severity, c.presetFail.reason, c.presetFail.checks);
  if (c.source.kind === "github" && item.repo && item.repo !== c.repo) return fail("broken", `编号 ${c.id} 已经被别的仓库（${item.repo}）用了`);

  let checks = [...(c.presetChecks || [])];
  let manifest = null;
  let body = c.body;
  let requests = 0;
  let newnessReview = false;
  let reviewReason = "";

  if (c.rawManifest) {
    const v = validateManifest(c.rawManifest);
    if (!v.ok) return fail("broken", `插件文件不合规矩：${v.problems.slice(0, 4).join("；")}`, [{ name: "格式", ok: false, detail: v.problems.join("；") }]);
    manifest = orderManifest({ ...c.rawManifest });
    const wide = manifestDomains(manifest).filter(isSuffixWildcard);
    if (wide.length) return fail("broken", `申报的网站太宽（${wide.join("、")} 是很多人共用的后缀，等于放行所有人的网站）`, [{ name: "申报的网站", ok: false, detail: wide.join("、") }]);
    checks.push({ name: "格式", ok: true }, { name: "许可证", ok: true, detail: `仓库 ${c.repoLicense}，插件 ${manifest.license}` });
  }

  if (c.type === "library") {
    const prevEntry = prevById.get(c.id);
    const fresh = item.fullCheckAt && now.getTime() - Date.parse(item.fullCheckAt) < FULL_CHECK_DAYS * DAY;
    // 只看入口时沿用上一份插件文件，所以地址、名字、简介、书单有一样改过，就要重新完整查、重新写文件
    const seedHash = sha256Hex(JSON.stringify([c.meta, c.library]));
    const canQuick = !full && prevEntry && fresh && item.seedHash === seedHash && !c.rawManifest;
    const check = (quick) => (c.library.kind === "wikisource" ? checkWikisource(c.library, net, { quick }) : checkLibrary(c.library, net, { now, quick }));
    let r = await check(canQuick);
    requests += r.requests;
    if (canQuick && r.status === "pass") {
      if (r.hosts.every((h) => hostAllowed(h, prevEntry.permissions.domains))) {
        // 这次又查了一遍的（书单）换成新的结果
        const again = r.checks.filter((x) => x.name === WIKI_CHECK_NAMES.shelves);
        const old = prevEntry.checks.filter((x) => x.name !== "复查").map((x) => again.find((a) => a.name === x.name) || x);
        const entry = { ...prevEntry, checkedAt: nowIso, checks: [...old, { name: "复查", ok: true, detail: `入口能打开；上次完整检查在 ${item.fullCheckAt.slice(0, 10)}` }] };
        return { status: "pass", entry, reused: true, checks: entry.checks, requests, manifest: { name: prevEntry.name } };
      }
      r = await check(false);
      requests += r.requests;
    }
    checks.push(...r.checks);
    if (r.status === "fail") return fail(r.severity, r.reason, checks, { requests });
    item.fullCheckAt = nowIso;
    item.seedHash = seedHash;
    delete item.url; // 以前记的是地址，现在由 seedHash 管
    if (!manifest) {
      const lang = r.lang?.length ? r.lang : c.library.kind ? c.library.lang : null;
      const { kind, url, shelves } = c.library;
      body = { library: { ...(kind ? { kind } : {}), url, domains: r.domains, ...(lang?.length ? { lang } : {}), ...(shelves ? { shelves } : {}) } };
    }
    if (r.status === "review") {
      newnessReview = true;
      reviewReason = r.reason;
    }
  }

  if (!manifest) manifest = buildManifest(c, body || {});
  if (c.type === "font" || c.type === "dict") {
    // 先按规矩核对一遍再去下载：地址不在名单里的、写的大小超标的，不该真的去下
    const v = validateManifest(manifest);
    if (!v.ok) return fail("broken", `插件文件不合规矩：${v.problems.slice(0, 4).join("；")}`, [{ name: "格式", ok: false, detail: v.problems.join("；") }]);
    const r = await (c.type === "font" ? checkFont : checkDict)(manifest, net, { now, item, full });
    requests += r.requests;
    checks = r.checks;
    if (r.status === "fail") return fail(r.severity, r.reason, checks, { requests });
  }
  if (c.source.kind === "own" && c.type !== "font" && c.type !== "dict") checks.push({ name: "格式", ok: true }, { name: "许可证", ok: true, detail: manifest.license });

  // —— 版本号 ——
  const hash = contentHash(manifest);
  let version;
  if (c.fixedVersion) {
    version = c.fixedVersion;
    if (item.version === version && item.contentHash && item.contentHash !== hash) return fail("stale", `内容变了，但版本号还是 ${version}（请作者改版本号）`, checks, { requests });
    if (item.version && compareVersions(version, item.version) < 0) return fail("stale", `版本号 ${version} 比上次的 ${item.version} 还小`, checks, { requests });
  } else version = item.contentHash === hash && item.version ? item.version : nextVersion(item.version, now);
  manifest = orderManifest({ ...manifest, version });
  const v = validateManifest(manifest);
  if (!v.ok) return fail("broken", `插件文件不合规矩：${v.problems.slice(0, 4).join("；")}`, [...checks, { name: "格式", ok: false, detail: v.problems.join("；") }], { requests });
  // 下面这几样 validateManifest 已经逐条核对过，这里只是写成给人看的话
  if (manifest.type === "skin") {
    checks.push({ name: "看得清", ok: true, detail: `正文对比度 ${contrast(manifest.skin.colors.ink, manifest.skin.colors.paper).toFixed(1)}` });
    const t = manifest.skin.typography;
    if (t) checks.push({ name: "字体和行距", ok: true, detail: [t.font && `系统自带的${THEME_FONT_NAMES[t.font] || t.font}`, t.lineHeight && `行距 ${t.lineHeight}`].filter(Boolean).join("，") });
  }
  if (manifest.type === "readingStyle") checks.push({ name: "文字", ok: true, detail: `没有网址、邮箱，长度合规${manifest.readingStyle.asks ? `；带 ${manifest.readingStyle.asks.length} 个快问按钮` : ""}` });
  const bytes = manifestBytes(manifest);
  if (bytes.length > MAX_PLUGIN_BYTES) return fail("broken", "插件文件超过 64 KB", checks, { requests });
  item.version = version;
  item.contentHash = hash;
  item.sourceKind = c.source.kind;
  if (c.repo) item.repo = c.repo;

  const entry = buildEntry(manifest, bytes, { source: c.source, checks, checkedAt: nowIso });
  if (entry.trust === "human" || newnessReview) {
    const ap = checkApproval(out, entry, humanPub);
    if (ap.status === "ok") {
      entry.approval = { sig: ap.sig };
      entry.checks = [...entry.checks, { name: "人工审核", ok: true, detail: "人工钥匙签过" }];
      return { status: "pass", entry, bytes, manifest, checks: entry.checks, requests };
    }
    const why =
      ap.status === "bad"
        ? "人工签名对不上（文件改过，或者不是人工钥匙签的）"
        : ap.status === "nokey"
          ? "有人工签名，但机器人不知道人工公钥（keys.json），没法核对"
          : newnessReview
            ? reviewReason
            : c.type === "font"
              ? "字体要人工看过出处、用人工钥匙签名才能上架"
              : c.type === "dict"
                ? "词典要人工看过出处和授权、用人工钥匙签名才能上架"
                : "读法包要人工看过、用人工钥匙签名才能上架";
    return { status: "review", severity: "review", reason: why, entry, bytes, manifest, checks, requests, newnessReview };
  }
  return { status: "pass", entry, bytes, manifest, checks, requests };
}

/** 退休来源留下的插件文件整个清掉。编号后来被别的来源用了的（清单里、待人工看里有）不动 */
function cleanRetired(out, retired, index, reviewQueue) {
  const used = new Set([...index.plugins, ...reviewQueue].map((e) => e.id));
  for (const id of retired.keys()) if (!used.has(id)) rmSync(join(out, "plugins", id), { recursive: true, force: true });
}

/** 每个插件只留最近两个版本的文件（清单里的、待人工看的一定留） */
function cleanOldVersions(out, index, reviewQueue) {
  const dir = join(out, "plugins");
  if (!existsSync(dir)) return;
  const keep = new Set([...index.plugins.map((e) => `${e.id}/${e.version}`), ...reviewQueue.map((q) => `${q.id}/${q.version}`)]);
  for (const id of readdirSync(dir)) {
    let versions;
    try {
      versions = readdirSync(join(dir, id)).sort((a, b) => compareVersions(b, a));
    } catch {
      continue;
    }
    versions.forEach((v, i) => {
      if (i >= 2 && !keep.has(`${id}/${v}`)) rmSync(join(dir, id, v), { recursive: true, force: true });
    });
  }
}

// —— 命令行 ——

async function main() {
  const { opts } = parseArgs(process.argv.slice(2), ["dry", "full"]);
  if (!opts.out) throw new RobotError("用法：node robot/run.mjs --out <市场目录> [--offline <假数据目录>] [--only own,seeds,opds-registry,github] [--dry] [--full] [--now <时间>]");
  const out = resolve(opts.out);
  const only = opts.only ? String(opts.only).split(",").map((s) => s.trim()).filter(Boolean) : SOURCES;
  for (const s of only) if (!SOURCES.includes(s)) throw new RobotError(`不认识的来源“${s}”，能用的有：${SOURCES.join("、")}`);
  let fetch = globalThis.fetch;
  let sourcesOverride = null;
  let sleep;
  if (opts.offline) {
    const dir = resolve(opts.offline);
    const table = readJson(join(dir, "fixtures.json"));
    if (!table) throw new RobotError(`假数据目录里没有 fixtures.json：${dir}`);
    fetch = createFakeFetch(table, { baseDir: dir });
    sourcesOverride = join(dir, "sources");
    sleep = async () => {};
  }
  const report = await runRobot({ out, only, fetch, sleep, sourcesOverride, dry: !!opts.dry, full: !!opts.full, now: opts.now ? new Date(opts.now) : new Date() });
  const listed = report.index.plugins;
  console.log(`上架 ${listed.length} 个（${countByType(listed)}），待人工看 ${report.reviewQueue.length}，请求 ${report.stats.requests} 个。详情见 ${join(out, "REPORT.md")}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e instanceof RobotError ? `出错了：${e.message}` : e);
    process.exit(1);
  });
}
