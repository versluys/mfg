# Starting shop options (Phase 1)

Issue: #3. Status: options for Eric to pick. Nothing here is built yet.

Eric, Dec 17: post-processing is usually the bottleneck in a real metal additive shop. The starting cast has to make that true by itself, with no scripted event and no tutorial line. This doc gives three different shops that each get there by a different mechanism, so Eric can pick the lesson he wants the first hours of play to teach.

## How to read the numbers

Every number carries one of two labels.

- `sourced [Sn]`: taken from or bounded by a published source listed at the end. Where a source gives a range, the value picked inside it is still a choice.
- `tuning`: invented by the Designer to be plausible and to set the right ratios. To be set in playtest. Not a measured figure.

Absolutes will move in playtest. The ratios are the curriculum and should survive tuning:

1. **Printer hours are machine hours, post-processing hours are people hours.** A powder bed printer runs unattended through nights and weekends (about 140 usable hours a week). Depowdering, part removal, support removal, machining and inspection run on a 40 hour shift. A printer that is merely half busy already feeds more parts than one technician can clean.
2. **Post-processing is a modest share of cost and a large share of labor.** Published surveys put post-processing at roughly 27% to 40% of metal additive part cost [S1, S2, S3, S4], with some companies estimating 60% [S4]. That is not in tension with it being the bottleneck: printer hours are cheap per hour once the machine is paid for, and post hours are skilled labor that cannot be stretched past the shift.
3. **Batch steps add waiting, not just processing.** A furnace load or an outside heat treat lot waits until it is full or until the truck leaves.

Shared assumptions across options (all `tuning` unless marked):

| Item | Value | Label |
|---|---|---|
| Turn | 1 week | design section 7 |
| Shift | 40 labor hours per person per week | tuning |
| Loaded labor cost, technician | $1,500 per week | tuning |
| Loaded labor cost, machinist | $1,700 per week | tuning |
| Owner | does quoting and inspection, takes no wage in the sim | tuning |
| Rent and utilities | $900 to $1,200 per week, by option | tuning |
| Customer terms | net-30 (paid 30 days after delivery) | design section 7 |
| Material | paid when the job starts | design section 4 |

Acronyms used below: LPBF, laser powder bed fusion (a laser melts metal powder layer by layer on a steel build plate); EDM, electrical discharge machining (cutting metal with a spark from a moving wire); CMM, coordinate measuring machine (a probe that measures part geometry); 316L and 17-4PH, two common stainless steels; HIP, hot isostatic pressing (heat plus gas pressure to close internal pores).

---

## Option A: integrated LPBF shop, everything in house

**The shop.** One single-laser LPBF printer, an in-house box furnace for stress relief, a bandsaw for cutting parts off the plate, one technician on a bench, one machinist on a used 3-axis mill, and the owner inspecting with hand gauges (no CMM). This is the shop most people picture when they hear "metal printing shop."

**Lesson it makes unavoidable.** The printer is the expensive, impressive machine and it is not the constraint. The first reflex (buy a second printer) makes the queue worse. The fix that works is cheap and boring: another pair of hands at the bench. Then the mill shows up as the next constraint, then inspection.

### Stations

Route order for every part: print, depowder, stress relief (parts still on the plate), saw off plate, support removal and hand finish, machining, inspection, ship. Stress relief before removal is standard practice so parts do not spring when cut free.

