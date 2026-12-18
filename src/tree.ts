// The ASCII Christmas tree and the snow. Everything is a text character on one fixed grid.
// The only glow is a blurred copy of the characters, plus loose "+ : ." characters around bright spots.

import { hsl, mix, type RGB } from "./color";
import type { Effect } from "./effects";

// ---------- scene, in grid columns and rows ----------
/** A cell's width divided by its height. Vertical distances are multiplied by it, or circles turn oval. */
const AR = 1 / 1.62;
/** The space the tree needs. The grid is scaled so this fits inside the stage element. */
const SCENE = { cols: 108, rows: 94 };
const TIP = 11;
const TREE_HEIGHT = 57;
const BASE = TIP + TREE_HEIGHT;
const FLOOR = BASE + 15;
const RADIUS = 39;
/** The camera looks slightly down, so nearer things sit lower. */
const TILT = 0.17 * AR;
const DISC = { radius: 53, flat: AR * 0.28 };

// ---------- timing, in seconds ----------
const GROW = 2.4;
/** How long a color, or the lights turning on, takes to run down the tree. */
export const LIGHT_UP = 1.5;
const LIGHTS_OUT = 0.5;
const COMET_TURNS = 4;
/** 30 frames a second is plenty for characters, and leaves the rest for hand tracking. */
const FRAME = 1000 / 30;

const TAU = Math.PI * 2;
const clamp = (x: number, low = 0, high = 1) => Math.max(low, Math.min(high, x));
const smooth = (x: number, from: number, to: number) => {
  const k = clamp((x - from) / (to - from));
  return k * k * (3 - 2 * k);
};
/** The same "random" number from 0 to 1 for the same inputs. */
const hash = (a: number, b: number, c = 0) => {
  const n = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
  return n - Math.floor(n);
};
function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- colours, packed as 6 bits per channel ----------
// The page is black, so a fainter colour is simply a darker one.
type Color = number;
const pack = (r: number, g: number, b: number): Color =>
  ((clamp(r, 0, 255) >> 2) << 12) | ((clamp(g, 0, 255) >> 2) << 6) | (clamp(b, 0, 255) >> 2);
const css: (string | undefined)[] = [];
const toCss = (c: Color) => (css[c] ??= `rgb(${(c >> 12) * 4.05},${((c >> 6) & 63) * 4.05},${(c & 63) * 4.05})`);
const isLit = ([r, g, b]: RGB) => r + g + b > 0;
const scale = ([r, g, b]: RGB, k: number) => pack(r * k, g * k, b * k);
const PINK: RGB = [255, 92, 214];
const BLUE: RGB = [56, 217, 255];
const VIOLET: RGB = [155, 107, 255];
const RED: RGB = [255, 59, 92];
const WHITE: RGB = [255, 255, 255];
const GOLD = hsl(44, 0.6, 0.72);

/** Foliage colours by frost (4 steps), hue (3 steps) and brightness (64 steps). */
const FOLIAGE = new Uint32Array(4 * 3 * 64);
for (let frost = 0; frost < 4; frost++)
  for (let hue = 0; hue < 3; hue++)
    for (let i = 0; i < 64; i++) {
      const k = i / 63;
      const green = hsl(144 + hue * 6, 0.72 - 0.22 * k, 0.04 + 0.62 * k);
      const snow = hsl(46, 0.04, 0.1 + 0.87 * k);
      FOLIAGE[(frost * 3 + hue) * 64 + i] = scale(mix(green, snow, frost / 3), 1);
    }

