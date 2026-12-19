// 造一个极小但真能用的字体文件（TrueType）：每个字都是一个实心方块。只给测试和假市场用——
// 读伴的测试要真的把它装上、用 FontFace 加载，随便几个字节是不行的；真字体又太大、也不是我们自己做的。

const UPM = 1000;

const u16 = (...v) => Buffer.from(v.flatMap((x) => [(x >> 8) & 255, x & 255]));
const u32 = (v) => {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(v >>> 0);
  return b;
};
const cat = (...b) => Buffer.concat(b);

function pad4(b) {
  return b.length % 4 ? cat(b, Buffer.alloc(4 - (b.length % 4))) : b;
}

function checksum(b) {
  const p = pad4(b);
  let s = 0;
  for (let i = 0; i < p.length; i += 4) s = (s + p.readUInt32BE(i)) >>> 0;
  return s;
}

/** 一个实心方块：一条轮廓、四个点 */
function box(x0, y0, x1, y1) {
  return pad4(
    cat(
      u16(1, x0, y0, x1, y1), // 轮廓数、外框
      u16(3, 0), // 最后一个点的序号、指令长度
      Buffer.from([1, 1, 1, 1]), // 四个点都在线上，坐标都用两个字节写
      u16(x0, 0, x1 - x0, 0), // x 方向每次挪多少
      u16(y0, y1 - y0, 0, y0 - y1), // y 方向
    ),
  );
}

/** chars：字体里有哪些字；family：字体名。同样的输入得出同样的字节 */
export function makeTinyFont({ family = "Duban Test", chars = "读书如对故人", weight = 400 } = {}) {
  const codes = [...new Set([...chars].map((c) => c.codePointAt(0)))].filter((c) => c > 32 && c < 0xffff).sort((a, b) => a - b);
  // 字形：0 号“没有这个字”、1 号空格、2 号方块（所有的字都用它）
  const notdef = box(100, 0, 500, 700);
  const block = box(80, -80, 920, 820);
  const glyf = cat(notdef, block);
  const loca = u16(0, notdef.length / 2, notdef.length / 2, glyf.length / 2);

  // 字 → 字形的对照表（format 4，一个字一段，最后补一段 0xFFFF）
  const all = [32, ...codes];
  const n = all.length + 1;
  const pow = 2 ** Math.floor(Math.log2(n));
  const sub = cat(
    u16(n * 2, pow * 2, Math.log2(pow), n * 2 - pow * 2),
    u16(...all, 0xffff),
    u16(0),
    u16(...all, 0xffff),
    u16(...all.map((c) => ((c === 32 ? 1 : 2) - c) & 0xffff), 1),
    u16(...Array(n).fill(0)),
  );
  const cmap = cat(u16(0, 1, 3, 1), u32(12), u16(4, sub.length + 6, 0), sub);

  const names = [
    [1, family],
    [2, "Regular"],
    [3, `${family} test`],
    [4, family],
    [5, "Version 1.0"],
    [6, family.replace(/[^A-Za-z0-9]/g, "")],
  ].map(([id, t]) => ({ id, b: Buffer.from(t, "utf16le").swap16() }));
  let at = 0;
  const recs = names.map(({ id, b }) => {
    const r = u16(3, 1, 0x409, id, b.length, at);
    at += b.length;
    return r;
  });
  const name = cat(u16(0, names.length, 6 + names.length * 12), ...recs, ...names.map((x) => x.b));

  const head = cat(u32(0x00010000), u32(0x00010000), u32(0), u32(0x5f0f3cf5), u16(0x000b, UPM), Buffer.alloc(16), u16(80, -80, 920, 820, 0, 8, 2, 0, 0));
  const hhea = cat(u32(0x00010000), u16(880, -120, 0, 1000, 80, 80, 920, 1, 0, 0, 0, 0, 0, 0, 0, 3));
  const hmtx = u16(600, 100, 500, 0, 1000, 80);
  const maxp = cat(u32(0x00010000), u16(3, 4, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0));
  const os2 = cat(
    u16(4, 900, weight, 5, 0, 650, 700, 0, 140, 650, 700, 0, 480, 50, 260, 0),
    Buffer.alloc(10),
    u32(1),
    u32(0x08000000),
    u32(0),
    u32(0),
    Buffer.from("DUBN"),
    u16(0x40, 32, codes[codes.length - 1] || 32, 880, -120, 0, 900, 200),
    u32(1),
    u32(0),
    u16(500, 700, 0, 32, 1),
  );
  const post = cat(u32(0x00030000), u32(0), u16(-100, 50), u32(0), Buffer.alloc(16));

  // 按表名排好；规矩里一个字体至少 1 KB，不够就在最后的空白表里补齐
  const tables = { "OS/2": os2, cmap, glyf, head, hhea, hmtx, loca, maxp, name, post };
  const size = () => 12 + Object.keys(tables).length * 16 + Object.values(tables).reduce((a, b) => a + pad4(b).length, 0);
  if (size() < 1200) tables.zpad = Buffer.alloc(1200 - size());
  const tags = Object.keys(tables).sort((a, b) => (a < b ? -1 : 1));
  const p2 = 2 ** Math.floor(Math.log2(tags.length));
  let off = 12 + tags.length * 16;
  const dir = [];
  let headAt = 0;
  for (const t of tags) {
    const b = tables[t];
    if (t === "head") headAt = off;
    dir.push(cat(Buffer.from(t.padEnd(4)), u32(checksum(b)), u32(off), u32(b.length)));
    off += pad4(b).length;
  }
  const out = cat(u32(0x00010000), u16(tags.length, p2 * 16, Math.log2(p2), (tags.length - p2) * 16), ...dir, ...tags.map((t) => pad4(tables[t])));
  out.writeUInt32BE((0xb1b0afba - checksum(out)) >>> 0, headAt + 8);
  return out;
}
