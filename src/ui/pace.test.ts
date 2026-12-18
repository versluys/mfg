// The clock's pace (issue #51): a weekday takes 45 real seconds at 1x and the day shift runs slower
// than the hours outside it. Runs in node; no DOM.
import { describe, expect, it } from 'vitest';
import { TICKS_PER_WEEK } from '../shared/game';
import { inLoadWindow, staffedAt } from '../sim/index';
import { OFF_SHIFT_SECONDS_PER_HOUR, OFF_SHIFT_SHARE, ON_SHIFT_SECONDS_PER_HOUR, SECONDS_PER_WEEKDAY, advance, secondsForHour } from './pace';
import { createSource } from './source';

const FRAME = 1 / 60;

/**
 * Run the clock frame by frame, as the app does, from `fromTick` for `hours` game hours. Returns the
 * real seconds it took, split by whether the hour then running was on shift.
 */
function watch(fromTick: number, hours: number, speed: number, frame = FRAME): { total: number; onShift: number; offShift: number } {
  let tick = fromTick, carried = 0, onShift = 0, offShift = 0;
  while (tick < fromTick + hours) {
    if (inLoadWindow(tick)) onShift += frame; else offShift += frame;
    const due = advance(carried, tick, frame, speed);
    carried = due.carried;
    tick += due.hours;
  }
  return { total: onShift + offShift, onShift, offShift };
}

const MONDAY = 0, SATURDAY = 5 * 24;

describe('the rates', () => {
  it('come from the two tuning numbers: 45 s a weekday, off shift 75% of the day shift\u2019s time', () => {
    expect(SECONDS_PER_WEEKDAY).toBe(45);
    expect(OFF_SHIFT_SHARE).toBe(0.75);
    expect(ON_SHIFT_SECONDS_PER_HOUR).toBeCloseTo(3.214, 3);
    expect(OFF_SHIFT_SECONDS_PER_HOUR).toBeCloseTo(1.205, 3);
  });

  it('follow the sim\u2019s calendar hour by hour, weekends included', () => {
    for (let tick = 0; tick < TICKS_PER_WEEK; tick++) {
      expect(secondsForHour(tick), `tick ${tick}`).toBe(inLoadWindow(tick) ? ON_SHIFT_SECONDS_PER_HOUR : OFF_SHIFT_SECONDS_PER_HOUR);
    }
    expect(secondsForHour(MONDAY + 8)).toBe(ON_SHIFT_SECONDS_PER_HOUR);
    expect(secondsForHour(MONDAY + 16)).toBe(OFF_SHIFT_SECONDS_PER_HOUR);
    expect(secondsForHour(SATURDAY + 10)).toBe(OFF_SHIFT_SECONDS_PER_HOUR);
    expect(secondsForHour(TICKS_PER_WEEK * 3 + 9)).toBe(ON_SHIFT_SECONDS_PER_HOUR);
  });

  it('add up to 45 s for a weekday: 25.7 s on shift and 19.3 s off', () => {
    const hours = Array.from({ length: 24 }, (_, h) => h);
    const on = hours.filter(h => inLoadWindow(h)).reduce((n, h) => n + secondsForHour(h), 0);
    const off = hours.filter(h => !inLoadWindow(h)).reduce((n, h) => n + secondsForHour(h), 0);
    expect(on + off).toBeCloseTo(45, 9);
    expect(on).toBeCloseTo(25.714, 3);
    expect(off).toBeCloseTo(19.286, 3);
    expect(off / on).toBeCloseTo(0.75, 9);
  });
});

