# Shifts and overtime: the numbers (Dec 18)

Issue #57, part of #54. Eric set the rule and most of the numbers in a session on Dec 18; his words are on #54 and the rule is in `docs/design.md` section 4. This note records what went into `src/data/` and how each number is labeled. No options are offered here because Eric had already chosen.

## What went in

| Number | Value | Label | Where it comes from |
| --- | --- | --- | --- |
| People per shift, technician bench | 2 | tuning, set by Eric | "Bench can have 2 people working." |
| People per shift, mill | 1 | tuning, set by Eric | The case that started the issue: a second machinist on one mill works the second shift. |
| People per shift, inspection | 1 | tuning, set by Eric | "Inspection (cmm probably) can only have 1 person working per shift." CMM is a coordinate measuring machine. |
| Second shift premium | 0.20 | tuning, set by Eric | "Second shift has a 20% premium." |
| Overtime rate | 1.5 | sourced [S9] | The legal floor in the United States. |

The printer and the furnace need no operator, so they carry no people-per-shift number.

"Tuning, set by Eric" means the number is Eric's decision from his own shop experience. It is not a measured figure and it is not mine to change.

## What these numbers do to the starting shop

Worked from the wages already in the data (technician $1,500 a week, machinist $1,700, inspector $1,600; all `tuning`):

- **A second technician** works the day shift beside the first, at $1,500. The first sensible fix in the starting-shop notes is unchanged.
- **A third technician** works the second shift at $1,800.
- **A second machinist** works the second shift at $2,040. Before this change that hire doubled the mill inside the day shift for $1,700.
- **A Saturday of overtime** costs 1.5 times a day's pay: $450 for one technician, $510 for the machinist, and $612 for a second-shift machinist, whose own rate already carries the premium.

## Three things for Eric to check against a real shop

1. **A hired inspector lands on the second shift.** The owner holds the day shift at inspection, 15 hours a week. With one person per shift, a hired inspector works the second shift, adds the station's 15 hours, and costs $1,920 a week. In a real shop the hire would more likely take over days at 40 hours and give the owner the time back. That needs a rule the game does not have, so it is flagged here, not changed.
2. **The second bench is now a late purchase.** One bench takes two people per shift, so four technicians fit before a second bench ($2,000) adds anything by day.
3. **Overtime against a hire at the mill.** One Saturday a week is $510 for 8 hours. A second-shift machinist is $2,040 for 40 hours. Per hour the hire is cheaper ($51 against $64), and overtime wins only when the extra work is less than about 32 hours a week or will not last. That is the trade the switch is meant to pose; whether the break-even feels right is a playtest call.

## Source

- [S9] US Department of Labor, Wage and Hour Division, "Wages and the Fair Labor Standards Act": covered nonexempt employees must receive overtime pay for hours worked over 40 in a workweek at a rate not less than one and one-half times the regular rate of pay. https://www.dol.gov/agencies/WHD/flsa/ (read Dec 18, 2026). The game uses the floor. Many shops pay more for Sundays; that would be a second number.
