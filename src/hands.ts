// The camera panel: shows you, finds your hands with MediaPipe, and reports what they are doing.
// MediaPipe Hands is loaded by index.html. The video is analysed in this page and never uploaded.
import { distance, GestureDetector, type Hand, type Point, type Reading } from "./gestures";

type Results = { multiHandLandmarks: Point[][] };
declare const Hands: new (config: { locateFile(file: string): string }) => {
  setOptions(options: Record<string, number>): void;
  onResults(listener: (results: Results) => void): void;
  send(input: { image: HTMLCanvasElement }): Promise<void>;
};
const CDN = "https://cdn.jsdelivr.net/npm/@mediapipe/hands@0.4.1675469240/";

const WIDTH = 540;
const HEIGHT = 960;
/** Dots are drawn this many pixels wide, on a grid of the same size. */
const PIXEL = 6;
const FINGERS = [
  [0, 1, 2, 3, 4],
  [0, 5, 6, 7, 8],
  [5, 9, 10, 11, 12],
  [9, 13, 14, 15, 16],
  [13, 17, 18, 19, 20],
  [0, 17],
];

export type CameraState = "off" | "starting" | "on";
type Hooks = {
  state(state: CameraState): void;
  reading(reading: Reading, hands: number): void;
  failed(error: Error): void;
};

export class HandCamera {
  private stream: MediaStream | undefined;
  private tracker: InstanceType<typeof Hands> | undefined;
  private video = document.createElement("video");
  private view: CanvasRenderingContext2D;
  /** The part of the video you can see, mirrored. Tracking uses exactly this, so hands off screen never count. */
  private input = document.createElement("canvas").getContext("2d")!;
  private detector = new GestureDetector();

  constructor(
    canvas: HTMLCanvasElement,
    private hooks: Hooks,
  ) {
    this.view = canvas.getContext("2d")!;
    for (const { canvas } of [this.view, this.input]) {
      canvas.width = WIDTH;
      canvas.height = HEIGHT;
    }
    this.video.muted = true;
    this.video.playsInline = true;
  }

  async start() {
    if (this.stream) return;
    if (typeof Hands === "undefined") {
      throw new Error("Hand tracking could not load. Check your internet connection and reload the page.");
    }
    this.hooks.state("starting");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
      });
      this.stream = stream;
      stream.getVideoTracks()[0]!.addEventListener("ended", () => {
        if (this.stream !== stream) return;
        this.stop();
        this.hooks.failed(new Error("The camera was disconnected."));
      });
      this.video.srcObject = stream;
      await this.video.play();
      if (!this.tracker) {
        this.tracker = new Hands({ locateFile: (file) => CDN + file });
        this.tracker.setOptions({
          maxNumHands: 2,
          modelComplexity: 1,
          minDetectionConfidence: 0.7,
          minTrackingConfidence: 0.6,
        });
        this.tracker.onResults((results) => this.onResults(results));
      }
      this.watch(stream).catch((error: Error) => {
        this.stop();
        this.hooks.failed(new Error(`Hand tracking stopped: ${error.message}`));
      });
    } catch (error) {
      this.stop();
      const { name } = error as Error;
      if (name === "NotAllowedError") {
        throw new Error("The camera is blocked. Allow it from the icon in the address bar, then start it again.");
      }
      if (name === "NotFoundError") throw new Error("No camera found. Plug one in, then start it again.");
      throw error;
    }
  }

  stop() {
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = undefined;
    this.video.srcObject = null;
    this.detector.reset();
    this.view.clearRect(0, 0, WIDTH, HEIGHT);
    this.hooks.state("off");
  }

  private async watch(stream: MediaStream) {
    let seen = -1;
    let ready = false;
    while (this.stream === stream) {
      if (this.video.currentTime !== seen) {
        seen = this.video.currentTime;
        this.copyFrame();
        await this.tracker!.send({ image: this.input.canvas });
        if (!ready && this.stream === stream) this.hooks.state("on");
        ready = true;
      }
      await new Promise(requestAnimationFrame);
    }
  }

  private copyFrame() {
    const { videoWidth, videoHeight } = this.video;
    const zoom = Math.max(WIDTH / videoWidth, HEIGHT / videoHeight);
    const w = videoWidth * zoom;
    const h = videoHeight * zoom;
    this.input.setTransform(-1, 0, 0, 1, WIDTH, 0);
    this.input.drawImage(this.video, (WIDTH - w) / 2, (HEIGHT - h) / 2, w, h);
  }

  private onResults({ multiHandLandmarks }: Results) {
    if (!this.stream) return;
    // MediaPipe gives positions from 0 to 1 on both axes. Use pixels, so distances match in every direction.
    const hands = multiHandLandmarks.map((points): Hand => points.map(({ x, y }) => ({ x: x * WIDTH, y: y * HEIGHT })));
    this.view.drawImage(this.input.canvas, 0, 0);
    this.view.fillStyle = "rgb(0 0 0 / 0.35)";
    this.view.fillRect(0, 0, WIDTH, HEIGHT);
    // The hand on the left is pink and the one on the right is blue, whichever hands they are.
    const sorted = [...hands].sort((a, b) => a[9]!.x - b[9]!.x);
    sorted.forEach((hand, i) => {
      const pink = sorted.length === 1 ? hand[9]!.x < WIDTH / 2 : i === 0;
      this.drawHand(hand, pink ? "#ff5cd6" : "#38d9ff");
    });
    const reading = this.detector.update(hands, performance.now());
    this.drawTrail(reading.trail ?? []);
    this.hooks.reading(reading, hands.length);
  }

  private dot(x: number, y: number, size: number) {
    const snap = (n: number) => (Math.round(n / PIXEL) - (size - 1) / 2) * PIXEL;
    this.view.fillRect(snap(x), snap(y), size * PIXEL - 1, size * PIXEL - 1);
  }
  private line(a: Point, b: Point, size: number) {
    const steps = Math.ceil(distance(a, b) / (PIXEL * 2)) || 1;
    for (let k = 0; k <= steps; k++) this.dot(a.x + ((b.x - a.x) * k) / steps, a.y + ((b.y - a.y) * k) / steps, size);
  }

  /** The circle being drawn, fading towards its start. */
  private drawTrail(trail: readonly Point[]) {
    const { view } = this;
    view.save();
    view.shadowColor = "#9b6bff";
    view.shadowBlur = 18;
    view.fillStyle = "#fff";
    trail.slice(1).forEach((to, i) => {
      view.globalAlpha = (i + 2) / trail.length;
      this.line(trail[i]!, to, 2);
    });
    view.restore();
  }

  private drawHand(hand: Hand, color: string) {
    const { view } = this;
    view.save();
    view.shadowColor = color;
    view.shadowBlur = 18;
    view.fillStyle = color;
    for (const finger of FINGERS) {
      finger.slice(1).forEach((to, i) => this.line(hand[finger[i]!]!, hand[to]!, 1));
    }
    view.fillStyle = "#fff";
    for (const { x, y } of hand) this.dot(x, y, 3);
    view.restore();
  }
}
