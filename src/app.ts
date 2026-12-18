// Connects the page, the ASCII tree, the real lights and the hand camera.
import { hsl, type RGB } from "./color";
import { effects, type EffectId } from "./effects";
import type { Pose, Reading } from "./gestures";
import { HandCamera, type CameraState } from "./hands";
import { GoveeLight, SERVICE } from "./light";
import { LIGHT_UP, startTree } from "./tree";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const button = (id: string) => $<HTMLButtonElement>(id);
const slider = $<HTMLInputElement>("brightness");

const tree = startTree($<HTMLCanvasElement>("tree"), $("stage"));
const EFFECTS = Object.keys(effects) as EffectId[];
const POSES: Pose[] = ["open", "fist", "circle", "w", "pinch", ...EFFECTS];
/** How much brightness changes, in percent, for each hand size the hands move apart. */
const STRETCH = 60;

let light: GoveeLight | undefined;
let connecting = false;
let on = false;
/** Undefined means white. */
let hue: number | undefined;
/** The effect that is running, if any. It replaces the color until it stops. */
let effect: EffectId | undefined;
let brightness = 100;
let cameraState: CameraState = "off";

/** LEDs look best fully saturated. A screen needs the same colour lighter to look lit. */
const ledColor = (): RGB => (hue === undefined ? [255, 255, 255] : hsl(hue, 1, 0.5));
const screenColor = (): RGB => (hue === undefined ? [255, 255, 255] : hsl(hue, 1, 0.66));

function render() {
  document.body.classList.toggle("lit", on);
  document.body.style.setProperty("--light", `rgb(${(effect ? effects[effect].comets[0] : screenColor()).map(Math.round)})`);
  $("state").textContent = on ? "on" : "off";
  button("open").setAttribute("aria-pressed", String(on));
  button("fist").setAttribute("aria-pressed", String(!on));
  button("circle").disabled = !on;
  button("w").disabled = !on;
  for (const id of EFFECTS) {
    button(id).disabled = !on;
    button(id).setAttribute("aria-pressed", String(id === effect));
  }
  slider.disabled = !on;
  slider.value = String(brightness);
  $("pinch").style.setProperty("--level", String(brightness / 100));
  $("percent").textContent = `${brightness}%`;

  $("link").dataset.state = light ? "on" : connecting ? "busy" : "off";
  $("link").textContent = light ? light.name : connecting ? "Connecting…" : "Not connected";
  button("connect").textContent = light ? "Disconnect" : "Connect Bluetooth";
  button("connect").classList.toggle("quiet", !!light);
  button("connect").disabled = connecting;

  $("camera").dataset.state = cameraState;
  button("start").disabled = cameraState === "starting";
  button("start").textContent = cameraState === "starting" ? "Starting…" : "Start camera";
}

function message(text = "") {
  $("message").textContent = text;
  $("message").hidden = !text;
}
async function attempt(action: () => Promise<void> | void) {
  message();
  try {
    await action();
  } catch (error) {
    message((error as Error).message);
  }
  render();
}

// ---------- lights ----------
/** Puts the real tree in the given state. Color and brightness only go out while it is on. */
async function sync(target: GoveeLight | undefined, power: boolean) {
  await target?.setPower(power);
  if (!power) return;
  await target?.setBrightness(brightness);
  if (effect) await target?.playScene(effects[effect].scene);
  else await target?.setColor(ledColor());
}

/** The lights on screen only switch once the command has gone out to the real one. */
async function switchLights(next: boolean) {
  if (next !== on) await sync(light, next);
  else await light?.setPower(next);
  on = next;
  tree.setPower(on);
}

/** A random hue, clearly different from the last one. Skips the greens, which vanish against the tree. */
function nextHue(last = Math.random() * 360) {
  const green = { from: 95, width: 70 };
  const others = 360 - green.width;
  const spot = last < green.from ? last : last - green.width;
  const next = (spot + others + 65 + Math.random() * (others - 130)) % others;
  return next < green.from ? next : next + green.width;
}

async function changeColor(next: number | undefined) {
  if (!on) return;
  hue = next;
  effect = undefined;
  // Both trees change together, so don't wait for the real one to finish.
  tree.setColor(screenColor());
  render();
  await light?.sweepColor(ledColor(), LIGHT_UP * 1000);
}

async function startEffect(next: EffectId) {
  if (!on || next === effect) return;
  effect = next;
  tree.setEffect(effects[effect]);
  render();
  await light?.playScene(effects[effect].scene);
}

