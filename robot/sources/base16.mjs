// 来源三：base16 配色方案（GitHub 上的 tinted-theming/schemes 仓库，base16/*.yaml）→ 皮肤。
// 先用 GitHub 接口查默认分支、许可证（要在允许转发的名单里）、当前的 commit，再一次性取整个仓库的压缩包
// （几百个方案逐个取太多请求了）。皮肤编号 skin.base16-<方案文件名>，作者照方案里写的，许可证照仓库的。

import { LICENSES_OK } from "../rules.mjs";
import { base16ToSkin } from "../checks/skin.mjs";
import { parseBase16 } from "../lib/yaml.mjs";
import { listZip, readZipEntry } from "../lib/zip.mjs";
import { clip, cleanText, slugify } from "../lib/text.mjs";

export const BASE16_REPO = "tinted-theming/schemes";
const API = "https://api.github.com/repos/" + BASE16_REPO;
const GH_ACCEPT = "application/vnd.github+json";

export async function collectBase16({ net }) {
  const fail = (error) => ({ ok: false, error, candidates: [], notes: [] });
  const repoRes = await net.get(API, { accept: GH_ACCEPT, maxBytes: 1024 * 1024 });
  if (!repoRes.ok) return fail(`base16 仓库信息取不到（${repoRes.status || repoRes.kind}）`);
  const repo = JSON.parse(repoRes.body.toString("utf8"));
  const branch = repo.default_branch;
  const license = repo.license?.spdx_id || "";
  if (!LICENSES_OK.includes(license)) return fail(`base16 仓库的许可证是“${license || "没写"}”，不在允许转发的名单里，一套都不收`);
  const shaRes = await net.get(`${API}/commits/${encodeURIComponent(branch)}`, { accept: "application/vnd.github.sha", maxBytes: 4096 });
  if (!shaRes.ok) return fail(`base16 仓库的 commit 取不到（${shaRes.status || shaRes.kind}）`);
  const sha = shaRes.body.toString("utf8").trim();
  if (!/^[0-9a-f]{40}$/.test(sha)) return fail("base16 仓库的 commit 看不懂");
  const zipRes = await net.get(`${API}/zipball/${sha}`, { accept: GH_ACCEPT, maxBytes: 30 * 1024 * 1024, timeoutMs: 120000 });
  if (!zipRes.ok) return fail(`base16 仓库的压缩包取不到（${zipRes.status || zipRes.kind}）`);
  let entries;
  try {
    entries = listZip(zipRes.body);
  } catch (e) {
    return fail(`base16 仓库的压缩包打不开（${e.message}）`);
  }
  const candidates = [];
  const seen = new Set();
  for (const e of entries) {
    const m = e.name.match(/^[^/]+\/base16\/([^/]+)\.ya?ml$/);
    if (!m) continue;
    const file = m[1];
    const slug = slugify(file, 50);
    const id = `skin.base16-${slug}`;
    const url = `https://github.com/${BASE16_REPO}/blob/${sha}/base16/${file}.yaml`;
    const source = { kind: "base16", url, commit: sha };
    if (!slug || seen.has(id)) continue;
    seen.add(id);
    let scheme;
    try {
      scheme = parseBase16(readZipEntry(zipRes.body, e, 256 * 1024).toString("utf8"));
    } catch (err) {
      scheme = { problem: `文件读不出来（${err.message}）` };
    }
    const baseCand = { id, type: "skin", source, meta: { name: clip(cleanText(scheme.name || file), 40), author: "", description: "", license }, file };
    if (scheme.problem) {
      candidates.push({ ...baseCand, presetFail: { severity: "broken", reason: scheme.problem, checks: [{ name: "格式", ok: false, detail: scheme.problem }] } });
      continue;
    }
    const skin = base16ToSkin(scheme.palette);
    const name = clip(cleanText(scheme.name), 40);
    // 作者栏常写成“名字 (网址)”，网址留着也没用，去掉；太长的截断
    const author = clip(cleanText(scheme.author).replace(/\s*[(<]?https?:\/\/\S+[)>]?/g, "").replace(/\s*<[^>]*@[^>]*>/g, "") || "（方案没写作者）", 60);
    if (!skin.ok) {
      candidates.push({
        ...baseCand,
        meta: { ...baseCand.meta, name, author },
        presetFail: {
          severity: "broken",
          reason: skin.problems.join("；"),
          checks: [
            { name: "格式", ok: true },
            { name: "许可证", ok: true, detail: license },
            { name: "看得清", ok: false, detail: skin.problems.join("；") },
          ],
        },
      });
      continue;
    }
    const dark = skin.base === "dark";
    candidates.push({
      ...baseCand,
      meta: {
        name,
        author,
        description: clip(`由 base16 配色方案「${name}」改成的${dark ? "深色" : "浅色"}皮肤。`, 300),
        homepage: `https://github.com/${BASE16_REPO}`,
        license,
      },
      body: { skin: { base: skin.base, colors: skin.colors } },
      presetChecks: [
        { name: "格式", ok: true },
        { name: "许可证", ok: true, detail: license },
        { name: "看得清", ok: true, detail: `正文对比度 ${skin.inkContrast.toFixed(1)}` },
      ],
    });
  }
  return { ok: true, candidates, notes: [], commit: sha };
}
