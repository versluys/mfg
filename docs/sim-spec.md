# Simulation spec

Owned by the Sim agent. This is what `src/sim/` does, rule by rule, with the design section each rule comes from. If the code and this page disagree, one of them is a bug.

Every number on this page that is not a calendar fact (hours in a day, days in a week) is a rule constant chosen by the Sim agent, labeled as such. Game numbers (machine hours, costs, part times) come from `src/data/` and are the Designer's.

## 1. The clock (Eric, Dec 17: continuous, Mini Metro style)

- The game runs on a continuous clock in **ticks of one game hour**. `step(state, hours)` advances hour by hour. Tick 0 is Monday 00:00 of week 1.
- Every 168 ticks (one week) the sim pauses itself in the **`week-review`** phase. At the start of a game it is also in week review, so the player can release work and buy before the clock starts.
- `end-turn` ends the review and sets the phase to **`running`**. While paused, `step` does nothing.
- Stepping 5 hours then 3 hours gives exactly the same state as stepping 8. The UI's clock speed never changes the game.
- Week number (`turn`) is `floor(tick / 168) + 1`; `day` is `floor(tick / 24)`.

### Moves and phases

| Move | Accepted |
| --- | --- |
| `release`, `set-sampling`, `reorder-queue` | any time, running or paused |
| `quote`, `buy-station`, `hire-operator`, `end-turn` | only in week review |

A move in the wrong phase throws `MoveError` with the reason in plain words. Every applied move is logged in `moveLog` with the tick it was applied at.

### Replay

`replay(start, seed, moveLog, untilTick)` rebuilds the game from scratch: it runs the clock to each logged tick, applies the move, and finally runs to `untilTick`. Same start, seed and log give a state with the same `hashState` (FNV-1a over key-sorted JSON). Tests check this at three clock speeds over 20 weeks.

## 2. The weekly calendar (design 5.6, assumption 1)

How many station hours exist in a given game hour. This is what makes post-processing the bottleneck in a printing shop: not a script, the calendar.

- **Batch stations** (a furnace, any station with `cycleHours`): every hour of the week is available (1 h each hour). When a load may start is a separate rule, the load window in section 5.
- **Around the clock**: a station that needs no operator (an unattended printer), or whose `hoursPerTurn` is 168 or more, works `hoursPerTurn / 168` hours in every hour of the week, nights and weekends included. A 140 h printer gives 0.83 h each hour.
- **Day shift**: a station that needs an operator works `hoursPerTurn / 5` hours each weekday starting at 08:00. A 40 h bench works 08:00 to 16:00, Monday to Friday. A 15 h inspection station works 08:00 to 11:00. A fractional last hour is a partial hour.
- Outside processes have no calendar; they have a lead time (section 6).
- Rule constants: shift start 08:00, five shift days. Calendar choices, not tuning values. The Lead's instruction said "hoursPerTurn >= 168 runs around the clock"; the sim also runs any station that needs no operator around the clock, because a 140 h unattended printer on a day shift would be nonsense. Flagged for the Lead.

## 3. Crew (design 5.6, assumption 2)

