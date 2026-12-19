// 插件的规矩：读伴（装插件前验一遍）和插件机器人（上架前查一遍）共用这一份，两边按同一套标准判断。
// 这个文件不引用任何别的文件：读伴由 Vite 打包进去，机器人在 Node 里直接跑（Node 20 就能跑，所以写成 .mjs，
// 类型写在旁边的 rules.d.mts）。改了规矩两边一起生效，不会出现“机器人放行、读伴拒装”的不一致。
//
// 为什么这么严：插件是从网上下载的东西，读伴里存着读者的书、笔记和模型密钥。
// 现在只收“只有设置、没有程序”的插件（字体和词典另外带一个大文件：字体只给系统排字用，词典是一张查字的表，都不是程序），每一项都能由程序逐条核对，核对不了的一律不收。

export const FORMAT = 1;

/**
 * 这份规矩认识到第几级的插件。插件用了后来才有的东西（主题带字体行距、字体、维基文库、快问按钮），
 * 清单里那一项就写 needs: 2；离线词典写 needs: 3；以后再加新东西就写 4。读伴看到比自己高的，跳过它、说一声“要更新读伴才能用”，
 * 而不是把整份清单判成不对——第一版读伴就是后一种做法，市场一加新种类，旧版的市场就整个打不开了。
 */
export const RULES_LEVEL = 3;

/** 现在的五种插件 */
export const PLUGIN_TYPES = ["skin", "font", "library", "readingStyle", "dict"];

/**
 * 每种插件要哪把钥匙签：
 * - auto：机器人检查全部通过就能自动上架（皮肤是一组颜色，书库是一个地址，都能由程序逐条核对）
 * - human：必须有人工钥匙签名。读法包虽然只是文字，但它改的是 AI 怎么和读者说话，
 *   有没有夹带“引导读者去某个网站”“套读者的话”这类坏心思，程序判断不了。
 *   字体也要：字体文件交给系统去解析，程序只核对得了“是不是说好的那个文件”，看不出文件本身可不可靠，
 *   所以只收人看过出处（官方仓库里固定的某一次提交）的。
 *   词典也要：几十万条的内容程序看不出对错，出处和授权（能不能转发、能不能改）也得人看过原文才算数
 */
export const TRUST_BY_TYPE = { skin: "auto", font: "human", library: "auto", readingStyle: "human", dict: "human" };

/** 皮肤能改的颜色：就是读伴三种背景（styles.css 开头）用的那些。只能是颜色，不接受任何样式代码 */
export const SKIN_VARS = [
  "paper",
  "ink",
  "ink-soft",
  "ink-faint",
  "line",
  "surface",
  "surface-2",
  "accent",
  "accent-soft",
  "sel",
  "hl",
  "ok",
  "bad",
  "on-accent",
];

/** 允许转发的许可证（机器人把别人的东西转成插件放进市场，许可证必须允许这样做） */
export const LICENSES_OK = [
  "MIT",
  "Apache-2.0",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "ISC",
  "0BSD",
  "CC0-1.0",
  "CC-BY-4.0",
  "Unlicense",
  "MPL-2.0",
];

/** 字体能用的许可证：OFL 是开源字体的通用许可证，允许免费用、免费转发（不许单独拿去卖） */
export const FONT_LICENSES_OK = ["OFL-1.1", "Apache-2.0", "MIT", "CC0-1.0"];

/**
 * 主题能配的正文字体：只能是 Mac 自带的这几种（写编号，不写字体名，免得塞进样式代码）。
 * 编号对应哪个字体在读伴的 src/typo.ts
 */
export const THEME_FONTS = ["songti", "kaiti", "fangsong", "heiti", "yuanti"];
/** 行距的范围：和设置页的滑块一样 */
export const LINE_HEIGHT_MIN = 1.4;
export const LINE_HEIGHT_MAX = 2.4;

/**
 * 字体文件只能从这几个网站下（都是放开源文件的公共站点，后几个在国内一般也打得开）。
 * 下载下来还要核对指纹，所以从哪个下都一样
 */
export const FONT_HOSTS = ["cdn.jsdelivr.net", "fastly.jsdelivr.net", "gcore.jsdelivr.net", "raw.githubusercontent.com"];
/** 一个字体文件最大多少（常用汉字的一个字重是 8～26 MB） */
export const MAX_FONT_BYTES = 30 * 1024 * 1024;
export const FONT_FORMATS = ["truetype", "opentype", "woff2"];

/**
 * 词典能用的许可证。比别的插件多出“相同方式共享”和“禁止改作”：词典是整份原样转发，不和读伴的程序混在一起，
 * 这两种都允许这样做。“禁止改作”的（台湾教育部那本）词条一个字都不能改，显示时也不许转成简体
 */
