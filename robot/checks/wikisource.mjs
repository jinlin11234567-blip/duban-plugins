// 维基文库的检查。它不是 OPDS 书目，走不了书库那一套，查的是读伴真的会用到的两处，都是它自己的正式接口：
//   1. 搜索接口：能用，而且我们书单里的每个页面都在（一次问一批，不逐本去问）；
//   2. 正文接口：抽一部书，取首页和其中一章，确认有正文。
//
// 版本页（一部书有好几个版本时的列表页，pageprops 里有 disambiguation）算“在”：读伴点开它先列版本让读者挑，
// 只是不能拿它来试取正文，它只是一张列表。
// 没写联系网址的程序每分钟只准约 10 个请求，所以一个一个发、总数压到几个；
// 回 429 就按它说的 Retry-After 等一等再试，还不行算临时问题，不急着下架。

import { hostUsable } from "../rules.mjs";
import { newScope } from "../lib/net.mjs";
import { CHECK_NAMES, describeFailure, makeHopGuard } from "./library.mjs";

/** 接口一次最多问 50 个标题 */
export const TITLES_PER_REQUEST = 50;
/** 缺的超过这个比例就不过：多半是书单写错了，或者网站大改了 */
const MAX_MISSING = 1 / 3;
const PAGE_MAX = 8 * 1024 * 1024;
/** 最多等多久（秒）：让等得太久就别占着机器人，明天再来 */
const MAX_WAIT = 120;
const DEFAULT_WAIT = 15;
const TRIES = 3;
/** 抽的那一章至少要有这么多个字，少于它就是没取到正文 */
export const MIN_TEXT = 200;
/** 第一部不行（没有子页面、没正文）再换一部，最多试这么多部：请求数要少 */
const MAX_SAMPLES = 2;

export const WIKI_CHECK_NAMES = { api: "接口能用", shelves: "书单", text: "取正文" };

export function wikiQueryUrl(host, titles) {
  const base = `https://${host}/w/api.php?action=query&format=json&formatversion=2`;
  if (!titles.length) return `${base}&meta=siteinfo`;
  return `${base}&converttitles=1&redirects=1&prop=info%7Cpageprops&ppprop=disambiguation&titles=${encodeURIComponent(titles.join("|"))}`;
}

/** 正文接口：一个页面的 HTML。页面名里的斜杠也要转码，不然被当成网址的下一级 */
export function wikiPageUrl(host, page) {
  return `https://${host}/api/rest_v1/page/html/${encodeURIComponent(page)}`;
}

/**
 * 读接口的回答：每个要找的标题最后落到哪一页、在不在、是不是版本页。
 * 接口会把标题规整一下（normalized）、繁简互换（converted）、跟着重定向走（redirects），要顺着这几张表找过去
 */
export function readPages(json, titles) {
  const q = json?.query;
  if (!q || !Array.isArray(q.pages)) return null;
  const to = new Map();
  for (const k of ["normalized", "converted", "redirects"]) for (const x of q[k] || []) if (x.from !== x.to) to.set(x.from, x.to);
  const byTitle = new Map(q.pages.map((p) => [p.title, p]));
  return titles.map((asked) => {
    let title = asked;
    // 最多跟几步：万一两张表互相指，也不会转圈
    for (let i = 0; i < 6 && !byTitle.has(title) && to.has(title); i++) title = to.get(title);
    const p = byTitle.get(title);
    const ok = !!p && !p.missing && !p.invalid;
    return { asked, title, ok, versions: ok && p.pageprops?.disambiguation !== undefined };
  });
}

