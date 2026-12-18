// Small DOM and SVG helpers, plus number formatting and the acronym glossary. No framework.

type Child = Node | string | number | null | undefined | false;
type Attr = string | number | boolean | EventListener | undefined | null;

function append(el: Element, children: (Child | Child[])[]): void {
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(typeof c === 'string' || typeof c === 'number' ? String(c) : c);
  }
}

function setAttrs(el: Element, attrs: Record<string, Attr>): void {
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
}

/** Create an HTML element. Strings become text nodes, so data is never parsed as HTML. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, Attr> = {},
  ...children: (Child | Child[])[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  setAttrs(el, attrs);
  append(el, children);
  return el;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Create an SVG element. */
export function s(tag: string, attrs: Record<string, Attr> = {}, ...children: (Child | Child[])[]): SVGElement {
  const el = document.createElementNS(SVG_NS, tag);
  setAttrs(el, attrs);
  append(el, children);
  return el as SVGElement;
}

export function usd(n: number): string {
  const r = Math.round(n);
  return (r < 0 ? '-$' : '$') + Math.abs(r).toLocaleString('en-US');
}

export function num(n: number, digits = 1): string {
  return n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function pct(x: number): string {
  return `${Math.round(x * 100)}%`;
}

/** One turn is one week, numbered from 1 (contract), so day d falls in week floor(d / 7) + 1. */
export function turnOfDay(day: number): number {
  return Math.floor(day / 7) + 1;
}

/** Acronyms and terms explained on hover wherever they appear on screen. */
export const GLOSSARY: Record<string, string> = {
  LPBF: 'Laser powder bed fusion: a laser melts metal powder layer by layer on a steel build plate.',
  WIP: 'Work in progress: parts released to the floor and not yet shipped.',
  'net-30': 'Payment terms: the customer pays 30 days after delivery.',
  CMM: 'Coordinate measuring machine: a probe that measures part geometry.',
  EDM: 'Electrical discharge machining: cutting metal with a spark from a moving wire.',
  HIP: 'Hot isostatic pressing: heat plus gas pressure to close internal pores.',
  h: 'Hours.',
};

const TERM_RE = new RegExp(`(?<![\\w-])(${Object.keys(GLOSSARY).filter(k => k !== 'h').map(k => k.replace('-', '\\-')).join('|')})(?![\\w-])`, 'g');

/** Text with every glossary term wrapped in an abbr element that explains it on hover. */
export function annotate(text: string): DocumentFragment {
  const frag = document.createDocumentFragment();
  let last = 0;
  for (const m of text.matchAll(TERM_RE)) {
    const i = m.index ?? 0;
    if (i > last) frag.append(text.slice(last, i));
    const key = m[1] ?? '';
    frag.append(h('abbr', { title: GLOSSARY[key] ?? '', tabindex: 0 }, key));
    last = i + m[0].length;
  }
  if (last < text.length) frag.append(text.slice(last));
  return frag;
}

/** A single explained term, for labels written in UI code. */
export function term(key: string, label = key): HTMLElement {
  return h('abbr', { title: GLOSSARY[key] ?? '', tabindex: 0 }, label);
}
