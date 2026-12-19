# First Article: design brief

Owned by the Lead. Eric decides anything marked **Eric**. Everything else is a working proposal that agents may challenge in an issue. Every number here is a starting value for tuning, not a measured figure.

## 1. Purpose

A single-player shop and supplier-network simulation that Eric plays at `mfg.versluys.us` to understand how a manufacturing shop and the shops around it behave. The player grows a one-machine shop into a supplier other shops depend on. Understanding comes from living with consequences, so cause and effect must be true before anything is pretty.

**Eric, Dec 17:** shop flow first, then network dynamics. Process windows (tuning machine parameters against a hidden good region) are out.

**Eric, Dec 17: the clock.** The game plays like Mini Metro. A continuous clock runs and parts visibly flow between stations. The player can pause, change speed and adjust while it runs: release work, change inspection sampling, reorder queues. At the end of each game week the clock stops for a week review: what happened, new job offers to quote, and upgrades to buy. Weekly decisions (quoting, equipment, hiring) happen only at the review. In a real additive shop, post-processing is usually the bottleneck, not the printer; the starting shop must reproduce that from its numbers.

## 2. Truths the game keeps

If the simulation ever lets one of these happen, it is a bug. QA turns each into a test in `tests/truth/`; Eric approves the list.

1. A part cannot ship without the post-processing its route needs.
2. Complexity is not free: more steps, tighter tolerances or more features cost time, yield or both.
3. Inspection and rework cannot turn every defect into a good part. Some parts are scrap.
4. Switching material or supplier is not free: it costs time, money or requalification.
5. Quality is not a fixed machine percentage. It moves with load, setup, operator and the route.
6. Additive does not beat casting at every quantity. Per-part cost curves cross.
7. A profitable shop can run out of cash. Material is paid up front, customers pay later.
8. A busy shop is slow. Waiting time grows sharply as a resource approaches full load.

Lessons arrive through consequence. Screens explain what happened and why after a turn. They never tell the player what to think beforehand.

## 3. Core loop

Quote, build, measure, fix, scale. Throughput and yield pull against each other. Every fix exposes the next constraint, and delivered parts pay for the next machine.

## 4. Shop flow (Phase 1)

The player's shop as a flow of material through stations.

- **Stations.** Each machine or bench has a process, a capacity in hours per turn, a setup time, and a queue in front of it. Example cast: one printer, a saw for part removal, hand finishing, an outside heat treater.
- **Routes.** A part family has an ordered route of steps. Some steps can only be bought from outside (a stand-in for the network until Phase 2: fixed price and lead time).
- **Work in progress.** Parts sit in queues between stations. The player sees where they pile up. The station with the longest queue relative to its capacity is the bottleneck, and it moves when the player fixes it.
- **Yield as a flow.** Each step has a defect probability that rises with load and falls with care (slower settings, more setup). Defects become scrap, rework (which loops back and uses capacity again) or escapes (which reach the customer and hurt the delivery record).
- **Inspection has capacity.** Inspecting more catches more defects and creates a queue. Inspecting less ships faster and lets escapes through. Where inspection sits on the route matters: before an expensive step it saves that step's cost on bad parts.
- **Cash.** Material is bought when a job starts. The customer pays 30 days after delivery (net-30). Labor and machine payments go out every turn. The player can have a full order book and an empty bank.
- **Orders.** A small set of scripted customers post jobs with a quantity, a need date and a price. The player quotes from their own cost, queue and yield. A late or defective delivery lowers the delivery record and the next price the customer will pay.
- **Buying capacity.** The player can buy a second machine, hire an operator or add inspection. Each costs cash now and pays back only if it sits at the real bottleneck.
- **A hired inspector takes the owner's place (Eric, Dec 19; issue #100).** The owner inspects 15 hours a week. A hired inspector works 40 hours on the day shift at the day wage, and the owner steps off the station to sell. The owner's selling stays capped at the owner's own 15 hours a week, hired inspector or not. Before this, a hire landed on the second shift for 15 hours at a full-time wage plus the premium, which taught something false. The Lead's reading where Eric's words stop, open to his correction: once replaced the owner does not inspect at all; a second inspector works the second shift with the premium; if the last hired inspector is let go, the owner steps back on at 15 hours.
- **Shifts and overtime (Eric, Dec 18).** A station has room for a set number of people at once: one at a mill, one at an inspection station, two at a bench. A person hired beyond that does not add hours inside the day shift. They work a second shift on the same station at a 20% premium over the day wage, and while they are in the building the furnace can be loaded. Overtime is a switch per station, on and off with the workload, in place of a hire: the weekday crew comes in on the weekend and is paid the overtime rate. When anyone is working outside the day shift the floor is dimmed, not dark, and the clock runs at the day-shift pace. Issue #54.

  The Lead's reading where Eric's words stop, each open to his correction:
  - The second shift is weekdays 16:00 to 24:00, straight after the day shift.
  - Two shifts at most. A third person at a one-person station is refused, because a third shift would need a premium nobody has set.
  - The bench takes two per shift, so a third and fourth technician work the second shift.
  - A person hired for a bought second machine works days at the day wage.
  - Overtime is Saturday, or Saturday and Sunday, the player's choice per station. Each person works their own shift hours on those days.
  - Overtime pay is 1.5 times the person's own rate, so a second-shift person's overtime hour costs 1.8 times the day wage.
  - Overtime costs pay and nothing else for now. No fatigue or defect effect is modeled.
