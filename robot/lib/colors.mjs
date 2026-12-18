// 颜色小工具：亮度、混色、把颜色往某个方向推到对比度够为止。对比度的算法用规矩里的 contrast，两边一致。

import { contrast } from "../rules.mjs";

export function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex([r, g, b]) {
  return "#" + [r, g, b].map((x) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, "0")).join("");
}

/** WCAG 的相对亮度，0（黑）～1（白） */
export function luminance(hex) {
  return (
    [0.2126, 0.7152, 0.0722].reduce((sum, w, i) => {
      const s = hexToRgb(hex)[i] / 255;
      return sum + w * (s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4);
    }, 0)
  );
}

/** a 和 b 按 t 混（t = 0 是 a，1 是 b） */
export function mix(a, b, t) {
  const x = hexToRgb(a);
  const y = hexToRgb(b);
  return rgbToHex(x.map((v, i) => v + (y[i] - v) * t));
}

/** 前景色 fg 不够清楚时往 toward 推，直到和 bg 的对比度到 min；推到头还不够就返回 toward */
export function pushFg(fg, bg, min, toward) {
  for (let t = 0; t <= 1.0001; t += 0.05) {
    const c = mix(fg, toward, Math.min(1, t));
    if (contrast(c, bg) >= min) return c;
  }
  return toward;
}

/** 底色 bg 上的字 fg 不够清楚时，把底色往 toward（一般是纸面）推 */
export function pushBg(bg, fg, min, toward) {
  for (let t = 0; t <= 1.0001; t += 0.05) {
    const c = mix(bg, toward, Math.min(1, t));
    if (contrast(fg, c) >= min) return c;
  }
  return toward;
}

/** 从 fg 往 bg 混，混得越多越淡；返回对比度还 ≥ min 的最淡的那个（做“次要的字”“最淡的字”） */
export function fadeToward(fg, bg, min) {
  let best = fg;
  for (let t = 0; t <= 1.0001; t += 0.02) {
    const c = mix(fg, bg, Math.min(1, t));
    if (contrast(c, bg) >= min) best = c;
    else break;
  }
  return best;
}
