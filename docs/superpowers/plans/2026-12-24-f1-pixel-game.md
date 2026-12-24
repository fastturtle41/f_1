# F1 pixel game implementation plan

> **For agentic workers:** implement task by task with superpowers:executing-plans. Steps use checkbox (`- [x]`) syntax.

**Goal:** a playable browser F1 game on three real tracks with alone and race modes, pits, and controller support.

**Architecture:** plain scripts, each defining one global and also exporting it for Node tests. Simulation files (`track`, `vehicle`, `rivals`, `race`) know nothing about drawing. Drawing files read simulation state every frame. Simulation runs at a fixed 240 Hz.

**Tech stack:** three.js 0.160.1 (shipped in `game/lib`), Web Audio, Gamepad API, `node --test`. Track data is baked once by `tools/build_tracks.py` (numpy, scipy).

**Spec:** `docs/superpowers/specs/2026-12-24-f1-pixel-game-design.md`

## Global constraints
- Opens from `file://` and from an artifact page: no modules, no fetch, no CDN except Google Fonts.
- Axes: +y up; heading `h` faces `(sin h, cos h)` in (x, z); left is `(cos h, -sin h)`; lateral offset `d` is positive to the left; SI units.
- Pixel look: the "My pick" style of the look test (270 lines).
- No sponsor logos. Team names, driver names and numbers only.

## Review focus
1. Controller unplugged mid-race: the car must not keep the last throttle; the game pauses.
2. Tab hidden or a slow frame: the race must not jump ahead; time is capped per frame.
3. Spinning and driving backwards over the line: must not count a lap.
4. Hitting a wall at full speed: the car stays inside the walls, no NaN.
5. Saved data missing or broken: the game still starts.

## Files
| File | Job |
|---|---|
| `tools/build_tracks.py` | centreline, widths, heights, racing line, walls, terrain → `game/data/<id>.js` |
| `game/track.js` | `new Track(data)`: `at(s)`, `project(x,z,hint)`, `surface(s,d)`, speed profile, wing zones, pit path |
| `game/vehicle.js` | `new Vehicle(track, setup)`: `step(dt, controls)` four-wheel model |
| `game/bot.js` | drives a `Vehicle` like a player would; for tests and the menu demo |
| `game/rivals.js` | 21 cars on the racing line: pace, overtaking, pit stops |
| `game/race.js` | `Session`: lights, laps, sectors, gaps, limits, pit calls, results |
| `game/input.js` | controller, keyboard, touch → one controls object; menu navigation; rumble |
| `game/car.js`, `teams.js`, `look.js` | from the look test, car merged into few meshes |
| `game/scenery.js`, `effects.js` | track world; smoke, sparks, skid marks |
| `game/audio.js`, `hud.js`, `game.js`, `index.html` | sound, HUD, main loop and menus |

## Tasks
### Task 1: Track data
- [x] `tools/build_tracks.py` writes three data files at 4 m spacing.
- [x] Test `tests/track.test.js`: lap length within 1% of 5793 / 7004 / 4927 m; Spa height range 90–110 m; Monza turns right first, Singapore left first; `project(at(s))` returns `s` within 0.2 m; racing line inside the road; walls never closer than the road edge.

### Task 2: Vehicle
- [x] Test `tests/vehicle.test.js`: 0–100 km/h in 2.2–3.2 s, 0–200 in 4.2–5.8 s; top speed at Monza 330–360 km/h; 300–0 braking peak 4–6 g; steady cornering 1.6–2.4 g at 80 km/h and 3.4–4.8 g at 250 km/h; stands still on the brakes; full lock at speed without helpers can spin, with helpers does not; walls hold at 300 km/h with no NaN.
- [x] Implement `step(dt, {steer, throttle, brake, up, down, boost, wing})`.
- [x] `bot.js` laps each track without touching grass; lap time within 6% of real 2025 pole (78.8, 100.6, 89.2 s).

### Task 3: Playable alone mode at Monza
- [x] Scenery, camera, HUD, input (controller, keyboard), sound, ghost, menu.
- [x] Test `tests/input.test.js`: dead zone, trigger mapping, disconnect zeroes the pedals, menu repeat.
- [x] Browser check: start from the menu with a fake controller only, drive, finish a lap.

### Task 4: Race mode
- [x] Test `tests/race.test.js`: 22 cars finish; order by progress; no lap when crossing backwards; pit stop costs 17–27 s and changes tyres; the two-compound rule; a hidden tab does not advance the race.
- [x] Rivals, lights, tower, pit call with tyre choice, results.

### Task 5: Spa and Singapore
- [x] Same checks as Monza; Spa's climb at Raidillon visible; Singapore walls and floodlights.

### Task 6: Finish
- [x] Touch controls, settings, saved data guards, frame-rate guard, publish, push.
