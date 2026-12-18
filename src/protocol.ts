// Govee's 20-byte command language. Every packet ends with the XOR of the bytes before it.
import type { RGB } from "./color";

export type Bytes = Uint8Array<ArrayBuffer>;

export const xor = (bytes: Uint8Array) => bytes.reduce((a, b) => a ^ b, 0);

export function withChecksum(body: ArrayLike<number>): Bytes {
  const packet = new Uint8Array(body.length + 1);
  packet.set(body);
  packet[body.length] = xor(packet);
  return packet;
}

function frame(...bytes: number[]): Bytes {
  const body = new Uint8Array(19);
  body.set(bytes);
  return withChecksum(body);
}

export const keepAlive = () => frame(0xaa, 0x01);
export const power = (on: boolean) => frame(0x33, 0x01, on ? 1 : 0);
export const brightness = (percent: number) => frame(0x33, 0x04, Math.max(1, Math.min(100, Math.round(percent))));

/** Separately colorable zones. Each one covers a run of neighbouring LEDs. */
export const SEGMENTS = 15;
const ALL_SEGMENTS = (1 << SEGMENTS) - 1;
/** Bit i of `mask` selects segment i. */
export const color = ([r, g, b]: RGB, mask = ALL_SEGMENTS) =>
  frame(0x33, 0x05, 0x15, 0x01, Math.round(r), Math.round(g), Math.round(b), 0, 0, 0, 0, 0, mask & 0xff, mask >> 8);

// ---------- built-in effects ----------
// Names, codes and data come from Govee's catalog for the H6870: "Star", "Candy Cane B",
// "Christmas Bell B" and "Classic Christmas".

export type Scene = {
  code: number;
  /** The catalog's "sceneType". Type 0 is stored in the lights, so it has no data to load. */
  type: 0 | 2 | 5;
  /** Base64, as the catalog lists it. */
  data?: string;
  /** Only type 5 has one. */
  direction?: number;
};
/** Where the direction sits in the data of a scene that has one. */
const DIRECTION = 5;

/** The packets that load a scene into the lights, then the one that starts it. */
export function scene({ code, type, data = "", direction }: Scene): { load: Bytes[]; start: Bytes } {
  const start = frame(0x33, 0x05, 0x04, code & 0xff, code >> 8);
  if (type === 0) return { load: [], start };
  const bytes = Array.from(atob(data), (char) => char.charCodeAt(0));
  if (direction !== undefined) bytes[DIRECTION] = direction;
  // Type 2 goes out whole, after a 02. In type 5 the first byte only marks the format, and the lights want 58 instead.
  const body = type === 2 ? [0x02, ...bytes] : [0x58, ...bytes.slice(1)];
  const first = body.splice(0, 15);
  const rest: number[][] = [];
  do rest.push(body.splice(0, 17));
  while (body.length);
  return {
    load: [
      frame(0xa3, 0, 1, rest.length + 1, ...first),
      ...rest.map((part, i) => frame(0xa3, i === rest.length - 1 ? 0xff : i + 1, ...part)),
    ],
    start,
  };
}
