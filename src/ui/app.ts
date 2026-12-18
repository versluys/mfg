// The app shell: header with the clock and speed controls, the live floor, side panels, the cash
// strip, and the week review. Drives the clock with requestAnimationFrame and source.step(hours).
import type { ShopMove } from '../shared/game';
import { cashTimeline } from './cash-timeline';
import { h, term, usd } from './dom';
import { FLOOR_W, Floor } from './floor';
import { inspector, inspectorKey, jobsKey, jobsPanel } from './panels';
import { review, type ReviewState } from './review';
import type { GameSource } from './source';

/** Game hours per real second at 1x. A week takes 42 seconds at 1x, about 10 at 4x. */
const HOURS_PER_SECOND = 4;
const SPEEDS = [0, 1, 2, 4] as const;
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function clockLabel(tick: number): string {
  const week = Math.floor(tick / 168) + 1;
  const dow = Math.floor((tick % 168) / 24);
  const hour = tick % 24;
  return `Week ${week}, ${DAYS[dow]} ${String(hour).padStart(2, '0')}:00`;
}

export function mount(root: HTMLElement, game: GameSource): void {
  let speed: number = 1;
  let selected: string | null = null;
  const rs: ReviewState = { tab: 'summary', offer: null, price: '', promise: '' };

  const submit = (m: ShopMove) => {
    const err = game.submit(m);
    if (err) showNotice(err);
    refreshPanels(true);
    if (overlay.childElementCount) renderReview();
  };

  const floor = new Floor(id => { selected = id; refreshPanels(true); });
  const clock = h('span', { class: 'clock', 'aria-live': 'off' });
  const cashEl = h('span', { class: 'stat' });
  const owedEl = h('span', { class: 'stat' });
  const speedBtns = SPEEDS.map((sp, i) => h('button', {
    type: 'button', class: 'speed', title: sp === 0 ? 'Pause (Space or 0)' : `${sp}x speed (${i})`,
    'aria-label': sp === 0 ? 'Pause' : `${sp}x speed`, onclick: () => setSpeed(sp),
  }, sp === 0 ? '\u275A\u275A' : `${sp}x`));
  const inspectorBox = h('div');
  const jobsBox = h('div');
  const cashBox = h('div', { class: 'cashstrip' });
  const overlay = h('div', { class: 'overlay' });
  // Moves the sim rejects show its own reason here for a few seconds.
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
    ` \u00B7 build ${import.meta.env.VITE_SHA?.slice(0, 7) ?? 'local'}${import.meta.env.VITE_PR ? ` \u00B7 PR #${import.meta.env.VITE_PR}` : ''}`,
    h('span', { class: 'keys' }, 'Keys: Space pause, 1 2 3 speed, Tab to a station and Enter to inspect. Terms like ', term('LPBF'), ' explain on hover.'));

  root.replaceChildren(
    h('header', { class: 'top' },
      h('strong', { class: 'brand' }, 'First Article'),
      clock,
      h('span', { class: 'speeds', role: 'group', 'aria-label': 'Clock speed' }, speedBtns),
      cashEl, owedEl, notice),
    h('main', { class: 'layout' },
      h('div', { class: 'left' }, h('div', { class: 'floorwrap' }, floor.el), cashBox),
      h('aside', { class: 'right' }, inspectorBox, jobsBox)),
    footer,
    overlay);

  let lastSpeed = 1;
  function setSpeed(sp: number): void {
    if (sp > 0) lastSpeed = sp;
    speed = sp;
    speedBtns.forEach((b, i) => b.classList.toggle('on', SPEEDS[i] === sp));
  }
  setSpeed(1);

  let inspKey = '', jKey = '', cKey = '';
  function refreshPanels(force = false): void {
    const v = game.view();
    const sel = selected ?? v.bottleneck;
    const ik = inspectorKey(v, sel);
    if (force || ik !== inspKey) { inspKey = ik; inspectorBox.replaceChildren(inspector(v, sel, submit)); }
    const jk = jobsKey(v);
    if (force || jk !== jKey) { jKey = jk; jobsBox.replaceChildren(jobsPanel(v, submit)); }
    const ck = `${v.turn}|${v.cash}|${v.receivables.length}`;
    if (force || ck !== cKey) { cKey = ck; cashBox.replaceChildren(h('h2', {}, 'Cash by week'), cashTimeline(v, FLOOR_W - 14, 240)); }
  }

  function renderReview(): void {
    const v = game.view();
    const keepFocus = document.activeElement?.id;
    overlay.replaceChildren(review(v, rs, submit, cont, renderReview));
    overlay.classList.add('open');
    const again = keepFocus ? document.getElementById(keepFocus) : null;
    (again ?? document.getElementById('continue'))?.focus();
  }

  function cont(): void {
    const err = game.submit({ type: 'end-turn' });
    if (err) { showNotice(err); return; }
    overlay.replaceChildren();
    overlay.classList.remove('open');
    rs.tab = 'summary';
    if (speed === 0) setSpeed(lastSpeed);
    refreshPanels(true);
  }

  document.addEventListener('keydown', e => {
    const t = e.target as HTMLElement;
    if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') return;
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
    if (reviewing && !wasReview) { acc = 0; renderReview(); }
    wasReview = reviewing;

    clock.textContent = clockLabel(v.tick);
    clock.classList.toggle('paused', speed === 0 || reviewing);
    cashEl.textContent = `Cash ${usd(v.cash)}`;
    cashEl.classList.toggle('over', v.cash < 0);
    owedEl.textContent = `Owed to shop ${usd(v.receivables.reduce((a, r) => a + r.amount, 0))}`;
    floor.update(v, selected ?? v.bottleneck, now);
    refreshPanels();
    footText.textContent = `Seed ${v.seed} \u00B7 turn ${v.turn} \u00B7 tick ${v.tick} h`;
    requestAnimationFrame(frame);
  }
  refreshPanels(true);
  requestAnimationFrame(frame);
}