// ---------- tree shape, made once ----------
const random = seeded(20251224);
type Tier = { base: number; height: number; radius: number; lobes: number; length: number[]; shine: number[] };
const tiers: Tier[] = [];
{
  const radii = [1.08, 0.8, 0.62, 0.46, 0.32, 0.19];
  const heights = [0.25, 0.205, 0.17, 0.145, 0.125, 0.105];
  const lobes = [13, 11, 9, 8, 7, 6];
  let base = 0;
  radii.forEach((radius, i) => {
    const each = <T>(make: () => T) => Array.from({ length: lobes[i]! }, make);
    tiers.push({
      base,
      height: heights[i]!,
      radius: radius * RADIUS,
      lobes: lobes[i]!,
      length: each(() => 0.84 + random() * 0.24),
      shine: each(() => 0.72 + random() * 0.5),
    });
    base += heights[i]!;
  });
}

/** How far a tier reaches at an angle (a share of its radius), and which branch lobe is there. */
function edge(tier: Tier, angle: number) {
  const at = (((angle / TAU) % 1) + 1) % 1 * tier.lobes;
  const lobe = Math.floor(at) % tier.lobes;
  const bump = Math.sin(Math.PI * (at - Math.floor(at))) ** 0.6;
  const depth = 0.2 + 0.18 * (1 - tier.radius / RADIUS);
  return { lobe, reach: tier.length[lobe]! * (1 - depth + depth * bump) };
}
/** Height, radius and droop of a point: `up` is 0 at the tier's rim and 1 at its top, `out` is 0 at the trunk. */
function onTier(tier: Tier, angle: number, up: number, out: number) {
  const { lobe, reach } = edge(tier, angle);
  const narrowing = 0.3 + 0.7 * (1 - up) ** 1.5;
  return {
    lobe,
    f: tier.base + up * tier.height * 1.12,
    r: tier.radius * reach * narrowing * out,
    droop: out ** 2 * tier.radius * 0.11 * (0.7 + 0.5 * reach),
  };
}

const POINTS = 80_000;
const body = {
  f: new Float32Array(POINTS),
  r: new Float32Array(POINTS),
  sin: new Float32Array(POINTS),
  cos: new Float32Array(POINTS),
  angle: new Float32Array(POINTS),
  droop: new Float32Array(POINTS),
  shade: new Float32Array(POINTS),
  tip: new Float32Array(POINTS),
  frost: new Float32Array(POINTS),
  jitter: new Float32Array(POINTS),
};
{
  const weights = tiers.map((t) => t.radius * t.height);
  const total = weights.reduce((a, b) => a + b);
  let i = 0;
  tiers.forEach((tier, n) => {
    const end = n === tiers.length - 1 ? POINTS : i + Math.round((POINTS * weights[n]!) / total);
    for (; i < end; i++) {
      const angle = random() * TAU;
      const core = random() < 0.3;
      const ring = Math.floor(random() ** 1.25 * 4);
      const up = core ? random() : (ring + random() ** 1.4) / 4;
      const out = core ? Math.sqrt(random()) * 0.8 : 0.5 + 0.5 * Math.sqrt(random());
      const { lobe, f, r, droop } = onTier(tier, angle, up, out);
      const streak = 0.78 + 0.22 * Math.sin(angle * tier.lobes * 5 + lobe * 2 + up * 3);
      const ringShade = 1 - 0.35 * ((up * 4) % 1);
      const shadow = 1 - 0.9 * smooth(up, 0.2, 0.75);
      body.f[i] = f;
      body.r[i] = r;
      body.sin[i] = Math.sin(angle);
      body.cos[i] = Math.cos(angle);
      body.angle[i] = angle;
      body.droop[i] = droop;
      body.shade[i] = core ? 0.12 * shadow : (0.2 + 0.8 * out ** 3) * shadow * streak * ringShade * tier.shine[lobe]!;
      body.tip[i] = core ? 0 : smooth(out, 0.72, 1) * (1 - up);
      const clump = hash(Math.floor(angle * tier.lobes * 1.4), n, 3);
      body.frost[i] = core ? 0 : smooth(out, 0.86, 1) * smooth(up, 0.35, 0) * smooth(clump, 0.3, 0.75);
      body.jitter[i] = random();
    }
  });
}

