Build an animated ASCII Christmas tree as ONE self-contained HTML file. No libraries, no images, no fonts to download, no network requests: one `<canvas>`, plain JavaScript, and sound synthesized live with the Web Audio API. It plays by itself like a 12-second short film (no camera, no interaction beyond one tap to start) and will be screen-recorded in portrait.

Write the complete file. Do not leave TODOs or placeholders.

## The one rule

Everything visible is a text character sitting on a fixed grid. The only thing you may paint is the background gradient. No drawn circles, lines, shadows, radial gradients or glow sprites. No words on screen during the film (no "Merry Christmas", no year, no labels).

## Canvas and character grid

- Portrait stage, 9:16. `PW = min(windowWidth, windowHeight * 9/16)`, full window height, centred horizontally. Everything is sized from PW, never from the window width.
- 124 columns across PW. Cell width `CW = PW / 124`, cell height `CH = CW * 1.62`, rows = `floor(H / CH)`. Cells are not square: keep `AR = CW / CH` and multiply every vertical distance by it, or circles become tall ovals.
- Font: bold `Geist` at about `0.95 * CH`, each glyph centred in its cell. Cap devicePixelRatio at 2. Re-layout on resize.
- If the window is wider than the stage, extend the same grid and background left and right. Only snow and the edges of the floor disc live out there.
- Every frame: clear three arrays (char, colour, depth) of size cols × rows. All drawing goes through `put(x, y, char, colour, z)`, which writes only if `z >=` the depth already stored in that cell. At the end, one `fillText` per non-empty cell onto an offscreen canvas, then draw that canvas onto the visible one.
- Glow, the only two ways allowed:
  1. Bloom made from the characters themselves: draw the offscreen character layer over the frame two more times with `globalCompositeOperation = 'screen'` and a canvas blur filter (about 0.6% of PW at alpha 0.4, then about 2% of PW at alpha 0.12).
  2. Halos: around a bright source, sprinkle `+` (near), `:` (mid), `.` (far) into EMPTY cells only, with probability falling off with distance, chosen by a position hash that re-rolls about 9 times per second so the halo shimmers. Never overwrite an occupied cell with a halo character.

## Scene geometry

Rows as a fraction of total rows: floor (centre of the stage disc) at 0.845, tree base at 0.698, tree tip at 0.273, star two rows above the tip. Tree maximum radius is `0.32 * 124` columns. The top quarter of the frame stays empty except for snow.

Projection for anything on the tree, given height `f` (0 = base, 1 = tip), radius `r` and angle `a`:
`phi = a + rot`, `x = cx + r * sin(phi)`, depth `z = r * cos(phi)`, `y = baseRow - f * treeHeight + droop + z * tilt`, with `tilt ≈ 0.17 * AR` (camera looks slightly down). `rot = t * 0.5` radians, computed from the clock every frame, never accumulated frame by frame.

## Timeline (seconds)

No two effects start at the same moment; each one hands off to the next.

| When | What |
|---|---|
| always | Snow falling |
| 0.05 – 0.39 | A point of light drops from above onto the floor |
| 0.39 – 1.4 | It lands; a golden stage disc spreads out along the ground |
| 1.05 – 1.5 | Trunk stacks up row by row |
| 1.2 – 1.8 | A bright dot sweeps one full circle around the trunk, leaving a ring of light |
| 1.8 – 6.15 | The ring climbs and the tree grows under it |
| 5.27 – 6.17 | The ring closes into a point at the tip and opens into the star |
| 5.95 – 8.95 | Two lights spiral down from the star; the tree's lights switch on as they pass |
| 9.0 – 10.5 | Five gifts pop up one after another |
| 10.55 – 11.95 | A white reindeer grows out of the centre of the tree, already running |
| after | Hold: tree keeps turning, lights twinkle, deer keeps running, snow keeps falling |

Growth front: `g = clamp((t - 1.8) / 4.35)`, `F = easeInOut(g) * 1.12` where easeInOut uses power 1.5. A tree point is visible once `F >=` its height `f`. The 1.12 overshoot means the tip is reached shortly before the star begins.

## Elements

