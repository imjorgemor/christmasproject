# Christmas tree

Controls a Govee H6870 light string from Chrome over Bluetooth, with buttons or with your hands: on, off, color, brightness and effects. An ASCII tree on the page mirrors the real one. No cloud or Govee account involved.

```sh
bun install
bun start        # http://localhost:3000
bun run check    # type check
```

Close the Govee app on your phone before connecting: the lights probably accept one Bluetooth connection at a time. On connecting, the real tree takes the state shown on screen.

## Hand control

| Hands | Lights |
|---|---|
| Both open | On |
| Both in fists | Off |
| Draw circles with one finger of one hand | New random color |
| Both in a W: three fingers up, thumb over the little finger | White |
| One open, the other with 1, 2 or 3 fingers up | Stars, Candy cane or Bells |
| One open, the other in an OK sign | Classic |
| Both pinched, then move them apart or together | Brighter or dimmer |

Shapes need both hands raised and held for 0.7 seconds (1.1 for fists). Thumbs never count as fingers. A new color takes one and a half turns in one direction; keep circling for another.

A new color runs along the string in 1.5 seconds, in step with the tree on screen. If it runs the opposite way on your tree, change `SWEEP_FROM` in `src/light.ts`. Color and brightness only work while the lights are on. To make the shapes more or less sensitive, change the numbers at the top of `src/gestures.ts`. `STRETCH` in `src/app.ts` sets how fast the brightness moves.

Hand tracking is MediaPipe Hands, loaded from a CDN, so it needs an internet connection. The video stays in the browser.

## Effects

Stars, Candy cane, Bells and Classic run until you pick a color or choose the same effect again. On the real tree they are Govee's own "Stars B", "Candy Cane B", "Christmas Bell B" and "Classic Christmas", which the lights run by themselves on all 250 LEDs. The ASCII tree draws its own version of each.

Both live in `src/effects.ts`. If Candy cane or Bells moves the wrong way on your tree, change its `DIRECTION` there. The lights work out left, right, up and down from the tree shape set up in the Govee app.

## Layout

| File | Job |
|---|---|
| `src/app.ts` | Connects the page, the tree, the lights and the camera |
| `src/tree.ts` | The ASCII tree and the snow |
| `src/hands.ts` | The camera panel and hand tracking |
| `src/gestures.ts` | Recognises the hand shapes |
| `src/effects.ts` | The moving effects |
| `src/color.ts` | Color helpers |
| `src/light.ts` | Bluetooth connection and commands |
| `src/protocol.ts` | Builds the packets |
| `src/crypto.ts` | Encryption the H6870 requires |
| `src/timer.ts` | Timers that keep running in a background tab |

Protocol details come from [wavefront](https://github.com/justinmahood/wavefront) (MIT).
