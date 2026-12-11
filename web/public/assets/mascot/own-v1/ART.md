# The V, chat mascot (asset own-v1)

Own art, hand-built for this project. No third-party art. It is the chat mascot only. It is not the header mark: the header
lockup is a split, two-colour, sharp-cornered V. This one is a single rounded V in one colour, with a face and line-drawn limbs.

Files:
- `v.svg`: the whole character. One rig, its styles inside, seven states plus the foot tap variant.
- `manifest.json`: validates against `contracts/mascot.schema.json`.
- `ART.md`: this note.

## 1. Two ways to use the file

1. Inline (the right way for the chat). Put the `<svg class="vm">` element in the page and set attributes on it. Poses then
   change with short moves, and the page theme colours it. When inlining, remove the eight empty `<g class="vm-mark">`
   elements and the `<title>` (their ids would repeat), and set `aria-label` from `manifest.alt[state]`.
2. As a file: `v.svg#asleep`, `v.svg#thinking-foot-tap` and so on, in an `<img>`. The fragment picks the state through
   `:target`. The file then uses its own fallback colours (light, or dark with `prefers-color-scheme: dark`). There is no
   move between states in this mode, and no aim. With no fragment it shows the awake, neutral pose.

## 2. What the machine toggles (inline)

All on the `svg.vm` element:

| What | How |
|---|---|
| State | `data-state="asleep"`, `waking`, `listening`, `thinking`, `highlighting`, `done` or `error` |
| Foot tap variant | `data-state="thinking"` plus `data-variant="foot_tap"`. Remove the attribute for the head scratch |
| Aim | `style.setProperty('--vm-aim', '<n>deg')` while `highlighting`. It is an offset from the rest pose, which points 45 degrees below level, down and to the left. 0 or not set is the rest pose. +45 is level left, -45 is straight down. Clamp to plus or minus 45 (`aim.max_angle_deg`). The file clamps it too. See section 6 for the sum |
| Point right | `data-point="right"` while `highlighting`. The figure mirrors, so the rest pose is 45 degrees down and to the right. Default is left |
| Still frame | `data-motion="off"` stops every loop and every move. `prefers-reduced-motion: reduce` does the same with no attribute |

Everything else is CSS inside the file. Class names, for tests and for reading: stage `vm-stage`, root `vm-root`, body `vm-body`,
joints `vm-j` with `vm-sl vm-el vm-sr vm-er` (shoulders and elbows, left and right as seen on screen), `vm-hl vm-kl vm-hr vm-kr`
(hips and knees), `vm-fr` (right foot). Lines `vm-seg` (`vm-a1 vm-a2 vm-l1 vm-l2`), `vm-foot`, `vm-hand`, `vm-finger`. Face
`vm-eye vm-white vm-pupil vm-lid vm-smile vm-brow`. Marks `vm-fx-pulse vm-fx-scratch vm-fx-tap vm-fx-aim vm-fx-wave`.

## 3. The states

| State | The still frame shows | Motion | Keyframes | Time |
|---|---|---|---|---|
| `asleep` | Just the V with two closed-eye lines. No limbs. This is the chat button | The body breathes, scale 1 to 1.025 and back | `vm-breathe` | loop, 6400 ms (`--cycle-breathe`) |
| `waking` | Eyes half open, arms and legs partly drawn, no hands or feet yet | Lines draw on, upper then lower, then hands and feet appear and the eyes open. Ends in the neutral pose | `vm-draw`, `vm-pop`, `vm-open` | once, done at 390 ms |
| `listening` | One hand cupped to the ear, two sound arcs, eyes toward the sound | The arcs fade in, hold, drift out, then rest | `vm-pulse` | loop, 2400 ms (`--cycle-calm`) |
| `thinking` | Hand on the head with three scratch marks, eyes up, other hand on the hip | Two slow scratches of the forearm, 240 ms each way, then rest | `vm-scratch` | loop, 2400 ms |
| `thinking` + `foot_tap` | Both hands on hips, one toe lifted, two tap marks | Two taps of the foot, then rest | `vm-tap` | loop, 2400 ms |
| `highlighting` | One arm out with a pointing finger and two small sparks at the tip, all 45 degrees below level, down and to the left, toward the graph. The eyes look the same way | The arm moves there (pose move), then the sparks appear | `vm-spark` | once, done at 390 ms. The machine holds 1200 ms |
| `done` | Both arms up, happy arc eyes, small wave marks | Arms go up, then one slow wave of both forearms, out and back | `vm-wave` | once, done at 1000 ms |
| `error` | Open hands held low, eyes down, soft brows, a 4 degree bow. Sorry, not cross. No red | The pose move only | none | once, done at 240 ms. Stays until the next input |