/** Bulbs, in strings around each tier. The first runs along its rim and the rest sit higher up. */
const STRINGS = [0.02, 0.2, 0.39, 0.58];
/** Bulbs per column of string, so 1 would be a solid line. */
const DENSITY = 0.8;
type Bulb = { f: number; r: number; angle: number; droop: number; seed: number; litAt: number; outAt: number };
const bulbs: Bulb[] = [];
for (const tier of tiers)
  for (const up of STRINGS) {
    const count = Math.round(tier.radius * TAU * (1 - up) * DENSITY);
    for (let i = 0; i < count; i++) {
      if (random() < 0.15) continue;
      const angle = ((i + random() * 0.6) / count) * TAU;
      const { f, r, droop } = onTier(tier, angle, up, 1);
      // Lit when the first of the two comets has passed both this height and this angle.
      const height = clamp(1 - f);
      const turn = COMET_TURNS * TAU;
      const behind = (((angle - height * turn) % Math.PI) + Math.PI) % Math.PI;
      bulbs.push({ f, r, angle, droop, seed: random(), litAt: height + behind / turn, outAt: f + random() * 0.12 });
    }
  }
const bulbLevel = new Float32Array(bulbs.length);
/** Each bulb keeps its own colour or effect, so a new one can spread down the tree. */
const bulbPaint: (RGB | Effect)[] = bulbs.map(() => WHITE);

type Bauble = { f: number; r: number; angle: number; droop: number; color: RGB };
const baubles: Bauble[] = tiers.flatMap((tier, n) => {
  const count = [5, 5, 4, 3, 2, 2][n]!;
  return Array.from({ length: count }, (_, i): Bauble => {
    const angle = ((i + 0.5 * random()) / count) * TAU + n * 0.9;
    const { f, r, droop } = onTier(tier, angle, 0.16, 0.97);
    return { f, r, angle, droop, color: [PINK, BLUE, RED, VIOLET][(i + n) % 4]! };
  });
});

/** How much of the branches stays green where an effect colors them, from 0 to 1. */
const SHOW_THROUGH = 0.3;

/** How lit the tree is at each height, so foliage brightens as the light passes it. */
const BANDS = 64;
const glow = new Float32Array(BANDS);
/** How bright the lights look. Even the lowest setting still reads as lit. */
const shineAt = (percent: number) => 0.36 + 0.64 * (percent / 100);
let shine = 1;
const glowAt = (f: number) => glow[Math.round(clamp(f) * (BANDS - 1))]! * shine;

const GLYPHS = [..." 8&%#@O*o0+:.-|/\\=~"];
const glyph = (char: string) => GLYPHS.indexOf(char);
const [EIGHT, HASH, AT, BIG_O, STAR, O, ZERO, PLUS, COLON, DOT, DASH, PIPE, SLASH, BACKSLASH, EQUALS] =
  [..."8#@O*o0+:.-|/\\="].map(glyph) as [number, number, number, number, number, number, number, number, number, number, number, number, number, number, number];
const BODY_GLYPHS = [..."8&%#@"].map(glyph);
const LIT = [AT, O, STAR, ZERO];
const STARRY = [STAR, AT, STAR, PLUS];
const BOLD = [AT, BIG_O];

/**
 * Starts the animation. `canvas` covers the page; the tree stands inside `stage`.
 * The returned functions control the lights.
 */
