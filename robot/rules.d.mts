// rules.mjs 的类型（读伴用 TypeScript 引它）。改 rules.mjs 的导出时同步改这里。

export type PluginType = "skin" | "font" | "library" | "readingStyle" | "dict";
export type Trust = "auto" | "human";

export type SkinVar =
  | "paper"
  | "ink"
  | "ink-soft"
  | "ink-faint"
  | "line"
  | "surface"
  | "surface-2"
  | "accent"
  | "accent-soft"
  | "sel"
  | "hl"
  | "ok"
  | "bad"
  | "on-accent";

/** 主题能配的正文字体（Mac 自带的几种） */
export type ThemeFont = "songti" | "kaiti" | "fangsong" | "heiti" | "yuanti";

export interface Typography {
  font?: ThemeFont;
  /** 行距，1.4～2.4，最多一位小数 */
  lineHeight?: number;
}

export interface SkinBody {
  base: "light" | "dark";
  colors: Record<SkinVar, string>;
  /** 配好的字体和行距（阅读主题才有；只有颜色的旧皮肤没有） */
  typography?: Typography;
}

/** 字体的样字：描好的字形轮廓，用 <svg viewBox="0 0 width height"><path d={path}> 画 */
export interface FontSample {
  text: string;
  width: number;
  height: number;
  path: string;
}

export interface FontBody {
  /** 显示的名字，例如“霞鹜文楷” */
  family: string;
  copyright: string;
  licenseUrl: string;
  /** 字体文件：几个下载地址挨个试，下来以后核对大小和指纹 */
  file: { urls: string[]; sha256: string; size: number; format: "truetype" | "opentype" | "woff2" };
  sample: FontSample;
}

/** 词典的一条样例：放在卡片上，词条文字和词典里的一字不差 */
export interface DictSample {
  word: string;
  text: string;
}

/** 词典是什么、从哪来（不含文件）：清单的预览里带的就是这些 */
export interface DictInfo {
  /** 查的是哪种文字的词 */
  from: "en" | "zh";
  to: "zh";
  title: string;
  /** 词典的版本编号（授权要求写明） */
  edition: string;
  /** 署名，原样显示 */
  copyright: string;
  licenseUrl: string;
  /** 使用说明全文（授权要求完整保留的才有） */
  notice?: string;
  entries: number;
  samples?: DictSample[];
}

export interface DictPart {
  urls: string[];
  size: number;
  sha256: string;
}

export interface DictBody extends DictInfo {
  /** 整个文件的大小和指纹；分几段下，拼起来就是它 */
  file: { format: "duban-dict-1"; size: number; sha256: string; parts: DictPart[] };
}

export interface LibraryShelf {
  title: string;
  /** 维基文库里的页面名 */
  pages: string[];
}

export interface LibraryBody {
  /** 怎么接：不写 = opds */
  kind?: "opds" | "wikisource";
  /** OPDS 书库的入口地址（https）；维基文库就是网站首页 */
  url: string;
  /** 会连的网站，例如 ["*.gutenberg.org"] */
  domains: string[];
  lang?: string[];
  /** 我们挑的书单（只有维基文库有） */
  shelves?: LibraryShelf[];
}

/** 快问按钮：按钮上的字，和点了以后替读者问的话 */
export interface QuickAsk {
  label: string;
  ask: string;
}

export interface ReadingStyleBody {
  label: string;
  prompt: string;
  hint?: string;
  asks?: QuickAsk[];
}

export interface Manifest {
  format: 1;
  id: string;
  type: PluginType;
  version: string;
  name: string;
  author: string;
  description: string;
  homepage?: string;
  license: string;
  skin?: SkinBody;
  font?: FontBody;
  library?: LibraryBody;
  readingStyle?: ReadingStyleBody;
  dict?: DictBody;
}

export interface CheckRecord {
  name: string;
  ok: boolean;
  detail?: string;
}

