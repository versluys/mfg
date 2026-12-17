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
