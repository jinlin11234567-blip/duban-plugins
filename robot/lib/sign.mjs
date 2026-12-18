// Ed25519 签名。钥匙的写法和读伴那边一致：私钥是 base64 的 32 字节种子，公钥是 base64 的 32 字节原始公钥。
// node:crypto 只认 DER 包装好的钥匙，这里把 32 字节拼上固定的前缀导入（RFC 8410 的 PKCS8 / SPKI 写法）。
// 读伴用 @noble/ed25519 验，两边都是标准 Ed25519，测试里有标准测试向量为证。

import { createPrivateKey, createPublicKey, generateKeyPairSync, sign as cryptoSign, verify as cryptoVerify } from "node:crypto";

const PKCS8_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");
const SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

function rawFromB64(b64, what) {
  const s = String(b64 || "").trim();
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(s)) throw new Error(`${what}不是 base64`);
  const raw = Buffer.from(s, "base64");
  if (raw.length !== 32) throw new Error(`${what}应该是 32 字节，现在是 ${raw.length} 字节`);
  return raw;
}

export function privateKeyFromSeed(seedB64) {
  const seed = rawFromB64(seedB64, "私钥");
  return createPrivateKey({ key: Buffer.concat([PKCS8_PREFIX, seed]), format: "der", type: "pkcs8" });
}

export function publicKeyObject(pubB64) {
  const pub = rawFromB64(pubB64, "公钥");
  return createPublicKey({ key: Buffer.concat([SPKI_PREFIX, pub]), format: "der", type: "spki" });
}

/** 由私钥种子算出公钥（base64 的 32 字节） */
export function publicKeyFromSeed(seedB64) {
  const der = createPublicKey(privateKeyFromSeed(seedB64)).export({ format: "der", type: "spki" });
  return Buffer.from(der.subarray(der.length - 32)).toString("base64");
}

/** 签一段字节，返回 base64 的 64 字节签名 */
export function signBytes(bytes, seedB64) {
  return cryptoSign(null, Buffer.from(bytes), privateKeyFromSeed(seedB64)).toString("base64");
}

export function verifyBytes(bytes, sigB64, pubB64) {
  try {
    const sig = Buffer.from(String(sigB64 || "").trim(), "base64");
    if (sig.length !== 64) return false;
    return cryptoVerify(null, Buffer.from(bytes), publicKeyObject(pubB64), sig);
  } catch {
    return false;
  }
}

/** 新生成一对钥匙 */
export function generateKeys() {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const priv = privateKey.export({ format: "der", type: "pkcs8" });
  const pub = publicKey.export({ format: "der", type: "spki" });
  return {
    seed: Buffer.from(priv.subarray(priv.length - 32)).toString("base64"),
    publicKey: Buffer.from(pub.subarray(pub.length - 32)).toString("base64"),
  };
}
