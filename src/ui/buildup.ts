// The cost buildup of a job: one row a step, from the shop's own hours, yield and queues. The quote
// desk and the board's bid form show the same table. Display arithmetic from quote-math.ts.
import type { ShopView } from '../shared/game';
import { annotate, h, num, pct, stacked, usd } from './dom';
import type { QuoteEstimate } from './quote-math';

export function buildupTable(view: ShopView, est: QuoteEstimate, needDay: number): HTMLTableElement {
  return stacked(h('table', { class: 'tbl buildup stack' },
    h('thead', {}, h('tr', {},
      h('th', {}, 'Step'), h('th', {}, 'Station'), h('th', { class: 'num', title: 'Expected parts reaching this step after earlier scrap' }, 'Parts in'),
      h('th', { class: 'num' }, 'Hours'), h('th', { class: 'num', title: 'The station\u2019s weekly cost and its people\u2019s wages, divided by its weekly hours' }, '$ per h'), h('th', { class: 'num' }, 'Cost'),
      h('th', { class: 'num', title: 'Days behind today\u2019s queue at this station' }, 'Wait d'), h('th', { class: 'num', title: 'Days of this station\u2019s hours the job uses' }, 'Work d'),
      h('th', { class: 'num', title: 'Defect rate at light load with no recent setup. The sim raises it with load and changeovers.' }, 'Base defect'))),
    h('tbody', {}, est.steps.map(st => h('tr', { class: view.bottleneck === st.station?.id ? 'bn' : '' },
      h('td', {}, `${st.index + 1}. ${st.step.label ?? st.step.process}`),
      h('td', {}, st.station ? annotate(st.station.name) : 'none'),
      h('td', { class: 'num' }, num(st.partsIn)),
      h('td', { class: 'num' }, num(st.hours + st.reworkHours), st.reworkHours ? h('span', { class: 'small muted', title: 'Includes expected rework hours' }, ` (${num(st.reworkHours)} rework)`) : null),
      h('td', { class: 'num' }, usd(st.rate)),
      h('td', { class: 'num' }, usd(st.cost)),
      h('td', { class: `num${st.waitDays > 7 ? ' over' : ''}` }, num(st.waitDays)),
      h('td', { class: 'num' }, num(st.workDays + st.outsideDays)),
      h('td', { class: 'num' }, st.step.baseDefectRate ? `${pct(st.step.baseDefectRate)} ${st.step.onDefect}` : '')))),
    h('tfoot', {},
      h('tr', {}, h('td', { colspan: 5 }, `Material: ${est.startQty} parts started for ${est.quantity} good (expected yield ${pct(est.yieldShare)}) at ${usd(est.family.materialCostPerPart)}`), h('td', { class: 'num' }, usd(est.materialCost)), h('td', { colspan: 3 })),
      h('tr', { class: 'total' }, h('td', { colspan: 5 }, 'Total cost'), h('td', { class: 'num' }, usd(est.totalCost)),
        h('td', { colspan: 3, class: 'num' }, `${usd(est.costPerGoodPart)} per good part`)),
      h('tr', {}, h('td', { colspan: 9 }, `Estimated ship day if released today: day ${est.shipDay} (needed day ${needDay}). Waits use today\u2019s queues.`)))));
}
