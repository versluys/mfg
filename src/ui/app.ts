// The app shell: header with the clock and speed controls, the live floor seen from a fixed camera,
// the load board, the dashboard and jobs panels, the cash chart, and the week review. Drives the
// clock with requestAnimationFrame and source.step(hours). On a desktop a station's panel floats by
// its machine and the load board sits beside the floor. On a phone the clock sits in a bottom bar, a
// dashboard strip stays under the header, the load board sits under the floor, the station and jobs
// panels open as full-screen sheets, and the week review fills the screen (layout.ts, styles.css).
import type { ShopMove } from '../shared/game';
import { staffedAt } from '../sim';
import { cashTimeline } from './cash-timeline';
import { dashboard, dashboardKey, dashStrip, ScrapWeek } from './dashboard';
import { h, term } from './dom';
import { StationHud } from './hud';
import { isCompact, isPortrait, onLayoutChange, widthOf } from './layout';
import { LoadBoard } from './loadboard';
import { advance } from './pace';
import { inspector, inspectorKey, jobsKey, jobsPanel } from './panels';
import { review, REVIEW_TABS, type ReviewState } from './review';
import { Scene, type SceneMode } from './scene';
import type { GameSource } from './source';
import { installTips } from './tips';
import { Watch } from './watch';
import { Tracker } from './tracker';

