// REPORT.md：给人看的每日报告——哪些上了、哪些没上、为什么、哪些下架了、待人工看什么。全部中文、说人话。

const TYPE_NAME = { skin: "皮肤", library: "书库", readingStyle: "读法包" };
const KIND_NAME = { own: "我们写的读法包", seed: "我们挑的书库", base16: "base16 配色方案", "opds-registry": "EDRLab 书库登记", github: "GitHub 上的插件" };
const STATUS_NAME = {
  new: "新上架",
  updated: "更新了",
  same: "照旧",
  kept: "这次没查过，先留着",
  review: "待人工看",
  fail: "没上",
  revoked: "下架",
  carried: "这次没跑这个来源，照旧",
};

function cell(s) {
  return String(s ?? "").replace(/\|/g, "／").replace(/\n/g, " ");
}

function failedChecks(checks) {
  return (checks || []).filter((c) => !c.ok).map((c) => `${c.name}：${c.detail || "没过"}`).join("；");
}

export function renderReport(r) {
  const L = [];
  const listed = r.index.plugins;
  const count = (t) => listed.filter((e) => e.type === t).length;
  const by = (st) => r.results.filter((x) => x.status === st);
  L.push("# 插件机器人报告", "");
  L.push(`- 时间：${r.nowIso}${r.dry ? "（试跑，没有签名）" : ""}`);
  L.push(`- 清单编号（seq）：${r.index.seq}`);
  L.push(`- 上架：${listed.length} 个（皮肤 ${count("skin")}、书库 ${count("library")}、读法包 ${count("readingStyle")}）`);
  L.push(`- 这次：新上架 ${by("new").length}、更新 ${by("updated").length}、下架 ${r.revokedToday.length}、待人工看 ${r.reviewQueue.length}`);
  L.push(`- 联网：${r.stats.requests} 个请求，${(r.stats.bytes / 1024 / 1024).toFixed(1)} MB，用时 ${Math.round(r.elapsedMs / 1000)} 秒`);
  L.push("");

  L.push("## 各来源", "");
  for (const [kind, s] of Object.entries(r.sources)) {
    const name = KIND_NAME[kind] || kind;
    if (!s.ran) L.push(`- ${name}：这次没跑（上一份清单里它的插件照旧）`);
    else if (!s.ok) L.push(`- ${name}：**出错了**——${s.error}（上一份清单里它的插件照旧）`);
    else L.push(`- ${name}：找到 ${s.count} 个候选`);
  }
  L.push("");

  const libs = r.results.filter((x) => x.type === "library");
  if (libs.length) {
    L.push("## 书库", "", "| 书库 | 来源 | 结果 | 说明 | 请求数 |", "|---|---|---|---|---|");
    for (const x of libs) {
      const why = x.status === "fail" || x.status === "review" || x.status === "kept" || x.status === "revoked" ? x.reason : x.checks?.find((c) => c.name === "申报的网站")?.detail ? `会连 ${x.checks.find((c) => c.name === "申报的网站").detail}` : x.reason || "";
      L.push(`| ${cell(x.name)}（${cell(x.id)}） | ${KIND_NAME[x.sourceKind] || x.sourceKind} | ${STATUS_NAME[x.status]} | ${cell(why)} | ${x.requests ?? ""} |`);
    }
    L.push("");
  }

  const skins = r.results.filter((x) => x.type === "skin");
  if (skins.length) {
    const ok = skins.filter((x) => ["new", "updated", "same", "kept"].includes(x.status));
    L.push("## 皮肤", "", `通过 ${ok.length} 套 / 共 ${skins.length} 套。`, "");
    const bad = skins.filter((x) => x.status === "fail" || x.status === "revoked");
    if (bad.length) {
      const groups = new Map();
      for (const x of bad) {
        // 按原因归类：把具体的对比度数字去掉再归
        const key = String(x.reason || "").replace(/（对比度 [\d.]+，/g, "（").replace(/只有 [\d.]+，/g, "不够，");
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(x.name);
      }
      L.push("没通过的，按原因：", "");
      for (const [why, names] of [...groups.entries()].sort((a, b) => b[1].length - a[1].length)) {
        L.push(`- ${why}（${names.length} 套）：${names.slice(0, 12).join("、")}${names.length > 12 ? " 等" : ""}`);
      }
      L.push("");
    }
  }

  const styles = r.results.filter((x) => x.type === "readingStyle");
  if (styles.length) {
    L.push("## 读法包", "", "| 读法包 | 来源 | 结果 | 说明 |", "|---|---|---|---|");
    for (const x of styles) L.push(`| ${cell(x.name)}（${cell(x.id)}@${cell(x.version || "")}） | ${KIND_NAME[x.sourceKind] || x.sourceKind} | ${STATUS_NAME[x.status]} | ${cell(x.reason || "")} |`);
    L.push("");
  }

  const gh = r.results.filter((x) => x.sourceKind === "github");
  if (r.sources.github?.ran) {
    L.push("## GitHub 上的插件", "");
    if (!gh.length) L.push("没有找到打了 duban-plugin 标签的仓库。");
    for (const x of gh) L.push(`- ${x.repo || x.id}：${STATUS_NAME[x.status]}${x.reason ? `——${x.reason}` : ""}`);
    L.push("");
  }

  if (r.reviewQueue.length) {
    L.push("## 待人工看", "", "看过没问题的，在 Mac 上运行 `node robot/approve.mjs --repo . <编号> <版本>` 签名，下次机器人跑的时候就会上架。", "");
    for (const q of r.reviewQueue) L.push(`- ${q.name}（${q.id}@${q.version}）：${q.reason}`);
    L.push("");
  }

  if (r.revokedToday.length) {
    L.push("## 今天下架的", "");
    for (const v of r.revokedToday) L.push(`- ${v.name || v.id}（${v.id}）：${v.level === "disable" ? "停用（已经装了的也停掉）" : "市场里不再显示"}——${v.reason}`);
    L.push("");
  }
  const older = r.index.revoked.length - r.revokedToday.length;
  if (older > 0) L.push(`以前下架的还有 ${older} 个，记在清单的 revoked 里。`, "");

  const fails = r.results.filter((x) => x.status === "fail" && x.sourceKind !== "github" && !["skin", "library", "readingStyle"].includes(x.type));
  if (fails.length) {
    L.push("## 其它没上的", "");
    for (const x of fails) L.push(`- ${x.repo || x.id || "（没有编号）"}：${x.reason}`);
    L.push("");
  }

  const notes = Object.values(r.sources).flatMap((s) => s.notes || []);
  if (notes.length) {
    L.push("## 备注", "");
    for (const n of notes) L.push(`- ${n}`);
    L.push("");
  }
  L.push("## 各网站的请求数", "");
  for (const [h, n] of Object.entries(r.stats.byHost).sort((a, b) => b[1] - a[1])) L.push(`- ${h}：${n}`);
  L.push("");
  return L.join("\n");
}

export { TYPE_NAME, failedChecks };
