// base16 配色方案 → 读伴皮肤的 14 个颜色。
//
// base16 的 16 个颜色各有用途：base00 背景、base01 稍亮的背景（状态栏）、base02 选中的背景、
// base03 注释、base04 次要的前景、base05 正文、base06 / base07 更亮的前景或背景、base08～0F 是红橙黄绿青蓝紫棕等强调色。
// 读伴的 14 个颜色（styles.css 开头）这样对：
//   paper     ← base00（深浅按它的亮度判断）
//   ink       ← base05 / 06 / 07 里和纸面对比度最高的那个，必须 ≥ 7，不够整套不收（正文看不清的皮肤没法读书）
//   surface   ← base01，surface-2 ← base02（字放在上面不够清楚就往纸面推一点）
//   line      ← base02 和 base03 之间
//   ink-soft  ← base04（够清楚的话），否则由正文色往纸面淡化到对比度 4.5
//   ink-faint ← base03（够清楚的话），否则由正文色淡化到 3.2
//   accent    ← 按 蓝 0D、紫 0E、橙 09、青 0C、红 08、绿 0B、黄 0A 的顺序，挑第一个和纸面对比度够、按钮上的字也看得清的
//   accent-soft ← 强调色淡淡地混进纸面；on-accent ← 纸面 / 正文 / 白 / 黑 里在强调色上最清楚的
//   sel、hl   ← 蓝色、黄色淡淡混进纸面（读伴自带背景里点中是淡蓝、划线是淡黄），字放上去不够清楚就再淡一点
//   ok、bad   ← 绿 0B、红 08，不够清楚往正文色推
// 推导出来的颜色留了一点余量（比规矩的下限高一点），映射完再用规矩的 skinProblems 和 validateManifest 把关。

import { contrast, skinProblems, SKIN_VARS } from "../rules.mjs";
import { fadeToward, luminance, mix, pushBg, pushFg } from "../lib/colors.mjs";

const ACCENT_ORDER = ["base0D", "base0E", "base09", "base0C", "base08", "base0B", "base0A"];

function bestOnAccent(accent, paper, ink) {
  const cands = [paper, ink, "#ffffff", "#000000"];
  for (const c of cands) if (contrast(c, accent) >= 4.6) return c;
  return cands.sort((a, b) => contrast(b, accent) - contrast(a, accent))[0];
}

/** 返回 { ok: true, base, colors, inkContrast } 或 { ok: false, problems } */
export function base16ToSkin(p) {
  // 解析 YAML 时已经核过一遍；这里再核一次，别处直接调用也不会算出怪颜色
  const wrong = Array.from({ length: 16 }, (_, i) => "base0" + i.toString(16).toUpperCase()).filter((k) => !/^#[0-9a-f]{6}$/i.test(String(p?.[k] ?? "")));
  if (wrong.length) return { ok: false, problems: [`颜色写得不对：${wrong.join("、")}`] };
  const paper = p.base00;
  // 0.179 是“和黑、和白对比度一样”的亮度分界
  const dark = luminance(paper) < 0.179;
  const base = dark ? "dark" : "light";

  const inkPick = ["base05", "base06", "base07"].map((k) => ({ k, c: p[k], r: contrast(p[k], paper) })).sort((a, b) => b.r - a.r)[0];
  if (inkPick.r < 7) return { ok: false, problems: [`正文的字和纸面对比度只有 ${inkPick.r.toFixed(1)}，至少要 7`] };
  const ink = inkPick.c;

  const surface = pushBg(p.base01, ink, 4.6, paper);
  const surface2 = pushBg(p.base02, ink, 4.6, paper);
  const line = mix(p.base02, p.base03, 0.3);

  const soft = ["base04", "base05", "base06", "base07"].map((k) => p[k]).find((c) => c !== ink && contrast(c, paper) >= 4.5 && contrast(c, paper) < inkPick.r);
  const inkSoft = soft || fadeToward(ink, paper, 4.6);
  const inkFaint = contrast(p.base03, paper) >= 3.2 ? p.base03 : fadeToward(ink, paper, 3.2);

  let accent = null;
  for (const k of ACCENT_ORDER) {
    const c = p[k];
    if (contrast(c, paper) >= 3.2 && contrast(bestOnAccent(c, paper, ink), c) >= 4.6) {
      accent = c;
      break;
    }
  }
  // 一个都不够：拿蓝色往正文色推到够为止
  if (!accent) accent = pushFg(p.base0D, paper, 3.2, ink);
  const onAccent = bestOnAccent(accent, paper, ink);
  const accentSoft = mix(paper, accent, dark ? 0.2 : 0.16);

  const sel = pushBg(mix(paper, p.base0D, dark ? 0.28 : 0.2), ink, 4.6, paper);
  const hl = pushBg(mix(paper, p.base0A, dark ? 0.3 : 0.35), ink, 4.6, paper);
  const ok = pushFg(p.base0B, paper, 3, ink);
  const bad = pushFg(p.base08, paper, 3, ink);

  const colors = {
    paper,
    ink,
    "ink-soft": inkSoft,
    "ink-faint": inkFaint,
    line,
    surface,
    "surface-2": surface2,
    accent,
    "accent-soft": accentSoft,
    sel,
    hl,
    ok,
    bad,
    "on-accent": onAccent,
  };
  // 按规矩里的顺序排好，文件内容稳定
  const ordered = Object.fromEntries(SKIN_VARS.map((k) => [k, colors[k]]));
  const problems = skinProblems(ordered);
  if (problems.length) return { ok: false, problems };
  return { ok: true, base, colors: ordered, inkContrast: inkPick.r };
}
