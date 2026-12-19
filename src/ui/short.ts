// The buttons for a job with scrap (short-model.ts): ship short, or remake. Each button has beside
// it what the move does, in the sim's own numbers. Used on the Jobs panel and in the week review.
import type { Job, ShopMove, ShopView } from '../shared/game';
import { h } from './dom';
import { choicesFor } from './short-model';

type Submit = (m: ShopMove) => void;
type Preview = (m: ShopMove) => ShopView | string;

/** The choices open on a job, or null when there are none. */
export function choiceBox(view: ShopView, job: Job, submit: Submit, preview: Preview): HTMLElement | null {
  const choices = choicesFor(view, job, preview);
  if (choices.length === 0) return null;
  return h('div', { class: 'choices', 'data-job': job.id }, choices.map(c =>
    h('div', { class: 'choice' },
      h('button', { type: 'button', class: 'mini wide', 'data-move': c.move.type, 'aria-label': `${c.label}, ${job.id}`, onclick: () => submit(c.move) }, c.label),
      h('span', { class: 'small' }, `${c.facts.join('; ')}.`))));
}
