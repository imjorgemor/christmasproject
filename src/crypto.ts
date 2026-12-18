// Govee "v1" Bluetooth encryption: AES-128-ECB on each full 16-byte block, RC4 on the rest.
// The H6870 silently ignores anything that isn't encrypted this way.
import type { Bytes } from "./protocol";

/** Fixed key from the Govee app. It only protects the handshake that hands out the session key. */
export const HANDSHAKE_KEY = new TextEncoder().encode("MakingLifeSmarte");

export type Cipher = { encrypt(data: Bytes): Promise<Bytes>; decrypt(data: Bytes): Promise<Bytes> };

export const plaintext: Cipher = { encrypt: async (data) => data, decrypt: async (data) => data };

export async function v1Cipher(rawKey: Bytes): Promise<Cipher> {
  const key = await crypto.subtle.importKey("raw", rawKey, "AES-CBC", false, ["encrypt", "decrypt"]);
  // Web Crypto has no ECB, but CBC with a zero IV gives the same result for a single block.
  const cbc = { name: "AES-CBC", iv: new Uint8Array(16) };
  const encryptBlock = async (block: Bytes) => new Uint8Array(await crypto.subtle.encrypt(cbc, key, block), 0, 16);
  const decryptBlock = async (block: Bytes) => {
    // CBC decryption insists on valid padding, so append a block that decrypts to 16 x 0x10.
    const padded = new Uint8Array(32);
    padded.set(block);
    padded.set(await encryptBlock(block.map((b) => b ^ 0x10)), 16);
    return new Uint8Array(await crypto.subtle.decrypt(cbc, key, padded));
  };

  const run = async (data: Bytes, block: (b: Bytes) => Promise<Bytes>) => {
    const out = new Uint8Array(data.length);
    const tail = data.length - (data.length % 16);
    const starts = Array.from({ length: tail / 16 }, (_, i) => i * 16);
    await Promise.all(starts.map(async (at) => out.set(await block(data.slice(at, at + 16)), at)));
    out.set(rc4(rawKey, data.slice(tail)), tail);
    return out;
  };
  return { encrypt: (data) => run(data, encryptBlock), decrypt: (data) => run(data, decryptBlock) };
}

function rc4(key: Uint8Array, data: Bytes): Bytes {
  const s = Uint8Array.from({ length: 256 }, (_, i) => i);
  const swap = (a: number, b: number) => {
    const t = s[a]!;
    s[a] = s[b]!;
    s[b] = t;
  };
  for (let i = 0, j = 0; i < 256; i++) {
    j = (j + s[i]! + key[i % key.length]!) & 255;
    swap(i, j);
  }
  let i = 0;
  let j = 0;
  return data.map((byte) => {
    i = (i + 1) & 255;
    j = (j + s[i]!) & 255;
    swap(i, j);
    return byte ^ s[(s[i]! + s[j]!) & 255]!;
  });
}