// Hands and the slider move faster than Bluetooth can send, so only the newest value goes out.
let sending = false;
async function changeBrightness(percent: number) {
  const next = Math.max(1, Math.min(100, Math.round(percent)));
  if (!on || next === brightness) return;
  brightness = next;
  tree.setBrightness(brightness);
  render();
  if (sending) return;
  sending = true;
  try {
    for (let sent = 0; light && sent !== brightness; ) {
      sent = brightness;
      await light.setBrightness(sent);
    }
  } finally {
    sending = false;
  }
}

async function connect() {
  if (!navigator.bluetooth) throw new Error("This browser has no Web Bluetooth. Use Chrome or Edge on a computer.");
  connecting = true;
  render();
  try {
    const device = await navigator.bluetooth.requestDevice({
      filters: ["Govee", "ihoment", "GBK"].map((namePrefix) => ({ namePrefix })),
      optionalServices: [SERVICE],
    });
    light = await GoveeLight.connect(device, {
      log: console.log,
      disconnected: () => {
        if (light) message("The lights disconnected. Only the tree on screen will change until you connect again.");
        light = undefined;
        render();
      },
    });
    // Start in step: the real tree takes the state shown on screen.
    await sync(light, on);
  } catch (error) {
    if ((error as Error).name !== "NotFoundError") throw error; // NotFoundError: the picker was closed
  } finally {
    connecting = false;
  }
}
function disconnect() {
  const old = light;
  light = undefined; // cleared first, so this doesn't count as losing the connection
  old?.disconnect();
}

const actions: Record<Exclude<Pose, "pinch">, () => Promise<void>> = {
  open: () => switchLights(true),
  fist: () => switchLights(false),
  circle: () => changeColor(nextHue(hue)),
  w: () => changeColor(undefined),
  // A hand sign only ever starts its effect. Repeating it changes nothing, unlike clicking the card again.
  stars: () => startEffect("stars"),
  candy: () => startEffect("candy"),
  bells: () => startEffect("bells"),
  classic: () => startEffect("classic"),
};
button("connect").addEventListener("click", () => attempt(() => (light ? disconnect() : connect())));
for (const pose of ["open", "fist", "circle", "w"] as const) {
  button(pose).addEventListener("click", () => attempt(actions[pose]));
}
// Clicking the running effect stops it and goes back to the last color.
for (const id of EFFECTS) {
  button(id).addEventListener("click", () => attempt(() => (id === effect ? changeColor(hue) : startEffect(id))));
}
slider.addEventListener("input", () => attempt(() => changeBrightness(Number(slider.value))));

// ---------- hands ----------
let pinchedAt = brightness;
let circledAt = -Infinity;

function hint({ pose, progress }: Reading, hands: number) {
  if (!on && pose && pose !== "open" && pose !== "fist") return "Turn the lights on first";
  if (performance.now() - circledAt < 1200) return "New color";
  if (pose === "circle") return progress < 0.1 ? "Draw circles with your finger" : "Keep circling";
  if (pose && progress < 1) return "Hold still";
  if (pose === "open") return "Lights on";
  if (pose === "fist") return "Lights off";
  if (pose === "w") return "White";
  if (pose === "stars") return "Stars";
  if (pose === "candy") return "Candy cane";
  if (pose === "bells") return "Bells";
  if (pose === "classic") return "Classic";
  if (pose === "pinch") return `Brightness ${brightness}%`;
  if (hands === 0) return "Raise both hands";
  if (hands === 1) return "Show your other hand";
  return "Make a sign with both hands";
}

const camera = new HandCamera($<HTMLCanvasElement>("view"), {
  state(state) {
    cameraState = state;
    if (state !== "on") for (const pose of POSES) $(pose).style.removeProperty("--hold");
    $("hint").textContent = state === "on" ? "Raise both hands" : "";
    render();
  },
  reading(reading, hands) {
    const { fired, stretch } = reading;
    if (fired === "circle" && on) circledAt = performance.now();
    if (fired === "pinch") pinchedAt = brightness;
    else if (fired) void attempt(actions[fired]);
    if (stretch !== undefined) {
      changeBrightness(pinchedAt + stretch * STRETCH).catch((error: Error) => message(error.message));
    }
    for (const pose of POSES) {
      const usable = on || pose === "open" || pose === "fist";
      $(pose).style.setProperty("--hold", String(usable && reading.pose === pose ? reading.progress : 0));
    }
    const text = hint(reading, hands);
    if ($("hint").textContent !== text) $("hint").textContent = text;
  },
  failed: (error) => message(error.message),
});
button("start").addEventListener("click", () => attempt(() => camera.start()));
button("stop").addEventListener("click", () => attempt(() => camera.stop()));

render();
