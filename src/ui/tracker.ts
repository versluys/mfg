// The job tracker (issue #55; Eric, Dec 18): each job as a bar from Released to Shipped with one stop
// per route step, and its lots as plates floating above the bar where they stand. Under it, the record
// of what has shipped: the day, how it did against the promise, scrap, and payment. The panel slides
// in from the left over the shop view; on a phone it is a full-screen sheet. It reads the ShopView
// and sends no moves. A lot's plate is kept between draws, so it glides when the sim moves the lot.
import type { ShopView } from '../shared/game';
import { h, pct, stacked, usd } from './dom';
import { textOn } from './load';
import { BN_TIP } from './panels';
import { againstText, recordRows, recordTotals, trackRows, trackerKey, type Chip, type TrackRow } from './tracker-model';

/** Height of one stacked plate, and of the band the stop names sit in, in px. */
const CHIP_STEP = 17;
const NAMES = 34;

interface RowEls {
  el: HTMLElement;
  head: HTMLElement;
  bar: HTMLElement;
  stops: HTMLElement;
  chips: Map<string, HTMLElement>;
  chipLayer: HTMLElement;
  note: HTMLElement;
  key: string;
}

export class Tracker {
  readonly el: HTMLElement;
  private rows = new Map<string, RowEls>();
  private list = h('div', { class: 'trows' });
  private record = h('div', { class: 'trecordbox' });
  private closeBtn: HTMLButtonElement;
  private key = '';
  private shown = false;

  constructor(private onStop: (stationId: string) => void, onClose: () => void) {
    this.closeBtn = h('button', { type: 'button', class: 'mini wide close tclose', title: 'Close (Esc or J)', 'aria-label': 'Close the job tracker', onclick: onClose }, 'Close');
    this.el = h('section', { class: 'tracker', role: 'dialog', 'aria-label': 'Job tracker', 'aria-hidden': 'true' },
      h('div', { class: 'thead' }, h('h2', {}, 'Job tracker'), this.closeBtn),
      h('p', { class: 'small muted tkey' },
        h('i', { class: 'tchip waiting tkeychip' }), ' hollow, above the bar before a stop: a lot waiting for that step ',
        h('i', { class: 'tchip work tkeychip' }), ' solid, on the bar at the stop: in work ',
        h('i', { class: 'tchip out tkeychip' }), ' dashed: out at an outside process'),
      this.list,
      this.record);
    // A click inside the panel is not a click on the floor behind it.
    this.el.addEventListener('click', e => e.stopPropagation());
  }

  get open(): boolean { return this.shown; }

  /** Slide the panel in or out. Opening draws it for the view at once. */
  setOpen(open: boolean, view: ShopView): void {
    if (open === this.shown) return;
    this.shown = open;
    this.el.classList.toggle('open', open);
    this.el.setAttribute('aria-hidden', open ? 'false' : 'true');
    if (open) { this.key = ''; this.update(view); this.closeBtn.focus({ preventScroll: true }); }
  }

  /** Bring the panel up to date. Does nothing while it is closed or when nothing it shows has changed. */
  update(view: ShopView): void {
    if (!this.shown) return;
    const k = trackerKey(view);
    if (k === this.key) return;
    this.key = k;
    this.drawRows(view);
    this.drawRecord(view);
  }

  private drawRows(view: ShopView): void {
    const rows = trackRows(view);
    const seen = new Set<string>();
    let at: Element | null = this.list.firstElementChild;
    if (at?.classList.contains('tempty')) { at.remove(); at = this.list.firstElementChild; }
    for (const row of rows) {
      seen.add(row.job.id);
      let els = this.rows.get(row.job.id);
      if (!els) { els = this.makeRow(row); this.rows.set(row.job.id, els); }
      this.fillRow(els, row);
      // Keep the Jobs panel's order without moving rows that are already in place.
      if (els.el !== at) this.list.insertBefore(els.el, at);
      else at = at.nextElementSibling;
    }
    for (const [id, els] of this.rows) if (!seen.has(id)) { els.el.remove(); this.rows.delete(id); }
    if (rows.length === 0) this.list.replaceChildren(h('p', { class: 'muted tempty' }, 'No job is in the shop.'));
  }

