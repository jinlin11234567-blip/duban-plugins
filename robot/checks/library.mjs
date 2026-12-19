// 书库检查。按 docs/plugins.md 机器人那一节逐条查：
//   https、不在盗版名单 → 连得上 → 是 OPDS → 不要登录 → 几层之内找得到书 → 抽一本真的下载下来、不带加密锁
//   → 申报的网站够用且不超过 8 个 → 抽样的书不是大多是近 50 年出版的新书（是的话不上架、进待人工看）。
//
// 结果的 severity 决定已上架的书库怎么处理（见 checks/recheck.mjs）：
//   temporary 连不上、超时、服务器 5xx / 429 —— 临时问题
//   broken    不是书目了、找不到书、格式不对、网站太多 —— 也给 7 天
//   login     要登录 / 要买要借 —— 当天下架（hide）
//   drm       带加密锁 —— 当天下架（hide）
//   harmful   碰到盗版网站 —— 当天停用（disable），会伤到读者
//   review    抽样大多是新书 —— 不上架，进待人工看

import { hostAllowed, hostUsable, isBlockedHost, MAX_DOMAINS } from "../rules.mjs";
import { domainsFor } from "../lib/domains.mjs";
import { newScope } from "../lib/net.mjs";
import { acquisitionKind, parseFeed, yearFromText } from "../lib/opds.mjs";
import { listZip, readZipEntry } from "../lib/zip.mjs";

const OPDS_ACCEPT = "application/opds+json, application/atom+xml;profile=opds-catalog, application/atom+xml;q=0.9, application/xml;q=0.8, */*;q=0.5";
const FEED_MAX = 5 * 1024 * 1024;
const BOOK_MAX = 30 * 1024 * 1024;
const FMT_ORDER = ["epub", "pdf", "txt"];
/** EPUB 里只有这两种“加密”是字体混淆，不是加密锁 */
const FONT_OBFUSCATION = ["http://www.idpf.org/2008/embedding", "http://ns.adobe.com/pdf/enc#RC"];
const NAV_HINT = /popular|download|new|recent|latest|added|top|best|热门|最新|推荐/i;

export const CHECK_NAMES = {
  address: "安全地址",
  reach: "连得上",
  opds: "是 OPDS 书目",
  login: "不要登录",
  books: "找得到书",
  download: "能下载",
  drm: "没有加密锁",
  domains: "申报的网站",
  newness: "不是新书",
  recheck: "复查",
};

/** 一次请求失败 → 给人看的话和严重程度 */
export function describeFailure(res, what) {
  if (res.kind === "blocked") return { severity: res.blocked.severity, detail: res.blocked.detail };
  if (res.kind === "budget") return { severity: "broken", detail: `${what}：用完 10 次请求还没走到（书目层数太多）` };
  if (res.kind === "timeout") return { severity: "temporary", detail: `${what}：等了太久没回应（超时）` };
  if (res.kind === "network") return { severity: "temporary", detail: `${what}：连不上（网络错误）` };
  if (res.kind === "too-big") return { severity: "broken", detail: `${what}：文件太大` };
  if (res.kind === "redirect") return { severity: "broken", detail: `${what}：跳转太多次或者跳转地址不对` };
  if (res.kind === "bad-url") return { severity: "broken", detail: `${what}：地址写得不对` };
  const s = res.status;
  if (s === 401 || s === 407) return { severity: "login", detail: `${what}：要登录（服务器回 ${s}）` };
  if (s === 403) return { severity: "login", detail: `${what}：拒绝访问（服务器回 403，可能要登录，或者拦着程序访问）` };
  if (s === 429) return { severity: "temporary", detail: `${what}：服务器说请求太多（429），明天再试` };
  if (s >= 500) return { severity: "temporary", detail: `${what}：服务器暂时出错（${s}）` };
  if (s === 404 || s === 410) return { severity: "broken", detail: `${what}：地址不存在了（${s}）` };
  return { severity: "broken", detail: `${what}：服务器回 ${s}` };
}

/** 每一跳都先过这一关：只能 https、不能是盗版网站 / IP / 本机；有申报的网站时只能去申报过的 */
export function makeHopGuard(declared) {
  return (u) => {
    const host = u.hostname.toLowerCase();
    if (u.protocol !== "https:") return { severity: "broken", detail: `跳到了不安全的 http 地址（${host}）` };
    if (isBlockedHost(host)) return { severity: "harmful", detail: `连到了盗版网站（${host}）` };
    if (!hostUsable(host)) return { severity: "broken", detail: `连到了 IP / 本机 / 局域网地址（${host}）` };
    if (u.username || u.password) return { severity: "broken", detail: "网址里带账号密码" };
    if (u.port && u.port !== "443") return { severity: "broken", detail: `用了不常见的端口（${u.port}）` };
    if (declared && !hostAllowed(host, declared)) return { severity: "broken", detail: `连到了没申报的网站（${host}）` };
    return null;
  };
}

