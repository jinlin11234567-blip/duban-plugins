#!/usr/bin/env node
// 生成一对 Ed25519 钥匙。
//
//   node robot/keygen.mjs                         打印私钥种子和公钥（私钥放进 GitHub 仓库的 Secret：DUBAN_AUTO_KEY）
//   node robot/keygen.mjs --keychain <服务名>      私钥存进这台 Mac 的钥匙串（不打印私钥），只打印公钥
//                                                 人工钥匙用：--keychain duban-plugins-human
//
// 公钥填进 keys.json 和读伴的 src/plugins/keys.ts。
// 存钥匙串时私钥经 `security -i` 的标准输入传进去，不出现在命令行参数里（别的程序用 ps 看不到）。
// 同名的钥匙已经有了就不覆盖（覆盖了旧签名就全对不上了），真要换加 --replace。

import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "./lib/args.mjs";
import { generateKeys } from "./lib/sign.mjs";

export const KEYCHAIN_ACCOUNT = "duban";

function defaultRun(args, input) {
  const r = spawnSync("security", args, { input, encoding: "utf8" });
  return { status: r.status, stdout: r.stdout || "", stderr: r.stderr || "" };
}

/** 把私钥种子存进钥匙串。run 可以换成假的（测试里不碰真的钥匙串） */
export function storeInKeychain(service, seed, { replace = false, run = defaultRun } = {}) {
  if (!/^[\w.-]{1,100}$/.test(service)) throw new Error("钥匙串的服务名只能用字母、数字、点、短横线、下划线");
  const exists = run(["find-generic-password", "-s", service, "-a", KEYCHAIN_ACCOUNT]).status === 0;
  if (exists && !replace) throw new Error(`钥匙串里已经有“${service}”了。换钥匙会让以前的签名全部对不上；真要换，加 --replace`);
  const cmd = `add-generic-password -a ${KEYCHAIN_ACCOUNT} -s ${service} -l ${service}${exists ? " -U" : ""} -w ${seed}\n`;
  const r = run(["-i"], cmd);
  if (r.status !== 0) throw new Error(`存进钥匙串失败：${r.stderr.trim() || r.status}`);
  return true;
}

export function keygen({ keychain = null, replace = false, run, print = console.log } = {}) {
  const k = generateKeys();
  if (keychain) {
    storeInKeychain(keychain, k.seed, { replace, run });
    print(`私钥已存进钥匙串（服务名 ${keychain}），没有打印出来。`);
  } else {
    print("私钥（base64 种子，只给 GitHub Secret 用，别发给任何人、别提交进仓库）：");
    print(k.seed);
  }
  print("公钥（填进 keys.json 和读伴的 src/plugins/keys.ts）：");
  print(k.publicKey);
  return { publicKey: k.publicKey, seed: keychain ? undefined : k.seed };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { opts } = parseArgs(process.argv.slice(2), ["replace"]);
    keygen({ keychain: opts.keychain || null, replace: !!opts.replace });
  } catch (e) {
    console.error(`出错了：${e.message}`);
    process.exit(1);
  }
}
