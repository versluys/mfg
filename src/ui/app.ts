// The app shell: header with the clock and speed controls, the live floor, the dashboard and side
// panels, the cash chart, and the week review. Drives the clock with requestAnimationFrame and
// source.step(hours). On a phone the clock sits in a bottom bar, a dashboard strip stays under the
// header, the station and jobs panels open as full-screen sheets, and the week review fills the
// screen (layout.ts, styles.css).
import type { ShopMove } from '../shared/game';
import { cashTimeline } from './cash-timeline';
import { dashboard, dashboardKey, dashStrip, ScrapWeek } from './dashboard';
import { h, term } from './dom';
import { FLOOR_W, Floor, type FloorMode } from './floor';
import { isCompact, isPortrait, onLayoutChange, widthOf } from './layout';
import { inspector, inspectorKey, jobsKey, jobsPanel } from './panels';
import { review, type ReviewState } from './review';
import type { GameSource } from './source';
import { installTips } from './tips';

/** Game hours per real second at 1x. A week takes 42 seconds at 1x, about 10 at 4x. */
const HOURS_PER_SECOND = 4;
const SPEEDS = [0, 1, 2, 4] as const;
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function clockLabel(tick: number, short = false): string {
  const week = Math.floor(tick / 168) + 1;
  const dow = Math.floor((tick % 168) / 24);
  const hour = tick % 24;
  return `${short ? 'Wk' : 'Week'} ${week}${short ? '' : ','} ${DAYS[dow]} ${String(hour).padStart(2, '0')}:00`;
}

