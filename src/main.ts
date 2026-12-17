// Entry point. Owned by the UI agent after Phase 0. Today it only proves the pipeline works.
import { createRng } from './sim/index';

const app = document.getElementById('app');
if (app) {
  const seed = 1;
  const roll = createRng(seed)().toFixed(4);
  app.innerHTML = `
    <main style="font: 16px/1.5 system-ui, sans-serif; max-width: 40rem; margin: 4rem auto; padding: 0 1rem">
      <h1>First Article</h1>
      <p>Phase 0: the team and the pipeline are in place. The board comes in Phase 1.</p>
      <p style="color:#666; font-size: 13px">Build ${import.meta.env.VITE_SHA?.slice(0, 7) ?? 'local'}
        ${import.meta.env.VITE_PR ? ` · PR #${import.meta.env.VITE_PR}` : ''} · seed ${seed} · first roll ${roll}</p>
    </main>`;
}