/** 抽样的书：出版年份（书目里的 issued / published，没有就从简介猜） */
export function bookYear(p, nowYear) {
  if (p.issuedYear && p.issuedYear <= nowYear) return p.issuedYear;
  const y = yearFromText(`${p.summary || ""}`);
  return y && y <= nowYear ? y : null;
}

/** 看一眼下载下来的书：是不是真的书、带不带加密锁 */
export function inspectBook(body, fmt, contentType = "") {
  const head = body.subarray(0, 512).toString("latin1").trimStart().toLowerCase();
  if (String(contentType).toLowerCase().includes("text/html") || head.startsWith("<!doctype html") || head.startsWith("<html")) {
    return { ok: false, severity: "broken", detail: "下载到的是网页，不是书（可能要登录）" };
  }
  if (fmt === "epub") {
    let entries;
    try {
      entries = listZip(body);
    } catch (e) {
      return { ok: false, severity: "broken", detail: `EPUB 文件打不开（${e.message}）` };
    }
    const byName = new Map(entries.map((e) => [e.name, e]));
    const mt = byName.get("mimetype");
    let mime = "";
    try {
      mime = mt ? readZipEntry(body, mt, 1024).toString("utf8").trim() : "";
    } catch {}
    if (mime !== "application/epub+zip") return { ok: false, severity: "broken", detail: "不是正规的 EPUB（mimetype 不对）" };
    if (byName.has("META-INF/license.lcpl") || byName.has("META-INF/rights.xml")) return { ok: false, severity: "drm", detail: "EPUB 带加密锁（有 license.lcpl / rights.xml）" };
    const enc = byName.get("META-INF/encryption.xml");
    if (enc) {
      let xml = "";
      try {
        xml = readZipEntry(body, enc, 2 * 1024 * 1024).toString("utf8");
      } catch {
        return { ok: false, severity: "drm", detail: "EPUB 的加密说明读不出来，按带加密锁算" };
      }
      const methods = [...xml.matchAll(/<(?:[\w-]+:)?EncryptionMethod\b[^>]*\bAlgorithm\s*=\s*["']([^"']+)["']/g)].map((m) => m[1]);
      const encrypted = /<(?:[\w-]+:)?EncryptedData\b/.test(xml);
      // 有加密的条目却说不清用的什么算法，也按加密锁算
      if (!methods.length && !encrypted) return { ok: true, detail: "EPUB，没有加密" };
      if (!methods.length || methods.some((a) => !FONT_OBFUSCATION.includes(a))) return { ok: false, severity: "drm", detail: "EPUB 带加密锁（encryption.xml 里有加密）" };
      return { ok: true, detail: "EPUB，只有字体混淆，不算加密锁" };
    }
    return { ok: true, detail: "EPUB，没有加密" };
  }
  if (fmt === "pdf") {
    if (!body.subarray(0, 1024).toString("latin1").includes("%PDF")) return { ok: false, severity: "broken", detail: "不是 PDF 文件" };
    if (body.toString("latin1").includes("/Encrypt")) return { ok: false, severity: "drm", detail: "PDF 加了密" };
    return { ok: true, detail: "PDF，没有加密" };
  }
  if (body.includes(0)) return { ok: false, severity: "broken", detail: "TXT 文件里有乱码" };
  return { ok: true, detail: "TXT" };
}

/**
 * 检查一个书库。
 * cand: { url, curated, lang?, declaredDomains? }（declaredDomains：GitHub 上别人申报的网站，只许连这些）
 * 返回 { status: "pass" | "fail" | "review", severity, reason, checks, domains, lang, requests, hosts }
 */
