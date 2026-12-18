// Turns hand positions into gestures. No camera or page code here.
//
// Built so it can't fire by accident:
// - Shapes need both hands, raised: the same one twice, or one hand open while the other
//   counts 1, 2 or 3 or makes an OK sign.
// - The shape must be held. Passing through it on the way to something else doesn't count.
// - The only one-handed gesture is drawing circles with one finger, which takes one and a half turns.
// - Open always means on and fists always mean off. There is no toggle, so a repeat changes nothing.

export type Point = { x: number; y: number };
/** 21 points in MediaPipe's order: 0 wrist, then 4 each for thumb, index, middle, ring and little finger. */
export type Hand = readonly Point[];
export type Pose = "open" | "fist" | "w" | "pinch" | "circle" | "stars" | "candy" | "bells" | "classic";
export type Reading = {
  pose?: Pose;
  /** Goes from 0 to 1 while a pose is held, or while a circle is drawn. */
  progress: number;
  /** Set once, on the frame the gesture completes. */
  fired?: Pose;
  /** How far the hands have moved apart since the pinch took hold, in hand sizes. Negative means closer. */
  stretch?: number;
  /** Where the circling fingertip has been. */
  trail?: readonly Point[];
};

// Times are in milliseconds. Raise HOLD if it feels too eager, lower it if it feels slow.
const HOLD = 700;
/** Hands close loosely when they relax, so turning off takes longer. */
const FIST_HOLD = 1100;
/** Tracking often drops a hand for a frame or two. Shorter gaps than this don't restart the hold. */
const GAP = 250;
/** How much further from the wrist than its middle joint a fingertip is when the finger is straight. */
const STRAIGHT = 1.15;
/** Thumb and index fingertips closer than this, in hand sizes, are pinching. */
const PINCH = 0.35;
/** Full turns a fingertip must draw, in one direction. */
const TURNS = 1.5;
/** The fingertip has to move this far, in hand sizes, before it counts. Hides trembling. */
const STEP = 0.15;
/** Stopping for longer than this starts the circle over. */
const PAUSE = 700;

export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const size = (hand: Hand) => distance(hand[0]!, hand[9]!) || 1;
const FINGERTIPS = [8, 12, 16, 20];

const reaches = (hand: Hand) =>
  FINGERTIPS.map((tip) => distance(hand[tip]!, hand[0]!) / distance(hand[tip - 2]!, hand[0]!));
const raised = (hand: Hand) => hand[9]!.y < hand[0]!.y;

type Shape = "open" | "fist" | "pinch" | "one" | "two" | "three";

/** Everything that isn't clearly one of the shapes is no shape at all. The thumb never counts as a finger. */
function shapeOf(hand: Hand): Shape | undefined {
  if (!raised(hand)) return;
  const reach = reaches(hand);
  const straight = reach.map((r) => r > STRAIGHT);
  const curled = reach.map((r) => r < 1);
  // A fist also brings thumb and index together, so the other fingers must not be curled.
  if (distance(hand[4]!, hand[8]!) < PINCH * size(hand) && !curled.slice(1).includes(true)) return "pinch";
  if (curled.every(Boolean)) return "fist";
  // Count straight fingers from the index. The rest must be folded: a half-bent one matches nothing.
  const up = straight.indexOf(false);
  if (up === -1) return "open";
  if (up > 0 && curled.slice(up).every(Boolean)) return (["one", "two", "three"] as const)[up - 1];
}

/** Both hands making the same shape. */
const SAME: Partial<Record<Shape, Pose>> = { open: "open", fist: "fist", pinch: "pinch", three: "w" };
/**
 * One hand open while the other makes a sign. The open hand is what makes these safe: if the other hand is
 * misread, the worst it can become is "on" while the lights are already on, never "off".
 */
const BESIDE_OPEN: Partial<Record<Shape, Pose>> = { one: "stars", two: "candy", three: "bells", pinch: "classic" };

function poseOf([a, b]: readonly Hand[]): Pose | undefined {
  if (!a || !b) return;
  // MediaPipe sometimes reports one hand twice, in the same place.
  if (distance(a[9]!, b[9]!) < Math.max(size(a), size(b))) return;
  const [first, second] = [shapeOf(a), shapeOf(b)];
  if (!first || !second) return;
  if (first === second) return SAME[first];
  if (first === "open") return BESIDE_OPEN[second];
  if (second === "open") return BESIDE_OPEN[first];
}

