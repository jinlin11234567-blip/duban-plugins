// 固定在某一次提交上的大文件（字体、词典的每一段）怎么查：几个地址挨个试，第一个给了内容的完整下载、核对；
// 其余的只要开头几个字节，看连不连得上（十几 MB 的东西不必下四遍）。

import { FONT_HOSTS, urlAllowed } from "../rules.mjs";
import { sha256Hex } from "../lib/text.mjs";
import { describeFailure, makeHopGuard } from "./library.mjs";

/** 同一个指纹几天内核对过就不重下：内容写死在一次提交上，不会变 */
export const RECHECK_DAYS = 7;
const DAY = 24 * 3600 * 1000;

export function hostOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return String(url).slice(0, 60);
  }
}

export const mb = (n) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** 上次核对的记录（{ sha256, at }）还算不算数 */
export function recentlyChecked(last, sha256, now) {
  return last?.sha256 === sha256 && now.getTime() - Date.parse(last.at) < RECHECK_DAYS * DAY;
}

/** 下载下来的字节和登记的大小、指纹对不对得上；对得上返回空字符串 */
export function bytesProblem(body, file) {
  if (body.length !== file.size) return `大小不对（写的是 ${file.size} 字节，下到的是 ${body.length}）`;
  if (sha256Hex(body) !== file.sha256) return "指纹对不上（内容和登记的不一样）";
  return "";
}

/** 放文件的网站回 403 多半是这个文件不给下，不是“要登录”，按坏了算（给 7 天） */
export function explainFile(res, what) {
  const f = describeFailure(res, what);
  return f.severity === "login" ? { ...f, severity: "broken" } : f;
}

/**
 * 查一个文件的几个下载地址。what 是叫法（字体 / 词典）；problem(body) 核对内容；verified 为真时不重下，只看地址通不通。
 * 返回 { ok: true, body（没重下是 null）, detail } 或 { ok: false, what: "address" | "file", severity, detail }
 */
export async function checkPinned({ urls, size, what, maxBytes, problem, verified, net }) {
  const guard = makeHopGuard(FONT_HOSTS);
  let requests = 0;
  const get = (url, opts) => {
    requests++;
    return net.get(url, { onHop: guard, ...opts });
  };
  const bad = urls.find((u) => !urlAllowed(u, FONT_HOSTS));
  if (bad) return { ok: false, what: "address", severity: "broken", detail: `${what}只能从放开源文件的那几个网站下（${hostOf(bad)} 不在名单里）`, requests };
  const okHosts = [];
  const downHosts = [];
  let firstFail = null;
  let body = null;
  for (const url of urls) {
    const host = hostOf(url);
    let res;
    let alive;
    if (!verified) {
      res = await get(url, { maxBytes, timeoutMs: 180000 });
      alive = res.ok;
      if (alive) {
        const why = problem(res.body);
        if (why) return { ok: false, what: "file", severity: "broken", detail: `从 ${host} 下载的${what}${why}`, requests };
        verified = true;
        body = res.body;
      }
    } else {
      res = await get(url, { headers: { range: "bytes=0-3" }, maxBytes: 4096, timeoutMs: 30000 });
      // 有的网站不理会“只要开头”，照样给整个文件：回答是 200、只是太大没读完，说明地址是通的
      alive = res.ok || (res.kind === "too-big" && res.status === 200);
    }
    if (alive) okHosts.push(host);
    else {
      downHosts.push(host);
      firstFail ||= explainFile(res, `下载${what}（${host}）`);
      // 只要有一个是临时连不上的，就按临时问题算，别急着下架
      if (explainFile(res, "").severity === "temporary") firstFail.severity = "temporary";
    }
  }
  if (!okHosts.length) return { ok: false, what: "address", severity: firstFail.severity, detail: `${urls.length} 个下载地址都不能用（${firstFail.detail}）`, requests };
  return { ok: true, body, size, detail: `${urls.length} 个地址里 ${okHosts.length} 个能用${downHosts.length ? `，这次连不上的：${downHosts.join("、")}` : ""}`, requests };
}

/** 许可证全文打不打得开、里面是不是说好的那一种（looks 是认得出它的一句话，不给就只看打不打得开） */
export async function checkLicensePage(url, license, net, looks, name) {
  const lic = await net.get(url, { onHop: makeHopGuard(null), maxBytes: 512 * 1024, timeoutMs: 30000 });
  if (!lic.ok) {
    const f = explainFile(lic, "许可证全文");
    return { ok: false, severity: f.severity, detail: f.detail };
  }
  if (looks && !looks.test(lic.body.toString("utf8"))) return { ok: false, severity: "broken", detail: `许可证网址打得开，但里面不是 ${name}` };
  return { ok: true, detail: `${license}，全文打得开` };
}