describe('a day on the clock, frame by frame at 60 frames a second', () => {
  it('1x: a weekday takes 45.0 s, 25.7 s of it on shift and 19.3 s off', () => {
    const day = watch(MONDAY, 24, 1);
    expect(Math.abs(day.total - 45)).toBeLessThan(0.05);
    expect(Math.abs(day.onShift - 25.71)).toBeLessThan(0.05);
    expect(Math.abs(day.offShift - 19.29)).toBeLessThan(0.05);
  });

  it('1x: a weekend day takes about 28.9 s and a week about 283 s', () => {
    expect(Math.abs(watch(SATURDAY, 24, 1).total - 28.93)).toBeLessThan(0.05);
    const week = watch(MONDAY, TICKS_PER_WEEK, 1).total;
    expect(Math.abs(week - 282.86)).toBeLessThan(0.05);
    expect(week).toBeCloseTo(5 * 45 + 2 * 24 * OFF_SHIFT_SECONDS_PER_HOUR, 0);
  });

  it('2x and 4x take half and a quarter of every figure', () => {
    for (const [speed, part] of [[2, 1 / 2], [4, 1 / 4]] as const) {
      const day = watch(MONDAY, 24, speed);
      expect(Math.abs(day.total - 45 * part), `${speed}x weekday`).toBeLessThan(0.05);
      expect(Math.abs(day.onShift - 25.71 * part), `${speed}x on shift`).toBeLessThan(0.05);
      expect(Math.abs(day.offShift - 19.29 * part), `${speed}x off shift`).toBeLessThan(0.05);
      expect(Math.abs(watch(SATURDAY, 24, speed).total - 28.93 * part), `${speed}x weekend day`).toBeLessThan(0.05);
      expect(Math.abs(watch(MONDAY, TICKS_PER_WEEK, speed).total - 282.86 * part), `${speed}x week`).toBeLessThan(0.05);
    }
  });

  it('the day shift is visibly slower: one shift hour takes as long as 2.67 off-shift hours', () => {
    expect(ON_SHIFT_SECONDS_PER_HOUR / OFF_SHIFT_SECONDS_PER_HOUR).toBeCloseTo(8 / 3, 6);
  });

  it('the pace does not depend on the frame rate', () => {
    expect(Math.abs(watch(MONDAY, 24, 1, 1 / 30).total - 45)).toBeLessThan(0.05);
    expect(Math.abs(watch(MONDAY, 24, 1, 1 / 144).total - 45)).toBeLessThan(0.05);
    // The app clamps a frame at 0.1 s; a slow frame of that length still keeps time.
    expect(Math.abs(watch(MONDAY, 24, 4, 0.1).total - 45 / 4)).toBeLessThan(0.11);
  });
});

describe('a frame that crosses a shift boundary', () => {
  const ON = ON_SHIFT_SECONDS_PER_HOUR, OFF = OFF_SHIFT_SECONDS_PER_HOUR;

  it('crossing 08:00 charges 06:00 and 07:00 at the off-shift rate and 08:00 at the day-shift rate', () => {
    const due = advance(0, MONDAY + 6, 2 * OFF + ON + 0.5, 1);
    expect(due.hours).toBe(3);
    expect(due.carried).toBeCloseTo(0.5, 9);
  });

  it('time left after 07:00 is not spent at the off-shift rate once the shift has started', () => {
    // 3 s is enough for two more off-shift hours but not for the first shift hour.
    const due = advance(0, MONDAY + 6, 2 * OFF + 3, 1);
    expect(due.hours).toBe(2);
    expect(due.carried).toBeCloseTo(3, 9);
  });

  it('crossing 16:00 charges 15:00 at the day-shift rate and the evening at the off-shift rate', () => {
    const due = advance(0, MONDAY + 15, ON + 2 * OFF + 0.2, 1);
    expect(due.hours).toBe(3);
    expect(due.carried).toBeCloseTo(0.2, 9);
    // The same real time inside the shift buys less than two hours.
    expect(advance(0, MONDAY + 9, ON + 2 * OFF + 0.2, 1).hours).toBe(1);
  });

  it('Friday 16:00 to Monday 08:00 is off shift all the way', () => {
    const friday4pm = 4 * 24 + 16;
    const due = advance(0, friday4pm, 64 * OFF + 0.001, 1);
    expect(due.hours).toBe(64);
    expect(advance(due.carried, friday4pm + 64, ON - 0.01, 1).hours).toBe(0);
  });
});

