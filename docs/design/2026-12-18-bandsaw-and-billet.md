# The bandsaw and billet work

Designer notes for issue #76, part of #74. Eric, Dec 18: "What about bringing in work that isn't print/HT/machine/inspect but is billet machine inspect?" And: "billet is cut from bar on the bandsaw. We should have a bandsaw station that upgrades to an EDM in the future."

Every number below is a tuning value. None is measured. They are Eric's to correct from his own experience.

## The bandsaw

| Number | Value | Why |
| --- | --- | --- |
| Hours a week | 40 | One person's week. The bench's technicians run it, so it has the same hours they do. |
| People at once | 1 | One saw, one person at it. |
| Setup | 0.25 h | Vise, stop and blade speed change between part families. |
| Weekly cost | $15 | Blades and coolant. The bench's consumables drop from $50 to $35, so the two together cost what the bench did. |
| A second saw | $3,000 | A used bandsaw. |

Cutting printed parts off the plate moves from the bench to the saw. The hours per part are unchanged (0.15 to 0.25 h), and the same technician does it, so the technician's total load is the same as before plus the saw's setups.

The upgrade to wire EDM (electrical discharge machining) is on the roadmap's Phase 3 and is not built.

## Billet work: the port block

A part cut from 316L bar, milled and inspected. It never touches the printer, the furnace or the bench.

| Number | Value | Why |
| --- | --- | --- |
| Bar per part | $14 | A sawn length of bar. Bar costs far less per kilogram than powder. |
| Cut the blank | 0.1 h | Six minutes a cut with handling. |
| Machining | 1.5 h | Two setups on a 3-axis mill, all faces and the ports. The manifold's ports alone are 2 h. |
| Inspection | 0.3 h | Flat faces and bores gauge quickly. |
| Defects | 1% at the saw, 3% at the mill, both scrap | A blank cut short; a machined feature out of tolerance. |
| Inspection catches | 90% | Milled faces and bores are easier to check than printed passages (60% to 80%). |

## The client: Corvane Fluid Power, a valve and fitting maker

An invented company. A web search found no company by that name, which is not proof none exists.

| Number | Value |
| --- | --- |
| First request | Week 2 |
| Then every | 2 weeks |
| Parts per order | 20 to 40, typically 30 |
| Needed in | 21 days |
| Most it will pay | $170 a part |

## What this does to the shop

Worked out from the numbers above, at the steady order book:

- Printed work alone asks about 20 h a week of the mill's 40.
- The port block adds about 22 h a week if every order is taken. Together that is more than the one machinist's week.
- The printer and the furnace see none of it. The technician gives it a few minutes at the saw.

So billet work is a choice about the mill: decline some of it, run overtime, put a second machinist on the second shift, or buy a second mill.

**It moves the bottleneck off post-processing.** Eric, Dec 17: "post-processing is usually the bottleneck." That still holds for the printed book. A player who takes every billet order makes the mill the constraint instead. That is the model answering the mix, and it is flagged here so it is not read as the starting cast losing its lesson.