export async function checkLibrary(cand, net, { now = new Date(), quick = false } = {}) {
  const checks = [];
  const scope = newScope(10);
  const extraHosts = new Set();
  const declared = cand.declaredDomains || null;
  const add = (name, ok, detail) => checks.push(detail ? { name, ok, detail } : { name, ok });
  const out = (status, severity, reason, extra = {}) => ({ status, severity, reason, checks, requests: scope.used, hosts: [...scope.hosts].sort(), ...extra });
  const fail = (name, severity, detail) => {
    add(name, false, detail);
    return out("fail", severity, detail);
  };

  // 1. 地址本身
  let u;
  try {
    u = new URL(cand.url);
  } catch {
    return fail(CHECK_NAMES.address, "broken", "书库地址写得不对");
  }
  if (u.protocol !== "https:") return fail(CHECK_NAMES.address, "broken", "书库地址不是 https");
  if (isBlockedHost(u.hostname)) return fail(CHECK_NAMES.address, "harmful", `书库地址在盗版名单里（${u.hostname}）`);
  if (!hostUsable(u.hostname)) return fail(CHECK_NAMES.address, "broken", "书库地址是 IP / 本机 / 局域网");
  if (declared && !hostAllowed(u.hostname, declared)) return fail(CHECK_NAMES.address, "broken", `书库地址不在申报的网站里（${u.hostname}）`);
  add(CHECK_NAMES.address, true, "https，不在盗版名单里");

  const guard = makeHopGuard(declared);
  const fetchFeed = async (url, what) => {
    const res = await net.get(url, { scope, onHop: guard, accept: OPDS_ACCEPT, maxBytes: FEED_MAX, timeoutMs: 30000 });
    if (!res.ok) {
      const f = describeFailure(res, what);
      const name = f.severity === "login" ? CHECK_NAMES.login : f.severity === "harmful" ? CHECK_NAMES.address : CHECK_NAMES.reach;
      return { error: fail(name, f.severity, f.detail) };
    }
    const feed = parseFeed(res.body, res.type, res.url);
    if (feed.authDoc) return { error: fail(CHECK_NAMES.login, "login", `${what}：书目要求登录`) };
    if (!feed.kind) return { error: fail(CHECK_NAMES.opds, "broken", `${what}：${feed.why}`) };
    if (feed.auth) return { error: fail(CHECK_NAMES.login, "login", `${what}：书目声明了要登录`) };
    return { feed, url: res.url };
  };

  // 2. 入口
  const first = await fetchFeed(cand.url, "入口");
  if (first.error) return first.error;
  add(CHECK_NAMES.reach, true);
  add(CHECK_NAMES.opds, true, first.feed.kind === "opds2" ? "OPDS 2（JSON）" : "OPDS 1（Atom）");
  add(CHECK_NAMES.login, true);
  // 读伴会用书目里的搜索：搜索在别的网站上的话也要申报，不然读伴里搜不了
  if (first.feed.search) {
    try {
      const s = new URL(first.feed.search);
      if (s.protocol === "https:" && hostUsable(s.hostname) && !isBlockedHost(s.hostname) && (!declared || hostAllowed(s.hostname, declared))) extraHosts.add(s.hostname.toLowerCase());
    } catch {}
  }

  if (quick) {
    return out("pass", null, "", { quick: true, domains: domainsFor([...scope.hosts, ...extraHosts]) });
  }

  // 3. 几层之内找书
  let feed = first.feed;
  const visited = new Set([first.url, cand.url]);
  let depth = 1;
  const hasBooks = (f) => f.publications.some((p) => p.acquisitions.length);
  while (!hasBooks(feed) && depth < 5) {
    const navs = feed.navigation.filter((n) => !visited.has(n.href));
    const pick =
      navs.find((n) => n.rel.some((r) => /sort\/(popular|new)/.test(r))) ||
      navs.find((n) => NAV_HINT.test(n.title) || NAV_HINT.test(n.href)) ||
      navs[0];
    if (!pick) break;
    visited.add(pick.href);
    const next = await fetchFeed(pick.href, `第 ${depth + 1} 层书目`);
    if (next.error) return next.error;
    feed = next.feed;
    depth++;
  }
  const pubs = feed.publications.filter((p) => p.acquisitions.length);
  if (!pubs.length) return fail(CHECK_NAMES.books, "broken", `走了 ${depth} 层书目，还没找到能下载的书`);
  add(CHECK_NAMES.books, true, `第 ${depth} 层找到 ${pubs.length} 本`);

  // 4. 下载链接是什么样的
  const usable = [];
  let locked = 0;
  let paid = 0;
  for (const p of pubs) {
    const open = p.acquisitions
      .map((a) => ({ a, k: acquisitionKind(a) }))
      .filter((x) => x.k.startsWith("open:"))
      .map((x) => ({ ...x.a, fmt: x.k.slice(5) }))
      .sort((x, y) => FMT_ORDER.indexOf(x.fmt) - FMT_ORDER.indexOf(y.fmt));
    if (open.length) usable.push({ p, links: open });
    else if (p.acquisitions.some((a) => acquisitionKind(a) === "locked")) locked++;
    else if (p.acquisitions.some((a) => acquisitionKind(a) === "paid")) paid++;
  }
  if (!usable.length) {
    if (locked) return fail(CHECK_NAMES.drm, "drm", `抽到的 ${pubs.length} 本书都带加密锁（DRM），读伴打不开`);
    if (paid) return fail(CHECK_NAMES.login, "login", `抽到的书都要买或者要借（要登录），读伴收不进来`);
    return fail(CHECK_NAMES.download, "broken", "抽到的书没有读伴能打开的格式（EPUB / PDF / TXT）");
  }

  // 5. 抽一本真的下载下来（≤ 30 MB），看是不是书、带不带加密锁
  let got = null;
  let lastFail = null;
  let attempts = 0;
  for (const { p, links } of usable.slice(0, 6)) {
    const link = links.find((l) => l.length == null || l.length <= BOOK_MAX);
    if (!link) continue;
    attempts++;
    const res = await net.get(link.href, { scope, onHop: guard, accept: link.type || "*/*", maxBytes: BOOK_MAX, timeoutMs: 120000 });
    if (res.ok) {
      got = { p, link, res };
      break;
    }
    lastFail = describeFailure(res, `下载《${p.title || "抽到的书"}》`);
    // 盗版、要登录这种问题不用再试别的书；也不为了试书把请求用光
    // 跳到了不该去的地方（没申报的网站、http、IP）也一样：换一本多半还是那样
    if (["harmful", "login"].includes(lastFail.severity) || res.kind === "blocked" || res.kind === "budget" || attempts >= 2) break;
  }
  if (!got) {
    if (lastFail) {
      const name = lastFail.severity === "login" ? CHECK_NAMES.login : lastFail.severity === "harmful" ? CHECK_NAMES.address : CHECK_NAMES.download;
      return fail(name, lastFail.severity, lastFail.detail);
    }
    return fail(CHECK_NAMES.download, "broken", "抽到的书都太大（超过 30 MB），没法试下载");
  }
  const look = inspectBook(got.res.body, got.link.fmt, got.res.type);
  if (!look.ok) return fail(look.severity === "drm" ? CHECK_NAMES.drm : CHECK_NAMES.download, look.severity, look.detail);
  add(CHECK_NAMES.download, true, `《${got.p.title || "抽到的书"}》，${Math.max(1, Math.round(got.res.body.length / 1024))} KB`);
  add(CHECK_NAMES.drm, true, look.detail);

  // 6. 申报的网站
  let domains;
  if (declared) {
    domains = [...declared].sort();
  } else {
    domains = domainsFor([...scope.hosts, ...extraHosts]);
  }
  if (domains.length > MAX_DOMAINS) return fail(CHECK_NAMES.domains, "broken", `要连的网站太多（${domains.length} 个，最多 ${MAX_DOMAINS} 个）`);
  add(CHECK_NAMES.domains, true, domains.join("、"));

  // 7. 抽样的书是不是大多是近 50 年出版的新书（新书多半还有版权：可能是盗版书源）
  const nowYear = new Date(now).getUTCFullYear();
  const sample = pubs.slice(0, 20);
  const years = sample.map((p) => bookYear(p, nowYear)).filter((y) => y != null);
  const fresh = years.filter((y) => y >= nowYear - 50).length;
  const lang = cand.lang?.length ? cand.lang : topLangs(sample);
  if (!years.length) {
    if (!cand.curated) {
      add(CHECK_NAMES.newness, false, `抽了 ${sample.length} 本，看不出出版年份`);
      return out("review", "review", "看不出抽样的书是哪年出版的，要人工看是不是公版书", { domains, lang });
    }
    add(CHECK_NAMES.newness, true, `看不出出版年份；这是我们人工挑过的公版书库`);
  } else if (fresh * 2 > years.length) {
    add(CHECK_NAMES.newness, false, `抽了 ${years.length} 本，${fresh} 本是近 50 年出版的`);
    return out("review", "review", "抽样的书大多是近 50 年出版的新书，可能有版权问题，要人工看", { domains, lang });
  } else {
    add(CHECK_NAMES.newness, true, `抽了 ${years.length} 本，${fresh} 本是近 50 年出版的`);
  }
  return out("pass", null, "", { domains, lang });
}

function topLangs(pubs) {
  const n = new Map();
  for (const p of pubs) {
    const l = String(p.lang || "").toLowerCase().split(/[-_]/)[0];
    if (/^[a-z]{2,3}$/.test(l)) n.set(l, (n.get(l) || 0) + 1);
  }
  return [...n.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([l]) => l);
}
