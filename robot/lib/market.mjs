// 市场文件的拼装：插件文件、清单里的一项、清单本身、签名、人工签名。run.mjs 和 devmarket.mjs 共用，
// 保证假市场和真市场是同一种写法。

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { approvalMessage, entryFile, FORMAT, manifestDomains, manifestNeeds, manifestPreview, TRUST_BY_TYPE } from "../rules.mjs";
import { sha256Hex, prettyJson } from "./text.mjs";
import { signBytes, verifyBytes } from "./sign.mjs";

/** 插件文件里各项的固定顺序（字节稳定：内容没变指纹就不变） */
const MANIFEST_ORDER = ["format", "id", "type", "version", "name", "author", "description", "homepage", "license", "skin", "font", "library", "readingStyle", "dict"];

export function orderManifest(m) {
  const out = {};
  for (const k of MANIFEST_ORDER) if (m[k] !== undefined) out[k] = m[k];
  for (const k of Object.keys(m)) if (!(k in out)) out[k] = m[k];
  return out;
}

/** 由候选拼出插件文件（还没有版本号） */
export function buildManifest(cand, body) {
  const m = { format: FORMAT, id: cand.id, type: cand.type, version: "0", ...cand.meta, ...body };
  for (const k of Object.keys(m)) if (m[k] === undefined || m[k] === "") delete m[k];
  return orderManifest(m);
}

export function manifestBytes(m) {
  return Buffer.from(prettyJson(orderManifest(m)), "utf8");
}

/** 内容指纹：去掉版本号以后的插件文件（判断“内容变没变”用） */
export function contentHash(m) {
  return sha256Hex(manifestBytes({ ...m, version: "" }));
}

/** 清单里的一项 */
export function buildEntry(m, bytes, { source, checks, checkedAt }) {
  const e = {
    id: m.id,
    type: m.type,
    version: m.version,
    name: m.name,
    author: m.author,
    description: m.description,
  };
  if (m.homepage) e.homepage = m.homepage;
  e.license = m.license;
  e.source = source;
  e.permissions = { domains: manifestDomains(m).sort() };
  e.file = entryFile(m.id, m.version);
  e.sha256 = sha256Hex(bytes);
  e.size = bytes.length;
  e.trust = TRUST_BY_TYPE[m.type];
  // 用了第 2 级才有的东西才写 needs：老的项不写，字节和以前一样
  const needs = manifestNeeds(m);
  if (needs > 1) e.needs = needs;
  e.checks = checks;
  e.checkedAt = checkedAt;
  const preview = manifestPreview(m);
  if (preview) e.preview = preview;
  return e;
}

/** 清单写成文字：每个插件一行，又小又方便看改了什么 */
export function serializeIndex(ix) {
  const line = (x) => JSON.stringify(x);
  const head = JSON.stringify({ format: ix.format, seq: ix.seq, generatedAt: ix.generatedAt }).slice(0, -1);
  const plugins = ix.plugins.map(line).join(",\n");
  const revoked = ix.revoked.map(line).join(",\n");
  return `${head},"plugins":[\n${plugins}\n],"revoked":[\n${revoked}\n]}\n`;
}

export function signIndex(bytes, seedB64) {
  return signBytes(bytes, seedB64) + "\n";
}

export function approvalPath(root, id, version) {
  return join(root, "approvals", `${id}@${version}.sig`);
}

/** 人工签名对不对得上：ok / missing（没签）/ bad（签名不对：文件改过、或者不是人工钥匙签的）/ nokey（不知道人工公钥） */
export function checkApproval(root, entry, humanPub) {
  const p = approvalPath(root, entry.id, entry.version);
  if (!existsSync(p)) return { status: "missing" };
  const sig = readFileSync(p, "utf8").trim();
  if (!humanPub) return { status: "nokey" };
  return verifyBytes(Buffer.from(approvalMessage(entry), "utf8"), sig, humanPub) ? { status: "ok", sig } : { status: "bad" };
}
