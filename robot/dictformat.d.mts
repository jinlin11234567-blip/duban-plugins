// dictformat.mjs 的类型。改导出时同步改这里。

/** 一条词条。文字都是词典里的原文，只能当纯文字原样显示 */
export interface DictEntry {
  /** 词头 */
  w: string;
  /** 读音：音标，或者注音、拼音 */
  r?: string[];
  /** 多音字的第几个音 */
  n?: string;
  /** 释义 */
  t: string;
  /** 别的栏目：[栏目名, 内容] */
  x?: [string, string][];
}

export interface DictHeader {
  format: "duban-dict-1";
  from: "en" | "zh";
  to: "zh";
  title: string;
  edition: string;
  copyright: string;
  licenseUrl: string;
  notice?: string;
  entries: number;
  keys: number;
}

export interface DictHit {
  entry: DictEntry;
  /** 选中的是它的变形（ran → run） */
  form: boolean;
}

export interface OpenDict {
  info: DictHeader;
  keyOf(word: string): string;
  lookup(word: string): Promise<DictHit[]>;
  has(word: string): Promise<boolean>;
  entry(n: number): Promise<DictEntry>;
  blockCount: number;
}

export const DICT_MAGIC: string;
export const DICT_FILE_FORMAT: "duban-dict-1";
export const HAN_RE: RegExp;
export class DictError extends Error {}
export function crc32(bytes: Uint8Array): number;
export function foldMap(pairs: string): Map<string, string>;
export function dictKey(word: string, from: "en" | "zh", fold?: Map<string, string>): string;
export function openDictFile(opts: {
  read: (offset: number, length: number) => Promise<Uint8Array | null> | Uint8Array | null;
  inflate: (bytes: Uint8Array, rawSize: number) => Uint8Array;
  size?: number;
}): Promise<OpenDict>;
export function splitWord(dict: OpenDict, word: string, max?: number): Promise<{ parts: string[]; more: boolean }>;
