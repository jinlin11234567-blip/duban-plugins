// 已上架的插件这次没查过怎么办：
// - 临时问题（连不上、超时、5xx）和“坏了”（不是书目了、找不到书）：连续 7 天才下架（hide），之前照旧留着上一版；
// - 要登录：当天下架（hide）——读者装了也用不了，但不伤人；
// - 带加密锁：当天停用（disable），查过了以后可以重新上架；
// - 查出盗版：当天停用（disable）——已经装了的也停掉，并且以后不再自动上架，要人去改状态文件才解除；
// - 抽样发现大多是新书：当天下架（hide），进待人工看。
// 没上架过的，查不过就不上，写进报告。

export const GRACE_DAYS = 7;
const DAY = 24 * 3600 * 1000;

/**
 * prevListed：上一份清单里有没有它；result：这次的检查结果（status / severity / reason）；
 * item：状态文件里这一项（会被改）。返回 { action: "list" | "keep" | "revoke" | "skip", level?, reason?, days? }
 */
export function decide({ prevListed, result, item, now }) {
  const t = new Date(now).getTime();
  if (result.status === "pass") {
    delete item.failingSince;
    delete item.lastProblem;
    return { action: "list" };
  }
  item.lastProblem = result.reason;
  // 以前查出过盗版、停用了的：不再自动上架
  if (result.severity === "blocked") return prevListed ? { action: "revoke", level: "disable", reason: result.reason } : { action: "skip" };
  // GitHub 上别人的插件内容变了却没改版本号、或者版本号倒退：新的不收，已上架的旧版照旧
  if (result.severity === "stale") return prevListed ? { action: "keep" } : { action: "skip" };
  if (result.severity === "harmful") {
    item.blocked = { reason: result.reason, at: new Date(now).toISOString() };
    return prevListed ? { action: "revoke", level: "disable", reason: result.reason } : { action: "skip" };
  }
  if (result.status === "review" || result.severity === "review") {
    return prevListed ? { action: "revoke", level: "hide", reason: `${result.reason}（先下架，等人工看）` } : { action: "skip" };
  }
  // 加密锁：按 docs/plugins.md 当天停用（disable）——书目里开始出现带锁的书，说明书库性质变了；
  // 和盗版不同，它不记“永久停用”，以后查过了照常重新上架
  if (result.severity === "drm") return prevListed ? { action: "revoke", level: "disable", reason: result.reason } : { action: "skip" };
  if (result.severity === "login") return prevListed ? { action: "revoke", level: "hide", reason: result.reason } : { action: "skip" };
  // temporary / broken：给 7 天（当天算第 1 天）
  if (!prevListed) return { action: "skip" };
  if (!item.failingSince) item.failingSince = new Date(now).toISOString();
  // days：从第一次失败算起过了几天；当天算第 1 天，连着第 7 天还不行就下架
  const days = Math.floor((t - Date.parse(item.failingSince)) / DAY);
  if (days + 1 >= GRACE_DAYS) return { action: "revoke", level: "hide", reason: `${result.reason}，已经连续 ${days + 1} 天`, days };
  return { action: "keep", days };
}