Moving between any two states is a transition on the joints and switches: 240 ms for joints and line draw (`--dur-move`),
200 ms for the eyes (`--dur-base`), 150 ms for fades (`--dur-fast`). Going to `asleep` from any state folds the limbs back
the same way.

`duration_ms` in the manifest: for a loop it is one full cycle. For a one-shot state it is how long the machine waits before
its default next step (waking 400, highlighting 1200, done 1000), or the settle time when there is no next step (error 400).

Highlighting goes straight to thinking (next send) or listening (next mic) on the next input, not through `done`, so the input is not swallowed.

## 4. Timing rules kept

- Loops: one short move, then rest. A full cycle is a `--cycle-*` token, 2400 ms or 6400 ms. Nothing loops faster than 2000 ms.
- One-shot moves: every animation and transition lasts 150 to 400 ms. Delays between them are also motion tokens.
- The wave runs twice at 400 ms (out and back). It is a counted repeat, not a loop.
- Only `transform`, `opacity` and `stroke-dashoffset` are animated.
- Still frames: with reduced motion or `data-motion="off"` each state shows the frame in the table. The pose still changes
  between states, with no move.

## 5. Tokens the file reads

Set these on the page and the file follows. Each has a fallback inside `v.svg` (section 1 of its style block, the only place
with raw values), so the file also works alone.

- Colour: `--vm-body --vm-edge --vm-edge-w --vm-round --vm-ink --vm-white --vm-pupil --vm-hand --vm-limb-w`.
  Lines on the body (closed eyes, happy eyes, brows) use `--vm-pupil`, so they stay dark on the violet in both themes.
- Motion: `--dur-fast --dur-base --dur-move --dur-slow --cycle-calm --cycle-breathe --ease-standard --ease-out --ease-linear`.
- Set by the machine: `--vm-aim`. Inside the file it becomes `--aim` (the clamped value), which turns the shoulder and the pupils.
- Forced colours: body and lines use `CanvasText`, eye whites and hands use `Canvas`.

## 6. Geometry

- View box `0 -6 160 160`, square. Sizes in the manifest are square pixel sizes. 48 is the smallest that still reads.
  All eight fragments sit inside the square in their rest pose, so `<img>` use does not clip. The pointing arm stays inside
  the square over the whole aim range.
- `hand_anchor_permille` (102, 626) is the fingertip in the highlighting rest pose (no aim set), as a share of the square.
  It is the end of the finger line with its round cap. Measured in a browser.
- The pointing arm turns about the shoulder pivot, at (297, 431) permille. The line from the pivot to the fingertip is 45
  degrees below level in the rest pose (measured 44.99), level at +45 and straight down at -45.

### How the machine turns a node position into `--vm-aim`

All in screen pixels. `r` is the svg's `getBoundingClientRect()`, `(nx, ny)` is the centre of the highlighted node.

1. Pivot: `sx = r.left + r.width * 297 / 1000`, `sy = r.top + r.height * 431 / 1000`.
2. Angle below level, from the pivot to the node: `below = atan2(ny - sy, sx - nx)` in degrees. 0 is level left, 90 is
   straight down.
3. Offset: `aim = 45 - below`, clamped to minus 45 and plus 45 (`aim.max_angle_deg`). Set `--vm-aim` to `aim` in `deg`.
4. Node position not known: do not set `--vm-aim` (or remove it). The arm rests at 45 degrees down-left.

Graph on the other side: set `data-point="right"`. The figure mirrors, so the rest pose is 45 degrees down-right. Use the
mirrored pivot, `sx = r.left + r.width * (1000 - 297) / 1000`, and `below = atan2(ny - sy, nx - sx)`. Step 3 is the same.
The mirrored fingertip is at (898, 626) permille.

A node above the V, or on the wrong side, lands on the clamp: the arm stops at level or at straight down. It never bends
past either end. Measure from the pivot, not from the fingertip: the fingertip moves with the aim, the pivot does not.
The eye direction uses CSS `cos()` and `sin()`. A browser without them keeps the arm right and shows the pupils centred.

## 7. For screen readers

The mascot is a picture of a state, not the only sign of it. Use `role="img"` and the `alt` text of the state from the
manifest as its name. The chat must also say the state in words (a status line), because the picture cannot be heard and
errors must never rely on the drawing alone.
