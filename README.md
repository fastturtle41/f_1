# Pixel GP

A Formula 1 game drawn in fine pixel art. Monza, Spa and Singapore, 11 teams and 22 drivers of 2026, alone against your ghost or in a 22-car race with tyre stops.

**Play:** open `game/index.html` in Chrome, Edge or Firefox. Nothing to install. The fonts come from Google Fonts, so it looks best online.

## Controls

| | Controller | Keyboard |
|---|---|---|
| Gas / brake | RT / LT (R2 / L2) | ↑ / ↓ or W / S |
| Steer | Left stick | ← → or A / D |
| Energy boost | B (Circle) | Space |
| Pit stop (press again to change tyre, again to cancel) | D-pad up | P |
| Camera / look back | RB / LB | C / B |
| Back on track when stuck | View (Share) | R |
| Pause | Menu (Options) | Esc |
| Helpers off: gear up / down, wings | A / X, Y (Cross / Square, Triangle) | E / Q, F |

In the garage, **Steering** sets how fast the wheel follows your thumb: Calm, Normal or Quick.

Phones and tablets get on-screen controls. Holding the brake while standing still makes the car creep backwards.

## How it is built

Plain scripts, no build step. `game/vehicle.js` is the car (four tyres, load transfer, downforce, gears, battery), `rivals.js` and `race.js` the racing, `scenery.js`, `car.js` and `look.js` the picture. How the car is checked against real figures: `docs/mechanics.md`. Design and plan are in `docs/superpowers/`.

Tests need Node 22 or later:

```bash
node --test tests/*.test.js
```

Track data is baked by `tools/build_tracks.py`; sources and licences are in `game/data/README.md`. three.js is MIT licensed. Team and driver names belong to their owners: this is a personal fan project, not an official product.
