// The watch bar (Eric, Dec 18, after playing the board: "I can't see it"; issue #80 section 5;
// issue #97). Always on screen, on the floor and in the week review: the shop's record as its last
// ten deliveries, how many open jobs are projected past their promise, the bottleneck's backlog and
// where the owner's hours go. A tap on the record or the late count opens the list behind them.
// Facts and the sim's own projection only: it says what is, never what to do.
import type { JobProjection, ShopView } from '../shared/game';
import { h, pct } from './dom';
import { BN_TIP } from './panels';
import { bottleneckFact, daysText, lateCount, outlooks, ownerWeek, recordShare, recordSlots } from './watch-model';

const TIP = {
  record: 'The shop\u2019s record: its last ten deliveries, newest on the right. Filled is on time and in full. A cross is late, short, or had a defect reported.',
  late: 'Open jobs the sim projects to ship after their promise, with the shop as it is set up now and nothing more scrapped.',
  owner: 'Where the owner\u2019s hours go in a week: at the station, and out selling.',
  projection: 'Projected with the shop as it is now: the same crew, shifts and selling hours, nothing new released, nothing more scrapped or sent back. Scrap and rework push a job later than this.',
};

export class Watch {
  readonly el = h('section', { class: 'watch', 'aria-label': 'Record, late jobs, bottleneck and the owner\u2019s week' });
  private key = '';
  private open = false;

  /** `onStation` opens a station's panel from the bottleneck chip. Left out in the week review. */
  constructor(private onStation?: (id: string) => void) {}

  update(view: ShopView, projections: JobProjection[]): void {
    const key = JSON.stringify([view.deliveries ?? [], view.deliveryScore ?? null, projections, view.jobs.map(j => `${j.id}:${j.status}:${j.promiseDay}`), bottleneckFact(view), ownerWeek(view), this.open]);
    if (key === this.key) return;
    this.key = key;
    const hadFocus = this.el.contains(document.activeElement) ? (document.activeElement as HTMLElement).id : '';
    this.el.replaceChildren(this.bar(view, projections), ...(this.open ? [this.panel(view, projections)] : []));
    if (hadFocus) document.getElementById(hadFocus)?.focus({ preventScroll: true });
  }

  private toggle(view: ShopView, projections: JobProjection[]): void {
    this.open = !this.open;
    this.update(view, projections);
  }

  private bar(view: ShopView, projections: JobProjection[]): HTMLElement {
    const slots = recordSlots(view);
    const share = recordShare(view);
    const late = lateCount(view, projections);
    const bn = bottleneckFact(view);
    const owner = ownerWeek(view);
    const toggle = () => this.toggle(view, projections);
    const recordSaid = `Shop record${view.deliveryScore !== undefined ? ` ${pct(view.deliveryScore)}` : ''}: ${share.good} good and ${share.bad} bad of the last ${share.counted} deliveries. Open the list.`;
    const lateSaid = late.open === 0 ? 'No open jobs. Open the list.' : `${late.late} of ${late.open} open jobs projected late${late.late ? `, the worst by ${late.worst} days` : ''}. Open the list.`;
    return h('div', { class: 'watchbar' },
      h('button', { type: 'button', class: 'wbtn', id: `${this.id}record`, 'aria-expanded': this.open ? 'true' : 'false', 'aria-label': recordSaid, title: TIP.record, onclick: toggle },
        h('span', { class: 'glabel' }, 'Record'),
        h('span', { class: 'marks' }, slots.map(s => h('i', { class: `mk ${s.state}` }, s.state === 'bad' ? '\u00d7' : ''))),
        view.deliveryScore !== undefined ? h('strong', {}, pct(view.deliveryScore)) : null),
      h('button', { type: 'button', class: `wbtn${late.late ? ' over' : ''}`, id: `${this.id}late`, 'aria-expanded': this.open ? 'true' : 'false', 'aria-label': lateSaid, title: TIP.late, onclick: toggle },
        h('span', { class: 'glabel' }, 'Late'),
        h('strong', {}, String(late.late)),
        h('span', { class: 'small' }, `of ${late.open}`, late.late ? h('span', { class: 'worst' }, `, worst ${late.worst} d`) : null)),
      bn
        ? h(this.onStation ? 'button' : 'span', { ...(this.onStation ? { type: 'button', onclick: () => this.onStation?.(bn.station) } : {}), class: 'wbtn', id: `${this.id}bn`, title: BN_TIP, 'aria-label': `Bottleneck: ${bn.name}, ${bn.text} of work${this.onStation ? '. Open its queue.' : ''}` },
            h('span', { class: 'glabel' }, 'Bottleneck'),
            h('strong', {}, bn.name),
            h('span', { class: `num${bn.weeks === null || bn.weeks > 1 ? ' over' : ''}` }, bn.text))
        : null,
      owner
        ? h('span', { class: `wbtn owner${owner.selling === 0 ? ' allhere' : ''}`, id: `${this.id}owner`, title: TIP.owner, role: 'img', 'aria-label': `The owner\u2019s week: ${owner.station ? `${owner.atStation} h at ${owner.name}, ${owner.selling} h selling` : `${owner.selling} h selling of ${owner.selling + owner.free}, off the station`}` },
            h('span', { class: 'glabel' }, 'Owner'),
            h('span', { class: 'split' },
              h('span', { class: 'at', style: `flex:${owner.atStation}` }),
              h('span', { class: 'sell', style: `flex:${owner.selling}` }),
              h('span', { class: 'free', style: `flex:${owner.free}` })),
            h('span', { class: 'small' }, owner.text))
        : null);
  }

  private panel(view: ShopView, projections: JobProjection[]): HTMLElement {
    const marks = recordSlots(view).filter(s => s.mark).reverse();
    const rows = outlooks(view, projections);
    return h('div', { class: 'watchpanel' },
      h('div', { class: 'wcol' },
        h('h3', {}, 'Last ten deliveries'),
        marks.length
          ? h('ul', { class: 'wlist' }, marks.map(s => h('li', { class: s.state },
              h('i', { class: `mk ${s.state}` }, s.state === 'bad' ? '\u00d7' : ''), ' ', s.text)))
          : h('p', { class: 'muted' }, 'No deliveries yet.')),
      h('div', { class: 'wcol' },
        h('h3', { title: TIP.projection }, 'Open jobs against their promise'),
        rows.length
          ? h('ul', { class: 'wlist' }, rows.map(r => h('li', { class: r.daysLate > 0 ? 'bad' : 'good', 'data-job': r.job },
              h('b', {}, r.job), ` promised day ${r.promiseDay}: `, h('span', { class: r.daysLate > 0 ? 'over' : '' }, r.text),
              r.waitsAt ? h('span', { class: 'muted' }, `. Waits ${daysText(r.waitsHours)} at ${r.waitsAt}`) : null, '.')))
          : h('p', { class: 'muted' }, 'No open jobs.'),
        h('p', { class: 'small muted' }, TIP.projection)));
  }

  /** Two bars can be on the page at once (the floor's and the review's), so their ids differ. */
  private get id(): string { return this.onStation ? 'w-' : 'rw-'; }
}