- Labor is per station. `crew[station]` is the number of people at a station that needs an operator. Each person adds the station's base hours: weekly capacity is `hoursPerTurn x crew`, and in each shift hour the station works `crew` times the calendar hours. People do not move to where work piles up.
- A station that needs an operator and has no crew does nothing. A bought station starts with no crew, so buying a second bench without hiring someone for it changes nothing.
- A station that runs unattended works its base hours with no crew. Hiring for it is rejected.
- A batch station needs no crew to start a load (issue #25), whatever its `needsOperator` says. Hiring for it is rejected: once loaded it runs in clock time, and another person adds nothing.
- `hire-operator` adds one person to a named station. Wages arrive with cash flow (issue #6).

## 4. Stations, queues and work (design 4)

- Each lot (a group of parts from one job moving together) waits in the queue of the station for its current route step. Route steps name a process; several steps may share a process and so share one station (depowder, saw and support removal all queue at the bench).
- Queue order is the order of lots in `state.lots`. `reorder-queue` rearranges the waiting lots at one station; it must list exactly the lots waiting there, not the one already in work.
- **Work in progress carries over.** A station works on one lot (or one furnace load) at a time and keeps what it has started across hours, nights and weeks until it is done. A lot moves on only when the whole lot is done at that step.
- `Lot.inWork` is true only for the lots a station has started (the lot at a one-at-a-time station, or every lot in a running furnace load) and false for every waiting lot, a lot at an outside process and a finished lot. Only waiting lots can be reordered.
- **One-at-a-time stations** take the lot at the head of the queue. Hours needed: `setup (if a changeover) + quantity x hoursPerPart` of the lot's current step.
- **Setup on changeover.** A changeover is a change of part family from the last family the station ran, or, for a station with `setupOn: 'material'`, only a change of material (a powder change on a printer). A station that has never run pays setup on its first job. Setup is station time like any other, so grouping families in the queue finishes the same work sooner.
- Within one hour every station works its share in station order, then all lots that finished move on together. A lot passes through at most one station per hour.

### Routing between stations

- When a lot needs a process, it goes to an in-house station that runs it if there is one, else to the outside process.
- Among several in-house stations for the same process (after buying a second bench), the lot goes to the one with the least work waiting relative to its weekly capacity. A station with no crew is chosen only if every candidate has none, so an unstaffed machine never swallows work.
- A lot past its last route step is finished: it leaves every queue (`station: null`, `step` equal to the route length) and waits to ship. Shipping is issue #6.

## 5. Furnace batching (design 4; Designer's Option A, issue #13)

A station with `cycleHours` is a batch station. A cycle takes `cycleHours` however full the load is.

- A load holds parts of one family at one route step, up to the load size: the step's `partsPerLoad` (a furnace load is one build plate, so it depends on the family), else the station's `batchSize`. A lot is split if only part of it fits.
- A load goes in when any of these holds:
  1. it is full;
  2. no more parts of that family will ever reach this process (nothing upstream, at an outside process, or in work elsewhere still needs it);
  3. a part in it has waited a full week (168 h). Rule constant chosen so a starved furnace cannot hold parts forever.
- Otherwise the station waits and tries the next family in its queue. Waiting to fill a load is time the parts spend in the queue, which is the lesson: batch steps add waiting, not just processing.
- Setup on a family change applies to batch stations too.

### Loaded on shift, run in real hours (Eric, Dec 17; issue #25)

- **Load window.** A batch station starts a load only in an hour that begins inside the day shift: weekdays, 08:00 to 16:00 (the shift calendar of section 2; rule constants `SHIFT_START_HOUR` 8, `SHIFT_HOURS` 8, `SHIFT_DAYS` 5). A person loads the furnace.
- **Clock time.** Once started, a cycle runs `setup (if a changeover) + cycleHours` of clock time straight through, nights and weekends included. A 10 h cycle loaded Monday 08:00 is done at 18:00; one loaded Friday 15:00 is done Saturday 01:00.
- **Consequences.** A load ready at 16:00 or later waits for the next weekday morning; one ready Friday evening waits for Monday 08:00. A 10 h cycle started at 08:00 ends after the shift, so the next load waits for tomorrow: at most one 10 h load starts per weekday.
- **Known simplification.** Loading and unloading take no one's time. The bench technician's load time is not modeled yet, so loading the furnace costs the bench nothing.
- `hoursPerTurn` of a batch station (Option A: 50) is the Designer's statement of how many cycle hours it can run in a week. The sim uses it only as the weekly capacity for the bottleneck ranking and routing (section 4 and 7); the clock itself is set by the load window and `cycleHours`.

## 6. Outside processes (design 4)

- A lot that reaches an outside process is paid for on dispatch (`pricePerPart x quantity`, ledger kind `outside`) and leaves every queue (`station: null`).
- It comes back `leadTurns x 168` ticks later, at the start of that tick, and goes to the station for its next step. The week review pause does not count: lead time runs on the clock.

## 7. Load and the bottleneck (design 4, truth 8)

- `queueHours` for a station: hours left on started work, plus every queued lot's hours, with setup added at each changeover in queue order. Batch stations count one cycle per full or partial load per family and step. These are station hours; a crew of two clears them in half the time.
- `utilization`: station hours worked in the last full week divided by station hours available in it (calendar times crew). Zero before the first week ends, and zero for a station with no crew. For a batch station that is cycle hours run (plus setup) divided by 168, every clock hour of the week (issue #25).
- **Forward load** (issue #30): `queueHours` plus the work released lots will still bring back to the station. For every released lot that is at the station's process now or has already been through it, each later route step that uses the process counts. One-at-a-time steps count `quantity x hoursPerPart` with no setup (the order they will arrive in is not known). Batch steps count one cycle per full or partial load, grouping parts by family and step. In Option A a plate waiting at the furnace will come back to the bench for the saw and support removal; that bench work is in the bench's forward load before the plate returns.
- When several in-house stations run the same process, the work coming back is shared in proportion to their weekly capacity, which is how routing will spread it. A station with no crew gets none, unless every station of the process has none; then they share it evenly. Outside processes have no forward load.
- **Why only work that will return, not all work still upstream.** Issue #30 asked for every remaining step on a lot's route. Counted that way, every downstream station also carries the work still stuck behind the real constraint. A downstream station with a smaller weekly capacity then outranks the station that is actually holding the work: in a printer, bench, mill, inspection line where the bench runs full at 32 parts a week and inspection can take 37.5, the label read inspection after four weeks while the bench queue grew every week. That teaches the false lesson the issue set out to fix, in the other direction. A lot that has not reached a station yet is not that station's problem yet; once it has been through the process, the return is certain. Flagged for the Lead.
- `queueHours` stays "waiting now". Each `StationLoad` in `ShopView.loads` also carries `forwardHours`, the forward load from `forwardHours()` rounded the same way (issue #37), so the screen can show both numbers. It is never below `queueHours`. The week's account in `lastTurnEvents` still states it in words ("h more coming back").
- **Bottleneck**: the station with the largest `forward load / weekly capacity`. Weekly capacity is base hours times crew; a batch station's is its `hoursPerTurn` in cycle hours. A station with work in front of it and no crew has zero capacity and is the bottleneck. Outside processes are never the bottleneck. Ties go to the earlier station. Null when no station has work in front of it.
- **Option A, the 4-week test script** (two bracket plates and one manifold plate released each week): the bench is the bottleneck at the end of every week; at week 4 it has 86 h in front of it on 40 h (7.6 h waiting now) against inspection's 3.25 h on 15 h. Hiring a second bench technician in the week 5 review doubles the bench to 80 h; the label stays on the bench while its backlog drains and moves to inspection in week 7, when the owner's 15 h run full. Without the hire it never leaves the bench.

## 8. Cash in this build

Only what keeps the state consistent; full cash flow is issue #6.

- `release`: material for the whole job is paid at once (design 4: material is bought when a job starts). Cash may go negative for now.
- `release` in plates (Eric, Dec 17: work is released in whole build plates; issue #37): when the move has `platesPerLot` and the family has `partsPerPlate`, each lot is `platesPerLot x partsPerPlate` parts and `lotSize` is ignored (the UI sends both). If the job is not a whole number of plates, the last lot holds what is left, a part-full plate. `platesPerLot` below 1 or not whole is rejected and nothing changes. A family with no `partsPerPlate` releases by `lotSize` as before. The event says plates, for example "Released B1: 24 Bracket parts, 2 plates of 12, in lots of 1 plate (12 parts), material $X." Material is still paid for the job's parts, not for the plates.
- Outside processes: paid on dispatch.
- `buy-station`: `purchasePrice` paid at once.
- At each week boundary: every station's `costPerTurn` and the shop's `overheadPerTurn`.

## 9. The player's view

`buildView(state)` builds the view field by field. It never carries hidden defects, hidden escapes, the RNG state, a customer's maximum price, `lastFamily`, the move log or the sim's flow bookkeeping. `lastTurnEvents` is a plain account of what happened since the clock last resumed: lots released, sent out, back, finished, and at each week boundary each station's hours worked, work waiting and the fixed costs. No advice.

## 10. Randomness

All draws go through `src/sim/rng.ts` (mulberry32). `nextRandom(state)` is the pure step used with `ShopState.rngState`, so a saved game resumes the same sequence. This build makes no draws; yield and inspection (issue #5) will.

## 11. Not yet in the contract (requests for the Lead)

The sim keeps these in `SimState.flow` until the contract has a place for them:

- `active`: work a station has started, with hours left. Needed so long jobs (a 30 h build, a 10 h furnace cycle) carry across hours and weeks.
- `outsideDue`: tick each outside lot comes back.
- `queuedAt`: tick each lot joined its queue (the furnace's one-week rule, and later the wait time a player sees).
- `weekWorked`, `weekAvailable`, `lastWorked`, `lastAvailable`: hours for utilization.
- `events`: the account behind `lastTurnEvents`.
- `nextLot`: lot id counter.

All other types come from the contract in `src/shared/game.ts`: `SimState` is the contract's `ShopState` plus `flow`, `buildView` returns a `ShopView`, moves are `ShopMove`, and phase checks read the contract's `MOVES_ANY_TIME` and `MOVES_IN_REVIEW` lists. `src/sim/types.ts` holds only `flow` and `MoveError`.

## 11a. Starting a game

`createGame(start, seed)` takes the contract's `StartingShop` (the scenario's opening position from `src/data/`) and returns a `SimState` at tick 0, paused in week review. `createShop` is the same function under its old name. Crew is copied for every station that needs an operator (missing entries become 0). Each job keeps its `needDay`; if the starting data leaves it out, the sim sets it to the job's `promiseDay` (the promise was made to the customer's need date). The sim does not read the Designer's side exports such as `optionAOpeningOffers` to find it. Inspection sampling starts at 1 (every part) at each inspection station. Scripted customers that post later offers are game data the Designer keeps in `src/data/`; the sim reads them when quoting lands (issue #6).

## 12. Extension points

- Yield and inspection (issue #5): defects are drawn when a lot finishes a step (`workStation` in `flow.ts`), using `catchRate` and sampling. `splitLot` currently leaves known and hidden defects on the original lot; #5 defines the split.
- Cash and customers (issue #6): quoting, shipping finished lots, receivables at net-30, wages per crew member.
