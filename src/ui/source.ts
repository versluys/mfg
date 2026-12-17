// The one place the UI gets game state from and sends moves to.
// When the sim engine (#4) lands, replace the fake with the real source built on src/sim/index.ts here.
import type { ShopMove, ShopView } from '../shared/game';
import { fakeSource } from './fake-view';

/**
 * ShopView plus the clock fields the Lead is adding to the contract (Dec 17, Mini Metro loop).
 * tick: game hours since the start. phase: the clock runs, or it is stopped for the week review.
 * Once src/shared/game.ts has them, this becomes `export type LiveView = ShopView;`.
 */
export type LiveView = ShopView & { tick: number; phase: 'running' | 'week-review' };

export interface GameSource {
  /** What the player can see right now. */
  view(): LiveView;
  /** Submit one move. The source applies it through the sim; the UI never changes state itself. */
  submit(move: ShopMove): void;
  /** Advance the clock by some game hours. Stops early when the week ends and the review opens. */
  step(hours: number): void;
  /** True while the screens run on hand-written stand-in data instead of the sim. */
  readonly standIn: boolean;
}

export const game: GameSource = fakeSource;
