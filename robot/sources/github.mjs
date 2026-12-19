// 来源四：GitHub 上打了 duban-plugin 标签、根目录有 duban-plugin.json 的仓库（别人写的插件）。
// - 插件文件原样用（包括作者自己写的版本号），固定到查的那一刻的 commit；
// - 仓库的许可证要在允许转发的名单里（放字体的仓库可以是字体专用的 OFL）；
// - 主题、书库照常自动检查；读法包、字体进待人工看（机器判断不了文字有没有坏心思、字体文件本身可不可靠）。

import { FONT_LICENSES_OK, LICENSES_OK, MAX_PLUGIN_BYTES } from "../rules.mjs";

const SEARCH = "https://api.github.com/search/repositories?q=topic%3Aduban-plugin&sort=updated&order=desc&per_page=30";
const MAX_REPOS = 30;

export async function collectGithub({ net }) {
  const res = await net.get(SEARCH, { accept: "application/vnd.github+json", maxBytes: 2 * 1024 * 1024 });
  if (!res.ok) return { ok: false, error: `GitHub 搜索失败（${res.status || res.kind}）`, candidates: [], notes: [] };
  const j = JSON.parse(res.body.toString("utf8"));
  const items = Array.isArray(j.items) ? j.items.slice(0, MAX_REPOS) : [];
  const notes = [`GitHub 上打了 duban-plugin 标签的仓库：${j.total_count ?? items.length} 个`];
  if ((j.total_count || 0) > MAX_REPOS) notes.push(`超过 ${MAX_REPOS} 个，这次只看最近更新的 ${MAX_REPOS} 个`);
  const candidates = [];
  for (const it of items) {
    const full = String(it.full_name || "");
    if (!/^[\w.-]+\/[\w.-]+$/.test(full)) continue;
    const repoUrl = `https://github.com/${full}`;
    const base = { repo: full, type: null, source: { kind: "github", url: repoUrl } };
    const failed = (reason, severity = "broken") => candidates.push({ ...base, id: null, presetFail: { severity, reason, checks: [{ name: "来源", ok: false, detail: reason }] } });
    if (it.archived) {
      failed("仓库已经归档（不再维护）");
      continue;
    }
    const lic = it.license?.spdx_id || "";
    if (!LICENSES_OK.includes(lic) && !FONT_LICENSES_OK.includes(lic)) {
      failed(`仓库的许可证是“${lic || "没写"}”，不在允许转发的名单里`);
      continue;
    }
    const branch = String(it.default_branch || "main");
    const shaRes = await net.get(`https://api.github.com/repos/${full}/commits/${encodeURIComponent(branch)}`, { accept: "application/vnd.github.sha", maxBytes: 4096 });
    const sha = shaRes.ok ? shaRes.body.toString("utf8").trim() : "";
    if (!/^[0-9a-f]{40}$/.test(sha)) {
      failed(`取不到仓库的 commit（${shaRes.status || shaRes.kind}）`, "temporary");
      continue;
    }
    const fileRes = await net.get(`https://raw.githubusercontent.com/${full}/${sha}/duban-plugin.json`, { accept: "application/json", maxBytes: MAX_PLUGIN_BYTES });
    if (!fileRes.ok) {
      failed(fileRes.kind === "too-big" ? "duban-plugin.json 超过 64 KB" : fileRes.status === 404 ? "根目录没有 duban-plugin.json" : `duban-plugin.json 取不到（${fileRes.status || fileRes.kind}）`, fileRes.status === 404 || fileRes.kind === "too-big" ? "broken" : "temporary");
      continue;
    }
    let m;
    try {
      m = JSON.parse(fileRes.body.toString("utf8"));
    } catch {
      failed("duban-plugin.json 不是正确的 JSON");
      continue;
    }
    // 字体许可证只对字体有效：别的种类用了它，照样不收
    if (!(m?.type === "font" ? FONT_LICENSES_OK : LICENSES_OK).includes(lic)) {
      failed(`仓库的许可证“${lic}”不能用在这种插件上`);
      continue;
    }
    const source = { kind: "github", url: `${repoUrl}/blob/${sha}/duban-plugin.json`, commit: sha };
    candidates.push({
      id: typeof m?.id === "string" ? m.id : null,
      type: m?.type,
      repo: full,
      repoLicense: lic,
      source,
      rawManifest: m,
      fixedVersion: typeof m?.version === "string" ? m.version : null,
      library: m?.type === "library" && m.library && typeof m.library === "object" ? { url: m.library.url, lang: m.library.lang, kind: m.library.kind, shelves: m.library.shelves, curated: false, declaredDomains: Array.isArray(m.library.domains) ? m.library.domains : [] } : undefined,
    });
  }
  return { ok: true, candidates, notes, total: j.total_count ?? items.length };
}