| Station | Capacity (h/week) | Setup | Batch | Weekly cost | Label |
|---|---|---|---|---|---|
| LPBF printer | 140 machine hours (24/7 at about 83% uptime) | 3 h per build (plate install, powder load, inert gas purge) | one plate | $2,500 payment and service, plus $300 gas and filters | tuning |
| Depowder and bandsaw | shares the technician; 1.5 h per plate including cut | 0.5 h per plate | one plate | in technician cost | tuning; saw "in minutes" per cut vs a few hours for wire EDM [S5]; saw needs at least 2 mm extra stock [S8] |
| Stress relief furnace | 5 loads per week (loaded on shift, runs overnight) | 0.5 h load and unload | 1 plate per load | $150 (about $25,000 furnace, financed) | furnace price `sourced [S5]` ($10,000 to $30,000 for non-vacuum); load rule `tuning` |
| Furnace cycle | 10 h door to door: about 2 h hold, the rest ramp and cool | | | | hold `sourced [S6]` (650 C for up to 2 h for 316H); ramp and cool `tuning` |
| Bench: support removal and hand finish | 40 (one technician) | none | per part | $1,500 | tuning |
| 3-axis mill | 40 (one machinist) | 1.5 to 2 h fixture setup per lot | per lot | $600 used mill payment, plus $1,700 machinist | tuning |
| Inspection | 15 (owner, hand gauges and surface plate) | 0.25 h per lot | per lot | none (owner) | tuning |

### Part families

| | Manifold block | Topology bracket | Fluid nozzle |
|---|---|---|---|
| What it is | 316L block with internal drilled-in-print channels, ports machined after | 17-4PH organic bracket, many overhangs | 316L nozzle with internal passages |
| Parts per plate | 6 | 12 | 10 |
| Build time per plate | 30 h | 30 h | 32 h |
| Printer h per part | 5.0 | 2.5 | 3.2 |
| Saw h per part | 0.25 | 0.15 | 0.15 |
| Support removal and finish h | 0.75 | 1.75 | 1.25 (includes clearing powder from passages) |
| Machining h | 2.0 | 0.5 | 1.0 |
| Inspection h | 0.5 | 0.4 | 0.75 (includes flow check) |
| Post labor h per part (saw + bench + mill + inspect) | 3.5 | 2.8 | 3.15 |
| Ratio, post labor h to printer h | 0.70 | 1.12 | 0.98 |
| Material per part | $45 | $25 | $30 |
| Base defect: print | 3% | 5% | 4% |
| Base defect: support removal | 2% | 4% | 3% |
| Base defect: machining | 4% | 2% | 3% |
| Inspection catch rate | 80% | 80% | 60% (trapped powder is hard to see) |
| Price | $650 | $380 | $520 |

All values in this table are `tuning`. Printer hours per part are consistent with a single-laser build rate of 8 to 30 cubic centimeters per hour, run at about 80% of nameplate `sourced [S2]`, for parts of 30 to 60 cubic centimeters plus supports.

### Starting cash and customers

Starting cash: **$70,000** (`tuning`). Weekly fixed burn is about $7,950 (`tuning`, sum of the station costs above plus $1,200 rent). The first customer payment arrives around week 7 (two weeks to first delivery, then net-30), so the opening order book alone eats most of the cash before any comes back. That is truth 7 arriving without being staged.

| Customer | Part | Typical order | Need date | Price | Label |
|---|---|---|---|---|---|
| A hydraulic equipment builder | manifold block | 12 every 4 weeks | 5 weeks after order | $650 each | tuning |
| An industrial equipment maker | topology bracket | 24 every 3 weeks | 4 weeks after order | $380 each, price sensitive | tuning |
| A process equipment maker | fluid nozzle | 10 every 6 weeks | 6 weeks after order | $520 each; an escape costs the next order | tuning |

### Why post-processing becomes the bottleneck

At a full printer (about 126 printing hours after build setups, roughly 36 parts a week of an even mix) the post stations need about 52 h at the bench and saw against 40, about 48 h at the mill against 40, and about 20 h of inspection against 15. The furnace needs about 4.2 loads against 5. So every people station is over capacity before the printer is, and the bench is worst (about 130%). The opening order book runs the printer at about 55%, which puts the bench near 70% to 75% already, where design section 5.3's wait curve (u / (1 - u)) says queues start to climb steeply. A bracket-heavy month pushes the bench past 100% with the printer still half idle. Every number in this paragraph is computed from the `tuning` values above.

