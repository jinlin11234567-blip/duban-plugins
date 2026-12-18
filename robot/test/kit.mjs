// 测试的小底座：在读伴的仓库里由 vitest 跑（根目录 vitest.config.ts 包含 market/**/*.test.mjs）；
// 市场仓库单独放出去以后没有 vitest，用 Node 自带的 node:test 跑（npm test），一个依赖都不用装。
// 两边写法一样：import { describe, it, expect } from "./test/kit.mjs"。

import assert from "node:assert/strict";

let api;
if (process.env.VITEST) {
  api = await import("vitest");
} else {
  const t = await import("node:test");
  api = { describe: t.describe, it: t.it, afterAll: t.after, expect: makeExpect() };
}

export const describe = api.describe;
export const it = api.it;
export const expect = api.expect;
export const afterAll = api.afterAll;

/** node:test 下用的简化版 expect：只实现这些测试用到的几种 */
function makeExpect() {
  const build = (actual, not) => {
    const check = (ok, msg) => {
      if (not ? ok : !ok) throw new assert.AssertionError({ message: (not ? "不应当：" : "") + msg, actual });
    };
    const m = {
      toBe: (x) => check(Object.is(actual, x), `期望 ${JSON.stringify(x)}，实际 ${JSON.stringify(actual)}`),
      toEqual: (x) => {
        let ok = true;
        try {
          assert.deepStrictEqual(actual, x);
        } catch {
          ok = false;
        }
        check(ok, `期望 ${JSON.stringify(x)}，实际 ${JSON.stringify(actual)}`);
      },
      toContain: (x) => check(actual != null && actual.includes(x), `期望包含 ${JSON.stringify(x)}，实际 ${JSON.stringify(actual)}`),
      toMatch: (re) => check(typeof re === "string" ? String(actual).includes(re) : re.test(String(actual)), `期望匹配 ${re}，实际 ${JSON.stringify(actual)}`),
      toBeTruthy: () => check(!!actual, `期望为真，实际 ${JSON.stringify(actual)}`),
      toBeFalsy: () => check(!actual, `期望为假，实际 ${JSON.stringify(actual)}`),
      toBeUndefined: () => check(actual === undefined, `期望 undefined，实际 ${JSON.stringify(actual)}`),
      toBeDefined: () => check(actual !== undefined, "期望有值"),
      toBeNull: () => check(actual === null, `期望 null，实际 ${JSON.stringify(actual)}`),
      toBeGreaterThan: (x) => check(actual > x, `期望 > ${x}，实际 ${actual}`),
      toBeGreaterThanOrEqual: (x) => check(actual >= x, `期望 ≥ ${x}，实际 ${actual}`),
      toBeLessThan: (x) => check(actual < x, `期望 < ${x}，实际 ${actual}`),
      toBeLessThanOrEqual: (x) => check(actual <= x, `期望 ≤ ${x}，实际 ${actual}`),
      toHaveLength: (n) => check(actual != null && actual.length === n, `期望长度 ${n}，实际 ${actual?.length}`),
      toThrow: (re) => {
        let err = null;
        try {
          actual();
        } catch (e) {
          err = e;
        }
        check(!!err && (!re || (typeof re === "string" ? String(err.message).includes(re) : re.test(String(err.message)))), `期望抛错${re ? ` ${re}` : ""}，实际 ${err ? err.message : "没抛"}`);
      },
    };
    return m;
  };
  const expect = (actual) => {
    const m = build(actual, false);
    m.not = build(actual, true);
    m.rejects = {
      toThrow: async (re) => {
        let err = null;
        try {
          await actual;
        } catch (e) {
          err = e;
        }
        if (!err || (re && !(typeof re === "string" ? String(err.message).includes(re) : re.test(String(err.message))))) throw new assert.AssertionError({ message: `期望出错${re ? ` ${re}` : ""}，实际 ${err ? err.message : "没出错"}` });
      },
    };
    return m;
  };
  return expect;
}
