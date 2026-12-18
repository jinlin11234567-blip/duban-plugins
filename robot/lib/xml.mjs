// 够用的小 XML 解析：只为读 OPDS 1（Atom）的书目。不展开任何自定义实体（只认 5 个内置的和 &#数字;），
// 所以不会被“实体炸弹”撑爆；DOCTYPE、注释、处理指令一律跳过。
// 结果是一棵树：{ name: "dcterms:issued", local: "issued", attrs: {...}, children: [...], text: "..." }

const NAMED = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };

export function decodeEntities(s) {
  if (!s.includes("&")) return s;
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (m, e) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      if (!Number.isFinite(n) || n < 1 || n > 0x10ffff) return "";
      try {
        return String.fromCodePoint(n);
      } catch {
        return "";
      }
    }
    return NAMED[e] ?? m;
  });
}

function localName(name) {
  const i = name.indexOf(":");
  return i < 0 ? name : name.slice(i + 1);
}

function node(name) {
  return { name, local: localName(name), attrs: {}, children: [], text: "" };
}

const ATTR_RE = /([^\s=/>]+)\s*=\s*("([^"]*)"|'([^']*)')/g;

/** 解析一段 XML，返回根元素；不是 XML 返回 null */
export function parseXml(src) {
  const s = String(src);
  const root = node("#document");
  const stack = [root];
  let i = 0;
  const n = s.length;
  while (i < n) {
    const lt = s.indexOf("<", i);
    const textEnd = lt < 0 ? n : lt;
    if (textEnd > i) {
      const t = s.slice(i, textEnd);
      if (t.trim()) stack[stack.length - 1].text += decodeEntities(t);
    }
    if (lt < 0) break;
    if (s.startsWith("<!--", lt)) {
      const e = s.indexOf("-->", lt + 4);
      i = e < 0 ? n : e + 3;
      continue;
    }
    if (s.startsWith("<![CDATA[", lt)) {
      const e = s.indexOf("]]>", lt + 9);
      stack[stack.length - 1].text += s.slice(lt + 9, e < 0 ? n : e);
      i = e < 0 ? n : e + 3;
      continue;
    }
    if (s.startsWith("<?", lt)) {
      const e = s.indexOf("?>", lt + 2);
      i = e < 0 ? n : e + 2;
      continue;
    }
    if (s.startsWith("<!", lt)) {
      // DOCTYPE：可能带 [ … ] 内部子集，跳到配对的 >
      let j = lt + 2;
      let depth = 0;
      while (j < n) {
        const c = s[j];
        if (c === "[") depth++;
        else if (c === "]") depth--;
        else if (c === ">" && depth <= 0) break;
        j++;
      }
      i = j + 1;
      continue;
    }
    // 找标签结尾：属性值里可能有 >，按引号跳
    let j = lt + 1;
    let q = null;
    while (j < n) {
      const c = s[j];
      if (q) {
        if (c === q) q = null;
      } else if (c === '"' || c === "'") q = c;
      else if (c === ">") break;
      j++;
    }
    if (j >= n) break;
    const raw = s.slice(lt + 1, j);
    i = j + 1;
    if (raw[0] === "/") {
      const name = raw.slice(1).trim();
      // 找到配对的开始标签；写得不规矩的（没关的）一并关掉
      for (let k = stack.length - 1; k > 0; k--) {
        if (stack[k].name === name) {
          stack.length = k;
          break;
        }
      }
      continue;
    }
    const selfClose = raw.endsWith("/");
    const body = selfClose ? raw.slice(0, -1) : raw;
    const m = body.match(/^\s*([^\s/>]+)/);
    if (!m) continue;
    const el = node(m[1]);
    ATTR_RE.lastIndex = 0;
    let a;
    const rest = body.slice(m[0].length);
    while ((a = ATTR_RE.exec(rest))) el.attrs[a[1]] = decodeEntities(a[3] ?? a[4] ?? "");
    stack[stack.length - 1].children.push(el);
    if (!selfClose) stack.push(el);
  }
  return root.children.find((c) => c.name) || null;
}

/** 直接子元素里按本地名找（不管前缀：dc:issued、dcterms:issued 都叫 issued） */
export function kids(el, local) {
  return el ? el.children.filter((c) => c.local === local) : [];
}

export function kid(el, local) {
  return kids(el, local)[0] || null;
}

/** 元素里所有文字（包括子元素的），去掉多余空白 */
export function textOf(el) {
  if (!el) return "";
  let out = el.text || "";
  for (const c of el.children) out += " " + textOf(c);
  return out.replace(/\s+/g, " ").trim();
}
