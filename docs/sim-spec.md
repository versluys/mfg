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
| `release`, `set-sampling`, `reorder-queue`, `remake`, `ship-short` | any time, running or paused |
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

- Labor is per station. `crew[station]` is the number of people at a station that needs an operator. Each person adds the station's base hours. People do not move to where work piles up. Which hours those are depends on the shift they work (section 3a).
- A station that needs an operator and has no crew does nothing. A bought station starts with no crew, so buying a second bench without hiring someone for it changes nothing.
- A station that runs unattended works its base hours with no crew. Hiring for it is rejected.
- A batch station needs no crew to start a load (issue #25), whatever its `needsOperator` says. Hiring for it is rejected: once loaded it runs in clock time, and another person adds nothing.
- `hire-operator` adds one person to a named station, on the shift that has room (section 3a). What that person costs is in section 8.

## 3a. Shifts and overtime (Eric, Dec 18; design 4; issue #54)

One machine does one job at a time. Before this rule a second machinist doubled the mill inside the day shift; that was false and is gone.

**Shifts.** A station with `peoplePerShift` p has room for p people at once.

- The day shift fills first: `min(crew, p)` people. The rest work the second shift, up to p more. `hire-operator` with both shifts full is refused and changes nothing. Who holds which shift goes by seniority (section 3b).
- A person works the station's daily hours, `hoursPerTurn / 5`: on the day shift from 08:00, on the second shift from 16:00 and never past midnight. A 40 h mill with two machinists runs 08:00 to 24:00 on weekdays. A 15 h inspection station with two people runs 08:00 to 11:00 and 16:00 to 19:00.
- In any one clock hour the station does at most p hours of work.
- A station with no `peoplePerShift` keeps everyone on the day shift and has no limit, exactly as before. Test shops rely on this.
- A person hired for a bought second machine is that machine's first person, so they work days.
- Two shifts at most (`MAX_SHIFTS`). A third shift is an open question for Eric (design, question 4).

**Overtime.** The `set-overtime` move sets a crewed station's weekend overtime to 0 (none), 1 (Saturday) or 2 (Saturday and Sunday). It is accepted while the clock runs and stays on until it is switched off.

- On an overtime day everyone on the station's crew works their own shift hours, as on a weekday.
- Unattended and batch stations, and a station with no crew, refuse it.
- No fatigue or defect effect. Overtime costs pay and nothing else (design, question 5).

**The furnace.** A load may start in any hour when someone is working in the building: the day shift as before (issue #25), and now any hour a second shift or weekend overtime puts a person at any station (`canLoadAt`). A second-shift inspector who works 16:00 to 19:00 opens those three hours, not the whole evening.

**Capacity.** `weeklyCapacity` is `hoursPerTurn` times the people who have a shift to work, times `1 + overtime days / 5`. The bottleneck ranking, routing between like stations and utilization all use it or the hours actually available.

**For the screens.** `src/sim/index.ts` exports `staffedAt(view, tick)` (is anyone working in that hour), `stationHoursFor(view, station, tick)` (a station's hours in that hour with its crew and overtime), `canLoadAt`, `shiftCrew`, `personHours` and `crewHoursAt`. `hoursAvailable(station, tick)` and `inLoadWindow(tick)` keep their old meaning, one person's day shift, so the screens built on them keep working until the UI moves over (issue #59). Until then a mill on the second shift is drawn as "off shift" while it works.

## 3b. The crew by name, and letting people go (Eric, Dec 18; design 4; issue #65)

Eric asked for a crew page that shows who works where, with names and years of experience, and a way to let people go. The rules below are the Lead's readings in design section 4; Eric can change any of them.

**People are individuals.** Everyone on the payroll is a person with an id (`P1`, `P2`, ... in the order they joined), a name, a role, years of experience, a base weekly wage and the week they joined (0 for the starting crew).

- The starting crew takes its names from the scenario's crew list, station by station in the shop's order.
- A hire is the next unused name on the scenario's hire list for that role. A second mill hires from the same list as the first. The same game always hires the same people.
- A person who has been let go does not come back. Their name is not used again.
- Where the scenario has no name to give (a test shop, or a list that has run out), the person gets the role and a number ("Machinist 9"), or the station's name and a number ("Bench 1") where the scenario names no role, and zero years.
- **Years of experience do nothing.** They are carried and shown. Design truth 5 says quality moves with the operator; that belongs with yield (issue #5).
- A hire is paid the role's wage whatever their years.

**Shifts follow seniority.** At each station the longest-serving people hold the day shift, up to `peoplePerShift`, and the next hold the second shift. A person is paid their base wage, plus the second-shift premium while they hold a second-shift place. This replaces the premium fixed at hiring, and changes nothing until someone leaves.

**`let-go`** names a person by id. Week review only.

- The person leaves at once. The crew count drops by one, and the station loses that person's hours from the week ahead.
- Nothing is refunded and nothing more is paid. Wages for the week that just ended were paid before the review opened. A person hired and let go in the same review has cost their first week's wage for nothing.
- Everyone behind them at the station moves up one place. If that opens a day-shift place, the longest-serving second-shift person takes it and is paid the day wage from the next payday. If they were hired in this same review, the first week they already paid for was at the second-shift rate, and that is not refunded either.
- Nobody is ever moved from days to the second shift.
- A lot that person had in work stays at the station with its hours left, and waits for hours like any other.
- Overtime follows the people who remain: a day of it costs what the remaining crew costs. When the last person leaves a station its overtime switches off, and stays off for the next person.
- Refused, with nothing changed: the owner, an id nobody has, and any `let-go` while the clock runs.
- Letting someone go costs nothing (design, question 7). Hiring for one week and letting go the next costs exactly that one week's wage.

**The view.** `ShopView.people` lists everyone in the order they joined, with their station, shift and current weekly wage. It agrees with `crew` and `labor` for every station. The view never says who the next hire would be: `labor.nextHire` gives the shift and wage only.

## 3c. A station worked by another station's people (Eric, Dec 18; design 4; issue #77)

Eric, Dec 18: "billet is cut from bar on the bandsaw. We should have a bandsaw station." The Lead's reading (design 4): the bandsaw has no people of its own; the bench's technicians run it, one at a time. This is the game's first shared labor. The contract field is `Station.crewFrom`.

- A station with `crewFrom` has no entry in `crew`, `labor` or `people`. Hiring there is refused with the name of the station to hire at. So is setting its overtime: it follows the other station's.
- Its `peoplePerShift` is how many people can work it at once. Its `hoursPerTurn` should equal the other station's, since they are the same people's hours.
- **One pool of hours.** In each game hour the people who are in at the named station (section 3a, overtime included) make one pool for that station and every station that borrows from it. An hour worked at one is an hour not worked at another.
- **Who goes where.** People go to work in the order it has waited. The station whose next lot has waited longest gets one person first, then the next station, while people last. Whoever is left joins the stations in the same order, up to each one's room. Of two lots queued in the same hour, the one released first has waited longer. Hours a station cannot use go back to the pool.
- With one technician, the saw and the bench take turns by how long their work has waited. With two in, one saws while the other is at the bench.
- **Capacity.** A borrowing station's weekly capacity is the hours it could work if the people gave it all their time, limited by its room: with one technician the saw has 40 h, with a second shift 80 h.
- **Available hours and utilization** for the borrowing station count the hours it could have worked. The two stations' worked hours together never exceed the people's hours.
- **The bottleneck counts shared people once.** The named station is ranked on its own forward load plus the forward load of the stations its people also run, against its own capacity. A borrowing station is also ranked alone, against its own room.
- A bought copy of a borrowing station borrows from the same people.
- With nobody at the named station, neither works.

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
- A lot past its last route step is finished: it leaves every queue (`station: null`, `step` equal to the route length) and waits for the rest of its job. The job ships whole (section 8).

## 4a. Yield: defects, inspection, rework, scrap and escapes (design 4; truths 1, 3, 5; issue #5)

Eric, Dec 18: "scrap isn't a factor yet and needs to be." The rules are in `src/sim/yield.ts`; shipping and escapes are in `cash.ts`.

**Making defects.** When a lot finishes a step, each good part in it becomes defective with the step's rate:

```
rate = baseDefectRate x (1 + defectLoadRise x utilization) x (changeoverDefectFactor, after a changeover)
```

- `utilization` is the share of its available hours the station worked in the last full week, 0 to 1: the number the load board shows. In week 1 it is 0. An outside process has none.
- "After a changeover" means the work began with one (section 4): the first lot of a family, or of a material at the printer.
- The rate is capped at 0.95. A step with a base rate of 1 (test shops only) stays at 1.
- A part carries at most one defect. A later step draws only for the parts still good.
- One draw per good part. **No draw is made where the rate is zero**, so a shop whose steps make no defects plays exactly as before.
- Years of experience and overtime do not move the rate (design questions 5 and 7).

**Hidden.** A defect is known to nobody until an inspection finds it. `hiddenDefects` holds each lot's count and never reaches the view. The sim also keeps the count by the step that made it (`flow.hidden`), because that step says whether the defect is scrap or rework.

**Inspection.** A step with a `catchRate`, run at an inspection station.

- The inspector looks at `round(quantity x sampling share)` parts and spends hours only on those. At a share of zero the lot passes with no hours and no setup, though it still waits for an hour when the inspector is in.
- Each hidden defect is among the parts looked at with chance `inspected / quantity`, and is then found with the catch rate: one draw per hidden defect.
- A found defect leaves the lot. **Scrap** is gone: `Job.scrappedParts` goes up. **Rework** becomes its own lot (`rework: true`, `knownDefects` its size) at the step named by `reworkToStep`.
- What is not found stays hidden and ships.

**Rework.** A rework lot runs the reworked step again, which uses that station's hours again and can make a new defect. Then it goes **straight back to the inspection that found it**, without repeating the steps in between: a hand-finished part is not machined twice. Once through that inspection it is ordinary parts again. Forward load counts only the steps a rework lot will run. This is a Sim reading; the contract says only where rework returns to.

**A lot with no parts left** is taken off the floor.

**Splitting** a lot at a batch station shares its hidden defects in proportion to the parts each side takes, rounded down for the part split off.

**A job is through** when every lot it has left is past the last step.

- With every part ordered: it ships, as before.
- With fewer: its status becomes `short` and it waits. **Nothing ships short by itself** (Eric, Dec 18: "I need to have the choice to do either option").

**`ship-short`** ships the good parts. The invoice is for those; `shippedQuantity` records them. The delivery counts against the record even when on time. A job with no good parts can be closed this way: nothing ships and nothing is invoiced. Refused unless the job is `short`.

**`remake`** releases one make-up lot (`makeup: true`) for the parts the job is missing: the quantity ordered less every part still in its lots. Material is bought again. Allowed on a job that is on the floor or short at the dock, as soon as scrap is known; refused when nothing is missing. The make-up lot runs the whole route, so one printed part still costs a furnace cycle, and it can scrap too. Parts out for rework are not missing.

**A delivery is good** on the record only if it shipped on or before the promise day, complete, and no part of it has been reported defective since.

**Escapes.** A shipped job's hidden defects go to `hiddenEscapes`. `escapeReportDays` after delivery the customer reports them, at the first hour of that day and before any receipt is collected:

- `Job.escapesReported` and the family's yield record go up.
- Each part is credited at the job's price: off the invoice if it is unpaid, else refunded from cash (ledger kind `credit`).
- The delivery turns bad on the record, and prices on that customer's open offers move with it (section 8a).
- If the customer's profile has `escapeCostsNextOrder`, its next order is not placed. No draw is made for it.

**The shop's own yield record.** `ShopView.yield` has one entry per family released: parts started (make-up parts included), scrapped, reworked, shipped, and escapes reported. It counts only what inspection found and customers reported, so it flatters a shop that inspects little until the reports come in.

**Every part is accounted for:** parts ordered plus parts remade equal parts shipped plus parts scrapped plus parts still on the floor.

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

- **Load window.** A batch station starts a load only in an hour that begins inside the day shift: weekdays, 08:00 to 16:00 (the shift calendar of section 2; rule constants `SHIFT_START_HOUR` 8, `SHIFT_HOURS` 8, `SHIFT_DAYS` 5). A person loads the furnace. Since issue #54 a load may also start in any other hour when someone is working in the building, on a second shift or on weekend overtime (section 3a).
- **Clock time.** Once started, a cycle runs `setup (if a changeover) + cycleHours` of clock time straight through, nights and weekends included. A 10 h cycle loaded Monday 08:00 is done at 18:00; one loaded Friday 15:00 is done Saturday 01:00.
- **Consequences.** A load ready at 16:00 or later waits for the next weekday morning; one ready Friday evening waits for Monday 08:00. A 10 h cycle started at 08:00 ends after the shift, so the next load waits for tomorrow: at most one 10 h load starts per weekday. With a second shift in the building that changes: the 08:00 load is out at 18:00 and a second can go in the same evening, so two loads a weekday become possible. The furnace's `hoursPerTurn` (50 in Option A, five loads) is still what ranks it for the bottleneck, so with a second shift the ranking understates what the furnace can do. That number is the Designer's; flagged in the PR for #58.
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

## 8. Cash (design 4, truth 7; issue #6)

Money moves on the hour a thing happens, never on a schedule the player can shift. Every movement is a `LedgerEntry`; `cash` is the starting cash plus the sum of the ledger.

**Money out**

- `release`: material for the whole job is paid at once (design 4: material is bought when a job starts). Ledger kind `material`.
- `release` in plates (Eric, Dec 17: work is released in whole build plates; issue #37): when the move has `platesPerLot` and the family has `partsPerPlate`, each lot is `platesPerLot x partsPerPlate` parts and `lotSize` is ignored (the UI sends both). If the job is not a whole number of plates, the last lot holds what is left, a part-full plate. `platesPerLot` below 1 or not whole is rejected and nothing changes. A family with no `partsPerPlate` releases by `lotSize` as before. The event says plates, for example "Released B1: 24 Bracket parts, 2 plates of 12, in lots of 1 plate (12 parts), material $X." Material is still paid for the job's parts, not for the plates.
- Outside processes: paid on dispatch. Kind `outside`.
- `buy-station`: `purchasePrice` paid at once. Kind `purchase`. The station's `costPerTurn` is charged from the end of the week it is bought in.
- At each week boundary, for the week that just ended: every station's `costPerTurn` and the shop's `overheadPerTurn` (two entries of kind `station`), then wages (kind `labor`, one entry per station that has paid people).
- **Wages.** Each person on a station's crew has a weekly wage. The starting crew is paid the scenario's wage for their station (`optionAWages`: technician, machinist, and the owner at zero). A person hired later is paid the scenario's hire option for that station's process (`optionAHireOptions`), so a hired inspector costs the inspector wage, not the owner's zero, and a person for a bought second bench costs the technician wage.
- **Second shift premium.** A person on the second shift is paid the day wage times `1 + secondShiftPremium` from the scenario (Option A: 20%, set by Eric). The premium is fixed when they are hired.
- **Overtime pay.** For each weekend hour a person is in on overtime they earn `overtimeRate` (Option A: 1.5, the US Fair Labor Standards Act floor) times their own hourly rate, which is their weekly wage over the station's `hoursPerTurn`. A second-shift person's rate already carries the premium, so their overtime hour costs 1.8 times the day rate. People are paid for coming in whether or not work was waiting. Overtime is paid at the week boundary as kind `labor` with the note "Overtime, <station>", and hours after the switch is turned off are not paid. The owner at inspection is paid nothing, so the owner's overtime is free (design, question 6).
- **`hire-operator` costs cash now.** The new person's first week is paid at the moment of hiring (kind `hire`). At that week's end they are not paid again; from the next week on they are paid with everyone else. The scenario data holds no separate hiring fee, so the sim charges none. If a scenario lists hire options and none fits the station's process, the hire is rejected; the sim does not invent a wage. A shop started with no scenario data pays no wages (test shops).

**Money in**

- **Shipping.** A job ships whole, in the hour its last lot finishes the route (truth 1: every lot has been through every step, so nothing ships with a step missing). The job gets `status: 'shipped'` and `shippedDay`; its lots leave the floor; any defects no inspection found go with it as `hiddenEscapes` (issue #5 will put numbers there). Shipping brings no cash.
- **The invoice.** Shipping creates a `Receivable` for `parts shipped x pricePerPart`, due `shippedDay + paymentTermsDays`. Payment terms come from the scenario (`optionASettings.paymentTermsDays`, 30); with no scenario data the sim uses net-30 from design 7.
- **The receipt.** At the first hour of the due day the customer pays: cash rises, the ledger gets kind `receipt` with the job id, the receivable is gone, the job is `paid`. Customers always pay in full and on the day.

**Cash below zero.** Nothing stops cash from going negative: material, wages and fixed costs are still paid. The week's account states the cash and what customers owe. What the game should do at zero (refuse to release, a credit line with interest, the end of the game) is not in the design and is **a question for Eric**; the sim does not pick one.

**Truth 7 in the tests.** `tests/sim/cash.test.ts` runs a one-bench shop that clears $1,700 on every job after its material and the whole week's costs. It ships a job a week from week 1 and is paid from day 34. Cash goes below zero on day 14, three weeks before the first receipt, while customers owe it $8,000.

## 8a. Customers, offers and quoting (design 4; issue #6)

**Offers.** Scripted customers post offers from the scenario's `CustomerProfile` list at the week review, the opening review included. Weeks are counted from 0 at the start of the game, as the data counts them: a profile posts in week `firstOfferTurn` and every `everyTurns` weeks after. Each offer gets:

- `quantity`: one seeded draw. For a family with `partsPerPlate`, a whole number of plates, each count inside `quantityRange` equally likely (manifolds 12, 18 or 24). For a family with no plate, any whole number in the range. Uniform is the Sim agent's rule choice; the range is the Designer's.
- `needDay`: the day of posting plus `needAfterDays`.
- `expiresTurn`: the last week whose review shows the offer, `posting week + openTurns - 1`. With `openTurns` 2 the player sees an offer at two reviews. An offer that closes unanswered is named in the week's account.
- `maxPricePerPart`: the customer's hidden maximum at that moment (below). Never in the view.

**The `quote` move** (week review only) names an offer, a price per part and a promise day. The customer answers at once:

> The quote is accepted if the price per part is at or below the customer's current hidden maximum **and** the promise day is on or before the need day. Otherwise it is lost.

Either way the offer leaves the board and a `Job` is recorded with the quoted price and promise, `status: 'won'` or `'lost'`. One quote per offer: a second try would let the player find the maximum by asking. The account says which test failed (a late promise, a price above what the customer will pay) and never states the maximum. A quote with no price, a promise day before today, or an unknown offer is rejected as a move and changes nothing. `status: 'quoted'` is not used: answers do not wait a week in Phase 1.

**The delivery record.** When a job ships, the delivery is on time if `shippedDay <= promiseDay`. A customer's `deliveryScore` is the share of its last 10 deliveries that were on time (design 7: window of 10). Until there are 10, each missing one counts at the record the customer started with (design 5.2 and 7: 0.80). So from 0.80 the first late delivery gives 0.72 and the first on-time one 0.82. Escapes will count against the record when issue #5 lands.

**The hidden maximum** (data: `maxPricePerPart`, `priceSensitivity`):

```
maximum now = starting maximum x (1 - priceSensitivity x record lost)
record lost = starting record - record now, never below 0
```

At sensitivity 0.5, a record that has fallen from 0.80 to 0.72 lowers a $100 maximum to $96. A record above its start does not raise the maximum; the data describes only a drop. Open offers from that customer move with its record too. `escapeCostsNextOrder` is not used until issue #5.

## 8b. The board: requests, bids, awards, and how demand grows (design 5.2, 5.3, 5.7; issue #90)

The first slice of the board (Eric, Dec 18). A scenario with no board data has no board: no board fields in the view, every company visible, the two board moves refused, and clients' orders exactly as section 8a says. The rule is `src/sim/board.ts`; the numbers are the Designer's (`optionABoard`, `optionABuyers`, `optionABuyerProfiles`, `optionARivals`).

**Who is who.** A *client* sends its offers to the shop directly (section 8a). A *buyer* does not know the shop: it posts a *request* on the board and several shops bid. Buyers are in `ShopState.customers` from the start with `buyer: true`; the view lists a buyer only once the shop has seen one of its requests.

**Requests.** Each buyer posts on its own cadence (`firstRequestTurn`, `everyTurns`), with one seeded draw for quantity (whole plates where the family has one). A request states the part, quantity, need day, what a late day costs the buyer, and when the award is made (`closingTurn = turn posted + openTurns`; the award is made as that turn's review opens, at the end of week `closingTurn - 1`, so the last review to bid at is the one before). Ids are `r-1`, `r-2`, ... in posting order.

**Reach (sold).** Reach is a number from 0 to 1. The shop sees a request when its reach is at or above the buyer's `knowsAt`. `set-selling { hours }` (week review only, a whole number from 0 to the owner's station's weekly hours) sets the owner's selling hours. At each week review:

```
with selling hours   reach = reach + hours x reachPerSellingHour x (1 - reach)
with none            reach = reach - reachLostPerIdleWeek, never below the starting reach
```

The hours are the owner's and are not worked at the owner's station: the owner's day shift there is that much shorter each day (5 of 15 h sold makes a 3 h day a 2 h day), in the hours the station gets, in `weeklyCapacity`, and in `stationHoursFor` when the roster carries `selling`. A request posted while its buyer was out of reach is seen later if reach rises while it is still open. The floor at the starting reach is the Sim's choice and is open for Eric (PR for #90).

**Bids.** `bid { request, pricePerPart, promiseDay }` (week review only) on a request that is open and seen. Price above zero, promise a whole day not before today. A second bid on the same request replaces the first. Bids are sealed: the view carries the shop's own open bids and nobody else's.

**The other shops (design 5.3).** Each has a weekly capacity in hours, a share of it taken by its other customers (drawn again each week inside `otherWork`), and the board work it has won and not yet worked off. Its load is `u = min(0.99, other work + committed hours / capacity)`. On a request for a part it makes:

```
above 95% load       no bid
price per part       = round(base price x (1 + priceRise x u))
promise day          = today + ceil(hours / capacity x 7) + round(waitDaysAtHalf x u / (1 - u))
```

So a fuller shop bids dearer and later, and the wait grows without limit near full (truth 8). A shop that wins adds the job's hours to its committed work and works them off week by week. One draw against its `reliability` decides whether the job ships by its promise; a late one ships `lateDays` later. When the job ships its record moves by the same window rule as the shop's. None of this state is in the view: the player sees a shop's name, processes and record only.

**Awards (design 5.2).** At the review where a request closes, every bid is priced by the rule:

```
evaluated = bid + days promised past the need date x daily cost of delay + bid x riskMarkup x (1 - record)
```

`bid` is price per part times quantity. The lowest evaluated price wins; a dead tie goes to the shop. `priceBid(state, request, pricePerPart, promiseDay)` gives the screens the shop's bid as the buyer will price it today, with the shop's record and the scenario's risk markup, so they hold no rule; `evaluateBid` is the bare rule. If the shop wins, a `Job` with the request's id is recorded as `won` at the bid's price and promise, and from there it is a job like any other. The award notice (`ShopView.awards`, newest first, the last `awardsKept`) carries the winner, the winning bid and the shop's own bid, each in the rule's three parts. It is kept only for requests the shop had seen. Order at the review: the other shops' week, then awards, then reach, then new requests. So a request is never first shown and awarded in the same review.

The design has no reserve price: if no other shop bids, any bid of the shop's wins. That is open for Eric (PR for #90).

**The shop's own record.** `ShopView.deliveryScore` is the share of the shop's last `scoreWindow` jobs, for any customer, that shipped by the promise, in full, with no defect reported since; missing ones count at `newShopScore` (0.80). It is the record the award rule prices the shop's bids with. Each customer's own record (section 8a) still sets that customer's maximum price and order size.

**Found.** A board job delivered on time and in full to a buyer starts a wait of `escapeReportDays`. If the buyer has reported no defect in it by the day after, the buyer becomes a client: `buyer` is cleared, its open requests and the shop's bids on them are withdrawn, and from the next week it sends offers directly on the buyer profile's cadence, quantity, need and maximum price. A late or short delivery, or an escape reported in time, does not make a client; the buyer stays on the board.

**Earned.** In a scenario with a board, each client's orders move with its own record:

```
order size = drawn quantity x (1 + earnedSize x (record - newShopScore)), kept inside earnedSizeRange, in whole plates
next order = a week sooner when the record is at or above earnedSoonerAt, a week later below earnedSlowerBelow
```

At the starting record both are exactly the profile's own, so a game with no deliveries yet plays as before.

**Randomness.** The board draws from its own stream (`BoardState.rngState`, seeded from the game's seed), so adding a board does not change any draw the rest of the game makes, and the game's own stream is the same with or without one.

## 8c. The last ten deliveries, and a job projected against its promise (issue #80 section 5; issue #96)

Eric played the board and could not see his delivery record falling before it had ("I can't see it"). These two things let the screens show it forming. Neither changes how the game plays.

**Waits.** When work starts on a lot, the sim notes how long the lot sat in that station's queue, in clock hours from joining it (nights and weekends count: the lot was waiting). For each job in the shop it keeps the longest such wait at each station (`flow.waited`).

**Delivery marks.** `ShopView.deliveries` is the shop's last ten deliveries for any customer, oldest first (`office.marks`), in a shop with a board or without. Each mark has the job, customer and ship day, whether it was good, its faults (`late`, `short`, and `escape` once the customer reports a defect, which turns a good mark bad), days late, and the station where the job waited longest with that wait. When a delivery counts against the record the week's account says so: the job, why, and where it waited longest and for how long.

**The projection.** `projectJobs(state)` (exported from `src/sim/index.ts`, not part of the view because it costs a forward run) gives, for each released job, the day it is projected to ship, how many days past its promise that is, and the station where its lots are projected to wait longest from now. It runs a copy of the shop forward hour by hour for up to twelve weeks:

- as it is set up now: the same crew, shifts, overtime and selling hours, every lot where it is;
- with nothing new released;
- with nothing more scrapped or sent back: every step's defect rate is zero in the copy, so no draw is made;
- without the defects nobody has found: they are removed from the copy, so the projection cannot give them away.

So it is the shop's own schedule: right about capacity and queues, blind to scrap. A job loses time against it whenever parts are scrapped or reworked. A job whose scrap has already left it short is projected to the day its last lot reaches the dock. A job that does not ship inside the horizon has no projected day, and its days late are counted to the horizon's last day. The state passed in is not changed and none of the game's random streams move, so a game replays the same whether or not the projection is ever asked for.

## 8d. A hire at the owner's station (Eric, Dec 19; issue #100)

A station the owner works part time can carry `hiredHoursPerTurn` (inspection in Option A: the owner's 15 h, a hired inspector's 40 h). At such a station:

- **The first hire takes the owner's place.** The owner comes off the station's payroll (`office.ownerOff` keeps the owner's entry and hours), the hire takes the day shift at the day wage, and the station's `hoursPerTurn` becomes the hired hours. `nextHire` in the view says day shift before the hire is made.
- **A second hire** works the second shift with the premium, as at any station with one person a shift. There is no room for a third.
- **The owner off the station** is listed in the view's people with `off: true`, on no shift, paid nothing, and cannot be let go.
- **Selling.** The owner's selling hours are capped at the owner's own hours a week (15) on the station or off it. Off the station they come out of no station: `Selling.station` is null and the station keeps all its hours.
- **Letting the last hired person go** puts the owner back on the day shift and `hoursPerTurn` back to the owner's hours. Selling hours come out of the station again.

Every other station, and a station with no `hiredHoursPerTurn`, is unchanged: a hire joins the people already there.

## 9. The player's view

`buildView(state)` builds the view field by field. With a board (section 8b) it adds the requests the shop has seen, its own open bids, award notices, the other shops by name, processes and record, selling and reach, and the shop's own record; it never carries another shop's load, capacity, prices, reliability or unshipped jobs, a request the shop has not seen, a buyer it has not seen, or a buyer's `knowsAt`. It never carries hidden defects, hidden escapes, the RNG state, a customer's maximum price, the scenario's customer profiles, the scenario's list of people to hire, the payroll's own bookkeeping (who was paid through which week), `lastFamily`, the move log or the sim's flow and office bookkeeping. What the shop's own people cost is the player's to know: `labor` gives, for each crewed station, the people on each shift, the weekly wages, the cost of one overtime day and the shift and wage of the next hire (absent when both shifts are full or the scenario has nobody to hire). `overtime` gives the switch for each station. `lastTurnEvents` is a plain account of what happened since the clock last resumed: lots released, sent out, back, finished, jobs shipped and paid, quotes answered, offers posted and closed, and at each week boundary each station's hours worked, work waiting, the fixed costs, wages, cash and what customers owe. No advice.

## 10. Randomness

All draws go through `src/sim/rng.ts` (mulberry32). `nextRandom(state)` is the pure step used with `ShopState.rngState`, so a saved game resumes the same sequence. The only draws so far are offer quantities, one per offer in profile order (section 8a); yield and inspection (issue #5) will add more. The board has a stream of its own (section 8b).

## 11. Not yet in the contract (requests for the Lead)

The sim keeps these in `SimState.flow` until the contract has a place for them:

- `active`: work a station has started, with hours left. Needed so long jobs (a 30 h build, a 10 h furnace cycle) carry across hours and weeks.
- `outsideDue`: tick each outside lot comes back.
- `queuedAt`: tick each lot joined its queue (the furnace's one-week rule, and later the wait time a player sees).
- `weekWorked`, `weekAvailable`, `lastWorked`, `lastAvailable`: hours for utilization.
- `events`: the account behind `lastTurnEvents`.
- `nextLot`: lot id counter.

And these in `SimState.office` (issue #6):

- `rules`: the scenario data the game was started with (wages, hire options, customer profiles, payment terms).
- `payroll`: each person at each station, longest-serving first, with their id, name, role, years, base wage, the week they joined and the last week they were paid for.
- `nextPerson`, `joined`, `poolUsed`: the person id counter, how many people have ever joined each station (for plain names), and how many names each hire list has given out.
- `rules.crew` and `rules.hirePool`: the scenario's names (issue #65). Both are optional, so a test shop's rules need neither.
- `deliveries` and `startScore`: each customer's last 10 deliveries and the record it started with.
- `nextOffer`: offer id counter (`j-1`, `j-2`, ...; a won job keeps its offer's id).
- `board` (issue #90, only in a scenario with board data): the board's own RNG state, every open request with whether the shop has seen it, the shop's sealed bids, award notices, each other shop's private state (committed hours, this week's other work, its deliveries and record, jobs not yet shipped), reach and selling hours, the buyers the shop has seen, the shop's own last deliveries, board jobs waiting to make a client, the profiles of buyers who became clients, and each client's next order week. `rules.board` holds the scenario's board data.

**Request for the Lead: scenario data has no place in the contract.** `StartingShop` carries the opening position only, and the UI calls `createGame(optionA, seed)`. So that the played game has wages and offers without a contract or UI change, `createGame(start, seed, rules?)` looks the data up by the StartingShop object (`src/sim/scenario.ts`): `optionA` gets Option A's wages, hire options, customer profiles and payment terms from `src/data/`; any other StartingShop, including a copy of `optionA` with different jobs, gets none unless the caller passes `rules`. `replay` takes the same optional argument. A cleaner home is a field on `StartingShop` or a scenario object the UI passes in.

All other types come from the contract in `src/shared/game.ts`: `SimState` is the contract's `ShopState` plus `flow`, `buildView` returns a `ShopView`, moves are `ShopMove`, and phase checks read the contract's `MOVES_ANY_TIME` and `MOVES_IN_REVIEW` lists. `src/sim/types.ts` holds only `flow` and `MoveError`.

## 11a. Starting a game

`createGame(start, seed, rules?)` takes the contract's `StartingShop` (the scenario's opening position from `src/data/`) and returns a `SimState` at tick 0, paused in week review, with the opening offers posted. `rules` is the scenario data beside the start (section 11). `createShop` is the same function under its old name. Crew is copied for every station that needs an operator (missing entries become 0). Each job keeps its `needDay`; if the starting data leaves it out, the sim sets it to the job's `promiseDay` (the promise was made to the customer's need date). The sim does not read the Designer's side exports such as `optionAOpeningOffers` to find it. Inspection sampling starts at 1 (every part) at each inspection station. Scripted customers that post offers are game data the Designer keeps in `src/data/`; the sim reads them as `rules` (sections 8a and 11).

## 12. Extension points