- **The crew, by name (Eric, Dec 18).** Every person on the payroll has an invented name, a role, a station, a shift, years of experience and a wage, and the player can let a person go. Issue #65.

  The Lead's reading where Eric's words stop, each open to his correction:
  - Letting someone go happens at the week review, like hiring. They leave at once and are not paid for the week ahead.
  - It costs nothing: no severance and no notice period. A first week's wage paid at hiring is not refunded.
  - The owner cannot be let go.
  - The longest-serving people at a station hold its day shift. If a day-shift person leaves and someone is on the second shift there, the longest-serving second-shift person moves to days and loses the premium.
  - Years of experience are shown and do nothing yet. Truth 5 says quality moves with the operator, so experience belongs with yield (issue #5).
  - A new hire is the next name on the scenario's list for that role, with no draw, so the same game always hires the same people.
- **Scrap, rework and escapes (Eric, Dec 18: "scrap isn't a factor yet and needs to be").** Yield as a flow, above, is built now (issue #5). When scrap leaves a job with fewer good parts than the customer ordered, Eric decided: "I need to have the choice to do either option." The player ships it short or remakes the missing parts.

  The Lead's reading where Eric's words stop, each open to his correction:
  - A defect is made when a lot finishes a step and stays hidden until an inspection step looks at the part. Inspection looks at the share of parts the player has set and finds its catch rate of the defects among them.
  - A found defect is scrapped or reworked, as the step that made it says. Scrap leaves the lot. Rework goes back to an earlier step as its own lot, uses that capacity again, and can pick up a new defect on the way.
  - The defect rate of a step rises with how full its station is and after a changeover. Years of experience and overtime do not move it yet (questions 5 and 7).
  - A job ships by itself only when it has every part ordered. One that finishes short waits at the dock with the status "short" until the player chooses.
  - **Ship short:** the good parts ship, the customer is invoiced for those, and the delivery counts against the record like a late one.
  - **Remake:** a make-up lot for the missing parts is released, material is bought again, and the job ships when it comes through. It can be chosen as soon as the scrap is known, before the rest of the job is finished. A make-up lot can scrap too.
  - A job ships once. No partial shipments.
  - A defect no inspection found ships. The customer finds it some days after delivery and reports it. Each reported part is credited back at its price, and the delivery counts against the record from then on.
  - Releasing extra parts on purpose to cover expected scrap is not built. Asked Dec 18, not decided.
- **The bandsaw and billet work (Eric, Dec 18).** "What about bringing in work that isn't print/HT/machine/inspect but is billet machine inspect?" And: "billet is cut from bar on the bandsaw. We should have a bandsaw station that upgrades to an EDM in the future." (EDM is electrical discharge machining: a wire cuts with sparks and no cutting force, slowly.)

  The Lead's reading where Eric's words stop, each open to his correction:
  - The bandsaw is its own station with its own queue. Cutting printed parts off the plate moves there from the bench, and bar is cut into blanks there.
  - The bandsaw has no people of its own. The bench's technicians run it, one at a time, and an hour at the saw is an hour not at the bench. This is the first shared labor in the game (section 5.6, assumption 2).
  - A billet part family is cut from bar, machined and inspected. It never touches the printer or the furnace, so it loads the saw, the mill and inspection.
  - Bar is bought when the job is released, like powder. Billet jobs release by part count, not in plates.
  - One new client buys billet parts. The three starting clients keep buying printed parts.
  - The upgrade to wire EDM is not built. The station is set up so a later upgrade can replace it.
- **Clients have company names (Eric, Dec 18).** Each scripted customer has an invented company name and, beside it, what the company makes. No real companies (section 8).

## 5. Network (Phase 2)

The shop sits in a region of AI-run shops. The player is one seat among many.

### 5.1 Board and turn

Requests close at a stated week review. One board carries buyer requests for quote (a whole part) and process requests (one step of a route). Any shop can post a process request; the buyer posts the rest. Every request closes at a stated week review, and answers arrive the turn after a request is posted. Each turn the player reads the board, keeps the steps they can run, posts process requests for the gaps, bids, and can sell spare hours to other shops.

### 5.2 Award rule

Each award goes to the lowest evaluated price:

```
evaluated price = bid price
                + (days promised past the need date x daily cost of delay)
                + (bid price x risk markup)
risk markup     = 0.5 x (1 - delivery score)
```

The delivery score is the share of a shop's last 10 jobs that shipped by the promised date and passed first inspection. A shop with no record starts at 0.80. The player uses the same rule when choosing a subcontractor.

Worked example: need date day 30, delay cost $200 a day. Shop A bids $10,000 for day 30 with score 0.95, evaluated $10,250. Shop B bids $9,400 for day 34 with score 0.80, evaluated $9,400 + $800 + $940 = $11,140. A wins with the higher bid.

### 5.3 AI shops

AI shops follow fixed rules with seeded randomness. No language model runs in the game loop.

| Property | Rule |
| --- | --- |
| Capability | One to three processes, each with a size envelope and an evidence tier |
| Capacity | Hours per turn per process, with a queue of accepted work |
| Promise date | Process time plus queue wait. Wait grows with utilization u as u / (1 - u): 1 at 50%, 4 at 80%, 9 at 90%, 19 at 95% |
| Price | A base rate that rises as the shop fills |
| Decline | Outside its envelope, or above 95% utilization |
| Delivery | Actual days are promised days plus a slip drawn from the shop's reliability |
| Initiative | Posts its own process requests and bids on buyer requests |

AI shops use the same board and moves as the player. The player sees each shop's evidence tier and delivery record, never its live queue. Current load shows only through the price and date in an answer.

### 5.4 Regional gaps

The region is everything within a 60-minute drive. A step with no source in the region leaves it and adds days. The player can keep paying that or buy the machine and win the work.

### 5.5 Evidence and qualification

An outside shop's capability is claimed, assessed (after an audit that costs time and money) or validated (after a passed first article that used it). A first article freezes the route, including its outside shops. Changing a shop on a qualified route means requalifying.

## 5.6 Working assumptions (Eric, Dec 17: no real-world examples, use assumptions)

These are modeling choices, not observations from a real shop. Each is open to change if play shows it teaches something false.

1. **The bottleneck mechanism.** The printer runs unattended around the clock; every post-processing step runs on one 40-hour shift. That ratio, not a script, is what makes post-processing the bottleneck in Option A.
2. **Labor is per station.** Each person is the capacity of one station (bench 40 h, mill 40 h, owner inspection 15 h in Option A). People do not move to where work piles up. The one exception since Dec 18 is the bandsaw, which the bench's people run (section 4). Since Dec 18 a person beyond a station's room per shift adds a second shift, not more hours in the day (section 4, shifts and overtime).
3. **Defect rates rise with load and changeovers**, from invented base rates. No published source gives these for the starting cast.
4. **Cost-share sources do not prove time-share.** Published figures put post-processing at roughly a quarter to two fifths of metal printed part cost. The game's time ratios are invented to fit that, not derived from it.

## 5.7 The board, first slice (Eric, Dec 18)

Eric, Dec 18: "How do I increase demand, find new customers, and start to scale up operations?" Asked how demand should grow, he chose: "Pull the phase 2 board forward. Sales and earned are both on the table."

The first slice is the part of the board that answers that question: new buyers, competing shops, and the two ways a shop gets more work. Everything else in section 5 waits for later slices.

The Lead's reading, each line open to Eric's correction:

- **Clients and buyers.** A client is a company that already buys from the shop and sends it offers directly, as now. A buyer is a company in the region that does not. Buyers post requests for quote on the board.
- **Bidding.** The player bids a price and a promise date on a board request. AI shops bid on it too. Bids are sealed. The request closes at a stated week review and the award follows the evaluated price rule of section 5.2.
- **The award notice** names the winner and shows the three parts of the evaluated price for the winner's bid and for the player's: bid price, cost of delay, and risk markup. A real buyer rarely shows a losing bidder that much. The game shows it so the player can say why a bid was lost (the Phase 2 exit).
- **Finding new customers.** A buyer whose board job the shop delivers on time, in full and without a reported escape becomes a client and starts sending offers directly.
- **Earned.** A client orders more often and in larger quantities as its delivery record with the shop rises above the starting 0.80, and less as it falls. The record also sets the risk markup on every board bid, so a good record wins at a higher price.
- **Sold.** The owner can spend hours each week selling. Those hours come out of the owner's hours at inspection. Selling raises the shop's reach: the share of the region's buyers who know the shop exists and whose requests it sees. Reach falls slowly in weeks with no selling. To sell more without inspecting less, the owner hires an inspector.
- **AI shops** in this slice only bid on buyer requests. Each has one to three processes, weekly capacity, a queue, a base price that rises as it fills, a promise date that grows as u / (1 - u), and a reliability that sets how late it actually delivers. It declines above 95% load. The player never sees a queue, only bids won and lost and each shop's delivery record.
- **Not in this slice:** process requests, buying a step from another shop, selling spare hours, evidence tiers and qualification, regional gaps. The fixed outside stand-in stays.

The contract for this slice (`src/shared/game.ts`): `BoardRfq`, `BoardBid`, `EvaluatedBid`, `BoardAward`, `RivalShop`, `Selling`, the `buyer` mark on a customer, and the moves `bid` and `set-selling`. Further readings made in writing it:

- A bid is a price per part and a promise date. One bid a request; a new one replaces it until bids close.
- The daily cost of delay is written in the request, so every bidder can price lateness before bidding.
- A request nobody bids on is awarded to nobody.
- Bids and selling hours are set at the week review, like quotes.
- Selling hours cannot exceed the owner's hours at their station.

## 6. Data model

The typed contract lives in `src/shared/game.ts`. The Lead extends it for each phase in its own PR before dependent work starts.

## 7. Starting values

| Parameter | Start |
| --- | --- |
| Clock | 1 tick = 1 game hour; week review every 168 ticks |
| Request open time | 2 turns |
| Answer delay | 1 turn |
| Delivery score window | last 10 jobs |
| New shop score | 0.80 |
| Risk markup | 0.5 x (1 - score) |
| AI decline above | 95% utilization |
| Payment terms | net-30 |
| People per shift | mill 1, inspection 1, bench 2 (Eric, Dec 18) |
| Second shift premium | 20% over the day wage (Eric, Dec 18) |
| Overtime rate | 1.5 x the person's rate (the US Fair Labor Standards Act floor for hours over 40 in a week) |
| Region | 60-minute drive |

## 8. Out of scope

Process windows, multiplayer, physics-grade simulation, branded machines or real company names, and scoring or telemetry for instruction. (A phone layout was here; Eric made it a requirement on Dec 17.)

## Open questions for Eric

1. May an AI shop overpromise to win work, which would make delivery records matter more?
2. Should small buys be awarded on price alone among qualified shops?
3. In the 3D phase, does the 3D view replace the 2D floor or sit beside it?
4. May a one-person station run a third shift, midnight to 08:00, and at what premium? With one, the furnace could be loaded around the clock.
5. What does sustained overtime cost besides pay? With no other cost, overtime beats hiring in every case.
6. The owner is paid nothing at inspection. Does the owner work overtime, and is it free?
7. Should letting a person go cost anything (severance, notice), and should a person with more years work faster or scrap less?
8. May the player release extra parts on purpose to cover expected scrap?
9. Should a short shipment hurt the delivery record as much as a late one?
10. Should the award notice show the winner's price, or only that the bid was lost and on which of the three parts?
11. Does selling take only the owner's hours, or can a hired person sell?
12. Floor space (roadmap Phase 3; Eric, Dec 18: "real estate room to scale"): how much floor does the starting building have, what does each station take, and what does more space cost?