  private makeRow(row: TrackRow): RowEls {
    const head = h('div', { class: 'trowhead' });
    const stops = h('div', { class: 'tstops' });
    const chipLayer = h('div', { class: 'tchips', 'aria-hidden': 'true' });
    const bar = h('div', { class: 'tbar' },
      h('div', { class: 'tline', style: `background:${row.color}` }),
      h('span', { class: `tend tstart${row.startLow ? ' low' : ''}` }, h('i', { class: 'tcap', style: `border-color:${row.color}` }), h('span', { class: 'tname' }, 'Released')),
      h('span', { class: 'tend tfinish low' }, h('i', { class: 'tcap', style: `border-color:${row.color}` }), h('span', { class: 'tname' }, 'Shipped')),
      stops, chipLayer);
    const note = h('p', { class: 'small muted tnote' });
    const el = h('div', { class: 'trow', 'data-job': row.job.id }, head, h('div', { class: 'ttrack' }, bar), note);
    return { el, head, bar, stops, chips: new Map(), chipLayer, note, key: '' };
  }

  private fillRow(els: RowEls, row: TrackRow): void {
    const { job } = row;
    const due = row.daysLeft > 0 ? `${row.daysLeft} d left` : row.daysLeft === 0 ? 'due today' : `${-row.daysLeft} d past`;
    const rk = `${job.status}|${row.daysLeft}|${job.scrappedParts ?? 0}|${row.stops.map(s => `${s.station?.id}${s.bottleneck ? '!' : ''}`).join(',')}`;
    if (rk !== els.key) {
      els.key = rk;
      els.head.replaceChildren(
        h('span', { class: 'swatch', style: `background:${row.color}` }),
        h('strong', { class: 'tid' }, job.id),
        h('span', { class: 'tparts' }, row.parts),
        h('span', { class: 'tdue' }, `promised day ${job.promiseDay}, `, h('span', { class: row.daysLeft < 0 ? 'over' : '' }, due)),
        ...(row.short ? [h('span', { class: 'tshort over' }, 'short, not shipped')] : []));
      els.stops.replaceChildren(...row.stops.map(s => h('button', {
        type: 'button', class: `tstop${s.low ? ' low' : ''}${s.bottleneck ? ' bn' : ''}`, style: `left:${pctLeft(s.x)}`,
        title: s.bottleneck ? `${s.full}. ${BN_TIP}` : s.full, 'aria-label': `${job.id}, ${s.full}${s.bottleneck ? ', the bottleneck' : ''}`,
        disabled: !s.station || s.station.kind === 'outside',
        onclick: () => { if (s.station) this.onStop(s.station.id); },
      }, h('i', { class: 'tdot', style: s.bottleneck ? '' : `border-color:${row.color}` }), h('span', { class: 'tname' }, s.label))));
    }
    // Plates: one per lot, kept between draws so a change of place is a glide, not a jump.
    const top = row.chips.reduce((m, c) => Math.max(m, c.level), 0);
    els.bar.style.height = `${NAMES + 16 + (Math.max(1, top) + 1) * CHIP_STEP}px`;
    const live = new Set<string>();
    for (const c of row.chips) {
      live.add(c.lot);
      let chip = els.chips.get(c.lot);
      if (!chip) {
        chip = h('span', { class: 'tchip' }, h('b', {}));
        els.chips.set(c.lot, chip);
        els.chipLayer.append(chip);
      }
      this.placeChip(chip, c, row.color);
    }
    for (const [id, chip] of els.chips) if (!live.has(id)) { chip.remove(); els.chips.delete(id); }
    const scrapped = job.scrappedParts ?? 0;
    const words = row.released
      ? summarize(row.chips) + (scrapped > 0 ? ` ${scrapped} scrapped.` : '') + (row.short ? ' The choice to ship short or remake is on the Jobs panel.' : '')
      : 'Won, not released yet.';
    els.note.textContent = words;
  }