**First sensible fix.** Hire a second technician: $1,500 a week (`tuning`). The tempting wrong fix, a second printer, costs about $2,500 a week (`tuning`) and doubles the parts arriving at a bench that is already full. After the hire, the mill becomes the constraint; after a second machinist or a better fixture, inspection does.

### What Eric should check from his own floor experience

- Is support removal and hand finish really 0.75 to 1.75 h per part for parts this size, or is it closer to 0.25 h for well-designed parts and 4 h for bad ones? The spread matters more than the average.
- Does one stress relief load per workday feel right for a small box furnace, and would a real shop fit two plates per load?
- Is the bracket ratio (post labor about 1.1 times print hours) believable, or does it understate the hours on organic shapes?
- Did your shop see the mill or inspection become the next constraint after the bench, or something else (depowdering, paperwork, the saw)?
- Is $70,000 against about $8,000 a week of burn tight in a believable way for a one-printer shop?

---

## Option B: printer shop, heat treat and machining bought outside

**The shop.** The same LPBF printer and the same three part families, but only a bandsaw, a bench and the owner's inspection in house. Stress relief goes to an outside heat treater. Machining goes to an outside job shop. Build plates are a counted asset: the shop owns three.

**Lesson it makes unavoidable.** The bottleneck can be a thing you do not see on your floor. Because stress relief happens with parts still on the plate, each plate leaves the building for a week. With three plates, the printer starves for plates at about half its capacity, even though it is idle and nobody is busy. The cheapest fix in the game (more plates) is invisible unless the player follows a plate around. Then the outside machining lead time sets every promise date. This option is the bridge to Phase 2: the outside heat treater and job shop are the network, standing in as fixed price and fixed lead time (design section 4).

### Stations

Route order: print, depowder, outside stress relief (on plate), saw off plate, resurface plate, support removal and hand finish, outside machining, inspection, ship.

| Station | Capacity (h/week) | Setup | Batch | Weekly cost | Label |
|---|---|---|---|---|---|
| LPBF printer | 140 machine hours | 3 h per build | one plate | $2,500 plus $300 gas and filters | tuning |
| Build plates | 3 plates owned | | | $1,500 each to buy another | tuning |
| Outside stress relief | no capacity limit seen by the player | | one load, up to 4 plates, $550 per load regardless of fill | none, paid per load | price `sourced [S5]` ($500 to $600 a batch plus shipping); 1 week turnaround including shipping `tuning` |
| Depowder and bandsaw | shares the technician; 1.5 h per plate | 0.5 h per plate | one plate | in technician cost | tuning |
| Plate resurfacing | 1 h per plate on the bench (hand grind) or outside | | one plate | | tuning |
| Bench: support removal and hand finish | 40 (one technician) | none | per part | $1,500 | tuning |
| Outside machining | no capacity limit seen | | per lot | $95 per machine hour plus a $150 lot charge; 2 weeks lead time | tuning |
| Inspection | 15 (owner) | 0.25 h per lot | per lot | none | tuning |

Outside vendors want payment on pickup until the shop has a track record (`tuning`), so outside work drains cash 4 or more weeks before the customer pays for the part.

### Part families

Same three families, hours and prices as Option A, with machining hours now billed by the outside shop at $95 an hour instead of run in house. Material, defect rates and prices unchanged (`tuning`). Outside machining defect rate is drawn per lot (`tuning`, 3% mean), which the player cannot influence except by changing vendor, and changing vendor is not free (truth 4).

### Starting cash and customers

Starting cash: **$50,000** (`tuning`). Weekly fixed burn about $5,200 (`tuning`: printer, gas, technician, $900 rent). Lower burn than Option A, but every lot carries outside charges paid up front.

Same three customers as Option A, with the need dates shortened by one week each (`tuning`), so the 2 week outside machining lead time plus 1 week heat treat turnaround makes the slack visible from the first quote.