**Snow.** About 230 `+` characters in near-white `rgba(248,250,255,a)`, alpha from 0.22 (far) to 1.0 (near), each with its own slow speed (1.5% to 5% of screen height per second) and a very small sideways sway. Lowest depth: behind everything. Present from the first frame, including the start screen.

**Falling light.** A warm white head (`@`) with a 22-cell vertical tail (`#` then `|`, fading), accelerating downward for 0.34 s.

**Stage disc.** A flat ellipse on the ground: horizontal radius `0.8 * 124` columns (it runs off both sides of the portrait stage on purpose, so it reads as a floor), vertical radius = that × AR × 0.28. Pale gold, `hsl(46, 16–34%, …)`. It spreads from the centre outward in 1 s with a bright leading edge. Its surface carries a pattern that rotates with the tree: double rim, 16 arched petals, a solid ring, an 8-spoke snowflake, an inner ring. Pattern cells are clearly brighter (lightness ~56–70%) and almost fully filled (`#`, `=`, `+`); plain surface is dimmer (~28–42%), about 70% filled with `-`. On impact: three thick rings of `#` race outward along the ground and a burst of about 80 sparks (`*` → `+` → `.`) arcs up and falls back, all gone within 1 s. Afterwards: a slow light sweep around the disc, a pulse travelling outward from the trunk, and a few gold motes rising from the rim.

**Trunk.** Very dark warm brown, `hsl(20, 46%, 2–15%)`, glyphs `# 8 % @`, about 7 to 10 columns wide and flared at the bottom, shaded as a cylinder (brightest left of centre, near black at the edges). Rises at constant speed; the top two rows are slightly lighter while it grows. Stops under the foliage.

**Tree.** A point cloud generated ONCE at load with a seeded random generator (so it is identical on every run): about 150,000 body points plus 5,000 light points. Reduce the count only if you cannot hold a smooth frame rate.
- Six tiers. The bottom one is clearly the widest; relative radii about 1.08, 0.80, 0.62, 0.46, 0.32, 0.19; tier heights shrink toward the top. Inside a tier the radius narrows toward its top.
- Each tier's edge is scalloped into big branch lobes of uneven length (about 13 lobes on the bottom tier down to 6 on the top), each lobe with its own brightness and droop. Outer points droop downward so every tier is a skirt, not a cone.
- About 30% of points are a dark core filling the gaps. The rest are placed on four rings of branches per tier, denser toward the outside.
- Shading per point: brighter toward the branch tip, darker near the trunk; the upper part of each tier is pushed very dark (it sits in the shadow of the tier above); fine light/dark streaks along the angle so individual branches show when it turns. One directional light from the LEFT: left side bright, centre mid green, right side dark, with a soft falloff past the terminator.
- Glyphs: only `8 & % # @`, one dominant glyph per brightness band from dark to bright (`8`, `&`, `%`, `#`, `@`) with an occasional neighbour mixed in. Freshly grown cells are `#`.
- Colour: green, hue about 150 with a small per-character jitter, saturation 72% down to 50%, lightness 4% (shadow) up to 70% (lit). Frost: outer tips of each tier on the lit side blend to a slightly warm white `hsl(46, 4%, 97%)`, in clumps, not everywhere.
- Growth: branches extend outward from the trunk over a short distance behind the growth front. New foliage first appears as plain deep green; frost and highlights fade in about a second later.
- Red baubles: 2 to 5 per tier hanging under the rim, each a 3×2 block (`@@@` over `@O@`) in `hsl(354, 80%, …)` with one near-white `*` highlight. Each drops into place with a small overshoot just after the growth front passes it.
- A very rare white `*` sparkle flickers on the body.

**Growth ring.** Rides just ahead of the growth front. Four concentric rings of `#`: the innermost near white and stacked three rows high, fading upward; the outer ones rainbow (hue varies around the ring and with time), each fainter. Radius = tree width at that height × 1.14 plus 2 columns; it counter-rotates and pulses. Entrance: a white `@` dot starts behind the trunk and sweeps one full turn in 0.6 s; the ring exists only where the dot has already passed. While climbing: ripples of `:` and `.` expand outward, about 54 pastel sparks (`*` → `+` → `.`) fly out and fall, and small sparkles rise through the centre. When `F` reaches 0.96 the ring shrinks to a point at the tip within about 0.2 s.