/** Clock speeds. How long a game hour takes at 1x is in pace.ts: a weekday is 45 seconds, a week about 4 min 43 s. */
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
  const rs: ReviewState = { tab: 'summary', offer: null, price: '', promise: '', answers: {}, crew: { letGo: null }, board: { request: null, price: '', promise: '' } };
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

  // Selecting a station: on a desktop its panel opens by the machine (the same station again, or the
  // bare floor, puts it away); on a phone its sheet opens.
  const select = (id: string | null) => {
    selected = id !== null && id === selected && !isCompact() ? null : id;
    refreshPanels(true);
    if (isCompact() && selected) openSheet('station');
    syncHud();
  };
  const floor = new Scene(select);
  const loadBoard = new LoadBoard(id => select(id));
  const hud = new StationHud(m => submit(m), () => select(null));
  /** The station whose panel is on the floor now, if any. */
  let hudShown: string | null = null;
  // Always on screen: the record, the jobs projected late, the bottleneck and the owner's week (issue #97).
  const watch = new Watch(id => { if (selected !== id) select(id); });
  const reviewWatch = new Watch();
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
  // The job tracker slides in from the left over the shop view; on a phone it is a full-screen sheet.
  const trackBtn = h('button', { type: 'button', class: 'trackbtn', title: 'Open or close the job tracker (J)', 'aria-expanded': 'false', onclick: () => setTracker(!tracker.open) }, 'Job tracker', h('kbd', {}, 'J'));
  const tracker = new Tracker(
    id => { if (isCompact()) setTracker(false); if (selected !== id) select(id); },
    () => setTracker(false));
  function setTracker(open: boolean): void {
    tracker.setOpen(open, game.view());
    trackBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    trackBtn.classList.toggle('on', open);
    if (isCompact()) document.body.classList.toggle('noscroll', open || sheet !== null);
    if (!open) trackBtn.focus({ preventScroll: true });
  }
  // On a phone the load board sits here, under the floor (beside it in landscape).
  const loadSlot = h('div', { class: 'loadslot' });
  const floorHead = h('div', { class: 'floorhead' }, h('h2', {}, 'Floor'), trackBtn, floor.legend);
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
    h('span', { class: 'keys' }, 'Keys: Space pause, 1 2 3 speed, J job tracker, Tab to a station and Enter to open its queue, Esc to close it. Dotted terms like ', term('LPBF'), ' explain on hover or tap.'),
    h('span', { class: 'tapkeys' }, 'Each plate is one lot: on the dashed tape it is waiting, on the machine it is in work. A dark floor is off shift; a dimmed floor has a second shift or overtime in. Tap a station or its lane to open its queue. Tap a dotted term or the week strip to see what it means.'));

  root.replaceChildren(
    h('header', { class: 'top' },
      h('strong', { class: 'brand' }, 'First Article'),
      h('div', { class: 'controls' },
        clock,
        h('span', { class: 'speeds', role: 'group', 'aria-label': 'Clock speed' }, speedBtns),
        reviewBtn, jobsBtn),
    ),
    notice,
    watch.el,
    strip,
    h('main', { class: 'layout' },
      h('div', { class: 'left' }, floorHead, h('div', { class: 'floorrow' }, floorWrap, loadSlot, tracker.el), cashBox),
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
    // Closing a phone's station sheet lets go of the station, so the floor shows no selection.
    if (which === null && isCompact()) selected = null;
  }

  /** Keep the floating station panel in step with the selection and the game. Desktop only. */
  function syncHud(): void {
    const v = game.view();
    if (selected && !isCompact() && v.stations.some(st => st.id === selected)) {
      const resized = hud.update(v, selected);
      if (hudShown !== selected) { floor.setHud(hud.el, selected); hudShown = selected; }
      else if (resized) floor.positionHud();
    } else if (hudShown !== null) { floor.setHud(null, null); hudShown = null; }
  }

  let mode: SceneMode = { width: 980, height: 490, compact: false };
  function measure(): void {
    const compact = isCompact();
    // The load board lives beside the floor on a desktop and under it on a phone.
    const home = compact ? loadSlot : aside;
    if (loadBoard.el.parentElement !== home) { if (compact) loadSlot.append(loadBoard.el); else aside.insertBefore(loadBoard.el, dashBox); }
    // Height the floor may take: on a desktop what is left above the cash chart; on a phone a band
    // in portrait and most of the screen in landscape.
    const height = compact
      ? (isPortrait() ? 270 : Math.max(200, window.innerHeight - 120))
      : Math.max(380, Math.min(640, window.innerHeight - 410));
    mode = { width: Math.max(280, widthOf(floorWrap, compact ? 366 : 980)), height, compact };
    if (!compact && sheet) openSheet(null);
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
    const projections = game.projections();
    watch.update(v, projections);
    const sel = selected ?? v.bottleneck;
    const ik = inspectorKey(v, sel);
    if (force || ik !== inspKey) { inspKey = ik; inspectorBox.replaceChildren(inspector(v, sel, submit)); }
    scrap.observe(v);
    const dk = dashboardKey(v);
    if (force || dk !== dKey) { dKey = dk; dashBox.replaceChildren(dashboard(v, scrap)); strip.replaceChildren(...dashStrip(v)); }
    const jk = jobsKey(v, projections);
    if (force || jk !== jKey) { jKey = jk; jobsBox.replaceChildren(jobsPanel(v, submit, m => game.preview(m), projections)); }
    const ck = `${v.turn}|${v.cash}|${v.receivables.length}`;
    if (force || ck !== cKey) { cKey = ck; cashBox.replaceChildren(h('h2', {}, 'Cash by week'), cashTimeline(v, Math.max(300, widthOf(cashBox, 374) - 2), isCompact() ? 210 : 220)); }
  }

  function renderReview(): void {
    const v = game.view();
    const keepFocus = document.activeElement?.id;
    reviewWatch.update(v, game.projections());
    overlay.replaceChildren(review(v, rs, submit, m => game.preview(m), cont, renderReview, hideReview, (r, p, d) => game.priceBid(r, p, d), reviewWatch.el));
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
    rs.crew.letGo = null;
    if (speed === 0) setSpeed(lastSpeed);
    refreshPanels(true);
  }

  document.addEventListener('keydown', e => {
    const t = e.target as HTMLElement;
    if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') return;
    if (e.key === 'Escape' && sheet) { openSheet(null); return; }
    if (e.key === 'Escape' && tracker.open && !overlay.classList.contains('open')) { setTracker(false); return; }
    if (e.key === 'Escape' && selected && !overlay.classList.contains('open')) { select(null); return; }
    const reviewing = overlay.classList.contains('open');
    if (reviewing) {
      // Esc takes back a let-go that is waiting for its answer.
      if (e.key === 'Escape' && rs.crew.letGo) { rs.crew.letGo = null; renderReview(); e.preventDefault(); return; }
      const tab = e.ctrlKey || e.metaKey || e.altKey ? undefined : REVIEW_TABS.find(([, , key]) => key === e.key.toLowerCase())?.[0];
      if (tab) { rs.tab = tab; rs.crew.letGo = null; renderReview(); e.preventDefault(); }
      else if (e.key === 'Enter' && t.tagName !== 'BUTTON') { cont(); e.preventDefault(); }
      return;
    }
    if (e.key === ' ' && t.tagName !== 'BUTTON' && t.getAttribute('role') !== 'button') { setSpeed(speed === 0 ? lastSpeed : 0); e.preventDefault(); }
    if (e.key.toLowerCase() === 'j' && !e.ctrlKey && !e.metaKey && !e.altKey) { setTracker(!tracker.open); e.preventDefault(); return; }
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
      // Hours when someone is in on a second shift or overtime run at the day-shift pace.
      const roster = v;
      const due = advance(acc, v.tick, dt, speed, t => staffedAt(roster, t));
      acc = due.carried;
      if (due.hours > 0) { game.step(due.hours); v = game.view(); }
    }
    const reviewing = v.phase === 'week-review';
    if (reviewing && !wasReview) { acc = 0; reviewHidden = false; renderReview(); }
    wasReview = reviewing;
    reviewBtn.classList.toggle('on', reviewing && reviewHidden);

    clock.textContent = clockLabel(v.tick, mode.compact);
    clock.classList.toggle('paused', speed === 0 || reviewing);
    floor.update(v, selected, now, mode);
    loadBoard.update(v, selected);
    tracker.update(v);
    syncHud();
    refreshPanels();
    footText.textContent = `Seed ${v.seed}, turn ${v.turn}, tick ${v.tick} h`;
    requestAnimationFrame(frame);
  }
  refreshPanels(true);
  requestAnimationFrame(frame);
}
