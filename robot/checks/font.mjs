// 字体检查：读者点“安装”时，读伴会从插件文件里写的地址下载字体，所以机器人要先真的下一遍——
//   下载地址能用 → 大小、SHA-256 和插件文件里写的一样 → 开头几个字节是说好的格式 → 许可证全文打得开、确实是那一种。
// 字体固定在某一次提交上，内容不会变，所以同一个指纹 7 天内核对过就不重下，只看地址还通不通（pinned.mjs，和词典共用）。

import { MAX_FONT_BYTES } from "../rules.mjs";
import { bytesProblem, checkLicensePage, checkPinned, mb, RECHECK_DAYS, recentlyChecked } from "./pinned.mjs";

export const FONT_RECHECK_DAYS = RECHECK_DAYS;

/** 各种字体文件开头的几个字节（和读伴装字体时核对的一样） */
export const FONT_MAGIC = { truetype: "00010000", opentype: "4f54544f", woff2: "774f4632" };

export const FONT_CHECK_NAMES = { address: "下载地址", file: "字体文件", license: "许可证" };

/** 下载下来的字节和插件文件里写的对不对得上；对得上返回空字符串 */
export function fontFileProblem(body, file) {
  return bytesProblem(body, file) || (body.subarray(0, 4).toString("hex") !== FONT_MAGIC[file.format] ? `不是 ${file.format} 格式的字体文件` : "");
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

  const reused = !full && recentlyChecked(item.fontCheck, file.sha256, now);
  const r = await checkPinned({ urls: file.urls, what: "字体", maxBytes: MAX_FONT_BYTES, problem: (b) => fontFileProblem(b, file), verified: reused, net });
  requests += r.requests;
  if (!r.ok) return fail(FONT_CHECK_NAMES[r.what], r.severity, r.detail);
  if (!reused) item.fontCheck = { sha256: file.sha256, at: new Date(now).toISOString() };
  checks.push({ name: FONT_CHECK_NAMES.address, ok: true, detail: r.detail });
  checks.push({ name: FONT_CHECK_NAMES.file, ok: true, detail: `${mb(file.size)}，大小、指纹、格式都对得上${reused ? `（${item.fontCheck.at.slice(0, 10)} 下载核对过）` : ""}` });

  // 许可证正文里标题常写成全大写，所以不分大小写
  requests++;
  const lic = await checkLicensePage(font.licenseUrl, m.license, net, m.license === "OFL-1.1" ? /SIL\s+Open\s+Font\s+License/i : null, "SIL Open Font License");
  if (!lic.ok) return fail(FONT_CHECK_NAMES.license, lic.severity, lic.detail);
  checks.push({ name: FONT_CHECK_NAMES.license, ok: true, detail: lic.detail });
  return { status: "pass", severity: null, reason: "", checks, requests };
}