export const DICT_LICENSES_OK = ["MIT", "CC0-1.0", "CC-BY-4.0", "CC-BY-SA-3.0", "CC-BY-SA-4.0", "CC-BY-ND-3.0-TW"];
/** 词典文件的格式：布局和查法在 dictformat.mjs */
export const DICT_FORMAT = "duban-dict-1";
/** 词典文件一段最多多少字节（jsDelivr 单个文件上限 20 MB，留一点余地），最多几段，合起来最多多少 */
export const MAX_DICT_PART = 19_000_000;
export const MAX_DICT_PARTS = 4;
export const MAX_DICT_BYTES = 40 * 1024 * 1024;
/** 词典的使用说明全文最多多少字：有的授权要求转发时完整保留它 */
export const MAX_DICT_NOTICE = 3000;

/** 读法包自带的快问按钮最多几个 */
export const MAX_ASKS = 4;

/** 一个插件文件最大多少字节（都是一个小小的 plugin.json；字体文件另外下载，不算在里面） */
export const MAX_PLUGIN_BYTES = 64 * 1024;
/** 一个书库插件最多申报几个网站 */
export const MAX_DOMAINS = 8;

/**
 * 盗版 / 影子图书馆的网址里常见的字样。书库插件的地址、它申报的网站、检查时跳转到的网站，
 * 碰到这些一律不收（读伴不接盗版书源）。只是兜底，主要靠“抽样看书是不是新书”那一关。
 */
export const BLOCKED_HOST_WORDS = [
  "libgen",
  "library.lol",
  "z-lib",
  "zlibrary",
  "z-library",
  "1lib",
  "singlelogin",
  "annas-archive",
  "sci-hub",
  "scihub",
  "pdfdrive",
  "b-ok",
  "booksc",
];

/**
 * “一整片公共后缀”：co.uk、com.cn 这类后缀本身不是一个网站；github.io、wmcloud.org 这类是很多人共用的托管域名。
 * 申报 *.co.uk、*.github.io 等于放行成千上万个不相干的网站，所以这些后缀不能整片申报，要多写一级
 * （*.example.co.uk、someone.github.io）。机器人归纳申报的网站时也按这份表多留一级（lib/domains.mjs）。
 */
export const MULTI_SUFFIXES = (
    "co.uk org.uk ac.uk gov.uk ltd.uk plc.uk me.uk net.uk sch.uk " +
    "com.cn net.cn org.cn gov.cn edu.cn ac.cn " +
    "com.hk org.hk edu.hk gov.hk net.hk idv.hk " +
    "com.tw org.tw edu.tw gov.tw net.tw idv.tw " +
    "com.mo org.mo edu.mo " +
    "co.jp ne.jp or.jp ac.jp go.jp ed.jp " +
    "co.kr or.kr ac.kr go.kr ne.kr re.kr " +
    "com.au net.au org.au edu.au gov.au asn.au id.au " +
    "co.nz org.nz ac.nz govt.nz net.nz " +
    "com.br org.br gov.br edu.br net.br " +
    "com.sg edu.sg org.sg gov.sg net.sg " +
    "co.in org.in ac.in gov.in net.in " +
    "com.mx org.mx gob.mx edu.mx " +
    "co.za org.za ac.za gov.za " +
    "com.ar org.ar gob.ar edu.ar " +
    "com.tr org.tr edu.tr gov.tr " +
    "co.il org.il ac.il gov.il " +
    "com.my org.my edu.my gov.my " +
    "com.ph org.ph edu.ph " +
    "co.id or.id ac.id go.id " +
    "com.ua org.ua edu.ua " +
    "com.ru org.ru " +
    "com.vn edu.vn gov.vn " +
    "co.th ac.th or.th " +
    "com.es org.es " +
    "com.pl org.pl " +
    "com.co edu.co " +
    "com.pe edu.pe " +
    "com.eg edu.eg"
).split(/\s+/);

export const SHARED_SUFFIXES = [
  "github.io",
  "gitlab.io",
  "codeberg.page",
  "netlify.app",
  "vercel.app",
  "pages.dev",
  "workers.dev",
  "herokuapp.com",
  "appspot.com",
  "blogspot.com",
  "wordpress.com",
  "wmcloud.org",
  "toolforge.org",
  "wmflabs.org",
  "readthedocs.io",
  "azurewebsites.net",
  "cloudfront.net",
  "s3.amazonaws.com",
  "amazonaws.com",
  "firebaseapp.com",
  "web.app",
  "glitch.me",
  "onrender.com",
  "fly.dev",
  "neocities.org",
  "sourceforge.io",
];

/** 这个名字是不是一整片公共后缀（或者它上面的一级，比如 amazonaws.com 之于 s3.amazonaws.com） */
export function isPublicSuffix(name) {
  const n = String(name || "").toLowerCase();
  if (MULTI_SUFFIXES.includes(n)) return true;
  return SHARED_SUFFIXES.some((s) => n === s || s.endsWith("." + n));
}

/** 不允许出现在任何文字里的字符：控制字符、改变文字方向的隐形字符（能把“恶意网址”伪装成别的样子） */
const BAD_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/;

