// Moving light patterns. The real tree runs Govee's own version, which is built into the lights and reaches
// every LED. The ASCII tree draws its own version of the same thing here.
import { mix, type RGB } from "./color";
import type { Scene } from "./protocol";

export type EffectId = "stars" | "candy" | "bells" | "classic";
export type Effect = {
  /** Colors of the two comets that bring the effect in. The first also tints the star. */
  comets: readonly [RGB, RGB];
  /** Comes in from the bottom of the tree on screen instead of the top. */
  rising?: boolean;
  /** Colors most of the branches as well as the bulbs. 1 is as bright as a lit branch gets. */
  solid?: number;
  /** Draws most lit bulbs as "*" and "+" instead of round characters. */
  starry?: boolean;
  /** Color of a bulb on screen. Height goes from 0 to 1, angle is in radians, seed is different for every bulb. Black is unlit. */
  bulb(height: number, angle: number, seed: number, t: number): RGB;
  /** The matching effect built into the lights. */
  scene: Scene;
};

const TAU = Math.PI * 2;
const modulo = (n: number, by: number) => ((n % by) + by) % by;

// ---------- stars ----------
const DARK: RGB = [0, 0, 0];
/** The four colors of "Stars B", as the LEDs look rather than as they are sent. */
const STARLIGHT: RGB[] = [
  [255, 255, 255],
  [255, 226, 200],
  [255, 196, 92],
  [255, 168, 56],
];
const STEPS = 8;
/** Every color at every step of its fade, so drawing doesn't create thousands of colors per frame. */
const fades = (from: RGB, colors: RGB[]) =>
  colors.map((color) => Array.from({ length: STEPS + 1 }, (_, i) => mix(from, color, i / STEPS)));
const STAR_FADES = fades(DARK, STARLIGHT);
/** From 0 to 1 and back, spending about as long off as on. Each seed has its own pace and start. */
function twinkle(seed: number, t: number) {
  const wave = Math.sin(t * (1.6 + seed * 2.2) + seed * 97);
  return Math.max(0, Math.min(1, (wave + 0.25) / 0.6));
}

// ---------- red, green and white ----------
// The green on screen leans to lime, because the tree behind it is green too.
const SCREEN = { red: [255, 48, 72], green: [140, 255, 60], white: [255, 255, 255] } satisfies Record<string, RGB>;
/** In the order "Christmas Bell B" has them. */
const BELL_BLOCKS = [SCREEN.red, SCREEN.white, SCREEN.green, SCREEN.white];

// ---------- classic ----------
/** The six colors of "Classic Christmas", as they look on screen: amber, warm white, white, green, orange and red. */
const CLASSIC: RGB[] = [[255, 168, 56], [255, 226, 176], SCREEN.white, SCREEN.green, [255, 120, 40], SCREEN.red];
/** Bulbs never go out. They rest on a dim amber, which is the scene's bottom layer. */
const CLASSIC_FADES = fades([110, 62, 16], CLASSIC);

/**
 * Directions the lights understand. Nobody has documented what each number looks like, so try the others
 * if an effect moves the wrong way: 1 to 4 for Bells, 5 to 8 for Candy cane.
 */
const BELLS_DIRECTION = 3;
const CANDY_DIRECTION = 5;

export const effects: Record<EffectId, Effect> = {
  stars: {
    comets: [STARLIGHT[2]!, STARLIGHT[0]!],
    starry: true,
    bulb: (_height, _angle, seed, t) => STAR_FADES[Math.floor(seed * 4)]![Math.round(twinkle(seed, t) * STEPS)]!,
    scene: { code: 20377, type: 5, data: "SRgADAECABIADUYAdwEE/8fQ/3UA/5IA////" },
  },
  candy: {
    comets: [SCREEN.red, SCREEN.white],
    rising: true,
    solid: 0.6,
    // One red and one white stripe wind around the tree three times and climb.
    bulb: (height, angle, _seed, t) =>
      modulo(height * 3 + angle / TAU - t * 0.6, 1) < 0.5 ? SCREEN.red : SCREEN.white,
    scene: { code: 20235, type: 5, data: "SQ8AAggFYgAAAAEC/wAA////", direction: CANDY_DIRECTION },
  },
  bells: {
    comets: [SCREEN.white, SCREEN.red],
    solid: 1,
    // Four blocks from top to bottom, side by side with no gap. They move from left to right across the front.
    // The tree turns that way too, at 0.5 radians a second.
    bulb: (_height, angle, _seed, t) => BELL_BLOCKS[Math.floor(modulo((angle - t * 0.75) / TAU, 1) * 4) % 4]!,
    scene: { code: 20233, type: 5, data: "SRUAAgQDYgABAAEE/wAA////AP8A////", direction: BELLS_DIRECTION },
  },
  classic: {
    comets: [CLASSIC[0]!, SCREEN.red],
    // Old-fashioned mixed bulbs: each keeps its color and slowly swells and dims.
    bulb: (_height, _angle, seed, t) =>
      CLASSIC_FADES[Math.floor(seed * 6)]![Math.round(twinkle(seed, t * 0.5) * STEPS)]!,
    scene: {
      code: 34036,
      type: 2,
      data:
        "AykAAv8ZAAH/cgH+FBQBABQG/38A/9aS////SYoA/08A0R8AAACAAACAAyAAAv8ZAAH/ZQP+FBQDABQD/38A/9aS/08AAACAAgD5" +
        "AhoAAAABAAE+PgAAFBQDABQB/38AAACAAgD5AQ==",
    },
  },
};