  private placeChip(chip: HTMLElement, c: Chip, color: string): void {
    chip.className = `tchip ${c.state}${c.rework ? ' rework' : ''}${c.makeup ? ' makeup' : ''}`;
    chip.style.left = pctLeft(c.x);
    chip.style.bottom = `${NAMES - 5 + c.level * CHIP_STEP}px`;
    const solid = c.state === 'work' || c.state === 'done';
    chip.style.background = solid ? color : '';
    chip.style.borderColor = color;
    const num = chip.firstElementChild as HTMLElement;
    num.textContent = String(c.quantity);
    num.style.color = solid ? textOn(color) : '';
    chip.title = c.text;
  }

  private drawRecord(view: ShopView): void {
    const rows = recordRows(view);
    if (rows.length === 0) { this.record.replaceChildren(h('h3', {}, 'Shipped'), h('p', { class: 'muted' }, 'Nothing has shipped yet.')); return; }
    const t = recordTotals(rows);
    const scrapAll = t.scrapped === null ? 'no scrap data yet' : `${t.scrapped} of ${t.started} parts scrapped, ${pct(t.started ? t.scrapped / t.started : 0)}`;
    this.record.replaceChildren(
      h('h3', {}, 'Shipped'),
      h('p', { class: 'ttotal' },
        `${t.shipped} job${t.shipped === 1 ? '' : 's'} shipped: ${t.onTime} on or before the promise, `,
        h('span', { class: t.late > 0 ? 'over' : '' }, `${t.late} after`), `. Scrap: ${scrapAll}.`,
        t.shortJobs > 0 ? ` ${t.shortJobs} shipped short.` : '', t.escapes > 0 ? ` ${t.escapes} shipped part${t.escapes === 1 ? '' : 's'} reported defective.` : ''),
      stacked(h('table', { class: 'tbl stack trecord' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Job'), h('th', { class: 'num' }, 'Shipped'), h('th', { class: 'num', title: 'The day it shipped against the day it was promised' }, 'Against promise'), h('th', { class: 'num', title: 'Parts scrapped of the parts the job started with' }, 'Scrap'), h('th', { class: 'num', title: 'Customers pay 30 days after the job ships' }, 'Payment'))),
        h('tbody', {}, rows.map(r => h('tr', {},
          h('td', {}, h('span', { class: 'swatch', style: `background:${r.color}` }), ` ${r.job.id} `, h('span', { class: 'small muted' }, `${r.parts}, ${r.customer}`),
            r.shipped < r.ordered ? h('span', { class: 'small over shortship' }, ` shipped ${r.shipped} of ${r.ordered}`) : null),
          h('td', { class: 'num' }, `day ${r.shippedDay}`),
          h('td', { class: `num${r.againstPromise > 0 ? ' over' : ''}` }, againstText(r.againstPromise), h('br'), h('span', { class: 'small muted' }, `promised day ${r.job.promiseDay}`)),
          h('td', { class: 'num' }, r.scrapped === null ? 'no data yet' : `${r.scrapped} of ${r.started}`,
            r.reworked > 0 ? h('span', { class: 'small muted recline' }, `${r.reworked} reworked`) : null,
            r.escapes > 0 ? h('span', { class: 'small over recline' }, `${r.escapes} reported defective`) : null),
          h('td', { class: 'num' }, r.paid ? `paid${r.amount === null ? '' : ` ${usd(r.amount)}`}` : r.dueDay === null ? '' : `${r.amount === null ? '' : `${usd(r.amount)} `}due day ${r.dueDay}`)))))));
  }
}

/** A place along the bar as a CSS left value. */
function pctLeft(x: number): string {
  return `${(x * 100).toFixed(2)}%`;
}

/** The row's plates in words, for people who cannot see the bar and for a narrow screen. */
function summarize(chips: Chip[]): string {
  if (chips.length === 0) return 'No lots on the floor.';
  const groups = new Map<string, number>();
  for (const c of chips) {
    const what = c.text.replace(/^\d+ /, '');
    groups.set(what, (groups.get(what) ?? 0) + c.quantity);
  }
  return [...groups.entries()].map(([what, n]) => `${n} ${what}`).join('; ') + '.';
}
