// 字体检查：读者点“安装”时，读伴会从插件文件里写的地址下载字体，所以机器人要先真的下一遍——
//   下载地址能用 → 大小、SHA-256 和插件文件里写的一样 → 开头几个字节是说好的格式 → 许可证全文打得开、确实是那一种。
// 几个地址挨个试，第一个给了内容的要完整核对；其余的只要开头几个字节，看连不连得上（一个字体十几 MB，不必下四遍）。
// 字体固定在某一次提交上，内容不会变，所以同一个指纹 7 天内核对过就不重下，只看地址还通不通。

import { FONT_HOSTS, MAX_FONT_BYTES, urlAllowed } from "../rules.mjs";
import { sha256Hex } from "../lib/text.mjs";
import { describeFailure, makeHopGuard } from "./library.mjs";

export const FONT_RECHECK_DAYS = 7;
const DAY = 24 * 3600 * 1000;

/** 各种字体文件开头的几个字节（和读伴装字体时核对的一样） */
export const FONT_MAGIC = { truetype: "00010000", opentype: "4f54544f", woff2: "774f4632" };

export const FONT_CHECK_NAMES = { address: "下载地址", file: "字体文件", license: "许可证" };

function hostOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return String(url).slice(0, 60);
  }
}

const mb = (n) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** 下载下来的字节和插件文件里写的对不对得上；对得上返回空字符串 */
export function fontFileProblem(body, file) {
  if (body.length !== file.size) return `大小不对（写的是 ${file.size} 字节，下到的是 ${body.length}）`;
  if (sha256Hex(body) !== file.sha256) return "指纹对不上（内容和登记的不一样）";
  if (body.subarray(0, 4).toString("hex") !== FONT_MAGIC[file.format]) return `不是 ${file.format} 格式的字体文件`;
  return "";
}

/**
 * 检查一个字体。item 是状态文件里这一项（会记下哪天核对过哪个指纹）。
 * 返回 { status: "pass" | "fail", severity, reason, checks, requests }
 */
export async function checkFont(m, net, { now = new Date(), item = {}, full = false } = {}) {
  const checks = [{ name: "格式", ok: true }];
  let requests = 0;
  const font = m.font;
  const file = font.file;
  const fail = (name, severity, detail) => {
    checks.push({ name, ok: false, detail });
    return { status: "fail", severity, reason: detail, checks, requests };
  };
  // 放文件的网站回 403 多半是这个文件不给下，不是“要登录”，按坏了算（给 7 天）
  const explain = (res, what) => {
    const f = describeFailure(res, what);
    return f.severity === "login" ? { ...f, severity: "broken" } : f;
  };
  // 跳转也只能在这几个放开源文件的网站之间跳：读伴那边也是这样查的
  const guard = makeHopGuard(FONT_HOSTS);
  const get = (url, opts) => {
    requests++;
    return net.get(url, { onHop: guard, ...opts });
  };

  const bad = file.urls.find((u) => !urlAllowed(u, FONT_HOSTS));
  if (bad) return fail(FONT_CHECK_NAMES.address, "broken", `字体只能从放开源文件的那几个网站下（${hostOf(bad)} 不在名单里）`);

  // —— 地址和内容 ——
  const last = item.fontCheck;
  let verified = !full && last?.sha256 === file.sha256 && now.getTime() - Date.parse(last.at) < FONT_RECHECK_DAYS * DAY;
  const reused = verified;
  const okHosts = [];
  const downHosts = [];
  let firstFail = null;
  for (const url of file.urls) {
    const host = hostOf(url);
    let res;
    let alive;
    if (!verified) {
      res = await get(url, { maxBytes: MAX_FONT_BYTES, timeoutMs: 180000 });
      alive = res.ok;
      if (alive) {
        const problem = fontFileProblem(res.body, file);
        if (problem) return fail(FONT_CHECK_NAMES.file, "broken", `从 ${host} 下载的字体${problem}`);
        verified = true;
        item.fontCheck = { sha256: file.sha256, at: new Date(now).toISOString() };
      }
    } else {
      res = await get(url, { headers: { range: "bytes=0-3" }, maxBytes: 4096, timeoutMs: 30000 });
      // 有的网站不理会“只要开头”，照样给整个文件：回答是 200、只是太大没读完，说明地址是通的
      alive = res.ok || (res.kind === "too-big" && res.status === 200);
    }
    if (alive) okHosts.push(host);
    else {
      downHosts.push(host);
      firstFail ||= explain(res, `下载字体（${host}）`);
      // 只要有一个是临时连不上的，就按临时问题算，别急着下架
      if (explain(res, "").severity === "temporary") firstFail.severity = "temporary";
    }
  }
  if (!okHosts.length) return fail(FONT_CHECK_NAMES.address, firstFail.severity, `${file.urls.length} 个下载地址都不能用（${firstFail.detail}）`);
  checks.push({ name: FONT_CHECK_NAMES.address, ok: true, detail: `${file.urls.length} 个地址里 ${okHosts.length} 个能用${downHosts.length ? `，这次连不上的：${downHosts.join("、")}` : ""}` });
  checks.push({ name: FONT_CHECK_NAMES.file, ok: true, detail: `${mb(file.size)}，大小、指纹、格式都对得上${reused ? `（${item.fontCheck.at.slice(0, 10)} 下载核对过）` : ""}` });

  // —— 许可证 ——
  const lic = await get(font.licenseUrl, { onHop: makeHopGuard(null), maxBytes: 512 * 1024, timeoutMs: 30000 });
  if (!lic.ok) {
    const f = explain(lic, "许可证全文");
    return fail(FONT_CHECK_NAMES.license, f.severity, f.detail);
  }
  // 许可证正文里标题常写成全大写，所以不分大小写
  if (m.license === "OFL-1.1" && !/SIL\s+Open\s+Font\s+License/i.test(lic.body.toString("utf8"))) return fail(FONT_CHECK_NAMES.license, "broken", "许可证网址打得开，但里面不是 SIL Open Font License");
  checks.push({ name: FONT_CHECK_NAMES.license, ok: true, detail: `${m.license}，全文打得开` });
  return { status: "pass", severity: null, reason: "", checks, requests };
}