### Why post-processing becomes the bottleneck

A plate's loop is: print about 1.3 days, wait to fill an outside heat treat load, out for a week, back for saw and resurface about a day. With a one plate per load habit that is about 9 to 10 days per plate, so three plates carry about 2.2 builds a week against a printer that could run about 4.5. The printer sits idle with work in the queue, and the cause is a post step happening somewhere else. If the player batches plates to fill the $550 load, cost per plate falls and the loop gets longer. Once plates are fixed, the bench is the same 40 hour constraint as Option A, and the outside machining lead time dominates every promise date. Computed from the `tuning` values above.

**First sensible fix.** Two more build plates: about $3,000 once (`tuning`). It roughly doubles printer throughput for the price of one week of the printer payment. The next fix is the second technician ($1,500 a week, `tuning`), then the choice of buying a furnace (about $25,000, `sourced [S5]` range) to take the plate loop in house.

### What Eric should check from his own floor experience

- Did plates ever limit the printer in your shop, and was three plates per printer typical for a small shop?
- Is one week a fair door-to-door time for outside stress relief nearby, and would a heat treater run a partial load at the same price?
- Is 2 weeks a fair lead time from a local job shop for small lots of finish machining on printed parts, and $95 an hour plausible?
- Did outside vendors want payment up front from a new additive shop?
- Does plate resurfacing deserve its own step, or is it noise?

---

## Option C: metal binder jet shop with an in-house sintering furnace

**The shop.** A metal binder jet printer (an inkjet head glues stainless powder into "green" parts, which are then cured, cleaned of loose powder and sintered to near full density), a curing oven, a depowdering bench, one sintering furnace, a tumbler for finishing, and the owner inspecting by sample. Parts are small and orders are hundreds, not dozens.

**Lesson it makes unavoidable.** The printer is fast and nearly irrelevant to throughput. A full build box prints overnight; the shop is limited by how many green parts one person can depowder without breaking them, and by one long sintering cycle that turns a batch decision into a schedule decision. Shrinkage during sintering adds a scrap mechanism that has nothing to do with the printer.

### Stations

Route order: print box, cure, depowder (green parts, fragile), sinter, tumble, inspection (sample), ship.

| Station | Capacity (h/week) | Setup | Batch | Weekly cost | Label |
|---|---|---|---|---|---|
| Binder jet printer | 120 machine hours; one build box takes about 10 h | 1.5 h per box | one box (part count by family) | $2,200 payment and service | tuning |
| Curing oven | 1 box per cycle, about 3 h | 0.25 h | one box | $60 | cure "a couple of hours" at 150 to 260 C `sourced [S7]`; the rest `tuning` |
| Depowder bench | 40 (one technician) | 0.5 h per box | per part | $1,500 | tuning |
| Sintering furnace | 4 cycles per week (each about 30 h door to door, loaded on shift) | 1 h load and unload | about 1.5 boxes of parts per load | $900 (expensive furnace, financed) | hold steps (300 C, 600 C, 1400 C example cycle) `sourced [S7]`; cycle length, capacity and cost `tuning` |
| Tumbler | 40 machine hours, unattended | 0.25 h per load | per load | $50 | tuning |
| Inspection | 15 (owner, sample of each lot) | 0.25 h per lot | sample | none | tuning |

### Part families

| | Small valve lever | Fluid fitting body | Flat mounting plate |
|---|---|---|---|
| Material | 17-4PH | 316L | 316L |
| Parts per box | 400 | 250 | 120 |
| Printer h per part | 0.025 | 0.04 | 0.083 |
| Depowder h per part | 0.05 | 0.08 | 0.06 |
| Ratio, depowder h to printer h | 2.0 | 2.0 | 0.72 |
| Sinter load share | 600 per load | 375 per load | 180 per load |
| Material per part | $1.20 | $2.50 | $3.00 |
| Base defect: green part breakage in depowder | 2% | 3% | 1% |
| Base defect: sinter distortion | 2% | 3% | 9% (thin flat parts sag as they shrink) |
| Inspection catch rate | 70% (sampling) | 70% | 90% (flatness is easy to check) |
| Price | $14 | $24 | $38 |