/** 卡片上的预览（manifestPreview 造的）：皮肤有颜色和字体行距，字体有样字和文件大小，词典有出处、样例和文件大小，带快问按钮的读法包有按钮上的字 */
export interface EntryPreview extends Partial<SkinBody> {
  sample?: FontSample;
  size?: number;
  asks?: string[];
  dict?: DictInfo;
}

export interface IndexEntry {
  id: string;
  type: PluginType;
  version: string;
  name: string;
  author: string;
  description: string;
  homepage?: string;
  license: string;
  source: { kind: "base16" | "opds-registry" | "seed" | "github" | "own"; url: string; commit?: string };
  permissions: { domains: string[] };
  file: string;
  sha256: string;
  size: number;
  trust: Trust;
  /** 要规矩到第几级的读伴才能用；不写 = 1 */
  needs?: number;
  approval?: { sig: string };
  checks: CheckRecord[];
  checkedAt: string;
  /** 卡片上的预览，和插件文件里的一样：皮肤是颜色和字体行距，字体是样字，读法包是快问按钮上的字 */
  preview?: EntryPreview;
}

export interface Revocation {
  id: string;
  /** 不写 = 这个插件的所有版本 */
  version?: string;
  reason: string;
  /** hide：市场里不再显示；disable：已经装了的也停用 */
  level: "hide" | "disable";
}

export interface PluginIndex {
  format: 1;
  seq: number;
  generatedAt: string;
  plugins: IndexEntry[];
  revoked: Revocation[];
}

export const FORMAT: 1;
export const RULES_LEVEL: number;
export const PLUGIN_TYPES: PluginType[];
export const TRUST_BY_TYPE: Record<PluginType, Trust>;
export const SKIN_VARS: SkinVar[];
export const LICENSES_OK: string[];
export const FONT_LICENSES_OK: string[];
export const THEME_FONTS: ThemeFont[];
export const LINE_HEIGHT_MIN: number;
export const LINE_HEIGHT_MAX: number;
export const FONT_HOSTS: string[];
export const MAX_FONT_BYTES: number;
export const FONT_FORMATS: string[];
export const DICT_LICENSES_OK: string[];
export const DICT_FORMAT: "duban-dict-1";
export const MAX_DICT_PART: number;
export const MAX_DICT_PARTS: number;
export const MAX_DICT_BYTES: number;
export const MAX_DICT_NOTICE: number;
export const MAX_ASKS: number;
export const MAX_PLUGIN_BYTES: number;
export const MAX_DOMAINS: number;
export const BLOCKED_HOST_WORDS: string[];
export const MULTI_SUFFIXES: string[];
export const SHARED_SUFFIXES: string[];
export function isPublicSuffix(name: string): boolean;
export const SKIN_CONTRAST: [SkinVar, SkinVar, number, string][];

export function hostUsable(host: string): boolean;
export function isBlockedHost(host: string): boolean;
export function domainPatternOk(d: unknown): boolean;
export function hostAllowed(host: string, domains: string[]): boolean;
export function urlAllowed(url: string, domains: string[]): boolean;
export function contrast(a: string, b: string): number;
export function skinProblems(colors: unknown): string[];
export function typographyProblems(t: unknown): string[];
export function sampleProblems(s: unknown): string[];
export function compareVersions(a: string, b: string): number;
export function licensesFor(type: string): string[];
export function validateManifest(m: unknown): { ok: true; manifest: Manifest } | { ok: false; problems: string[] };
export function manifestDomains(m: Manifest): string[];
export function manifestPreview(m: Manifest): IndexEntry["preview"];
export function manifestNeeds(m: Manifest): number;
export function entrySupported(e: unknown): boolean;
export function approvalMessage(e: Pick<IndexEntry, "id" | "type" | "version" | "sha256" | "permissions">): string;
export function entryFile(id: string, version: string): string;
export function indexProblems(ix: unknown): string[];
export function entryMatchesManifest(e: IndexEntry, m: Manifest): boolean;
