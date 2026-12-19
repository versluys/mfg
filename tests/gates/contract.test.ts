// Gate: the player's view never carries what the shop does not know. Owned by the Lead.
// These are type-level checks: `npm run typecheck` fails if a hidden field leaks into ShopView.
import { describe, expectTypeOf, it } from 'vitest';
import type { ShopState, ShopView } from '../../src/shared/game';

describe('contract gate', () => {
  it('ShopView has no hidden defects, escapes, RNG state or customer maximum prices', () => {
    expectTypeOf<ShopView>().not.toHaveProperty('hiddenDefects');
    expectTypeOf<ShopView>().not.toHaveProperty('hiddenEscapes');
    expectTypeOf<ShopView>().not.toHaveProperty('rngState');
    expectTypeOf<ShopView['offers'][number]>().not.toHaveProperty('maxPricePerPart');
  });
  it('ShopState carries everything needed to replay a game', () => {
    expectTypeOf<ShopState>().toHaveProperty('moveLog');
    expectTypeOf<ShopState>().toHaveProperty('seed');
    expectTypeOf<ShopState>().toHaveProperty('rngState');
  });
});

describe('clock contract', () => {
  it('every Phase 1 move belongs to exactly one phase list', async () => {
    const { MOVES_ANY_TIME, MOVES_IN_REVIEW } = await import('../../src/shared/game');
    const all = ['quote', 'release', 'set-sampling', 'reorder-queue', 'set-overtime', 'remake', 'ship-short', 'buy-station', 'hire-operator', 'let-go', 'end-turn'];
    const listed = [...MOVES_ANY_TIME, ...MOVES_IN_REVIEW] as string[];
    expectTypeOf<ShopView>().toHaveProperty('phase');
    expectTypeOf<ShopView>().toHaveProperty('tick');
    if (listed.length !== all.length || !all.every(m => listed.includes(m))) throw new Error('move phase lists out of date');
  });
});
