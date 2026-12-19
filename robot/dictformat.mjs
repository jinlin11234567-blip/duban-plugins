// 词典文件 duban-dict-1 的布局和查法。读伴（查词）、机器人（上架前打开看一遍）、做词典的脚本共用这一份，
// 像 rules.mjs 一样不引用任何别的文件：怎么读文件、怎么解压由用的人传进来（读伴用 fflate，机器人用 node:zlib）。
//
// 为什么不用现成的数据库：整本有二三十 MB，读进内存太占地方；带一个数据库引擎又要大出好几 MB。
// 这里的办法是把词条一小块一小块地压缩，开头放一张目录，查一个词只读“一小段键 + 一两块词条”。
//
// 布局（数字都是小端）：
//   第 0～7 字节    固定标记 "DUBANDC1"
//   第 8～11 字节   头部有多少字节
//   接着是头部      UTF-8 的 JSON，见下
//   接着是键表      一段接一段，每段是原始 deflate 压缩的文字，一行一个键：键 <Tab> 词条号,词条号…
//                   词条号用 36 进制写；后面带 ~ 的是“这个键是那一条的变形”（ran → run）
//   接着是词条      一块接一块，每块是原始 deflate 压缩的 JSON 数组，约 64 KB 一块，词条号从 0 开始顺着排
//
// 头部：
//   format / from / to / title / edition / copyright / licenseUrl / notice   这是哪本词典、出处和授权（和插件文件里的一样）
//   entries 词条数；keys 键数
//   fold    做键的时候把哪些字换成哪些字，两个字一组（繁体字、对应的简体字）。只用来找词，词条本身不动。
//           放进文件里，做词典和查词用的就永远是同一张表
//   k       键表各段：[这一段的第一个键, 压缩后字节数, 解开后字节数, 压缩后内容的 CRC32]
//   b       词条各块：[这一块有几条, 压缩后字节数, 解开后字节数, CRC32]
//
// 键按 JavaScript 的字符串大小排（做的和查的都是 JavaScript，排法一样）。

export const DICT_MAGIC = "DUBANDC1";
export const DICT_FILE_FORMAT = "duban-dict-1";
/** 头部最多多大：再大就不是正常的词典文件 */
const MAX_HEADER = 2 * 1024 * 1024;
/** 一段 / 一块解开后最多多大：防着坏文件把内存撑爆 */
const MAX_RAW = 1024 * 1024;
/** 打开时先读这么多，多半连头部一起读到了，省一次读文件 */
const FIRST_READ = 96 * 1024;

/** 词典文件坏了（不是读不了：读不了抛的是别的错，可以再试） */
export class DictError extends Error {
  constructor(message) {
    super(message);
    this.name = "DictError";
  }
}