**Star.** Champagne gold, `hsl(44, 66%, 70–80%)`, never saturated yellow. First a small dot (`#@#`), then the core grows to three rows (`  ###  ` / `##@@@##` / `  ###  `) and eight rays extend from the centre: four long (about 13 cells) and four diagonal at half length, drawn with `-`, `|`, `/`, `\`, ending in `.` or `:`. Between them eight short dotted rays turn slowly. Sixteen pastel `+`/`*` points orbit at radius 11. It breathes slowly and gives one soft glint every 3.6 s.

**Lights and the two spiralling comets.**
- Light points sit only along the bottom rim of each tier, following its droop. About 87% form a rainbow string whose hue changes along the angle; about 13% form a gold string just inside it. Remove about a quarter of the segments so the strings have gaps.
- Hue ramp for the rainbow string, interpolated in this order: 318, 282, 228, 190, 150, 56, 38, then back down the same list to 318 (pink → violet → blue → cyan → mint → pale yellow → gold → and back).
- Lights do NOT exist before the star. Two comets start at the tip on opposite sides and wind 4 full turns down to the floor in 3 s, at radius = tree width × 1.1. A light turns on only when a comet's helix has passed both its height and its angle; it flashes bright as it is hit, then twinkles. Lit glyphs: `@ o * 0`, saturation 100%, lightness about 55–64%.
- Comet head: a small cluster of `@` (white centre, saturated colour around it) with four short twinkling rays of `-` and `|`. Tail: about 110 samples along the path, `#` → `*` → `+` → `.`; the first 40% hugs the path and is two cells thick near the head, the rest loosens and drifts downward. Hue runs along the tail as a rainbow and shifts with time. The tail fades out before the floor; the disc flashes once when the comets land.
- After a tier is lit, the outermost tips of its lowest branches take on the colour of the nearby lights.



## Traps to avoid

- Painted glow. Any `arc`, `createRadialGradient` or `shadowBlur` breaks the look. Glow is characters plus the bloom of the character layer, nothing else.
- Character soup. Using many different glyphs for the tree body turns it into noise. Five glyphs, one dominant per brightness band.
- A white or grey tree. In the first two seconds the viewer must recognise a GREEN Christmas tree; frost comes later and only on lit outer tips.
- Flat cone. Without the dark band at the top of each tier, the scalloped lobes and the left-side light, the six tiers merge into one triangle and the rotation becomes invisible. Upper tiers are small, so give them fewer, deeper lobes with stronger contrast.
- Loud yellow. Fully saturated yellow reads as glare. Shift yellow and gold lights toward amber (hue about 38–50, saturation about 66%, slightly lower lightness).
- Hue ramp through red. Do not wrap the light colours around the full colour wheel; go from pink to gold and back the same way.
- Lights on too early. No lit lights before the comets pass.
- Overlapping starts. Check the timeline table: one thing begins, finishes most of its motion, then the next begins.
- Frame-rate dependent motion. Derive every position from the clock `t`, not from per-frame increments, so it looks the same at 30 and 120 fps.
- Square-cell maths. Forgetting `AR` makes the disc, the ring and the star rays the wrong shape.
- Per-frame garbage. Generate the point clouds once into typed arrays; in the frame loop only project and `put`.
- Audio clicks and spikes. Do not combine `setValueCurveAtTime` with other scheduled changes on the same parameter over the same time range. Use band-pass, not high-pass, for short noise grains. Every envelope starts from 0 and ends with an exponential ramp to 0.0001 before `stop()`.
- Silent first play. Create or resume the AudioContext inside the user's click handler, and if the context is not yet running when a cue is due, skip the cue instead of queuing it.
- JavaScript comments: never put a `//` comment in the middle of a line that has code after it.

## Before you answer, check

1. The file runs by double-click with no console errors and no network requests.
2. Pausing on any frame shows only characters on the gradient.
3. The order on screen matches the timeline table, and every step has its sound.
4. On a 1080×1920 window nothing important is cut off: star, tree, gifts and deer all sit inside the middle 80% of the width.