All values in this table are `tuning`, except that sinter distortion being worst on thin flat parts follows from the 15% to 20% volume shrinkage during densification `sourced [S7]`.

### Starting cash and customers

Starting cash: **$65,000** (`tuning`). Weekly fixed burn about $5,900 (`tuning`: printer, oven, technician, furnace, tumbler, $1,200 rent).

| Customer | Part | Typical order | Need date | Price | Label |
|---|---|---|---|---|---|
| A consumer appliance maker | valve lever | 800 every 4 weeks | 4 weeks after order | $14 each | tuning |
| A fluid fitting distributor | fitting body | 500 every 5 weeks | 5 weeks after order | $24 each | tuning |
| An instrument maker | mounting plate | 150 every 6 weeks | 6 weeks after order | $38 each, rejects on flatness | tuning |

### Why post-processing becomes the bottleneck

The printer can make a box of 400 levers in about 10 hours. Depowdering those levers takes about 20 hours of careful hands, half the technician's week. The sintering furnace takes 1.5 boxes per 30 hour cycle and can run 4 cycles a week, so it caps the shop at about 6 boxes a week while the printer could do about 10. Running the furnace half full to make a date costs a whole cycle. Computed from the `tuning` values above.

**First sensible fix.** A part-time second depowder technician, about $900 a week (`tuning`), then filling furnace loads smartly. The big fix, a second sintering furnace, costs far more than a second printer would (`tuning`), which is the opposite of what a newcomer expects.

### What Eric should check from his own floor experience

- Is a depowder rate of 10 to 20 small green parts an hour plausible, and is green-part breakage a real scrap driver?
- Is a 30 hour sintering cycle with about 1.5 build boxes per load the right shape for a small shop furnace?
- Does this option teach the same truth as A, or is it a different shop that belongs in Phase 2 as an AI neighbor instead?

---

## Designer's recommendation

**Option A**, with one piece borrowed later from B. A teaches the core truth Eric named (post-processing, a people-hours station, is the bottleneck, and the printer is not) with the least new rule work, and it makes every fix expose the next constraint in a believable order: bench, mill, inspection, furnace. Option B's build plate loop is the best single lesson in this doc, but it needs a new Sim rule (a fixture that travels with the parts) and leans on outside vendors before Phase 2 exists. It could arrive as a mid-game event in A: the furnace breaks, stress relief goes outside, and plates suddenly matter. Option C is a sound shop, and its lessons (batching and printer speed being irrelevant) are strong, but its scale (hundreds of parts at $14) makes Phase 1 a different game. It would make a good AI neighbor in the Phase 2 region.

## Rules each option needs from Sim

Not opening issues until Eric picks. Listed so the pick is made with the cost in view.

- All options: machine stations that run unattended on 24/7 hours alongside labor stations on 40 hour shifts. Batch stations (furnace, curing oven, sinter) that hold a load until full or until the player starts it.
- Option A: nothing beyond the above.
- Option B: a counted fixture (build plate) that travels with its parts through outside steps and must return before the next build. Outside steps with fixed price and lead time (already in design section 4). Payment on pickup for outside vendors.
- Option C: sampled inspection, and per-part yield on very large lots without a per-part event cost.
- Open question for Sim, not a rule request yet: should one technician's 40 hours be a pool shared across the saw, bench and furnace loading, or should each station hold its own hours? A shared pool is more true, and makes the bottleneck harder to see.

## Sources

