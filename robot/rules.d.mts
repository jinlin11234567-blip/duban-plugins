// rules.mjs 的类型（读伴用 TypeScript 引它）。改 rules.mjs 的导出时同步改这里。

export type PluginType = "skin" | "library" | "readingStyle";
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

export interface SkinBody {
  base: "light" | "dark";
  colors: Record<SkinVar, string>;
}
export interface LibraryBody {
  /** OPDS 书库的入口地址（https） */
  url: string;
  /** 会连的网站，例如 ["*.gutenberg.org"] */
  domains: string[];
  lang?: string[];
}
export interface ReadingStyleBody {
  label: string;
  prompt: string;
  hint?: string;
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
  library?: LibraryBody;
  readingStyle?: ReadingStyleBody;
}

export interface CheckRecord {
  name: string;
  ok: boolean;
  detail?: string;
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
  approval?: { sig: string };
  checks: CheckRecord[];
  checkedAt: string;
  /** 皮肤的颜色（市场里画小色块用），和插件文件里的一样 */
  preview?: SkinBody;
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
export const PLUGIN_TYPES: PluginType[];
export const TRUST_BY_TYPE: Record<PluginType, Trust>;
export const SKIN_VARS: SkinVar[];
export const LICENSES_OK: string[];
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
export function compareVersions(a: string, b: string): number;
export function validateManifest(m: unknown): { ok: true; manifest: Manifest } | { ok: false; problems: string[] };
export function manifestDomains(m: Manifest): string[];
export function approvalMessage(e: Pick<IndexEntry, "id" | "type" | "version" | "sha256" | "permissions">): string;
export function entryFile(id: string, version: string): string;
export function indexProblems(ix: unknown): string[];
export function entryMatchesManifest(e: IndexEntry, m: Manifest): boolean;