const ID_RE = /^[a-z0-9]+(?:\.[a-z0-9]+(?:-[a-z0-9]+)*)+$/;
const VERSION_RE = /^\d{1,6}(?:\.\d{1,6}){0,3}$/;
const COLOR_RE = /^#[0-9a-f]{6}$/i;
const DOMAIN_RE = /^(?:\*\.)?(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const LANG_RE = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;
const HEX64_RE = /^[0-9a-f]{64}$/;
const B64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

/** 本机、局域网的名字：插件不许让读伴去连这些地方（免得被拿去探你家里的路由器、打印机） */
const LOCAL_SUFFIXES = [".local", ".localhost", ".internal", ".lan", ".home", ".home.arpa", ".corp", ".intranet"];

// —— 小工具 ——

function isObj(v) {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

/** 文字字段：必须是字符串、不空、不超长、没有怪字符 */
function text(problems, label, v, max, { optional = false } = {}) {
  if (v === undefined && optional) return;
  if (typeof v !== "string" || !v.trim()) {
    problems.push(`缺少“${label}”`);
    return;
  }
  if (v.length > max) problems.push(`“${label}”太长（最多 ${max} 个字）`);
  if (BAD_CHARS.test(v)) problems.push(`“${label}”里有不允许的隐形字符`);
}

/** 只允许这些键：多出来的一律算问题（不认识的东西不放进来） */
function onlyKeys(problems, label, obj, allowed) {
  for (const k of Object.keys(obj)) if (!allowed.includes(k)) problems.push(`${label}里有不认识的一项“${k}”`);
}

// —— 网址和网站 ——

function hostOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

/** 是不是一个 IP 地址（插件只能用域名，不能直接写 IP） */
function isIpLiteral(host) {
  return /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) || host.includes(":") || host.startsWith("[");
}

/** 这个网站名本身可不可以用：不是 IP、不是本机 / 局域网、不在盗版名单上 */
export function hostUsable(host) {
  const h = String(host || "").toLowerCase();
  if (!h || isIpLiteral(h)) return false;
  if (h === "localhost" || !h.includes(".")) return false;
  if (LOCAL_SUFFIXES.some((s) => h.endsWith(s))) return false;
  if (isBlockedHost(h)) return false;
  return true;
}

export function isBlockedHost(host) {
  const h = String(host || "").toLowerCase();
  return BLOCKED_HOST_WORDS.some((w) => h.includes(w));
}

/** 申报的网站写法对不对：example.org 或 *.example.org；不能是 *.org、*.co.uk、*.github.io 这种整片后缀 */
export function domainPatternOk(d) {
  if (typeof d !== "string") return false;
  const p = d.toLowerCase();
  if (p !== d || !DOMAIN_RE.test(p)) return false;
  const bare = p.startsWith("*.") ? p.slice(2) : p;
  if (bare.split(".").length < 2) return false;
  // *.co.uk、*.github.io、co.uk 本身都不行；someone.github.io 这样具体到一个网站的可以
  if (isPublicSuffix(bare) && (p.startsWith("*.") || MULTI_SUFFIXES.includes(bare))) return false;
  return hostUsable(bare);
}

/** 网站 host 在不在申报的范围里。*.example.org 同时管 example.org 本身和它下面的所有子域名 */
export function hostAllowed(host, domains) {
  const h = String(host || "").toLowerCase().replace(/\.$/, "");
  if (!hostUsable(h)) return false;
  return (domains || []).some((d) => {
    if (!domainPatternOk(d)) return false;
    if (d.startsWith("*.")) {
      const base = d.slice(2);
      return h === base || h.endsWith("." + base);
    }
    return h === d;
  });
}

const WIKISOURCE_HOST_RE = /^[a-z]{2,3}\.wikisource\.org$/;

/** 这个网址能不能去连：只能是 https、不带账号密码、不改端口、网站在申报范围里 */
export function urlAllowed(url, domains) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== "https:") return false;
  if (u.username || u.password) return false;
  if (u.port && u.port !== "443") return false;
  return hostAllowed(u.hostname, domains);
}

// —— 颜色 ——

