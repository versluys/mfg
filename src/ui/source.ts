// The one place the UI gets game state from and sends moves to. It holds the sim state, steps it with
// the sim's own step(), and applies moves through applyMove(). No game rules here.
import { optionA } from '../data';
import type { EvaluatedBid } from '../shared/game';
import { applyMove, buildView, createGame, MoveError, priceBid, step, type ShopMove, type ShopView, type SimState } from '../sim';

/** Seed used when the URL has no ?seed=. Any whole number replays the same game with the same moves. */
export const DEFAULT_SEED = 1;

export interface GameSource {
  /** What the player can see right now. */
  view(): ShopView;
  /** Submit one move through the sim. Returns null if applied, or the sim's reason if it was rejected. */
  submit(move: ShopMove): string | null;
  /** Advance the clock by some game hours. The sim stops early when the week ends and the review opens. */
  step(hours: number): void;
  /**
   * What the player would see after a move, without making it: the sim's own answer, so a screen can
   * say what a move does in facts and hold no rule. Returns the sim's reason if it would be rejected.
   */
  preview(move: ShopMove): ShopView | string;
  /**
   * A bid on an open board request as the buyer will price it today (design 5.2), in the sim's own
   * arithmetic. Null when there is no such request. Nothing is sent.
   */
  priceBid(request: string, pricePerPart: number, promiseDay: number): EvaluatedBid | null;
}

/** The seed from a URL query string such as "?seed=42", or the default if it is missing or not a whole number. */
export function seedFromSearch(search: string): number {
  const raw = new URLSearchParams(search).get('seed');
  if (raw === null || raw.trim() === '') return DEFAULT_SEED;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 && n <= 0xffffffff ? n : DEFAULT_SEED;
}

/** A new Option A game on the real sim. */
export function createSource(seed: number): GameSource {
  let state: SimState = createGame(optionA, seed);
  let cached: ShopView | null = null;
  return {
    view(): ShopView {
      cached ??= buildView(state);
      return cached;
    },
    submit(move: ShopMove): string | null {
      try {
        state = applyMove(state, move);
        cached = null;
        return null;
      } catch (e) {
        if (e instanceof MoveError) return e.message;
        throw e;
      }
    },
    step(hours: number): void {
      const next = step(state, hours);
      if (next !== state) {
        state = next;
        cached = null;
      }
    },
    preview(move: ShopMove): ShopView | string {
      try {
        // applyMove returns a new state and leaves this one as it was.
        return buildView(applyMove(state, move));
      } catch (e) {
        if (e instanceof MoveError) return e.message;
        throw e;
      }
    },
    priceBid(request: string, pricePerPart: number, promiseDay: number): EvaluatedBid | null {
      return priceBid(state, request, pricePerPart, promiseDay);
    },
  };
}