let crcTable = null;
export function crc32(bytes) {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = crcTable[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** 两个字一组的字表 → 一张换字的表 */
export function foldMap(pairs) {
  const m = new Map();
  const cs = [...(pairs || "")];
  for (let i = 0; i + 1 < cs.length; i += 2) m.set(cs[i], cs[i + 1]);
  return m;
}

export const HAN_RE = /[\p{Script=Han}〇]/u;

/**
 * 一个词用什么键去查。
 * - 中文词典：去掉标点和空白（“八仙過海，各顯神通”选中时带不带逗号都查得到），按字表换成简体
 * - 英文词典：小写、去首尾标点；中间的空白并成一个，各种连字符、撇号写成普通的那一种
 * 私用区的字（教育部词典里少数没有正式编码的字）留着，不然“某某魚”会变成“魚”
 */
export function dictKey(word, from, fold) {
  const s = String(word ?? "").normalize("NFC").replace(/\u00ad/g, "");
  if (from === "zh") {
    let out = "";
    for (const ch of s.replace(/[^\p{L}\p{N}\p{M}\p{Co}]+/gu, "").toLowerCase()) out += (fold && fold.get(ch)) || ch;
    return out;
  }
  return s
    .replace(/[\u2018\u2019\u02bc\uff07]/g, "'")
    .replace(/[\u2010\u2011\u2012\u2013\u2212]/g, "-")
    .replace(/\s+/g, " ")
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "")
    .toLowerCase();
}

const utf8 = (bytes) => new TextDecoder("utf-8", { fatal: true }).decode(bytes);

/** 只记最近用过的几份：连着查同一个词、展开、拆开查时不用反复读文件，又不占多少内存 */
function recent(max) {
  const m = new Map();
  return {
    get(k) {
      const v = m.get(k);
      if (v !== undefined) {
        m.delete(k);
        m.set(k, v);
      }
      return v;
    },
    set(k, v) {
      m.set(k, v);
      if (m.size > max) m.delete(m.keys().next().value);
    },
  };
}

/**
 * 打开一本词典：只读头部。
 * read(offset, length) 返回那一段字节（Uint8Array，可以是异步的；到了文件末尾可以短一些，文件没了返回 null）；
 * inflate(bytes, rawSize) 解开一段原始 deflate。
 */
export async function openDictFile({ read, inflate, size }) {
  const bad = (why) => new DictError(why);
  // 大小对不对：末尾那个字节在、再往后没有
  if (size !== undefined) {
    const tail = await read(size - 1, 2);
    if (!tail) throw bad("词典文件不见了");
    if (tail.length !== 1) throw bad("词典文件的大小不对");
  }
  let head = await read(0, FIRST_READ);
  if (!head) throw bad("词典文件不见了");
  if (head.length < 12 || String.fromCharCode(...head.subarray(0, 8)) !== DICT_MAGIC) throw bad("不是词典文件");
  const hlen = new DataView(head.buffer, head.byteOffset, head.byteLength).getUint32(8, true);
  if (!hlen || hlen > MAX_HEADER) throw bad("词典文件的开头坏了");
  if (head.length < 12 + hlen) head = await read(0, 12 + hlen);
  if (!head || head.length < 12 + hlen) throw bad("词典文件不完整");
  let h;
  try {
    h = JSON.parse(utf8(head.subarray(12, 12 + hlen)));
  } catch {
    throw bad("词典文件的开头坏了");
  }
  if (!h || h.format !== DICT_FILE_FORMAT || !Array.isArray(h.k) || !Array.isArray(h.b) || !Number.isInteger(h.entries)) throw bad("词典文件的开头坏了");

  // 各段在文件里的位置：头部只写长度，这里累加出来
  const keyAt = new Array(h.k.length);
  const blockAt = new Array(h.b.length);
  const firstEntry = new Array(h.b.length);
  let at = 12 + hlen;
  let n = 0;
  for (let i = 0; i < h.k.length; i++) {
    keyAt[i] = at;
    at += h.k[i][1];
  }
  for (let i = 0; i < h.b.length; i++) {
    blockAt[i] = at;
    firstEntry[i] = n;
    n += h.b[i][0];
    at += h.b[i][1];
  }
  if (n !== h.entries || (size !== undefined && at !== size)) throw bad("词典文件的目录和内容对不上");

  const { k, b, fold: foldText, ...info } = h;
  const fold = foldMap(foldText);
  const chunks = recent(8);
  const blocks = recent(4);

  async function piece(offset, [, len, raw, crc]) {
    if (!(raw <= MAX_RAW)) throw bad("词典文件的目录坏了");
    const z = await read(offset, len);
    if (!z || z.length !== len || crc32(z) !== crc) throw bad("词典文件里有一段坏了");
    let out;
    try {
      out = inflate(z, raw);
    } catch {
      out = null;
    }
    if (!out || out.length !== raw) throw bad("词典文件里有一段解不开");
    return utf8(out);
  }

  /** 最后一个 ≤ 要找的值的位置；都比它大返回 -1 */
  const lastLE = (len, val, get) => {
    let lo = 0;
    let hi = len;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (get(mid) <= val) lo = mid + 1;
      else hi = mid;
    }
    return lo - 1;
  };

  /** 这个键指向哪几条：[{ n: 词条号, form: 是不是变形 }]，没有返回空数组 */
  async function refs(key) {
    if (!key) return [];
    const i = lastLE(k.length, key, (x) => k[x][0]);
    if (i < 0) return [];
    let text = chunks.get(i);
    if (text === undefined) {
      text = "\n" + (await piece(keyAt[i], k[i]));
      chunks.set(i, text);
    }
    const p = text.indexOf(`\n${key}\t`);
    if (p < 0) return [];
    const from = p + key.length + 2;
    return text
      .slice(from, text.indexOf("\n", from))
      .split(",")
      .map((r) => (r.endsWith("~") ? { n: parseInt(r.slice(0, -1), 36), form: true } : { n: parseInt(r, 36), form: false }));
  }

  async function entry(num) {
    const i = lastLE(b.length, num, (x) => firstEntry[x]);
    let list = i < 0 ? null : blocks.get(i);
    if (list === undefined) {
      try {
        list = JSON.parse(await piece(blockAt[i], b[i]));
      } catch (e) {
        throw e instanceof SyntaxError ? bad("词典文件里有一段坏了") : e;
      }
      blocks.set(i, list);
    }
    const e = list && list[num - firstEntry[i]];
    if (!e || typeof e.w !== "string" || typeof e.t !== "string") throw bad("词典文件里有一段坏了");
    return e;
  }

  const keyOf = (word) => dictKey(word, h.from, fold);

  /**
   * 查一个词。返回 [{ entry, form }]：和选中的字一模一样的排最前，变形指过去的排最后；没有返回空数组
   */
  async function lookup(word) {
    const out = [];
    for (const r of await refs(keyOf(word))) out.push({ entry: await entry(r.n), form: r.form });
    const w = String(word ?? "").trim();
    const rank = (x) => (x.form ? 2 : x.entry.w === w ? 0 : 1);
    return out.map((x, i) => [rank(x), i, x]).sort((a, c) => a[0] - c[0] || a[1] - c[1]).map((x) => x[2]);
  }

  const has = async (word) => (await refs(keyOf(word))).length > 0;

  return { info, keyOf, lookup, has, entry, blockCount: b.length };
}

