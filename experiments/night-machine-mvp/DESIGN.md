# Night Machine — MVP design note

Working title. A small otter crew lives on a huge tracked machine with a generator at its heart,
crawling through an endless night toward a destination. When the alarm sounds, you pull the lever:
the rooms go dark one by one and all power floods into the defenses.

This note records the rules and numbers the MVP uses. Every number lives in `src/sim/config.ts`.

## Fixed by the director (not changed here)
- The base is a moving machine. Its engine draws power. More deck = more weight = more engine power.
- Power splits three ways: engine / domestic / defense.
- Outside is always dangerous. No day/night combat schedule.
- Raids are random (storyteller alternates calm and tension). Every raid is alarm first, then contact.
- Real time + pause + orders. No direct character control.
- Clock freeze: during combat only slow processes stop (hunger, rest, mood, crops, research,
  crafting, cooking, building, natural healing, the day clock). Combat, machine movement,
  bleeding, power, overdrive heat, repairs and first aid keep running.
- Crew of 3–4 at the start, no personal weapons. Combat roles: man a tower, one personal skill, first aid.
- Monsters are blocked by walls. Ghosts pass through walls but are weak to light.
- MVP = one short journey. Win = reach the destination. Lose = generator destroyed or the whole crew down.

## Choices made for the MVP (Claude's interpretation)
| Topic | Choice |
|---|---|
| View | Top-down 2D. The camera follows the machine; the ground scrolls past. |
| Coordinates | Everything is in deck-local tile coordinates. Things outside the hull drift backwards at the machine's speed. Monsters that reach the hull "cling" and ride along. |
| Run length | 900 tiles in 3 zones (300 each). About 35–40 min at 1× (2× and 3× speeds exist). |
| Resources | Scrap only comes from wrecks, and only while the machine is stopped (crane). Stopping raises raid tension faster. |
| Work | Each otter picks: player priority (★ ○ ▽ ✕) → fixed work order → distance. Jobs are reserved so two otters never take the same one. Hunger/rest interrupt work, but a job past 50% is finished first. |
| Work order | Treat → Repair → Cook → Farm → Build → Craft → Salvage → Research. Lever and tower crew are orders, not priority columns. |
| Lever | An order. The nearest otter who is not crewing a tower walks to the panel and pulls (1.5 s). Rooms then go dark one by one (0.3 s apart), production stops, HVAC goes last, and towers and searchlights spin up. Raising the lever reverses it. |
| Why the lever is a real choice | Towers need 5 s to spin up after the cascade, so pulling at contact loses the first seconds. HVAC dies with the lever: after 12 s the cold sets in and crew work, walking and tower fire slow steadily down to 60% at 50 s — so pulling the moment the alarm sounds leaves a cold, slow crew at contact. The "keep HVAC on" box trades defense power for warmth. Dark rooms hide anything that gets aboard: towers see 5 tiles in darkness (8 in light), and ghosts roam unseen. A monster in a dark room triggers a one-time hint to relight it. |
| Combat power order | Manned towers → other towers → searchlights → engine (partial) → HVAC → room lights the player re-lit. |
| Peace power order | HVAC → farms → stove → workbench → research → room lights → engine (partial). A small generator shows up as a slow machine. |
| Run or fight | The machine accelerates slowly. Raids from behind can be outrun at flank speed; raids from the front cannot. Flank speed plus all towers exceeds the starting generator, so overdrive (+40%, heat, stall risk) is the emergency tool. |
| Alarm | Proximity sensor gives 30–60 s. Radar research adds 25 s. The game auto-pauses on every alarm. |
| Threat budget | (6 + 0.6 × crew + 0.025 × distance + 0.03 × extra deck tiles) × zone multiplier [1, 1.4, 1.8], minus mercy after a costly raid. Defenses are never counted. Units are bought from a zone table. Every 4th raid is a Surge (×1.5). First raid is ×0.6 and comes within ~6 min at most. |
| Storyteller rhythm | Calm (no raids) → Build-up (rising chance, forced at 150 s) → Alarm → Combat → Aftermath calm (longer after bigger raids). |
| Health | One HP bar, bleeding, downed-not-dead, first aid. Downed and still bleeding past −60 HP = death. "Whole crew down" only ends the run while the fight is still on (after it, they get back up on their own). |
| Needs | Hunger, rest. Mood drifts toward a target and changes work and fire speed (0.75×–1.15×). No breakdowns. Otters with nothing to do go and unwind at the Galley table (small mood boost). |
| HVAC | Covered deck = livable. No temperature simulation. HVAC demand grows with deck size. |
| Farming | Farms grow only while powered. A tended farm grows at full speed for 75 s; an untended one at 35%. Tending is a Farm job, so the greenhouse stays busy. |
| Lighting | The generator glows (2.3 tiles), so anything chewing on it is visible. Searchlights 5.5, flares 4 for 12 s. The deck's ambient light fades as rooms go dark, so the blackout reads across the whole machine. |
| Growth | Scrap → parts (workbench) → build modules in slots, research, bigger generator, extra deck sections. Survivors found in wrecks can join (need a bed). |
| Crew flavour | Names, one trait, one personal skill, one-line backstory. One relationship: Pip and Moss are siblings (fury when the other goes down). |

## Not in the MVP
Weather, temperature, schedules, save/load, personal gear, augments/cards, branching map,
deep relationships, sound polish, art polish, mobile layout.

## Architecture
- `src/sim/` — deterministic simulation. Fixed tick (1/30 s). One seeded RNG in the state.
  No `Math.random`, `Date`, DOM or timers. `step(state, commands)` advances one tick.
  Same seed + same command log = same result.
- `src/ui/` — canvas renderer + DOM panels. Issues the same commands as the bots.
- `src/bots/` — bots used by `tools/selfplay.ts` (headless runs + fun card): idle, lever-only (no salvage/build), heuristic, and three lever variants (never / at the alarm / at contact) that measure how much the lever matters.
- Build: esbuild bundles everything into one self-contained `dist/night-machine.html`.

## Self-play results (24 seeds per bot, current numbers)
| Bot | Win rate | Mean run | Raids per run | Notes |
|---|---|---|---|---|
| Idle (does nothing) | 0/24 | 6.1 min | 1 | Dies at the first raid. |
| Never pulls the lever | 0/24 | 6.5 min | 1 | Towers have no power without the lever. |
| Lever only (no salvage, no building) | 5/24 | 24.3 min | 3.8 | Runs straight for the goal; zone 3 kills it. |
| Pulls the lever the moment the alarm sounds | 13/24 | 35.1 min | 5.2 | Cold crew at contact. |
| Pulls at contact | 20/24 | 39.4 min | 5.6 | Barely worse than well-timed; late pulls are not punished enough yet. |
| Heuristic (salvage, build, lever ~15 s before contact) | 20/24 | 38.7 min | 5.5 | |

First alarm at 2.6–5.8 min (mean 4.2). Gaps between raids 3.5–12 min (mean 6.6). About 22% of run time is combat (clock frozen).

Reproduce: `npm run build && node dist/selfplay.mjs 24 idle,lever,nolever,early,late,heuristic`.
