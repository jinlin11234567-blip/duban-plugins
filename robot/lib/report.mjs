// REPORT.md：给人看的每日报告——哪些上了、哪些没上、为什么、哪些下架了、待人工看什么。全部中文、说人话。

import { WIKI_CHECK_NAMES } from "../checks/wikisource.mjs";

/** 种类的叫法和顺序，和读伴插件页的栏目一致 */
const TYPE_NAME = { skin: "主题", font: "字体", library: "书库", dict: "词典", readingStyle: "读法包" };
const KIND_NAME = { own: "我们做的主题、字体、读法包、词典", seed: "我们挑的书库", "opds-registry": "EDRLab 书库登记", github: "GitHub 上的插件" };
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

/** “主题 12、字体 2、书库 4、词典 2、读法包 9” */
export function countByType(list) {
  return Object.entries(TYPE_NAME)
    .map(([t, name]) => `${name} ${list.filter((e) => e.type === t).length}`)
    .join("、");
}

function cell(s) {
  return String(s ?? "").replace(/\|/g, "／").replace(/\n/g, " ");
}

function failedChecks(checks) {
  return (checks || []).filter((c) => !c.ok).map((c) => `${c.name}：${c.detail || "没过"}`).join("；");
}

/** 这次撤掉的退休来源的插件，按来源数个数 */
function groupRetired(list) {
  const n = new Map();
  for (const { rule } of list || []) n.set(rule, (n.get(rule) || 0) + 1);
  return n;
}

/** 书库那张表的“说明”：没上的写原因，上了的写会连哪些网站；带书单的再写书单查得怎么样（缺了哪几本） */
function libraryNote(x) {
  const detail = (name) => x.checks?.find((c) => c.name === name && c.ok)?.detail;
  const shelves = detail(WIKI_CHECK_NAMES.shelves);
  const domains = detail("申报的网站");
  const why = ["fail", "review", "kept", "revoked"].includes(x.status) ? x.reason : domains ? `会连 ${domains}` : x.reason || "";
  return [why, shelves && `书单 ${shelves}`].filter(Boolean).join("；");
}

/** 主题、字体这种一行就说得清的小表 */
function simpleTable(L, title, rows) {
  if (!rows.length) return;
  L.push(`## ${title}`, "", `| ${title} | 来源 | 结果 | 说明 |`, "|---|---|---|---|");
  for (const x of rows) {
    // 字体、词典在等人工看的时候，机器查得怎么样也要写出来：签名的人要看
    const facts = ["font", "skin", "dict"].includes(x.type) ? (x.checks || []).filter((c) => c.ok && c.detail && c.name !== "许可证").map((c) => c.detail).join("；") : "";
    L.push(`| ${cell(x.name)}（${cell(x.id)}@${cell(x.version || "")}） | ${KIND_NAME[x.sourceKind] || x.sourceKind} | ${STATUS_NAME[x.status]} | ${cell([x.reason, facts].filter(Boolean).join("；"))} |`);
  }
  L.push("");
}

export function renderReport(r) {
  const L = [];
  const listed = r.index.plugins;
  const by = (st) => r.results.filter((x) => x.status === st);
  L.push("# 插件机器人报告", "");
  L.push(`- 时间：${r.nowIso}${r.dry ? "（试跑，没有签名）" : ""}`);
  L.push(`- 清单编号（seq）：${r.index.seq}`);
  L.push(`- 上架：${listed.length} 个（${countByType(listed)}）`);
  L.push(`- 这次：新上架 ${by("new").length}、更新 ${by("updated").length}、下架 ${r.revokedToday.length}、待人工看 ${r.reviewQueue.length}`);
  for (const [rule, n] of groupRetired(r.retired)) L.push(`- 撤掉${rule.what} ${n} ${rule.unit}（${rule.name}不收了；已经装了的读者照常能用，所以没有写进下架列表）`);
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
      L.push(`| ${cell(x.name)}（${cell(x.id)}） | ${KIND_NAME[x.sourceKind] || x.sourceKind} | ${STATUS_NAME[x.status]} | ${cell(libraryNote(x))} | ${x.requests ?? ""} |`);
    }
    L.push("");
  }

  for (const type of ["skin", "font", "dict", "readingStyle"]) simpleTable(L, TYPE_NAME[type], r.results.filter((x) => x.type === type));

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

  const fails = r.results.filter((x) => x.status === "fail" && x.sourceKind !== "github" && !TYPE_NAME[x.type]);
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
