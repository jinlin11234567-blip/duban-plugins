// 机器人所有联网都走这里：
// - fetch 可以换（测试、--offline 用假的）；
// - 每一跳自己跟（redirect: "manual"），这样跳转中途的每个网站都看得到、都能拦，也都算进“碰到的网站”；
// - 有超时、有大小上限；
// - 同一个网站两次请求之间至少隔 2 秒（古腾堡等书库对程序访问有规定，要少、要慢）；
// - 每个书库一次检查有请求数上限（scope.budget）；
// - User-Agent 只写 duban-plugin-robot/1，不带任何账号名或个人信息。GitHub 的令牌只发给 api.github.com。

export const USER_AGENT = "duban-plugin-robot/1";
/** 服务器说“过多久再来”（Retry-After）：可能是秒数，也可能是一个时间。换算成秒，没写或看不懂就 undefined */
export function retryAfterSeconds(v, nowMs) {
  const s = String(v ?? "").trim();
  if (/^\d+$/.test(s)) return Number(s);
  const t = Date.parse(s);
  return Number.isNaN(t) ? undefined : Math.max(0, Math.ceil((t - nowMs) / 1000));
}
const REDIRECTS = new Set([301, 302, 303, 307, 308]);

export function createNet({
  fetch = globalThis.fetch,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  now = () => Date.now(),
  githubToken = "",
  minGapMs = 2000,
} = {}) {
  const lastAt = new Map();
  const stats = { requests: 0, bytes: 0, byHost: {} };

  async function spacing(host) {
    const prev = lastAt.get(host);
    if (prev != null) {
      const d = prev + minGapMs - now();
      if (d > 0) await sleep(d);
    }
    lastAt.set(host, now());
  }

  /**
   * 取一个网址。返回 { ok, status, url（最后的地址）, chain, type, body: Buffer } 或失败
   * { ok: false, kind: "network" | "timeout" | "too-big" | "blocked" | "budget" | "redirect" | "bad-url", … }。
   * HTTP 出错（4xx / 5xx）也算 ok: false，kind 是 "http"，带 status；服务器写了 Retry-After 的带 retryAfter（秒）。
   */
  async function get(url, opts = {}) {
    const { scope = null, maxBytes = 5 * 1024 * 1024, timeoutMs = 30000, accept = "*/*", headers = {}, maxRedirects = 6, onHop = null } = opts;
    const chain = [];
    let cur = url;
    for (let hop = 0; ; hop++) {
      let u;
      try {
        u = new URL(cur);
      } catch {
        return { ok: false, kind: "bad-url", url: cur, chain };
      }
      chain.push(u.href);
      if (onHop) {
        const blocked = onHop(u);
        if (blocked) return { ok: false, kind: "blocked", blocked, url: u.href, chain };
      }
      if (scope) {
        if (scope.used >= scope.budget) return { ok: false, kind: "budget", url: u.href, chain };
        scope.used++;
        scope.hosts.add(u.hostname.toLowerCase());
      }
      await spacing(u.hostname.toLowerCase());
      stats.requests++;
      stats.byHost[u.hostname] = (stats.byHost[u.hostname] || 0) + 1;
      const h = { "user-agent": USER_AGENT, accept, ...headers };
      if (githubToken && u.hostname === "api.github.com") h.authorization = `Bearer ${githubToken}`;
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), timeoutMs);
      try {
        let res;
        try {
          res = await fetch(u.href, { redirect: "manual", signal: ac.signal, headers: h });
        } catch (e) {
          const timeout = ac.signal.aborted || e?.name === "TimeoutError" || e?.name === "AbortError";
          return { ok: false, kind: timeout ? "timeout" : "network", message: String(e?.message || e), url: u.href, chain };
        }
        if (REDIRECTS.has(res.status)) {
          const loc = res.headers.get("location");
          try {
            await res.body?.cancel();
          } catch {}
          if (!loc) return { ok: false, kind: "redirect", status: res.status, url: u.href, chain };
          if (hop >= maxRedirects) return { ok: false, kind: "redirect", status: res.status, url: u.href, chain };
          cur = new URL(loc, u.href).href;
          continue;
        }
        const type = res.headers.get("content-type") || "";
        const declared = Number(res.headers.get("content-length"));
        if (Number.isFinite(declared) && declared > maxBytes) {
          try {
            await res.body?.cancel();
          } catch {}
          return { ok: false, kind: "too-big", status: res.status, url: u.href, chain, type };
        }
        const parts = [];
        let size = 0;
        if (res.body) {
          try {
            for await (const chunk of res.body) {
              size += chunk.length;
              if (size > maxBytes) {
                ac.abort();
                return { ok: false, kind: "too-big", status: res.status, url: u.href, chain, type };
              }
              parts.push(Buffer.from(chunk));
            }
          } catch (e) {
            const timeout = ac.signal.aborted || e?.name === "TimeoutError" || e?.name === "AbortError";
            return { ok: false, kind: timeout ? "timeout" : "network", message: String(e?.message || e), url: u.href, chain };
          }
        }
        const body = Buffer.concat(parts);
        stats.bytes += body.length;
        const ok = res.status >= 200 && res.status < 300;
        const retryAfter = ok ? undefined : retryAfterSeconds(res.headers.get("retry-after"), now());
        return { ok, kind: ok ? undefined : "http", status: res.status, url: u.href, chain, type, body, ...(retryAfter !== undefined ? { retryAfter } : {}) };
      } finally {
        clearTimeout(timer);
      }
    }
  }

  // sleep 也给出去：检查里要按服务器说的时间等一等时，用同一个（测试换成假的就不用真等）
  return { get, stats, sleep };
}

/** 一次书库检查的请求额度：最多约 10 个请求，记下碰到了哪些网站 */
export function newScope(budget = 10) {
  return { budget, used: 0, hosts: new Set() };
}