function luminance(hex) {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

/** 两个颜色的对比度（WCAG 的算法，1～21；正文要 7 以上才算“看得很清楚”） */
export function contrast(a, b) {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/**
 * 皮肤的颜色要满足的对比度：[前景, 背景, 最低对比度, 说明]。
 * 标准定在“不比读伴自带的三种背景差”：护眼背景的次要字是 4.4，所以次要字按 4.3 算
 */
export const SKIN_CONTRAST = [
  ["ink", "paper", 7, "正文的字和纸面"],
  ["ink", "surface", 4.5, "字和边栏底色"],
  ["ink", "sel", 4.5, "点中的句子"],
  ["ink", "hl", 4.5, "划线的句子"],
  ["ink-soft", "paper", 4.3, "次要的字"],
  ["ink-faint", "paper", 3, "最淡的字"],
  ["accent", "paper", 3, "强调色"],
  ["on-accent", "accent", 4.5, "按钮上的字"],
];

/** 皮肤颜色的问题（看不清的、不是颜色的），没有问题返回空数组 */
export function skinProblems(colors) {
  const problems = [];
  if (!isObj(colors)) return ["缺少颜色表"];
  onlyKeys(problems, "颜色表", colors, SKIN_VARS);
  for (const k of SKIN_VARS) {
    if (typeof colors[k] !== "string" || !COLOR_RE.test(colors[k])) problems.push(`颜色“${k}”不是 #rrggbb 这样的颜色`);
  }
  if (problems.length) return problems;
  for (const [fg, bg, min, what] of SKIN_CONTRAST) {
    const c = contrast(colors[fg], colors[bg]);
    if (c < min) problems.push(`${what}看不清（对比度 ${c.toFixed(1)}，至少要 ${min}）`);
  }
  return problems;
}

/** 主题配的字体和行距的问题。没有问题返回空数组 */
export function typographyProblems(t) {
  const problems = [];
  if (!isObj(t)) return ["主题的字体和行距写得不对"];
  onlyKeys(problems, "主题的字体和行距", t, ["font", "lineHeight"]);
  if (t.font !== undefined && !THEME_FONTS.includes(t.font)) problems.push("主题只能配 Mac 自带的几种字体");
  if (t.lineHeight !== undefined) {
    const n = t.lineHeight;
    // 最多一位小数：和设置页的滑块一格一格对得上
    if (typeof n !== "number" || !(n >= LINE_HEIGHT_MIN && n <= LINE_HEIGHT_MAX) || Math.abs(n * 10 - Math.round(n * 10)) > 1e-9) problems.push(`主题的行距要在 ${LINE_HEIGHT_MIN}～${LINE_HEIGHT_MAX} 之间，最多一位小数`);
  }
  if (t.font === undefined && t.lineHeight === undefined) problems.push("主题的字体和行距是空的");
  return problems;
}

/**
 * 字体的样字（市场里不用先下载字体就能看到长什么样）：一段描好的字形轮廓。
 * 只能是画线的坐标，不能是别的——它要画进页面里，任何标签、样式、网址都混不进来
 */
export function sampleProblems(s) {
  if (!isObj(s)) return ["缺少样字"];
  const problems = [];
  onlyKeys(problems, "样字", s, ["text", "width", "height", "path"]);
  text(problems, "样字的文字", s.text, 20);
  for (const k of ["width", "height"]) if (!Number.isInteger(s[k]) || s[k] < 1 || s[k] > 20000) problems.push("样字的大小不对");
  if (typeof s.path !== "string" || !s.path || s.path.length > 40000 || !/^[MmLlHhVvCcSsQqTtZz0-9 .,-]+$/.test(s.path)) problems.push("样字里只能有画线的坐标");
  return problems;
}

// —— 版本 ——

/** 比较两个版本号（1.2.10 > 1.2.9）：a 新返回正数，一样返回 0 */
export function compareVersions(a, b) {
  const pa = String(a).split(".").map(Number);
  const pb = String(b).split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d;
  }
  return 0;
}

// —— 插件文件（plugin.json） ——

/** 这种插件能用哪些许可证 */
export function licensesFor(type) {
  return type === "font" ? FONT_LICENSES_OK : type === "dict" ? DICT_LICENSES_OK : LICENSES_OK;
}

/** 下载地址（字体、词典共用）：1～6 个，只能在那几个公共站点上 */
function fileUrlProblems(what, urls) {
  if (!Array.isArray(urls) || !urls.length || urls.length > 6) return [`${what}要写 1～6 个下载地址`];
  if (!urls.every((u) => typeof u === "string" && u.length <= 400 && urlAllowed(u, FONT_HOSTS))) return [`${what}只能从 ${FONT_HOSTS.join("、")} 下载`];
  return [];
}

/**
 * 检查一个插件文件。通过返回 { ok: true, manifest }（原样），不通过返回 { ok: false, problems }，
 * problems 是给人看的中文句子。读伴装之前、机器人上架之前都跑这一遍。
 */
export function validateManifest(m) {
  const problems = [];
  if (!isObj(m)) return { ok: false, problems: ["插件文件不是一个设置表"] };
  onlyKeys(problems, "插件文件", m, [
    "format",
    "id",
    "type",
    "version",
    "name",
    "author",
    "description",
    "homepage",
    "license",
    ...PLUGIN_TYPES,
  ]);
  if (m.format !== FORMAT) problems.push("插件格式的版本不对");
  if (typeof m.id !== "string" || m.id.length > 64 || !ID_RE.test(m.id)) problems.push("插件编号不对（只能是小写字母、数字、点和短横线，例如 skin.nord）");
  if (!PLUGIN_TYPES.includes(m.type)) problems.push("插件种类不认识");
  if (typeof m.version !== "string" || !VERSION_RE.test(m.version)) problems.push("版本号不对（例如 1.0.2）");
  text(problems, "名字", m.name, 40);
  text(problems, "作者", m.author, 60);
  text(problems, "简介", m.description, 300);
  text(problems, "许可证", m.license, 40);
  if (typeof m.license === "string" && !licensesFor(m.type).includes(m.license)) problems.push(`许可证“${m.license}”不在允许转发的名单里`);
  if (m.homepage !== undefined) {
    text(problems, "主页", m.homepage, 300);
    if (typeof m.homepage === "string" && !/^https:\/\/[^\s]+$/.test(m.homepage)) problems.push("主页必须是 https 网址");
  }
  // 每种插件只能带自己那一块，不能夹带别的种类
  for (const t of PLUGIN_TYPES) {
    if (t !== m.type && m[t] !== undefined) problems.push(`${m.type || "这种"}插件不能带“${t}”这一块`);
  }

  if (m.type === "skin") {
    const s = m.skin;
    if (!isObj(s)) problems.push("皮肤缺少颜色设置");
    else {
      onlyKeys(problems, "皮肤", s, ["base", "colors", "typography"]);
      if (s.typography !== undefined) problems.push(...typographyProblems(s.typography));
      if (s.base !== "light" && s.base !== "dark") problems.push("皮肤要说明是浅色（light）还是深色（dark）");
      problems.push(...skinProblems(s.colors));
      // 浅色皮肤的纸要比字亮、深色皮肤反过来：说反了，读伴里跟着浅色 / 深色走的细节（阴影、图）会错
      if (!problems.length) {
        const darkPaper = luminance(s.colors.paper) < luminance(s.colors.ink);
        if (darkPaper !== (s.base === "dark")) problems.push("皮肤说的浅色 / 深色和实际颜色对不上");
      }
    }
  }

  if (m.type === "font") {
    const f = m.font;
    if (!isObj(f)) problems.push("字体缺少内容");
    else {
      onlyKeys(problems, "字体", f, ["family", "copyright", "licenseUrl", "file", "sample"]);
      text(problems, "字体的名字", f.family, 30);
      // OFL 要求保留版权声明：装的时候、已装的列表里都写出来
      text(problems, "字体的版权声明", f.copyright, 300);
      if (typeof f.licenseUrl !== "string" || f.licenseUrl.length > 300 || !/^https:\/\/[^\s]+$/.test(f.licenseUrl)) problems.push("字体要写明许可证全文的网址");
      const file = f.file;
      if (!isObj(file)) problems.push("字体缺少文件");
      else {
        onlyKeys(problems, "字体文件", file, ["urls", "sha256", "size", "format"]);
        problems.push(...fileUrlProblems("字体文件", file.urls));
        if (typeof file.sha256 !== "string" || !HEX64_RE.test(file.sha256)) problems.push("字体文件的指纹不对");
        if (!Number.isInteger(file.size) || file.size < 1024 || file.size > MAX_FONT_BYTES) problems.push(`字体文件太大（最多 ${MAX_FONT_BYTES / 1024 / 1024} MB）或者大小没写对`);
        if (!FONT_FORMATS.includes(file.format)) problems.push("字体文件的格式不认识");
      }
      problems.push(...sampleProblems(f.sample));
    }
  }

  if (m.type === "dict") problems.push(...dictProblems(m.dict));

  if (m.type === "library") {
    const l = m.library;
    if (!isObj(l)) problems.push("书库缺少地址");
    else {
      onlyKeys(problems, "书库", l, ["kind", "url", "domains", "lang", "shelves"]);
      if (l.kind !== undefined && l.kind !== "opds" && l.kind !== "wikisource") problems.push("书库的接法不认识");
      problems.push(...(l.kind === "wikisource" ? wikisourceProblems(l) : l.shelves !== undefined ? ["只有维基文库能带书单"] : []));
      if (!Array.isArray(l.domains) || !l.domains.length) problems.push("书库要申报会连哪些网站");
      else {
        if (l.domains.length > MAX_DOMAINS) problems.push(`书库申报的网站太多（最多 ${MAX_DOMAINS} 个）`);
        for (const d of l.domains) {
          if (domainPatternOk(d)) continue;
          const bare = typeof d === "string" && d.startsWith("*.") ? d.slice(2) : String(d);
          problems.push(
            isPublicSuffix(bare)
              ? `申报的网站“${String(d).slice(0, 80)}”太宽（是一整片公共后缀，等于放行成千上万个不相干的网站），要写到具体的网站`
              : `申报的网站“${String(d).slice(0, 80)}”不能用`,
          );
        }
        if (new Set(l.domains).size !== l.domains.length) problems.push("申报的网站有重复");
      }
      if (typeof l.url !== "string" || l.url.length > 500) problems.push("书库地址不对");
      else if (!urlAllowed(l.url, Array.isArray(l.domains) ? l.domains : [])) problems.push("书库地址必须是 https，而且在申报的网站里");
      if (l.lang !== undefined) {
        if (!Array.isArray(l.lang) || l.lang.length > 10 || !l.lang.every((x) => typeof x === "string" && LANG_RE.test(x))) problems.push("书库的语言写得不对");
      }
    }
  }

  if (m.type === "readingStyle") {
    const r = m.readingStyle;
    if (!isObj(r)) problems.push("读法包缺少内容");
    else {
      onlyKeys(problems, "读法包", r, ["label", "prompt", "hint", "asks"]);
      text(problems, "读法的名字", r.label, 12);
      text(problems, "读法的说明", r.prompt, 1200);
      text(problems, "读法的一句话介绍", r.hint, 80, { optional: true });
      const asks = Array.isArray(r.asks) ? r.asks.filter(isObj) : [];
      if (r.asks !== undefined) {
        if (!Array.isArray(r.asks) || !r.asks.length || r.asks.length > MAX_ASKS || asks.length !== r.asks.length) problems.push(`快问按钮要 1～${MAX_ASKS} 个`);
        for (const a of asks) {
          onlyKeys(problems, "快问按钮", a, ["label", "ask"]);
          text(problems, "快问按钮上的字", a.label, 8);
          text(problems, "快问按钮问的话", a.ask, 120);
        }
        if (new Set(asks.map((a) => a.label)).size !== asks.length) problems.push("快问按钮有重复");
      }
      // 读法包只是告诉伙伴怎么讨论：不许带网址、邮箱，免得把读者引到别处
      const all = [r.label, r.prompt, r.hint, ...asks.flatMap((a) => [a.label, a.ask])].filter((x) => typeof x === "string").join("\n");
      if (/(?:https?:\/\/|www\.|[\w.+-]+@[\w-]+\.[\w.]+)/i.test(all)) problems.push("读法包里不能有网址或邮箱");
    }
  }

  return problems.length ? { ok: false, problems } : { ok: true, manifest: m };
}

/** 词典：出处、版本、授权写清楚；文件分几段下，每段和拼好的整个文件都有大小和指纹 */
function dictProblems(d) {
  if (!isObj(d)) return ["词典缺少内容"];
  const problems = [];
  onlyKeys(problems, "词典", d, ["from", "to", "title", "edition", "copyright", "licenseUrl", "notice", "entries", "samples", "file"]);
  if (d.from !== "en" && d.from !== "zh") problems.push("词典要写明查的是英文（en）还是中文（zh）");
  if (d.to !== "zh") problems.push("词典的释义只收中文的（zh）");
  text(problems, "词典的名字", d.title, 40);
  text(problems, "词典的版本", d.edition, 60);
  // 署名那一行要原样保留（授权要求）：小卡下面、已装的列表、详情里都用它
  text(problems, "词典的版权声明", d.copyright, 300);
  if (typeof d.licenseUrl !== "string" || d.licenseUrl.length > 300 || !/^https:\/\/[^\s]+$/.test(d.licenseUrl)) problems.push("词典要写明许可证全文的网址");
  text(problems, "词典的使用说明", d.notice, MAX_DICT_NOTICE, { optional: true });
  if (!Number.isInteger(d.entries) || d.entries < 1 || d.entries > 2_000_000) problems.push("词典的词条数不对");
  if (d.samples !== undefined) {
    if (!Array.isArray(d.samples) || !d.samples.length || d.samples.length > 3) problems.push("词典的样例要 1～3 条");
    else
      for (const s of d.samples) {
        if (!isObj(s)) {
          problems.push("词典的样例写得不对");
          continue;
        }
        onlyKeys(problems, "词典的样例", s, ["word", "text"]);
        text(problems, "样例的词", s.word, 24);
        text(problems, "样例的释义", s.text, 120);
      }
  }
  const f = d.file;
  if (!isObj(f)) return [...problems, "词典缺少文件"];
  onlyKeys(problems, "词典文件", f, ["format", "size", "sha256", "parts"]);
  if (f.format !== DICT_FORMAT) problems.push("词典文件的格式不认识");
  if (typeof f.sha256 !== "string" || !HEX64_RE.test(f.sha256)) problems.push("词典文件的指纹不对");
  if (!Number.isInteger(f.size) || f.size < 64 || f.size > MAX_DICT_BYTES) problems.push(`词典文件太大（最多 ${MAX_DICT_BYTES / 1024 / 1024} MB）或者大小没写对`);
  if (!Array.isArray(f.parts) || !f.parts.length || f.parts.length > MAX_DICT_PARTS) problems.push(`词典文件要分成 1～${MAX_DICT_PARTS} 段`);
  else {
    let total = 0;
    for (const p of f.parts) {
      if (!isObj(p)) {
        problems.push("词典文件的分段写得不对");
        continue;
      }
      onlyKeys(problems, "词典文件的分段", p, ["urls", "size", "sha256"]);
      problems.push(...fileUrlProblems("词典文件的每一段", p.urls));
      if (typeof p.sha256 !== "string" || !HEX64_RE.test(p.sha256)) problems.push("词典文件分段的指纹不对");
      if (!Number.isInteger(p.size) || p.size < 1 || p.size > MAX_DICT_PART) problems.push("词典文件的一段太大（最多 19 MB）或者大小没写对");
      else total += p.size;
    }
    if (!problems.length && total !== f.size) problems.push("词典文件各段加起来和总大小对不上");
  }
  return problems;
}

/**
 * 维基文库这种书库（library.kind = "wikisource"）：它不是 OPDS 书目，读伴用它自己的搜索接口找书、
 * 用它的正式接口逐章取正文，在本机拼成一本书（导出 EPUB 的那个网站 2026-12 起有机器人验证，不用）。shelves 是我们挑的书单（分类 → 页面名），打开书库先看到它
 */
function wikisourceProblems(l) {
  const problems = [];
  let host = "";
  try {
    const u = new URL(l.url);
    host = u.hostname;
    if (u.pathname !== "/" || u.search || u.hash) problems.push("维基文库的地址只写到网站为止（例如 https://zh.wikisource.org/）");
  } catch {
    /* 地址不对，下面按普通书库的规矩会报 */
  }
  if (!WIKISOURCE_HOST_RE.test(host)) problems.push("维基文库的地址必须是 xx.wikisource.org");
  if (!Array.isArray(l.domains) || l.domains.length !== 1 || l.domains[0] !== host) problems.push("维基文库只能申报它自己这一个网站");
  if (l.shelves !== undefined) {
    if (!Array.isArray(l.shelves) || !l.shelves.length || l.shelves.length > 16) problems.push("书单要 1～16 组");
    else
      for (const g of l.shelves) {
        if (!isObj(g)) {
          problems.push("书单写得不对");
          continue;
        }
        onlyKeys(problems, "书单", g, ["title", "pages"]);
        text(problems, "书单的名字", g.title, 12);
        if (!Array.isArray(g.pages) || !g.pages.length || g.pages.length > 60) problems.push("一组书单要 1～60 本");
        else for (const p of g.pages) if (typeof p !== "string" || !p.trim() || p.length > 80 || BAD_CHARS.test(p) || /[#<>[\]{}|\n]/.test(p)) problems.push(`书单里的页面名“${String(p).slice(0, 40)}”不对`);
      }
  }
  return problems;
}

/** 插件申报会连的网站：书库写在 domains 里；字体、词典是下载地址的那几个网站（只在安装时下一次）；皮肤、读法包不联网 */
export function manifestDomains(m) {
  if (!isObj(m)) return [];
  if (m.type === "library" && isObj(m.library) && Array.isArray(m.library.domains)) return [...m.library.domains];
  if (m.type === "font" && isObj(m.font) && isObj(m.font.file) && Array.isArray(m.font.file.urls)) return [...new Set(m.font.file.urls.map(hostOf).filter(Boolean))];
  if (m.type === "dict" && isObj(m.dict) && isObj(m.dict.file) && Array.isArray(m.dict.file.parts))
    return [...new Set(m.dict.file.parts.flatMap((p) => (isObj(p) && Array.isArray(p.urls) ? p.urls : [])).map(hostOf).filter(Boolean))];
  return [];
}

/** 市场卡片上的预览（机器人写进清单的 preview）：不用先下载插件就能看到颜色、样字、快问按钮、词典的出处和样例 */
export function manifestPreview(m) {
  if (m.type === "skin") return m.skin;
  if (m.type === "font") return { sample: m.font.sample, size: m.font.file.size };
  if (m.type === "dict") {
    // 出处、版本、使用说明全文也放进来：有的授权要求不管在哪里转发都完整保留它，没装之前在“详情”里就要看得到
    const { from, to, title, edition, copyright, licenseUrl, notice, entries, samples } = m.dict;
    return { dict: { from, to, title, edition, copyright, licenseUrl, ...(notice ? { notice } : {}), entries, ...(samples ? { samples } : {}) }, size: m.dict.file.size };
  }
  if (m.type === "readingStyle" && m.readingStyle.asks) return { asks: m.readingStyle.asks.map((a) => a.label) };
  return undefined;
}

/** 这个插件要读伴的规矩到第几级才能用（写进清单的 needs） */
export function manifestNeeds(m) {
  if (m.type === "dict") return 3;
  if (m.type === "font") return 2;
  if (m.type === "skin" && m.skin && m.skin.typography) return 2;
  if (m.type === "library" && m.library && (m.library.kind === "wikisource" || m.library.shelves)) return 2;
  if (m.type === "readingStyle" && m.readingStyle && m.readingStyle.asks) return 2;
  return 1;
}

/** 清单里的这一项，这个版本的读伴用得了吗（种类认识、要求的级别不比自己高） */
export function entrySupported(e) {
  return isObj(e) && PLUGIN_TYPES.includes(e.type) && (e.needs === undefined || (Number.isInteger(e.needs) && e.needs <= RULES_LEVEL));
}

// —— 插件清单（index.json） ——

/**
 * 人工钥匙签的是这一段文字：插件是谁、哪个版本、文件的指纹、会连哪些网站。
 * 换了文件、多要了网站，签名就对不上——机器人那边的钥匙丢了，也伪造不出人工审过的插件
 */
export function approvalMessage(e) {
  const domains = [...((e.permissions && e.permissions.domains) || [])].sort().join(",");
  return `duban-plugin-approval/1\n${e.id}\n${e.type}\n${e.version}\n${e.sha256}\n${domains}`;
}

/** 清单里一项的插件文件放在哪（相对市场的根地址） */
export function entryFile(id, version) {
  return `plugins/${id}/${version}/plugin.json`;
}

/** 检查插件清单的结构。只看形状和自洽，签名另外验 */
export function indexProblems(ix) {
  const problems = [];
  if (!isObj(ix)) return ["插件清单不是一个设置表"];
  if (ix.format !== FORMAT) problems.push("插件清单的格式版本不对");
  if (!Number.isInteger(ix.seq) || ix.seq < 1) problems.push("插件清单的编号不对");
  if (typeof ix.generatedAt !== "string" || Number.isNaN(Date.parse(ix.generatedAt))) problems.push("插件清单的日期不对");
  if (!Array.isArray(ix.plugins) || ix.plugins.length > 5000) problems.push("插件清单里的插件列表不对");
  if (!Array.isArray(ix.revoked) || ix.revoked.length > 5000) problems.push("插件清单里的下架列表不对");
  if (problems.length) return problems;
  const seen = new Set();
  ix.plugins.forEach((e, i) => {
    const where = `第 ${i + 1} 个插件`;
    if (!isObj(e)) return problems.push(`${where}不对`);
    if (typeof e.id !== "string" || !ID_RE.test(e.id)) problems.push(`${where}的编号不对`);
    if (seen.has(e.id)) problems.push(`${where}重复了`);
    seen.add(e.id);
    // 给更新的读伴准备的插件：这一版看不懂它，也装不了它，跳过就好，不连累整份清单
    if (!entrySupported(e)) {
      if (typeof e.type !== "string" || (e.needs !== undefined && !Number.isInteger(e.needs))) problems.push(`${where}的种类不对`);
      return;
    }
    if (typeof e.version !== "string" || !VERSION_RE.test(e.version)) problems.push(`${where}的版本号不对`);
    if (e.file !== entryFile(e.id, e.version)) problems.push(`${where}的文件位置不对`);
    if (typeof e.sha256 !== "string" || !HEX64_RE.test(e.sha256)) problems.push(`${where}的指纹不对`);
    if (!Number.isInteger(e.size) || e.size < 1 || e.size > MAX_PLUGIN_BYTES) problems.push(`${where}的大小不对`);
    if (e.trust !== TRUST_BY_TYPE[e.type]) problems.push(`${where}的审核方式和种类对不上`);
    if (e.trust === "human" && !(isObj(e.approval) && typeof e.approval.sig === "string" && B64_RE.test(e.approval.sig))) problems.push(`${where}缺少人工审核的签名`);
    if (!isObj(e.permissions) || !Array.isArray(e.permissions.domains) || !e.permissions.domains.every(domainPatternOk)) problems.push(`${where}的权限写得不对`);
    for (const k of ["name", "author", "description"]) {
      if (typeof e[k] !== "string" || BAD_CHARS.test(e[k]) || e[k].length > 300) problems.push(`${where}的文字不对`);
    }
    if (!Array.isArray(e.checks)) problems.push(`${where}缺少检查记录`);
  });
  ix.revoked.forEach((r, i) => {
    if (!isObj(r) || typeof r.id !== "string" || typeof r.reason !== "string" || (r.level !== "hide" && r.level !== "disable")) problems.push(`下架列表第 ${i + 1} 项不对`);
  });
  return problems;
}

/**
 * 下载下来的插件文件和清单里说的是不是同一个东西：编号、种类、版本、名字简介这些文字、会连的网站都要一样。
 * 清单是签过名的，文件的指纹另外核；这里防的是“清单说是皮肤、文件里其实是书库”这种调包
 */
export function entryMatchesManifest(e, m) {
  if (!isObj(e) || !isObj(m)) return false;
  if (e.id !== m.id || e.type !== m.type || e.version !== m.version) return false;
  if ((e.needs ?? 1) !== manifestNeeds(m)) return false;
  // 清单上显示给读者的文字也要和文件里的一样：人工签名只管文件（指纹），
  // 不这样核对的话，拿到自动钥匙的人能改掉人工审过的读法包在市场里显示的名字和简介
  for (const k of ["name", "author", "description", "license", "homepage"]) if (e[k] !== m[k]) return false;
  const a = [...manifestDomains(m)].sort().join(",");
  const b = [...((e.permissions && e.permissions.domains) || [])].sort().join(",");
  return a === b;
}
