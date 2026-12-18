import { mix, type RGB } from "./color";
import { HANDSHAKE_KEY, plaintext, v1Cipher, type Cipher } from "./crypto";
import * as p from "./protocol";
import type { Bytes } from "./protocol";
import { sleep } from "./timer";

export const SERVICE = "00010203-0405-0607-0809-0a0b0c0d1910";
const WRITE = "00010203-0405-0607-0809-0a0b0c0d2b11";
const NOTIFY = "00010203-0405-0607-0809-0a0b0c0d2b10";

/**
 * Which end of the string is at the top of the tree, where a new color starts. On this tree the first segment is at the top,
 * so the color runs down like it does on screen. Use "last" if the string is hung the other way up.
 */
const SWEEP_FROM = "first" as "first" | "last";

/** Turns a position counted from the top of the tree into a segment number, and back. */
const flip = (position: number) => (SWEEP_FROM === "last" ? p.SEGMENTS - 1 - position : position);

type Hooks = { log?(line: string): void; disconnected?(): void };

/** A connected Govee light. Create one with `GoveeLight.connect`. */
export class GoveeLight {
  private cipher: Cipher = plaintext;
  private queue: Promise<unknown> = Promise.resolve();
  private listeners = new Set<(packet: Bytes) => void>();
  /** What each segment is showing, so a sweep can start from whatever is there. */
  private shown: RGB[] = Array(p.SEGMENTS).fill([255, 255, 255]);
  /** Goes up whenever something replaces the sweep that is running. */
  private run = 0;
  /** True while the lights run one of their own effects, which hides the segment colors. */
  private inScene = false;

  private constructor(
    private device: BluetoothDevice,
    private output: BluetoothRemoteGATTCharacteristic,
    private hooks: Hooks,
  ) {}

  static async connect(device: BluetoothDevice, hooks: Hooks = {}): Promise<GoveeLight> {
    try {
      const server = await device.gatt!.connect();
      const service = await server.getPrimaryService(SERVICE);
      const light = new GoveeLight(device, await service.getCharacteristic(WRITE), hooks);
      const input = await service.getCharacteristic(NOTIFY);
      input.addEventListener("characteristicvaluechanged", () => void light.receive(input.value!));
      await input.startNotifications();
      await light.handshake();
      device.addEventListener("gattserverdisconnected", () => hooks.disconnected?.(), { once: true });
      void light.keepAlive();
      return light;
    } catch (error) {
      // The lights take one connection at a time, so never leave a half-open one behind.
      device.gatt?.disconnect();
      throw error;
    }
  }

  get name() {
    return this.device.name ?? "Govee light";
  }
  get connected() {
    return this.device.gatt?.connected ?? false;
  }
  disconnect() {
    this.device.gatt?.disconnect();
  }

  // ---------- commands ----------
  async setPower(on: boolean) {
    if (!on) this.run++; // a color packet after this could light the string again
    await this.send(p.power(on));
  }
  /** Colors the whole string at once. */
  async setColor(color: RGB) {
    this.run++;
    this.inScene = false;
    this.shown.fill(color);
    await this.send(p.color(color));
  }
  /** Runs a new color along the string, one segment after another. Each passes through a halfway color. */
  async sweepColor(color: RGB, ms: number) {
    // Leaving an effect: go back to the last color first, so there is something to sweep over.
    if (this.inScene) await this.setColor(this.shown[0]!);
    const run = ++this.run;
    const started = performance.now();
    for (let step = 0; step <= p.SEGMENTS; step++) {
      if (run !== this.run || !this.connected) return;
      await Promise.all([
        this.paint(step - 1, () => color),
        this.paint(step, (before) => mix(before, color, 0.5)),
      ]);
      // Timed from the start, so a slow connection catches up instead of falling behind.
      await sleep(Math.max(0, started + ((step + 1) * ms) / p.SEGMENTS - performance.now()));
    }
  }
  /** Positions past either end do nothing. */
  private async paint(position: number, next: (before: RGB) => RGB) {
    const segment = flip(position);
    const before = this.shown[segment];
    if (!before) return;
    const color = (this.shown[segment] = next(before));
    await this.send(p.color(color, 1 << segment));
  }
  /** Starts one of the lights' own effects. They run it themselves, so nothing more needs sending. */
  async playScene(scene: p.Scene) {
    this.run++;
    this.inScene = true;
    const { load, start } = p.scene(scene);
    const loaded = load.map((packet) => this.send(packet));
    const started = this.request(start, (r) => r[0] === 0x33 && r[1] === 0x05).catch((error: Error) => {
      if (error.name !== "TimeoutError") throw error;
      this.hooks.log?.("The lights did not confirm the effect.");
    });
    const [reply] = await Promise.all([started, ...loaded]);
    if (reply && reply[2] !== 0) throw new Error("The lights did not accept this effect.");
  }
  async setBrightness(percent: number) {
    await this.send(p.brightness(percent));
  }

  // ---------- transport ----------
  /** Encrypts and writes one packet. Packets go out one at a time, in order. */
  private send(packet: Bytes): Promise<void> {
    const cipher = this.cipher;
    const write = this.queue.then(async () => {
      await this.output.writeValueWithoutResponse(await cipher.encrypt(packet));
    });
    this.queue = write.catch(() => {});
    return write;
  }

  private async request(packet: Bytes, matches: (reply: Bytes) => boolean, ms = 3000): Promise<Bytes> {
    let listener!: (reply: Bytes) => void;
    const reply = new Promise<Bytes>((resolve) => {
      listener = (r) => matches(r) && resolve(r);
      this.listeners.add(listener);
    });
    try {
      await this.send(packet);
      const result = await Promise.race([reply, sleep(ms)]);
      if (!result) throw new DOMException("The lights did not reply", "TimeoutError");
      return result;
    } finally {
      this.listeners.delete(listener);
    }
  }

  private async receive(value: DataView) {
    const raw = new Uint8Array(value.byteLength);
    raw.set(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
    const packet = await this.cipher.decrypt(raw);
    for (const listener of [...this.listeners]) listener(packet);
  }

  private async handshake() {
    this.cipher = await v1Cipher(HANDSHAKE_KEY);
    const step = (n: number) =>
      this.request(
        p.withChecksum([0xe7, n, ...crypto.getRandomValues(new Uint8Array(17))]),
        (r) => r[0] === 0xe7 && r[1] === n && p.xor(r) === 0,
      );
    let reply: Bytes;
    try {
      reply = await step(1);
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "TimeoutError")) throw error;
      this.cipher = plaintext;
      this.hooks.log?.("No handshake reply, so using plaintext (older models such as the H619A).");
      return;
    }
    await step(2);
    this.cipher = await v1Cipher(reply.slice(2, 18));
    this.hooks.log?.("Encrypted session open.");
  }

  private async keepAlive() {
    while (this.connected) {
      await this.send(p.keepAlive()).catch(() => {});
      await sleep(2000);
    }
  }
}