/**
 * 查不到时拆开来查：中文从头开始每次取词典里有的最长的一段；英文按连字符、空格分开，去掉所有格。
 * 返回 { parts: 收了的几段（不重复，最多 max 段）, more: 是不是还有没列的 }
 */
export async function splitWord(dict, word, max = 6) {
  const parts = [];
  let more = false;
  const add = (p) => {
    if (parts.includes(p)) return;
    if (parts.length >= max) more = true;
    else parts.push(p);
  };
  if (dict.info.from === "en") {
    const bare = (s) => s.replace(/['\u2018\u2019\u02bc](?:s|S)?$/, "");
    const whole = bare(String(word).trim());
    if (whole && whole !== String(word).trim() && (await dict.has(whole))) return { parts: [whole], more };
    for (const s of whole.split(/[\s\-\u2010-\u2015/]+/)) if (bare(s) && bare(s) !== word && (await dict.has(bare(s)))) add(bare(s));
    return { parts, more };
  }
  // 标点、空白、英文数字先去掉或隔开，只在一段段连着的汉字里找
  for (const run of String(word).match(/[\p{Script=Han}〇\p{Co}]+/gu) || []) {
    const cs = [...run];
    for (let i = 0; i < cs.length && !more; ) {
      let len = cs.length - i;
      for (; len > 0; len--) {
        const w = cs.slice(i, i + len).join("");
        if (w !== word && (await dict.has(w))) {
          add(w);
          break;
        }
      }
      i += Math.max(1, len);
    }
  }
  return { parts, more };
}