export function startTree(canvas: HTMLCanvasElement, stage: HTMLElement) {
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const screen = canvas.getContext("2d", { alpha: false })!;
  const letters = document.createElement("canvas").getContext("2d")!;
  const small = document.createElement("canvas").getContext("2d")!;
  const blurred = document.createElement("canvas").getContext("2d")!;

  let cols = 0;
  let rows = 0;
  let cell = 0;
  let centre = 0;
  let top = 0;
  let chars = new Uint8Array(0);
  let colors = new Uint32Array(0);
  let depths = new Float32Array(0);
  let flakes: { x: number; y: number; speed: number; near: number; sway: number }[] = [];

  function layout() {
    const page = canvas.getBoundingClientRect();
    const area = stage.getBoundingClientRect();
    if (!page.width || !area.width) return;
    const ratio = Math.min(devicePixelRatio, 2);
    cell = Math.max(2, Math.min(area.width / SCENE.cols, (area.height * AR) / SCENE.rows));
    cols = Math.ceil(page.width / cell);
    rows = Math.ceil((page.height * AR) / cell);
    centre = (area.left - page.left + area.width / 2) / cell;
    top = Math.round((((area.top - page.top + area.height / 2) * AR) / cell) - SCENE.rows / 2);
    chars = new Uint8Array(cols * rows);
    colors = new Uint32Array(cols * rows);
    depths = new Float32Array(cols * rows);
    for (const context of [screen, letters]) {
      context.canvas.width = Math.round(page.width * ratio);
      context.canvas.height = Math.round(page.height * ratio);
    }
    for (const context of [small, blurred]) {
      context.canvas.width = Math.ceil(page.width / 3);
      context.canvas.height = Math.ceil(page.height / 3);
    }
    letters.setTransform(ratio, 0, 0, ratio, 0, 0);
    letters.font = `700 ${(cell / AR) * 0.95}px Geist, sans-serif`;
    letters.textAlign = "center";
    letters.textBaseline = "middle";
    const next = seeded(7);
    flakes = Array.from({ length: Math.round((cols * rows) / 95) }, () => {
      const near = next() ** 1.6;
      return { x: next(), y: next(), speed: 0.015 + 0.035 * near, near, sway: next() * TAU };
    });
  }

  function put(x: number, y: number, char: number, color: Color, z: number) {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= cols || y >= rows) return;
    const at = y * cols + x;
    if (z < depths[at]!) return;
    chars[at] = char;
    colors[at] = color;
    depths[at] = z;
  }
  /** Loose characters around a bright spot, only ever in empty cells. */
  function halo(x: number, y: number, radius: number, color: RGB, strength: number, tick: number) {
    x = Math.round(x);
    y = Math.round(y);
    const high = Math.ceil(radius * AR);
    for (let dy = -high; dy <= high; dy++)
      for (let dx = -radius; dx <= radius; dx++) {
        const far = Math.hypot(dx, dy / AR) / radius;
        const cx = x + dx;
        const cy = y + dy;
        if (far >= 1 || cx < 0 || cy < 0 || cx >= cols || cy >= rows || chars[cy * cols + cx]) continue;
        if (hash(cx, cy, tick) > (1 - far) * strength) continue;
        put(cx, cy, far < 0.35 ? PLUS : far < 0.65 ? COLON : DOT, scale(color, 0.2 + 0.5 * (1 - far)), 0);
      }
  }

  // ---------- lights ----------
  let on = false;
  let changed = -Infinity;
  let current: RGB | Effect = WHITE;
  let comets: readonly [RGB, RGB] = [WHITE, WHITE];
  /** Whether the newest colour or effect spreads up the tree instead of down. */
  let rising = false;
  let recolored = -Infinity;
  /** 1 while an effect runs. The foliage steps back so the moving colours stand out. */
  let quiet = 0;
  let shineTarget = 1;
  function updateLights(now: number, passed: number) {
    const since = now - changed;
    const instant = still.matches;
    const ease = instant ? 1 : 1 - Math.exp(-passed * 12);
    const front = instant ? Infinity : since / (on ? LIGHT_UP : LIGHTS_OUT);
    const step = (level: number, litAt: number, outAt: number) =>
      front >= (on ? litAt : outAt) ? level + ((on ? 1 : 0) - level) * ease : level;
    const colorFront = instant ? Infinity : (now - recolored) / LIGHT_UP;
    bulbs.forEach((bulb, i) => {
      bulbLevel[i] = step(bulbLevel[i]!, bulb.litAt, bulb.outAt);
      if (colorFront >= (rising ? 1 - bulb.litAt : bulb.litAt)) bulbPaint[i] = current;
    });
    shine += (shineTarget - shine) * ease;
    quiet += ((on && "bulb" in current ? 1 : 0) - quiet) * (instant ? 1 : 1 - Math.exp(-passed * 3));
    for (let i = 0; i < BANDS; i++) glow[i] = step(glow[i]!, 1 - i / (BANDS - 1), i / (BANDS - 1));
  }

  // ---------- drawing ----------
  function draw(time: number, age: number) {
    const t = still.matches ? 0 : time;
    const grown = still.matches ? 2 : clamp(age / GROW) ** 0.8 * 1.15;
    const rot = t * 0.5;
    const sinRot = Math.sin(rot);
    const cosRot = Math.cos(rot);
    const tick = Math.floor(t * 9);
    const baseRow = top + BASE;
    const floorRow = top + FLOOR;
    chars.fill(0);
    depths.fill(-1e9);

    for (const { x, y, speed, near, sway } of flakes) {
      const fall = (y + t * speed) % 1;
      const drift = Math.sin(t * 0.5 + sway) * 1.2;
      put(x * cols + drift, fall * rows, PLUS, scale([248, 250, 255], 0.16 + 0.6 * near), -1e8);
    }

    drawDisc(t, rot, floorRow, smooth(age, 0, 1));

    // Trunk: a cylinder lit from the left, flared at the bottom.
    for (let row = baseRow - 4; row <= floorRow; row++) {
      const down = clamp((row - baseRow) / (floorRow - baseRow));
      const half = 3.6 + 2 * down ** 4;
      for (let dx = -Math.ceil(half); dx <= half; dx++) {
        const side = dx / half;
        const light = clamp(1 - Math.abs(side + 0.3) * 0.9) * (0.75 + 0.25 * hash(dx, row));
        const color = hsl(20, 0.46, 0.03 + (0.12 + 0.08 * glowAt(0)) * light);
        put(centre + dx, row, [HASH, EIGHT, AT][Math.floor(hash(dx, row, 5) * 3)]!, scale(color, 1), -5);
      }
    }

    const solid = on && "bulb" in current && current.solid ? current : undefined;
    const washed = still.matches ? Infinity : (time - recolored) / LIGHT_UP;
    for (let i = 0; i < POINTS; i++) {
      const f = body.f[i]!;
      if (f > grown) continue;
      const depth = body.cos[i]! * cosRot - body.sin[i]! * sinRot;
      const r = body.r[i]! * clamp((grown - f) / 0.14);
      const z = r * depth;
      if (z < -5) continue;
      const side = body.sin[i]! * cosRot + body.cos[i]! * sinRot;
      const x = Math.round(centre + r * side);
      const y = Math.round(baseRow - f * TREE_HEIGHT + body.droop[i]! + z * TILT);
      // Most points are behind another one. Skip those before the costly part.
      if (x < 0 || x >= cols || z < (depths[y * cols + x] ?? Infinity)) continue;
      const lit = smooth(side, 0.95, -0.75);
      const power = glowAt(f);
      const tip = body.tip[i]!;
      let bright = body.shade[i]! * (0.26 + 0.74 * lit) * (0.7 + 0.3 * power) + tip * power * 0.12;
      // Between colored branches the green has to be brighter to be seen at all.
      bright *= solid ? 1.35 : 1 - 0.5 * quiet;
      const frost = Math.round(body.frost[i]! * (0.15 + 0.85 * lit) * smooth(grown, f + 0.05, f + 0.15) * 2 * (1 - quiet));
      // Frost stays well below the bulbs, so unlit never looks lit.
      if (frost) bright = Math.min(bright, 0.5) * (0.75 + 0.35 * power);
      const jitter = body.jitter[i]!;
      const level = Math.round(clamp(bright) * 63);
      const band = clamp(Math.floor(bright * 5.5 + (jitter < 0.12 ? -1 : jitter > 0.88 ? 1 : 0)), 0, 4);
      const wash = solid && jitter > SHOW_THROUGH && washed >= 1 - f ? solid.bulb(f, body.angle[i]!, 0, t) : undefined;
      const color = wash ? scale(wash, (0.3 + 1.4 * body.shade[i]!) * shine * solid!.solid!) : FOLIAGE[(frost * 3 + Math.floor(jitter * 2.99)) * 64 + level]!;
      put(x, y, wash ? HASH : BODY_GLYPHS[band]!, color, z);
    }

    for (const { f, r, angle, droop, color } of baubles) {
      const landed = smooth(grown, f + 0.04, f + 0.14);
      const z = r * Math.cos(angle + rot);
      if (!landed || z < 0) continue;
      const x = Math.round(centre + r * Math.sin(angle + rot));
      const y = Math.round(baseRow - f * TREE_HEIGHT + droop + z * TILT - (1 - landed) * 4);
      const k = (0.62 + 0.38 * glowAt(f)) * (1 - 0.8 * quiet);
      for (let dx = -1; dx <= 1; dx++) {
        put(x + dx, y, AT, scale(color, k * (0.95 - 0.15 * dx)), z + 3);
        put(x + dx, y + 1, dx ? AT : BIG_O, scale(color, k * (0.68 - 0.15 * dx)), z + 3);
      }
      put(x - 1, y, STAR, scale(mix(color, WHITE, 0.8), k), z + 3.1);
    }

    const halos: [x: number, y: number, level: number, color: RGB][] = [];
    bulbs.forEach(({ f, r, angle, droop, seed }, i) => {
      if (f + 0.14 > grown) return; // wait for the branch to reach its full length
      const z = r * Math.cos(angle + rot);
      if (z < -2) return;
      const x = centre + (r + 0.4) * Math.sin(angle + rot);
      const y = baseRow - f * TREE_HEIGHT + droop + z * TILT;
      const level = bulbLevel[i]!;
      const twinkle = 0.86 + 0.14 * Math.sin(t * (1.6 + seed * 3) + seed * 40);
      const paint = bulbPaint[i]!;
      const color = "bulb" in paint ? paint.bulb(f, angle, seed, t) : paint;
      const glyphs = "bulb" in paint ? (paint.starry ? STARRY : BOLD) : LIT;
      if (level > 0.3 && !isLit(color)) {
        put(x, y, O, scale(WHITE, 0.14), z + 2);
        return;
      }
      const char = level < 0.3 ? O : glyphs[Math.floor(seed * 4 + t * 0.6) % glyphs.length]!;
      put(x, y, char, scale(mix(WHITE, color, level), 0.26 + (twinkle * shine - 0.26) * level), z + 2);
      if (level > 0.3 && color[0] + color[1] > 160 && z < r * 0.55) halos.push([x, y, level * twinkle * shine, color]);
    });

    const starRow = baseRow - TREE_HEIGHT - 2;
    drawStar(t, starRow, smooth(grown, 1, 1.15));
    const since = time - changed;
    const sinceColor = time - recolored;
    if (on && !still.matches) {
      if (since < LIGHT_UP * 1.35) drawComets(since / LIGHT_UP, [PINK, BLUE], rot, baseRow);
      else if (sinceColor < LIGHT_UP * 1.35) drawComets(sinceColor / LIGHT_UP, comets, rot, baseRow, rising);
    }

    for (const [x, y, level, color] of halos) halo(x, y, 5, color, 0.22 * level, tick);
    if (grown > 1.1) halo(centre, starRow, 17, mix(GOLD, comets[0], 0.6 * glowAt(1)), 0.1 + 0.4 * glowAt(1), tick);
  }

  function drawDisc(t: number, rot: number, floorRow: number, spread: number) {
    const high = Math.ceil(DISC.radius * DISC.flat);
    const lit = glowAt(0);
    for (let dy = -high; dy <= high; dy++)
      for (let dx = -DISC.radius; dx <= DISC.radius; dx++) {
        const x = dx / DISC.radius;
        const y = dy / (DISC.radius * DISC.flat);
        const far = Math.hypot(x, y);
        if (far > spread) continue;
        const angle = Math.atan2(y, x) - rot;
        const petal = 0.62 + 0.2 * Math.abs(Math.cos(angle * 8));
        const rim = far > 0.95 || Math.abs(far - 0.88) < 0.02;
        const pattern =
          rim ||
          Math.abs(far - petal) < 0.03 ||
          Math.abs(far - 0.55) < 0.025 ||
          (far < 0.5 && Math.abs(Math.sin(angle * 4)) < 0.05 / Math.max(far, 0.05));
        const column = Math.round(centre + dx);
        const row = floorRow + dy;
        const noise = hash(dx, dy, 9);
        if (!pattern && noise > 0.6) continue;
        const color = x < 0 ? mix(VIOLET, PINK, -x * 1.2) : mix(VIOLET, BLUE, x * 1.2);
        const wave = 0.5 + 0.5 * Math.sin(far * 9 - t * 1.6);
        const edgeGlow = spread < 1 ? smooth(far, spread - 0.12, spread) : 0;
        const bright = pattern ? 0.42 + 0.12 * wave + 0.32 * lit : 0.12 + 0.05 * wave + 0.14 * lit * (1.2 - far);
        const char = pattern ? (rim ? EQUALS : noise > 0.5 ? HASH : PLUS) : DASH;
        put(column, row, char, scale(mix(color, WHITE, edgeGlow), bright + edgeGlow), -1e6);
      }
  }

  function drawStar(t: number, row: number, open: number) {
    if (!open) return;
    const lit = glowAt(1);
    const tint = mix(GOLD, mix(WHITE, comets[0], 0.35), 0.75 * lit);
    const breath = 1 + 0.06 * Math.sin(t * 1.7);
    const k = 0.55 + 0.45 * lit;
    const z = 1e3;
    const long = (7 + 6 * lit) * open * breath;
    for (let i = 2; i <= long; i++) {
      const fade = k * (1 - (i / (long + 1)) * 0.75);
      const ending = i + 1 > long;
      put(centre - i, row, ending ? DOT : DASH, scale(tint, fade), z);
      put(centre + i, row, ending ? DOT : DASH, scale(tint, fade), z);
      if (i * AR >= 1) {
        put(centre, row - i * AR, ending ? COLON : PIPE, scale(tint, fade), z);
        put(centre, row + i * AR, ending ? COLON : PIPE, scale(tint, fade), z);
      }
      if (i > long * 0.55) continue;
      put(centre + i, row - i * AR, SLASH, scale(tint, fade), z);
      put(centre - i, row + i * AR, SLASH, scale(tint, fade), z);
      put(centre - i, row - i * AR, BACKSLASH, scale(tint, fade), z);
      put(centre + i, row + i * AR, BACKSLASH, scale(tint, fade), z);
    }
    ["  ###  ", "##@@@##", "  ###  "].forEach((line, y) =>
      [...line].forEach((char, x) => {
        if (char !== " ") put(centre + x - 3, row + y - 1, glyph(char), scale(tint, k * (char === "@" ? 1 : 0.85)), z + 1);
      }),
    );
  }

  /** Two lights that wind down the tree from the star, or up to it, switching the bulbs on as they pass. */
  function drawComets(progress: number, heads: readonly RGB[], rot: number, baseRow: number, up = false) {
    for (const [side, color] of heads.entries()) {
      for (let i = 110; i >= 0; i--) {
        const at = progress - i * 0.0026;
        if (at < 0 || at > 1) continue;
        const u = up ? 1 - at : at;
        const age = i / 110;
        const angle = side * Math.PI + u * COMET_TURNS * TAU + rot;
        const r = RADIUS * 1.14 * u ** 0.92 + 2;
        const z = r * Math.cos(angle);
        const x = centre + r * Math.sin(angle);
        const y = baseRow - (1 - u) * TREE_HEIGHT + 3 * u + z * TILT + age * age * 3;
        const char = age < 0.25 ? HASH : age < 0.5 ? STAR : age < 0.75 ? PLUS : DOT;
        put(x, y, char, scale(mix(WHITE, color, smooth(age, 0, 0.15)), 1 - age * 0.8), z + 4);
        if (age < 0.15) put(x, y + 1, char, scale(color, 0.8), z + 4);
        if (i) continue;
        for (const [dx, dy] of [[-1, 0], [1, 0], [0, 0], [0, -1], [0, 1]] as const) {
          put(x + dx, y + dy, AT, scale(dx || dy ? mix(color, WHITE, 0.5) : WHITE, 1), z + 6);
        }
      }
    }
  }

  function paint() {
    const { width, height } = screen.canvas;
    letters.clearRect(0, 0, width, height);
    const line = cell / AR;
    let last = -1;
    for (let y = 0, at = 0; y < rows; y++)
      for (let x = 0; x < cols; x++, at++) {
        const char = chars[at]!;
        if (!char) continue;
        const color = colors[at]!;
        if (color !== last) letters.fillStyle = toCss((last = color));
        letters.fillText(GLYPHS[char]!, (x + 0.5) * cell, (y + 0.5) * line);
      }
    screen.globalCompositeOperation = "source-over";
    screen.globalAlpha = 1;
    screen.fillStyle = "#000";
    screen.fillRect(0, 0, width, height);
    screen.drawImage(letters.canvas, 0, 0);
    // The bloom: the characters again, blurred at a third of the size to keep it cheap.
    const w = small.canvas.width;
    const h = small.canvas.height;
    small.clearRect(0, 0, w, h);
    small.drawImage(letters.canvas, 0, 0, w, h);
    screen.globalCompositeOperation = "screen";
    for (const [blur, alpha] of [[0.6, 0.55], [2.6, 0.2 + 0.3 * glowAt(0.5)]] as const) {
      blurred.clearRect(0, 0, w, h);
      blurred.filter = `blur(${(blur * cell) / 3}px)`;
      blurred.drawImage(small.canvas, 0, 0);
      screen.globalAlpha = alpha;
      screen.drawImage(blurred.canvas, 0, 0, width, height);
    }
  }

  const seconds = () => performance.now() / 1000;
  let born = 0;
  let last = 0;
  function loop(now: number) {
    requestAnimationFrame(loop);
    if (now - last < FRAME - 4 || !cols) return;
    const passed = Math.min((now - last) / 1000, 0.25);
    last = now;
    const time = seconds();
    born ||= time;
    updateLights(time, passed);
    draw(time, time - born);
    paint();
  }

  const resize = new ResizeObserver(layout);
  resize.observe(canvas);
  resize.observe(stage);
  void document.fonts.load("700 16px Geist").finally(() => {
    layout();
    requestAnimationFrame(loop);
  });

  return {
    setPower(next: boolean) {
      if (next === on) return;
      on = next;
      changed = seconds();
    },
    setColor(next: RGB) {
      current = next;
      comets = [next, next];
      rising = false;
      recolored = seconds();
    },
    setEffect(next: Effect) {
      current = next;
      comets = next.comets;
      rising = !!next.rising;
      recolored = seconds();
    },
    setBrightness(percent: number) {
      shineTarget = shineAt(percent);
    },
  };
}
