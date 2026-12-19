# Roadmap

Owned by the Lead. Phases run in order. Only the active phase gets issues. Design details are in `docs/design.md`.

**Eric, Dec 17:** shop flow first, then network dynamics. Process windows are out.

## Phase 0: Team and pipeline (done, Dec 17)

- Repo rules, agent definitions, ownership and merge gate, lean CI, preview and production deploy to `mfg.versluys.us`.
- Exit: this scaffold merged, Cloudflare secrets set, the first preview URL loads.

## Phase 1: Shop flow (active)

The player's own shop as a flow of material (design section 4). Played in plain 2D.

- Contract first: stations, routes, work in progress, jobs, cash ledger in `src/shared/game.ts` (Lead).
- Continuous clock in one-hour ticks with a week review every 168 ticks; seeded and replayable from the move log (Sim). Eric, Dec 17: Mini Metro style.
- Stations with capacity, setup and queues; the bottleneck emerges and moves (Sim).
- Yield as a flow: scrap, rework loops, escapes; inspection with finite capacity and a position on the route (Sim).
- Cash: material up front, net-30 receipts, weekly costs (Sim).
- Scripted customers and a starting cast: printer, part removal, support removal and finishing, heat treat, machining, inspection (Designer, options first). **Eric, Dec 17: post-processing is usually the bottleneck**, so the starting cast must make that emerge from the numbers, not from a script.
- Screens: live factory floor with parts flowing, pause and speed controls, queues and the bottleneck; week review panel; quote desk with cost buildup and cash timeline, turn summary that says what happened and why (UI).
- Truth tests for design section 2, items 1, 2, 3, 5, 7 and 8 (QA).
- Phone layout for every screen, portrait and landscape, touch only (Eric, Dec 17).
- Second shift and weekend overtime (Eric, Dec 18; issue #54): people per shift on each station, a second shift at a 20% premium that can load the furnace, and overtime as a switch per station. Contract first (Lead), then numbers (Designer), the rule (Sim), screens (UI) and a truth test (QA).
- Scrap and the short job (Eric, Dec 18; issues #5 and #74): yield as a flow is built, and a job left short by scrap waits for the player to ship it short or remake the missing parts.
- The bandsaw and billet work (Eric, Dec 18; issue #74): the bandsaw becomes its own station run by the bench's people, and a part family cut from bar, machined and inspected joins the book with a client who buys it.
- Exit: Eric plays 20 game weeks and can say from play where his bottleneck was, why it moved, and why he ran short of cash while profitable.

## Phase 2: Network dynamics

The region of AI shops (design section 5).

**Eric, Dec 18: the first slice of the board is pulled forward** (design 5.7; issue #74), after scrap and billet work: buyers the shop has not sold to, AI shops bidding against the player, awards by the evaluated price rule, repeat business that grows with the delivery record, and the owner's hours spent selling. It gets issues now, as an exception to "only the active phase gets issues". The rest of Phase 2 waits.

- Board, award rule, AI shop rules with u / (1 - u) waiting, regional gaps, evidence tiers and qualification of routes.
- Selling spare hours to other shops, and buying steps from them instead of the fixed outside stand-in.
- Truth tests for items 4 and 6.
- Exit: Eric can say why he lost a bid he expected to win, and why a busy shop quoted him late.

## Phase 3: Growth and the 3D shop

- Make or buy: bring steps in-house to close a regional gap. Furnace batching. Second sourcing.
- Floor space (Eric, Dec 18: "real estate room to scale"): the building has only so much floor. Every station takes some of it, so a second mill or printer needs room before it needs money, and growing past the building means leasing more space or moving. Not designed yet.
- The bandsaw upgrades to wire EDM (Eric, Dec 18). EDM is electrical discharge machining: a wire cuts with sparks and no cutting force, slowly.
- Free-camera 3D shop view. The 3D / Art agent activates here.

## Out

Process windows, multiplayer, scoring or telemetry for instruction. See design section 8.
