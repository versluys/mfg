// Tap and focus tooltips. Every explanation on screen lives in a title attribute (HTML) or a title
// child (SVG), which a mouse shows on hover. Touch has no hover, so a tap on anything carrying a
// title opens the same text in a small popup, and keyboard focus on a dotted term does too.
import { h } from './dom';

const SKIP = new Set(['BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'A', 'OUTPUT']);

/** The explanation for an element: its own title, or the nearest ancestor's, stopping at controls. */
export function tipText(start: Element | null): string | null {
  for (let e = start; e && e.tagName !== 'BODY'; e = e.parentElement) {
    if (SKIP.has(e.tagName) || e.getAttribute('role') === 'button' || e.getAttribute('role') === 'tab' || e.getAttribute('role') === 'option') return null;
    const t = e.getAttribute('title');
    if (t) return t;
    for (const c of Array.from(e.children)) {
      if (c.tagName.toLowerCase() === 'title' && c.textContent) return c.textContent;
    }
  }
  return null;
}

export function installTips(): void {
  const tip = h('div', { class: 'tip', role: 'tooltip', id: 'tip' });
  document.body.append(tip);
  let down: { x: number; y: number; text: string | null } | null = null;

  const hide = () => tip.classList.remove('on');
  const show = (text: string, x: number, y: number) => {
    tip.textContent = text;
    tip.classList.add('on');
    const r = tip.getBoundingClientRect();
    const left = Math.max(6, Math.min(window.innerWidth - r.width - 6, x - r.width / 2));
    const below = y + 18;
    const top = below + r.height > window.innerHeight - 6 ? Math.max(6, y - r.height - 14) : below;
    tip.style.left = `${left}px`;
    tip.style.top = `${top}px`;
  };

  // The floor is redrawn every frame, so read the text at pointerdown, before the element is replaced.
  document.addEventListener('pointerdown', e => {
    hide();
    down = { x: e.clientX, y: e.clientY, text: tipText(e.target as Element) };
  }, true);
  document.addEventListener('pointerup', e => {
    if (!down || !down.text) return;
    if (Math.hypot(e.clientX - down.x, e.clientY - down.y) < 12) show(down.text, e.clientX, e.clientY);
    down = null;
  }, true);
  document.addEventListener('focusin', e => {
    const t = e.target as Element;
    if (t.tagName !== 'ABBR') return;
    const text = t.getAttribute('title');
    if (!text) return;
    const r = t.getBoundingClientRect();
    show(text, r.left + r.width / 2, r.bottom - 10);
  });
  // Only a term that opened its tip by focus closes it by losing focus. On a touch screen a tap moves
  // focus after the tip has opened (off the Continue button, say), and that must not close it.
  document.addEventListener('focusout', e => { if ((e.target as Element).tagName === 'ABBR') hide(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') hide(); });
  window.addEventListener('scroll', hide, true);
}
