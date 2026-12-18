// base16 配色方案用的 YAML 很简单：顶上几行 key: value，下面一个 palette: 块。
// 这里只解析这种形状（两层、值是一行字），够用就好，不为它引一个完整的 YAML 库。

function unquote(v) {
  const s = v.trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    const inner = s.slice(1, -1);
    return s[0] === '"' ? inner.replace(/\\"/g, '"').replace(/\\\\/g, "\\") : inner.replace(/''/g, "'");
  }
  return s;
}

/** 去掉行尾注释：# 前面要是空白，并且不在引号里（颜色 "#2E3440" 里的 # 不算） */
function stripComment(line) {
  let q = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === q) q = null;
    } else if (c === '"' || c === "'") q = c;
    else if (c === "#" && (i === 0 || /\s/.test(line[i - 1]))) return line.slice(0, i);
  }
  return line;
}

/** 返回 { 顶层键: 值, 块名: { 键: 值 } } */
export function parseSimpleYaml(src) {
  const out = {};
  let block = null;
  let blockIndent = -1;
  for (const rawLine of String(src).replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const line = stripComment(rawLine).replace(/\s+$/, "");
    if (!line.trim() || line.trim() === "---") continue;
    const indent = line.match(/^\s*/)[0].length;
    const m = line.trim().match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const [, key, value] = m;
    if (indent > 0 && block && indent >= blockIndent) {
      block[key] = unquote(value);
      continue;
    }
    block = null;
    if (value === "") {
      block = {};
      blockIndent = 1;
      out[key] = block;
    } else out[key] = unquote(value);
  }
  return out;
}

const BASE_KEYS = Array.from({ length: 16 }, (_, i) => "base0" + i.toString(16).toUpperCase());

/**
 * 读一个 base16 方案。返回 { name, author, variant, palette: { base00: "#rrggbb", … } }，
 * 颜色不齐或者不是颜色返回 { problem }
 */
export function parseBase16(src) {
  const y = parseSimpleYaml(src);
  const pal = y.palette && typeof y.palette === "object" ? y.palette : y;
  const palette = {};
  for (const k of BASE_KEYS) {
    const v = pal[k] ?? pal[k.toLowerCase()];
    const hex = typeof v === "string" ? v.trim().replace(/^#/, "") : "";
    if (!/^[0-9a-fA-F]{6}$/.test(hex)) return { problem: `颜色 ${k} 缺少或者写法不对` };
    palette[k] = "#" + hex.toLowerCase();
  }
  if (y.system && y.system !== "base16") return { problem: `不是 base16 方案（是 ${y.system}）` };
  const name = typeof y.name === "string" ? y.name.trim() : typeof y.scheme === "string" ? y.scheme.trim() : "";
  if (!name) return { problem: "方案没有名字" };
  return { name, author: typeof y.author === "string" ? y.author.trim() : "", variant: y.variant, palette };
}