/** Index finger up, the others folded. They may be loose, because the circle itself is the real test. */
function pointing(hand: Hand) {
  const [index, ...others] = reaches(hand);
  return raised(hand) && index! > STRAIGHT && others.every((r) => r < 1.1);
}

class HoldDetector {
  private pose: Pose | undefined;
  private since = 0;
  private seen = 0;
  private done = false;
  /** Where the hands were when the pinch took hold. */
  private start = { apart: 0, size: 1 };

  /** Call once per camera frame. */
  update(hands: readonly Hand[], time: number): Reading {
    const pose = poseOf(hands);
    const gap = time - this.seen > GAP;
    if (gap || (pose && pose !== this.pose)) {
      this.pose = pose;
      this.since = time;
      this.done = false;
    }
    if (!this.pose) return { progress: 0 };
    if (pose) this.seen = time;
    const progress = this.done ? 1 : Math.min(1, (this.seen - this.since) / (this.pose === "fist" ? FIST_HOLD : HOLD));
    const fired = !this.done && progress === 1 ? this.pose : undefined;
    if (fired) this.done = true;
    return { pose: this.pose, progress, fired, stretch: this.stretch(hands, pose, !!fired) };
  }

  private stretch([a, b]: readonly Hand[], pose: Pose | undefined, starting: boolean) {
    if (pose !== "pinch" || !this.done || !a || !b) return;
    const apart = distance(a[9]!, b[9]!);
    if (starting) this.start = { apart, size: (size(a) + size(b)) / 2 };
    return (apart - this.start.apart) / this.start.size;
  }

  reset() {
    this.pose = undefined;
    this.seen = 0;
  }
}

/** Adds up how far the fingertip's direction of travel turns. Works for circles and spirals of any size. */
class CircleDetector {
  private trail: Point[] = [];
  private heading: number | undefined;
  private turned = 0;
  private moved = 0;
  private seen = 0;

  /** Call once per camera frame. */
  update(hands: readonly Hand[], time: number): Reading {
    const last = this.trail.at(-1);
    const toLast = (hand: Hand) => (last ? distance(hand[8]!, last) : 0);
    const hand = hands.filter(pointing).sort((a, b) => toLast(a) - toLast(b))[0];
    if (!hand) {
      if (time - this.seen > GAP) this.reset();
      return { progress: 0 };
    }
    const tip = hand[8]!;
    const step = toLast(hand) / size(hand);
    // Further than a finger moves in one frame: this is another hand.
    if (step > 2 || time - this.seen > GAP || time - this.moved > PAUSE) this.reset();
    this.seen = time;
    if (!this.trail.length) {
      this.trail = [tip];
      this.moved = time;
    } else if (step > STEP) {
      this.follow(tip);
      this.moved = time;
    }
    const progress = Math.min(1, Math.abs(this.turned) / (TURNS * 2 * Math.PI));
    const reading: Reading = { pose: "circle", progress, trail: [...this.trail] };
    if (progress < 1) return reading;
    this.turned = 0; // keep circling for another
    return { ...reading, fired: "circle" };
  }

  private follow(tip: Point) {
    const last = this.trail.at(-1)!;
    const heading = Math.atan2(tip.y - last.y, tip.x - last.x);
    if (this.heading !== undefined) {
      const raw = heading - this.heading;
      const turn = Math.atan2(Math.sin(raw), Math.cos(raw));
      // A sharp corner is waving or scribbling, not a circle.
      this.turned = Math.abs(turn) > 2 ? 0 : this.turned + turn;
    }
    this.heading = heading;
    this.trail = [...this.trail.slice(-40), tip];
  }

  reset() {
    this.trail = [];
    this.heading = undefined;
    this.turned = 0;
  }
}

export class GestureDetector {
  private hold = new HoldDetector();
  private circle = new CircleDetector();

  /** Call once per camera frame. */
  update(hands: readonly Hand[], time: number): Reading {
    const circled = this.circle.update(hands, time);
    // A finger that is drawing isn't counting, even with the other hand open.
    if (circled.progress > 0.1 || circled.fired) {
      this.hold.reset();
      return circled;
    }
    const held = this.hold.update(hands, time);
    return held.pose ? held : circled;
  }

  reset() {
    this.hold.reset();
    this.circle.reset();
  }
}