/** 首页里链到自己子页面（“某书/第一章”）的链接，按出现的先后，去掉重复的 */
export function subpages(html, title) {
  const out = new Set();
  for (const m of html.matchAll(/<a\b[^>]*?\shref="\.\/([^"#?]+)/g)) {
    let t;
    try {
      t = decodeURIComponent(m[1].replace(/&amp;/g, "&")).replace(/_/g, " ");
    } catch {
      continue;
    }
    // “全覽”是把全书重复一遍的大页，又大又不代表一章
    if (t.startsWith(`${title}/`) && !/\/全[覽览]$/.test(t)) out.add(t);
  }
  return [...out];
}

/** 一个页面去掉标签以后有多少个字（不算空白） */
export function pageTextLength(html) {
  const main = html.replace(/<head\b[\s\S]*?<\/head>/gi, "").replace(/<(style|script)\b[\s\S]*?<\/\1>/gi, "");
  return main.replace(/<[^>]*>/g, "").replace(/&[#\w]+;/g, "x").replace(/\s+/g, "").length;
}

/**
 * 检查维基文库。lib：{ url, lang?, shelves?, declaredDomains? }；quick：7 天内做过完整检查，这次只看接口和书单，不抽书。
 * 返回和 checkLibrary 一样的形状，另外多一个 missing（书单里找不到的页面）
 */
export async function checkWikisource(lib, net, { quick = false } = {}) {
  const checks = [];
  const scope = newScope(20);
  const add = (name, ok, detail) => checks.push(detail ? { name, ok, detail } : { name, ok });
  const out = (status, severity, reason, extra = {}) => ({ status, severity, reason, checks, requests: scope.used, hosts: [...scope.hosts].sort(), missing: [], ...extra });
  const fail = (name, severity, detail, extra) => {
    add(name, false, detail);
    return out("fail", severity, detail, extra);
  };

  let host = "";
  try {
    const u = new URL(lib.url);
    if (u.protocol === "https:") host = u.hostname;
  } catch {
    /* 下面一起报 */
  }
  if (!/^[a-z]{2,3}\.wikisource\.org$/.test(host) || !hostUsable(host)) return fail(CHECK_NAMES.address, "broken", "维基文库的地址必须是 https://xx.wikisource.org/");
  const domains = [host];
  const guard = makeHopGuard(domains);
  add(CHECK_NAMES.address, true, "https，维基媒体基金会的网站");

  // 正式接口回 403 多半是嫌程序没写清楚身份，不是“要登录”，按坏了算（给 7 天）
  const explain = (res, what) => {
    const f = describeFailure(res, what);
    return f.severity === "login" ? { ...f, severity: "broken" } : f;
  };
  const get = async (url, opts) => {
    for (let i = 1; ; i++) {
      const res = await net.get(url, { scope, onHop: guard, ...opts });
      const busy = res.kind === "http" && (res.status === 429 || res.status === 503);
      if (!busy || i >= TRIES) return res;
      const wait = res.retryAfter ?? DEFAULT_WAIT * i;
      if (wait > MAX_WAIT) return res;
      await net.sleep(Math.max(1, wait) * 1000);
    }
  };

  // 1. 接口和书单
  const titles = [...new Set((lib.shelves || []).flatMap((g) => g.pages))];
  const found = [];
  for (let i = 0; i === 0 || i < titles.length; i += TITLES_PER_REQUEST) {
    const batch = titles.slice(i, i + TITLES_PER_REQUEST);
    const res = await get(wikiQueryUrl(host, batch), { accept: "application/json", maxBytes: 2 * 1024 * 1024, timeoutMs: 30000 });
    if (!res.ok) {
      const f = explain(res, "维基文库的接口");
      return fail(WIKI_CHECK_NAMES.api, f.severity, f.detail);
    }
    let json = null;
    try {
      json = JSON.parse(res.body.toString("utf8"));
    } catch {
      /* 下面一起报 */
    }
    // 接口太忙时会回 200 加一段 error（maxlag、ratelimited 之类），明天再试就好
    if (json?.error) return fail(WIKI_CHECK_NAMES.api, "temporary", `维基文库的接口说出错了（${String(json.error.code || "没写原因").slice(0, 40)}）`);
    if (!batch.length) {
      if (!json?.query) return fail(WIKI_CHECK_NAMES.api, "broken", "维基文库的接口回答看不懂");
      break;
    }
    const pages = readPages(json, batch);
    if (!pages) return fail(WIKI_CHECK_NAMES.api, "broken", "维基文库的接口回答看不懂");
    found.push(...pages);
  }
  add(WIKI_CHECK_NAMES.api, true);
  const missing = found.filter((p) => !p.ok).map((p) => p.asked);
  if (titles.length) {
    const list = missing.length > 20 ? `${missing.slice(0, 20).join("、")} 等` : missing.join("、");
    if (missing.length > titles.length * MAX_MISSING) return fail(WIKI_CHECK_NAMES.shelves, "broken", `书单里 ${titles.length} 本有 ${missing.length} 本在维基文库找不到（${list}）`, { missing });
    const versions = found.filter((p) => p.versions).length;
    add(WIKI_CHECK_NAMES.shelves, true, `${titles.length} 本里 ${titles.length - missing.length} 本都在${versions ? `（${versions} 本有多个版本）` : ""}${missing.length ? `，找不到的：${list}` : ""}`);
  }
  if (quick) return out("pass", null, "", { quick: true, domains, missing });

  // 2. 抽一部书：首页 → 其中一章
  const samples = found.filter((p) => p.ok && !p.versions).slice(0, MAX_SAMPLES);
  if (titles.length && !samples.length) return fail(WIKI_CHECK_NAMES.text, "broken", "书单里全是版本页，没有能试取正文的书", { missing });
  const page = (title) => get(wikiPageUrl(host, title), { accept: "text/html", maxBytes: PAGE_MAX, timeoutMs: 60000 });
  let last = null;
  for (const s of samples) {
    let res = await page(s.title);
    let what = `《${s.title}》的首页`;
    if (res.ok) {
      const chapter = subpages(res.body.toString("utf8"), s.title)[0];
      if (!chapter) {
        last = { severity: "broken", detail: `${what}里找不到各章的页面` };
        continue;
      }
      what = `“${chapter}”这一章`;
      res = await page(chapter);
    }
    if (!res.ok) {
      last = explain(res, what);
      // 嫌请求太多就别再换一部接着问了
      if (res.status === 429) break;
      continue;
    }
    const len = pageTextLength(res.body.toString("utf8"));
    if (len < MIN_TEXT) {
      last = { severity: "broken", detail: `${what}只有 ${len} 个字，没取到正文` };
      continue;
    }
    add(WIKI_CHECK_NAMES.text, true, `抽了${what}，约 ${len} 字`);
    last = null;
    break;
  }
  if (last) return fail(WIKI_CHECK_NAMES.text, last.severity, last.detail, { missing });
  add(CHECK_NAMES.domains, true, domains.join("、"));
  return out("pass", null, "", { domains, missing });
}