describe('a second shift or overtime runs at the day-shift pace (issue #59)', () => {
  /** Run 24 game hours from a tick, frame by frame, with `working` marking the staffed hours. */
  function day(fromTick: number, working: (t: number) => boolean): number {
    let tick = fromTick, carried = 0, total = 0;
    while (tick < fromTick + 24) {
      const due = advance(carried, tick, FRAME, 1, working);
      carried = due.carried;
      tick += due.hours;
      total += FRAME;
    }
    return total;
  }

  it('a weekday with someone in until midnight: 16 hours at the day pace and 8 at the fast one', () => {
    const second = (t: number) => t % 24 >= 16;
    expect(secondsForHour(MONDAY + 18, second)).toBe(ON_SHIFT_SECONDS_PER_HOUR);
    expect(secondsForHour(MONDAY + 3, second)).toBe(OFF_SHIFT_SECONDS_PER_HOUR);
    const want = 16 * ON_SHIFT_SECONDS_PER_HOUR + 8 * OFF_SHIFT_SECONDS_PER_HOUR;
    expect(want).toBeCloseTo(61.07, 2);
    expect(Math.abs(day(MONDAY, second) - want)).toBeLessThan(0.05);
  });

  it('a Saturday with overtime 08:00 to 16:00 takes as long as a weekday', () => {
    const saturday = (t: number) => t >= SATURDAY + 8 && t < SATURDAY + 16;
    expect(Math.abs(day(SATURDAY, saturday) - 45)).toBeLessThan(0.05);
    expect(Math.abs(day(SATURDAY, () => false) - 28.93)).toBeLessThan(0.05);
  });

  it('the day shift keeps its pace whatever the roster says', () => {
    expect(secondsForHour(MONDAY + 9, () => false)).toBe(ON_SHIFT_SECONDS_PER_HOUR);
  });

  it('follows the sim\u2019s calendar for a real roster: a second machinist slows the evening', () => {
    const g = createSource(1);
    const before = g.view();
    g.submit({ type: 'hire-operator', station: 'mill' });
    const after = g.view();
    expect(secondsForHour(MONDAY + 18, t => staffedAt(before, t))).toBe(OFF_SHIFT_SECONDS_PER_HOUR);
    expect(secondsForHour(MONDAY + 18, t => staffedAt(after, t))).toBe(ON_SHIFT_SECONDS_PER_HOUR);
    expect(secondsForHour(MONDAY + 2, t => staffedAt(after, t))).toBe(OFF_SHIFT_SECONDS_PER_HOUR);
  });
});

describe('speed and pause', () => {
  it('paused, no time passes however long the frame', () => {
    expect(advance(1, MONDAY + 9, 60, 0)).toEqual({ hours: 0, carried: 1 });
  });

  it('a change of speed in the middle of an hour does not make the clock jump', () => {
    // Two seconds into a 3.21 s shift hour at 1x, then 4x: the hour still needs its last 1.21 s of 1x time.
    const before = advance(0, MONDAY + 9, 2, 1);
    expect(before).toEqual({ hours: 0, carried: 2 });
    expect(advance(before.carried, MONDAY + 9, 0.3, 4).hours).toBe(0);
    const after = advance(before.carried, MONDAY + 9, 0.31, 4);
    expect(after.hours).toBe(1);
    expect(after.carried).toBeLessThan(0.05);
  });

  it('never goes backwards on a negative frame time', () => {
    expect(advance(0.5, MONDAY, -1, 1)).toEqual({ hours: 0, carried: 0.5 });
  });
});

describe('pacing changes when hours happen, never which', () => {
  it('a week played frame by frame at mixed speeds ends in the same state as the sim stepped in one go', () => {
    const paced = createSource(3), plain = createSource(3);
    for (const g of [paced, plain]) {
      expect(g.submit({ type: 'release', job: 'ob-1', lotSize: 12, platesPerLot: 1 })).toBeNull();
      expect(g.submit({ type: 'end-turn' })).toBeNull();
    }
    plain.step(TICKS_PER_WEEK);
    let carried = 0, frames = 0;
    while (paced.view().phase === 'running') {
      const speed = [1, 4, 2, 0, 4][Math.floor(frames / 500) % 5]!;
      const due = advance(carried, paced.view().tick, 0.1, speed);
      carried = due.carried;
      if (due.hours > 0) paced.step(due.hours);
      frames += 1;
    }
    expect(paced.view()).toEqual(plain.view());
  });
});
