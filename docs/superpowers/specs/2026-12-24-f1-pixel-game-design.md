# F1 pixel game: design

**Why.** The owner wants to play a Formula 1 game that behaves like the official one but is drawn in fine pixel art: "very realistic", "not too pixel but not realistic too". The look was agreed on the look test in `concept/car-look` ("My pick" pixel size). Two things were stressed when starting: **realistic movement** and **controller support**.

## Goals
- Browser game, opened from a link or from the folder by double-clicking `game/index.html`. No build step, no server.
- Tracks: Spa, Monza, Singapore, with their real corners. Spa has its real hills, Singapore is at night.
- 2026 grid: 11 teams, 22 drivers, team names and numbers, no sponsor logos.
- Alone mode: against the clock, with a ghost of your best lap.
- Race mode: 22 cars, grid start with five lights, choice of laps, difficulty and grid position.
- Pits: pick soft, medium or hard before the race; during it, choose when to stop and what to fit. Tyres wear and lose grip.
- Driving: weight transfer, downforce, tyre slip, gears, energy boost, moving wings. Helpers for beginners that can be switched off.
- Controls: controller (with rumble, menus included), keyboard, touch. Chase and onboard cameras.

## Not in this version
Online play, career, damage, weather, safety car, qualifying, set-up screens, steering wheels as devices.

## Failure even if it works
Car that turns like a toy on rails; controller that works in the race but not in the menus; pixels so big the braking point can't be read.

## Approaches considered
1. **3D world drawn as pixels (picked).** Same technique as the approved look test. Real hills and camera angles, one car model for every view.
2. Hand-drawn 2D sprites with a fake-3D road. Lighter, but hills, onboard view and realistic physics suffer.
3. A game engine export (Godot, Unity). More tools, but heavy downloads and no quick link to play.

For movement: a four-wheel tyre model for the player (picked) over a simple arcade steering model. Rivals follow the racing line with the same speed limits as the player's car, so they are fair and cheap to run 21 times.

## Calls made by the builder
- Pit lane is driven by the pit crew at 80 km/h: you call the stop and choose tyres, the car then drives itself through the lane and stops. It keeps the pit decision and removes the fiddly part.
- Races of 5 laps or more need one stop on a different compound, as in real dry races. Tyre wear is scaled to race length so the choice matters.
- Track shape: Monza and Spa from the TUM racetrack database (LGPL-3.0), Singapore from bacinger/f1-circuits (MIT), heights from the public AWS terrain tiles.
- Best laps and settings are kept in the browser.
