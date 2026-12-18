// Colors and short names. One bold color per part family (Mini Metro lines), used for its dots, lots
// and job rows everywhere. Red is kept for trouble and is never a family color.
import type { PartFamily, ShopView } from '../shared/game';

/** Family line colors in order of the view's families. No red: red means trouble on every screen. */
export const FAMILY_COLORS = ['#2563d9', '#f0a400', '#13a06f', '#8b4fd0', '#0aa5c6', '#a06a2c', '#e0569b', '#5d6b7a'];

export function familyColor(view: ShopView, familyId: string | undefined): string {
  const i = view.families.findIndex(f => f.id === familyId);
  return FAMILY_COLORS[(i < 0 ? FAMILY_COLORS.length - 1 : i) % FAMILY_COLORS.length] ?? '#5d6b7a';
}

/** A job takes its part family's color. */
export function jobColor(view: ShopView, jobId: string): string {
  return familyColor(view, view.jobs.find(j => j.id === jobId)?.family);
}

/** The part of a name before any colon or bracket: "Technician bench: depowder, ..." gives "Technician bench". */
export function shortName(name: string): string {
  const cut = name.split(/[:(]/)[0]?.trim();
  return cut && cut.length > 0 ? cut : name;
}

/** Plural noun for a family's parts, for counts such as "12 topology brackets". */
export function partsNoun(fam: PartFamily | undefined, n: number): string {
  if (!fam) return n === 1 ? 'part' : 'parts';
  const base = shortName(fam.name).toLowerCase();
  return n === 1 ? base : `${base}s`;
}