export function mount(root: HTMLElement, game: GameSource): void {
  let speed: number = 1;
  let selected: string | null = null;
  const rs: ReviewState = { tab: 'summary', offer: null, price: '', promise: '' };
  /** Which panel is open as a full-screen sheet on a phone. Desktop shows both panels at once. */
  let sheet: 'station' | 'jobs' | null = null;
  /** On a phone the week review can be hidden to look at the floor; the clock stays stopped. */
  let reviewHidden = false;
  installTips();

  const submit = (m: ShopMove) => {
    const err = game.submit(m);
    if (err) showNotice(err);
    refreshPanels(true);
    if (overlay.childElementCount) renderReview();
  };

  const floor = new Floor(id => { selected = id; refreshPanels(true); if (isCompact()) openSheet('station'); });
  const clock = h('span', { class: 'clock num', 'aria-live': 'off' });
  const scrap = new ScrapWeek();
  const speedBtns = SPEEDS.map((sp, i) => h('button', {
    type: 'button', class: 'speed', title: sp === 0 ? 'Pause (Space or 0)' : `${sp}x speed (${i})`,
    'aria-label': sp === 0 ? 'Pause' : `${sp}x speed`, onclick: () => setSpeed(sp),
  }, sp === 0 ? '\u275A\u275A' : `${sp}x`));
  const inspectorBox = h('div', { class: 'sheet-station' });
  const dashBox = h('div', { class: 'sheet-jobs' });
  const jobsBox = h('div', { class: 'sheet-jobs' });
  // The phone's dashboard strip: always visible, a tap opens the full dashboard and jobs sheet.
  const strip = h('button', { type: 'button', class: 'strip', 'aria-label': 'Dashboard: open cash, scrap and jobs', onclick: () => openSheet(sheet === 'jobs' ? null : 'jobs') });
  const sheetTitle = h('strong', {});
  const sheetHead = h('div', { class: 'sheethead' }, sheetTitle,
    h('button', { type: 'button', class: 'close', 'aria-label': 'Close', onclick: () => openSheet(null) }, 'Close'));
  const aside = h('aside', { class: 'right' }, sheetHead, dashBox, inspectorBox, jobsBox);
  const jobsBtn = h('button', { type: 'button', class: 'barbtn jobsbtn', title: 'Open or close the jobs list', onclick: () => openSheet(sheet === 'jobs' ? null : 'jobs') }, 'Jobs');
  const reviewBtn = h('button', { type: 'button', class: 'barbtn primary-bar', title: 'Back to the week review', onclick: () => { reviewHidden = false; renderReview(); } }, 'Review');
  const cashBox = h('div', { class: 'cashstrip' });
  const overlay = h('div', { class: 'overlay' });
  // Moves the sim rejects show its own reason here for a few seconds.
  const floorWrap = h('div', { class: 'floorwrap' }, floor.el);
  const floorHead = h('div', { class: 'floorhead' }, h('h2', {}, 'Floor'), floor.legend);
  const notice = h('span', { class: 'notice', role: 'status', 'aria-live': 'polite' });
  let noticeTimer = 0;
  function showNotice(text: string): void {
    notice.textContent = `Not done: ${text}`;
    notice.classList.add('on');
    window.clearTimeout(noticeTimer);
    noticeTimer = window.setTimeout(() => { notice.textContent = ''; notice.classList.remove('on'); }, 6000);
  }
  const footText = h('span');
  const footer = h('footer', {},
    footText,
    h('span', {}, `build ${import.meta.env.VITE_SHA?.slice(0, 7) ?? 'local'}${import.meta.env.VITE_PR ? `, PR #${import.meta.env.VITE_PR}` : ''}`),
    h('span', { class: 'keys' }, 'Keys: Space pause, 1 2 3 speed, Tab to a station and Enter to inspect. Dotted terms like ', term('LPBF'), ' explain on hover or tap.'),
    h('span', { class: 'tapkeys' }, 'Tap a station to inspect it. Tap a dotted term, a queue line or a number to see what it means.'));

  root.replaceChildren(
    h('header', { class: 'top' },
      h('strong', { class: 'brand' }, 'First Article'),
      h('div', { class: 'controls' },
        clock,
        h('span', { class: 'speeds', role: 'group', 'aria-label': 'Clock speed' }, speedBtns),
        reviewBtn, jobsBtn),
    ),
    notice,
    strip,
    h('main', { class: 'layout' },
      h('div', { class: 'left' }, floorHead, floorWrap, cashBox),
      aside),
    footer,
    overlay);

  let lastSpeed = 1;
  function setSpeed(sp: number): void {
    if (sp > 0) lastSpeed = sp;
    speed = sp;
    speedBtns.forEach((b, i) => b.classList.toggle('on', SPEEDS[i] === sp));
  }
  setSpeed(1);

  function openSheet(which: 'station' | 'jobs' | null): void {
    sheet = which;
    aside.classList.toggle('sheet-open', which !== null);
    aside.dataset.sheet = which ?? '';
    document.body.classList.toggle('noscroll', which !== null && isCompact());
    jobsBtn.classList.toggle('on', which === 'jobs');
    sheetTitle.textContent = which === 'jobs' ? 'Cash, scrap and jobs' : 'Station';
    if (which) aside.scrollTop = 0;
  }

  let mode: FloorMode = { vertical: false, width: FLOOR_W };
  function measure(): void {
    const w = widthOf(floorWrap, isCompact() ? 820 : FLOOR_W);
    mode = isCompact()
      ? { vertical: isPortrait(), width: isPortrait() ? Math.max(340, w) : Math.max(600, w), compact: true }
      : { vertical: false, width: Math.max(760, w) };
    if (!isCompact() && sheet) openSheet(null);
  }
  measure();
  const relayout = () => {
    measure();
    refreshPanels(true);
    // Desktop has no Floor button to hide the review, so a hidden review comes back on a wide screen.
    if (reviewHidden && !isCompact() && game.view().phase === 'week-review') reviewHidden = false;
    if (overlay.classList.contains('open') || (!reviewHidden && game.view().phase === 'week-review')) renderReview();
  };
  onLayoutChange(relayout);
  let resizeTimer = 0;
  window.addEventListener('resize', () => { window.clearTimeout(resizeTimer); resizeTimer = window.setTimeout(relayout, 150); });

  let inspKey = '', jKey = '', cKey = '', dKey = '';
  function refreshPanels(force = false): void {
    const v = game.view();
    const sel = selected ?? v.bottleneck;
    const ik = inspectorKey(v, sel);
    if (force || ik !== inspKey) { inspKey = ik; inspectorBox.replaceChildren(inspector(v, sel, submit)); }
    scrap.observe(v);
    const dk = dashboardKey(v);
    if (force || dk !== dKey) { dKey = dk; dashBox.replaceChildren(dashboard(v, scrap)); strip.replaceChildren(...dashStrip(v)); }
    const jk = jobsKey(v);
    if (force || jk !== jKey) { jKey = jk; jobsBox.replaceChildren(jobsPanel(v, submit)); }
    const ck = `${v.turn}|${v.cash}|${v.receivables.length}`;
    if (force || ck !== cKey) { cKey = ck; cashBox.replaceChildren(h('h2', {}, 'Cash by week'), cashTimeline(v, Math.max(300, widthOf(cashBox, 374) - 2), isCompact() ? 210 : 220)); }
  }

  function renderReview(): void {
    const v = game.view();
    const keepFocus = document.activeElement?.id;
    overlay.replaceChildren(review(v, rs, submit, cont, renderReview, hideReview));
    overlay.classList.add('open');
    document.body.classList.toggle('noscroll', isCompact());
    const again = keepFocus ? document.getElementById(keepFocus) : null;
    (again ?? document.getElementById('continue'))?.focus();
  }

  function hideReview(): void {
    reviewHidden = true;
    overlay.replaceChildren();
    overlay.classList.remove('open');
    document.body.classList.remove('noscroll');
  }

  function cont(): void {
    const err = game.submit({ type: 'end-turn' });
    if (err) { showNotice(err); return; }
    overlay.replaceChildren();
    overlay.classList.remove('open');
    document.body.classList.remove('noscroll');
    reviewHidden = false;
    rs.tab = 'summary';
    if (speed === 0) setSpeed(lastSpeed);
    refreshPanels(true);
  }

  document.addEventListener('keydown', e => {
    const t = e.target as HTMLElement;
    if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') return;
    if (e.key === 'Escape' && sheet) { openSheet(null); return; }
    const reviewing = overlay.classList.contains('open');
    if (reviewing) {
      const tab = ({ s: 'summary', q: 'quote', u: 'upgrades' } as const)[e.key.toLowerCase() as 's' | 'q' | 'u'];
      if (tab) { rs.tab = tab; renderReview(); e.preventDefault(); }
      else if (e.key === 'Enter' && t.tagName !== 'BUTTON') { cont(); e.preventDefault(); }
      return;
    }
    if (e.key === ' ' && t.tagName !== 'BUTTON' && t.getAttribute('role') !== 'button') { setSpeed(speed === 0 ? lastSpeed : 0); e.preventDefault(); }
    const idx = ['0', '1', '2', '3'].indexOf(e.key);
    if (idx >= 0) setSpeed(SPEEDS[idx] ?? 1);
  });

  let last = performance.now();
  let acc = 0;
  let wasReview = false;
  function frame(now: number): void {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    let v = game.view();
    if (v.phase === 'running' && speed > 0) {
      acc += dt * HOURS_PER_SECOND * speed;
      const whole = Math.floor(acc);
      if (whole > 0) { acc -= whole; game.step(whole); v = game.view(); }
    }
    const reviewing = v.phase === 'week-review';
    if (reviewing && !wasReview) { acc = 0; reviewHidden = false; renderReview(); }
    wasReview = reviewing;
    reviewBtn.classList.toggle('on', reviewing && reviewHidden);

    clock.textContent = clockLabel(v.tick, mode.compact === true);
    clock.classList.toggle('paused', speed === 0 || reviewing);
    floor.update(v, selected ?? v.bottleneck, now, mode);
    refreshPanels();
    footText.textContent = `Seed ${v.seed}, turn ${v.turn}, tick ${v.tick} h`;
    requestAnimationFrame(frame);
  }
  refreshPanels(true);
  requestAnimationFrame(frame);
}