- [S1] Wohlers Report 2021 figure (post-processing nearly 27% of the cost of producing additively manufactured parts), as reported in Laser Focus World, "Wohlers Associates publishes report on post-processing in additive manufacturing." https://www.laserfocusworld.com/industrial-laser-solutions/article/14222033/wohlers-associates-publishes-report-on-postprocessing-in-additive-manufacturing
- [S2] OpenStax, *Additive Manufacturing Essentials*, section 8.3 "The Business Case: Definitions and Considerations" (post-processing 30% to 40% of total part cost; single-laser powder bed build rate about 8 to 30 cubic centimeters per hour, about 80% of that in practice). https://openstax.org/books/additive-manufacturing-essentials/pages/8-3-the-business-case-definitions-and-considerations
- [S3] Modern Machine Shop, "Industrializing AM: A Simple Cost Equation" (post-processing can double or triple the cost of a metal additive part and add a week to months depending on in house versus outsourced; cites a 2019 Wohlers survey at nearly 40% of part cost for pre and post processing). https://www.mmsonline.com/articles/industrializing-am-a-simple-cost-equation(2)
- [S4] Fraunhofer IAPT support structure study flyer (post-processing roughly 30% of metal additive part cost per the Wohlers 2023 post-processing report; some companies estimate around 60%). https://iapt.fraunhofer.de/content/dam/iapt/flyer/Fraunhofer_IAPT_Flyer_Supportstudy_A4.pdf
- [S5] Modern Machine Shop, "After the Build Is Done, Why Do the Bills Keep Coming?" (stress relieving a batch typically $500 to $600 plus shipping; furnace $10,000 to $30,000 versus about $100,000 for vacuum; wire EDM part removal $200 to $300 per plate and a few hours, bandsaw in minutes; heat treat and HIP $500 to $2,000). https://mmsonline.com/articles/why-do-the-bills-keep-coming
- [S6] Oak Ridge National Laboratory, "Post-build stress relief optimization for laser powder bed fusion 316H stainless steel" (650 C for up to 2 h gives the best balance). https://www.ornl.gov/publication/post-build-stress-relief-optimization-laser-powder-bed-fusion-316h-stainless-steel
- [S7] OpenStax, *Additive Manufacturing Essentials*, section 2.7 "Supporting Processes" (binder jet curing at 150 to 260 C for a couple of hours; shrinkage up to 15% to 20% by volume; example sinter cycle with holds at 300 C, 600 C and 1400 C). https://openstax.org/books/additive-manufacturing-essentials/pages/2-7-supporting-processes
- [S8] Metal AM magazine, "Separating metal AM parts from the build plate: an underestimated challenge" (bandsaw removal requires building at least 2 mm of additional stock). https://www.metal-am.com/?p=83326

## Build notes for Option A (issue #13)

Eric picked Option A on Dec 17. The build in `src/data/option-a.ts` differs from the table above in these ways, all `tuning`:

- **Customer cadences tightened.** At the table's cadences (12 manifolds every 4 weeks, 24 brackets every 3, 10 nozzles every 6) the printer runs at about 32%, not the 55% claimed above, and the shop loses about $2,500 a week at steady state. The build uses 18 manifolds every 3 weeks, 24 brackets every 2 and 10 nozzles every 4: printer about 53%, bench about 84%, mill about 51%, inspection about 65%, furnace about 45%, and about $1,100 a week left after fixed costs and material, before scrap and rework.
- **Depowder, saw and support removal are three route steps on one bench station**, so per-station labor still makes them compete for the one technician.
- **Printer build setup (3 h per plate) is folded into printer hours per part.** A separate 6 h family-change setup stands for a powder change.
- **Inspection stays at 15 owner hours.** Design 5.6 lists inspection at 40 h as an example of per-station labor; 15 h is what this option specified, and at 40 h inspection would never bind.
- **Bench consumables of $50 a week added**, so fixed burn is $8,000 a week.

At a full printer with an even mix, the bench needs about 133% of its hours, inspection about 131%, the mill about 104%, the furnace about 83%. Every people station is over before the printer is.
