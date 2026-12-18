// 插件的规矩：读伴（装插件前验一遍）和插件机器人（上架前查一遍）共用这一份，两边按同一套标准判断。
// 这个文件不引用任何别的文件：读伴由 Vite 打包进去，机器人在 Node 里直接跑（Node 20 就能跑，所以写成 .mjs，
// 类型写在旁边的 rules.d.mts）。改了规矩两边一起生效，不会出现“机器人放行、读伴拒装”的不一致。
//
// 为什么这么严：插件是从网上下载的东西，读伴里存着读者的书、笔记和模型密钥。
// 第一期只收“只有设置、没有程序”的插件，每一项都能由程序逐条核对，核对不了的一律不收。

export const FORMAT = 1;

/** 第一期的三种插件 */
export const PLUGIN_TYPES = ["skin", "library", "readingStyle"];

/**
 * 每种插件要哪把钥匙签：
 * - auto：机器人检查全部通过就能自动上架（皮肤是一组颜色，书库是一个地址，都能由程序逐条核对）
 * - human：必须有人工钥匙签名。读法包虽然只是文字，但它改的是 AI 怎么和读者说话，
 *   有没有夹带“引导读者去某个网站”“套读者的话”这类坏心思，程序判断不了
 */
export const TRUST_BY_TYPE = { skin: "auto", library: "auto", readingStyle: "human" };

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

/** 一个插件文件最大多少字节（第一期都是一个小小的 plugin.json） */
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
    "skin",
    "library",
    "readingStyle",
  ]);
  if (m.format !== FORMAT) problems.push("插件格式的版本不对");
  if (typeof m.id !== "string" || m.id.length > 64 || !ID_RE.test(m.id)) problems.push("插件编号不对（只能是小写字母、数字、点和短横线，例如 skin.nord）");
  if (!PLUGIN_TYPES.includes(m.type)) problems.push("插件种类不认识");
  if (typeof m.version !== "string" || !VERSION_RE.test(m.version)) problems.push("版本号不对（例如 1.0.2）");
  text(problems, "名字", m.name, 40);
  text(problems, "作者", m.author, 60);
  text(problems, "简介", m.description, 300);
  text(problems, "许可证", m.license, 40);
  if (typeof m.license === "string" && !LICENSES_OK.includes(m.license)) problems.push(`许可证“${m.license}”不在允许转发的名单里`);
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
      onlyKeys(problems, "皮肤", s, ["base", "colors"]);
      if (s.base !== "light" && s.base !== "dark") problems.push("皮肤要说明是浅色（light）还是深色（dark）");
      problems.push(...skinProblems(s.colors));
      // 浅色皮肤的纸要比字亮、深色皮肤反过来：说反了，读伴里跟着浅色 / 深色走的细节（阴影、图）会错
      if (!problems.length) {
        const darkPaper = luminance(s.colors.paper) < luminance(s.colors.ink);
        if (darkPaper !== (s.base === "dark")) problems.push("皮肤说的浅色 / 深色和实际颜色对不上");
      }
    }
  }

  if (m.type === "library") {
    const l = m.library;
    if (!isObj(l)) problems.push("书库缺少地址");
    else {
      onlyKeys(problems, "书库", l, ["url", "domains", "lang"]);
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
      onlyKeys(problems, "读法包", r, ["label", "prompt", "hint"]);
      text(problems, "读法的名字", r.label, 12);
      text(problems, "读法的说明", r.prompt, 1200);
      text(problems, "读法的一句话介绍", r.hint, 80, { optional: true });
      // 读法包只是告诉伙伴怎么讨论：不许带网址、邮箱，免得把读者引到别处
      const all = [r.label, r.prompt, r.hint].filter((x) => typeof x === "string").join("\n");
      if (/(?:https?:\/\/|www\.|[\w.+-]+@[\w-]+\.[\w.]+)/i.test(all)) problems.push("读法包里不能有网址或邮箱");
    }
  }

  return problems.length ? { ok: false, problems } : { ok: true, manifest: m };
}

/** 插件申报会连的网站（只有书库有；皮肤、读法包不联网） */
export function manifestDomains(m) {
  return m && m.type === "library" && isObj(m.library) && Array.isArray(m.library.domains) ? [...m.library.domains] : [];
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
    if (!PLUGIN_TYPES.includes(e.type)) problems.push(`${where}的种类不认识`);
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
  // 清单上显示给读者的文字也要和文件里的一样：人工签名只管文件（指纹），
  // 不这样核对的话，拿到自动钥匙的人能改掉人工审过的读法包在市场里显示的名字和简介
  for (const k of ["name", "author", "description", "license", "homepage"]) if (e[k] !== m[k]) return false;
  const a = [...manifestDomains(m)].sort().join(",");
  const b = [...((e.permissions && e.permissions.domains) || [])].sort().join(",");
  return a === b;
}
