// 把一批词条写成词典文件 duban-dict-1（布局见 ../dictformat.mjs）。builddict.mjs 做真词典、devmarket.mjs 和测试造小词典都用它。
// 同样的词条、同一版 Node（压缩库一样）写出来一个字节都不差：不写时间，排序的规矩是死的。

import { deflateRawSync } from "node:zlib";
import { crc32, DICT_FILE_FORMAT, DICT_MAGIC, dictKey, foldMap } from "../dictformat.mjs";

const BLOCK = 64 * 1024;
const KEY_CHUNK = 16 * 1024;
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const bytes = (s) => Buffer.from(s, "utf8");
const pack = (raw) => deflateRawSync(raw, { level: 9 });

/**
 * info：{ from, to, title, edition, copyright, licenseUrl, notice? }
 * entries：[{ w, r?, n?, t, x?, alias?: 另外还能用哪些词查到它, forms?: 它的变形 }]（alias、forms 只用来建索引，不写进词条）
 * fold：两个字一组的换字表
 */
export function writeDict({ info, entries, fold = "" }) {
  const map = foldMap(fold);
  const key = (w) => dictKey(w, info.from, map);
  // 词条按键排：同一个词、相近的词挨在一起，压得小，也省得查一个词要读好几块。多音字按第几个音排
  const list = entries
    .map((e, i) => ({ e, i, k: key(e.w) }))
    .sort((a, b) => cmp(a.k, b.k) || cmp(a.e.w, b.e.w) || cmp(Number(a.e.n || 0), Number(b.e.n || 0)) || a.i - b.i);

  const b = [];
  const blockBufs = [];
  let cur = [];
  let curSize = 0;
  const flush = () => {
    if (!cur.length) return;
    const raw = bytes(`[${cur.join(",\n")}]`);
    const z = pack(raw);
    b.push([cur.length, z.length, raw.length, crc32(z)]);
    blockBufs.push(z);
    cur = [];
    curSize = 0;
  };
  const refs = new Map();
  const ref = (k, n, form) => {
    if (!k) return;
    let r = refs.get(k);
    if (!r) refs.set(k, (r = { own: [], form: [] }));
    if (!r.own.includes(n) && !(form && r.form.includes(n))) (form ? r.form : r.own).push(n);
  };
  list.forEach(({ e, k }, n) => {
    const out = { w: e.w };
    if (e.r && e.r.length) out.r = e.r;
    if (e.n) out.n = e.n;
    out.t = e.t;
    if (e.x && e.x.length) out.x = e.x;
    const line = JSON.stringify(out);
    const size = Buffer.byteLength(line);
    if (cur.length && curSize + size > BLOCK) flush();
    cur.push(line);
    curSize += size + 2;
    ref(k, n, false);
    for (const a of e.alias || []) ref(key(a), n, false);
  });
  flush();
  // 变形放在最后建：一个词自己有释义时，自己的那一条排在“它是谁的变形”前面
  list.forEach(({ e }, n) => {
    for (const f of e.forms || []) ref(key(f), n, true);
  });

  const k = [];
  const keyBufs = [];
  let first = "";
  let lines = [];
  let size = 0;
  const flushKeys = () => {
    if (!lines.length) return;
    const raw = bytes(lines.join(""));
    const z = pack(raw);
    k.push([first, z.length, raw.length, crc32(z)]);
    keyBufs.push(z);
    lines = [];
    size = 0;
  };
  for (const name of [...refs.keys()].sort(cmp)) {
    const r = refs.get(name);
    const line = `${name}\t${[...r.own.map((n) => n.toString(36)), ...r.form.map((n) => n.toString(36) + "~")].join(",")}\n`;
    if (!lines.length) first = name;
    lines.push(line);
    size += Buffer.byteLength(line);
    if (size >= KEY_CHUNK) flushKeys();
  }
  flushKeys();

  const { from, to, title, edition, copyright, licenseUrl, notice } = info;
  const head = bytes(JSON.stringify({ format: DICT_FILE_FORMAT, from, to, title, edition, copyright, licenseUrl, ...(notice ? { notice } : {}), entries: list.length, keys: refs.size, fold, k, b }));
  const start = Buffer.alloc(12);
  start.write(DICT_MAGIC, 0, "latin1");
  start.writeUInt32LE(head.length, 8);
  return Buffer.concat([start, head, ...keyBufs, ...blockBufs]);
}
