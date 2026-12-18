// The one place the UI gets game state from and sends moves to.
// Wiring this to the real sim (src/sim/index.ts) is the next issue after #21 and #22; then this is a one-line swap.
import type { ShopMove, ShopView } from '../shared/game';
import { fakeSource } from './fake-view';

export interface GameSource {
  /** What the player can see right now. */
  view(): ShopView;
  /** Submit one move. The source applies it through the sim; the UI never changes state itself. */
  submit(move: ShopMove): void;
  /** Advance the clock by some game hours. Stops early when the week ends and the review opens. */
  step(hours: number): void;
  /** True while the screens run on hand-written stand-in data instead of the sim. */
  readonly standIn: boolean;
}

export const game: GameSource = fakeSource;
