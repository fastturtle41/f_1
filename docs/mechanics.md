# How the car behaves, and against what it is checked

`tests/mechanics.test.js` measures the car like on a proving ground and fails if it leaves these ranges. "Source" says how solid each number is.

## Steering on a controller

The thumb does not turn the wheels. It moves a pair of hands (`Input.hands`): a damped spring that starts gently, never jerks, and is slower at high speed. Full stick is the tightest turn the tyres allow at that speed; half stick is a bit less than half of it.

| Check | Range | Source |
|---|---|---|
| Thumb flick to 90% of the cornering force | 0.2–0.4 s at 80 km/h, 0.3–0.55 s at 300 | judgement: a driver's turn-in, not a published figure |
| Quarter stick at 300 km/h | 0.15–0.55 g | judgement |
| Slip angle of best grip | about 6–7° | typical racing slick |

Same ideas in other games: Gran Turismo 7 has "Controller Steering Sensitivity", which its [manual](https://www.gran-turismo.com/gb/gt7/manual/drivingoption/04) describes as how fast the front tyres respond to the stick; F1 25 has "steering rate" and "linearity" ([guide](https://simracingsetup.com/ea-sports-f1/f1-25-controller-settings-guide/)). Here it is one setting, Steering: Calm, Normal, Quick.

## Gravel and grass

On tarmac rubber sticks. On loose ground it cannot, so gravel and grass have their own force model with plain friction numbers instead of a share of the tarmac grip:

- rolling wheels sink and push stones: strong drag that hardly depends on the driver;
- above about 140 km/h the wheels start to skim, so the drag per load falls a little;
- a turned front wheel climbs over its groove and ploughs: it slows the car more than it turns it. At walking pace it does steer;
- sliding sideways digs in hardest;
- the gas gives little push. Keep rolling and it holds about 45 km/h; from a standstill it takes ten seconds to get there; without traction help, a floored pedal spins the wheels and digs the car in;
- the floor stops sealing, so 30% of the downforce is gone;
- stones and dirt stay on the tyres: up to 12% less grip, clean again after a few hundred metres.

| Check | Ours | Reference |
|---|---|---|
| Rolling into gravel | 1.2–1.3 g at 200 km/h (0.3 of it air), 0.8 g at 100; from 200 km/h it stops in about 165 m, from 100 in 55 | road cars in arrester beds: 0.2–0.3 g on average, 0.5 g peak, 0.77–0.82 g when braking ([Ambrož et al. 2020](https://www.mdpi.com/2071-1050/12/5/1761)); racing traps about 0.6 g, only below 80 km/h ([Grandprix.com](https://www.grandprix.com/news/us-investigation-casts-question-mark-over-gravel-traps.html)) |
| Sideways in gravel | about 1.0–1.4 g | vehicles sliding on their side in gravel 0.5–0.7 (an SAE paper, as quoted on an accident-reconstruction forum) |
| Dry grass, any tyre | 0.34–0.40 | 0.35–0.60 for road cars; slicks have no tread to bite |

Our gravel is deliberately on the strong side of the published road-car numbers: an F1 car runs a few centimetres off the ground, so its floor drags through the stones too. How much that adds is an estimate.

## The rest of the car

| Check | Ours | Reference |
|---|---|---|
| 0–100, 0–200 km/h | 2.6 s, 4.9 s | about 2.6 s and 4.5–5 s |
| Peak braking from 300 km/h | 5.4 g | 5–6 g |
| Lifting off at 300 km/h | 0.9–1.0 g | 0.65 g from drag alone, 1 g and more with engine and battery |
| Cornering at 80, 250 km/h | 2.1 g, 4.8 g | about 2 g, 4–5 g |
| Clean lap, test driver / best possible | Monza 83.8 / 80.1 s, Spa 109.0 / 103.9 s, Singapore 94.2 / 90.2 s | 2025 poles 78.8, 100.6, 89.2 s |

## Helpers

Anti-lock, traction and stability helpers can only use grip that is there: on gravel they can do almost nothing, and a real spin stays a spin. With one side of the car on grass, anti-lock holds back the other side too, so braking does not turn the car round. Without helpers it will.
