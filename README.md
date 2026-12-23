# Cold ride home

A two-button e-bike survival game. You tap left and right alternately to pedal
home through a winter night, managing four resources that actively fight each
other, before the cold finishes the job.

## Controls

| Input | Verb |
|---|---|
| Tap `L` / `R` alternating | Pedal |
| Hold both | Coast |
| Tap `L` / `R` while coasting | Assist down / up |
| `G` | Heated grips |

Keyboard: `←`/`A` and `→`/`L`.

## The design in one paragraph

Power comes from **steadiness, not speed** — a rock-steady 60 rpm beats a ragged
90. A beat locks to your own cadence and every stroke reads early, on or late
against it. But rhythm scoring only measures execution *within* whatever tempo
you chose: deliberately changing tempo, coasting and changing assist all cost
nothing, because every strategic cost belongs to the world, not to the input
scorer. Pedalling makes heat; coasting in a headwind makes none; pedalling *too*
hard soaks your base layer and wet clothing stops insulating. The motor, the
heated grips and the headlight all drain one small, cold, half-charged battery.

## Architecture

The Roblox port is the constraint that shapes everything:

- **`js/sim.js` is pure.** No DOM, no `Date`, no `Math.random` — a seeded PRNG
  lives in the state object. `step(S, dt)` and `stroke(S, side, t)` only read and
  write the state they are handed. It runs headlessly under plain Node, which is
  how the balance was play-tested before any UI existed, and is why the Luau port
  is a translation rather than a rewrite.
- **`js/tuning.js` holds every constant and nothing else.** All three ports read
  the same numbers. This genre is 90% tuning; nothing may be buried in logic.
- **Fixed 60 Hz timestep** in `js/main.js`, so a seed plus an input log
  reproduces a run exactly. Replay is the only honest way to tune a game whose
  every playthrough differs.
- `js/main.js` is host-side only — input, rendering, route progression. None of
  it ports.

```
index.html
css/style.css
js/tuning.js     constants + route data
js/sim.js        the simulation (portable)
js/main.js       input, render, driver (not portable)
```

## Findings from Phase 1 balancing

**Speed is net-protective, not dangerous.** Total heat lost over a fixed distance
is rate × time; the chill rate grows like `√speed` but exposure time falls like
`1/speed`, so faster always loses less total heat. Riding fast is good — what
makes it costly is battery and energy. The consequence is that the real tension
does not exist inside a single segment; it only appears across a multi-leg route.

Other findings, each of which killed an earlier tuning pass:

- Metabolic heat trivially overwhelms heat loss unless loss is tuned hard. The
  first pass had warmth climbing to 100 in every strategy.
- Energy is a strict one-way budget unless coasting recovery is reachable.
- Wetness becomes a one-way ratchet across legs unless there is an exertion band
  below which you actually dry out.

## Status

Phase 0 (rhythm input) and Phase 1 (core sim, three legs) are done. Next: Phase 2
route system with junction choices, then the feel pass where resources degrade
the controls rather than just the numbers.
