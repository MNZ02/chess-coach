// Loads the data, starts progress and the coach, and routes between sections by #hash.
import { $, loadJSON } from './util.js';
import { initStore, onProgress } from './store.js';
import { initCoach } from './coach.js';
import { mountToday, draw as drawToday, drawSync } from './today.js';
import { initSync, onSync, checkGames, sync, canSync } from './sync.js';
import { mountReview, reviewKeys, reviewRows, openById, refreshReview } from './review.js';
import { mountTactics, startTactics, tacticsRows, refreshTactics } from './tactics.js';
import { mountOpenings, openingRows } from './openings.js';
import { mountEndgames, endgameRows } from './endgames.js';

const VIEWS = ['today', 'review', 'openings', 'tactics', 'endgames'];
let view = null, ready = false;

function show(name) {
  if (!VIEWS.includes(name)) name = 'today';
  view = name;
  for (const v of VIEWS) $('v-' + v).hidden = v !== name;
  document.querySelectorAll('nav a').forEach(a => a.setAttribute('aria-current', a.getAttribute('href') === '#' + name ? 'page' : 'false'));
  if (name === 'today') drawToday();
}
function go(name, params) {
  if (location.hash !== '#' + name) location.hash = name; else show(name);
  if (!params) return;
  if (name === 'review' && params.game) openById(params.game, params.ply);
  if (name === 'tactics') startTactics(params);
}
addEventListener('hashchange', () => ready && show(location.hash.slice(1)));
addEventListener('keydown', e => { if (/SELECT|INPUT|TEXTAREA/.test(e.target.tagName)) return; if (view === 'review') reviewKeys(e); });
addEventListener('claude:export', e => {
  const rows = { review: reviewRows, tactics: tacticsRows, openings: openingRows, endgames: endgameRows }[view];
  if (rows) e.detail.setRows('#v-' + view, rows());
});

async function boot() {
  const bytes = {}; const prog = k => n => { bytes[k] = n; $('loading').textContent = `Loading your games… ${Math.round(Object.values(bytes).reduce((a, b) => a + b, 0) / 1024)} KB`; };
  const [g, p, o, e] = await Promise.all([
    loadJSON('data/games.json', prog('g')), loadJSON('data/puzzles.json', prog('p')),
    loadJSON('data/openings.json', prog('o')), loadJSON('data/endgames.json', prog('e')), initStore(),
  ]);
  initCoach();
  if (typeof Chess === 'undefined') { $('loading').textContent = 'The chess rules library did not load. Check your connection and reload.'; return; }
  const ctx = { games: g.games, meta: g.meta, puzzles: p.puzzles, openings: o, endgames: e, go };
  await initSync(ctx, () => { refreshReview(); refreshTactics(); if (view === 'today') drawToday(); });
  mountToday($('v-today'), ctx);
  mountReview($('v-review'), g.games);
  mountTactics($('v-tactics'), p.puzzles, go);
  mountOpenings($('v-openings'), o);
  mountEndgames($('v-endgames'), e, go, p.puzzles.filter(x => x.phase === 'endgame').length);
  onSync(drawSync);
  onProgress(() => { if (view === 'today') drawToday(); });
  $('loading').hidden = true; ready = true;
  show(location.hash.slice(1));
  if (canSync && sync.pending) checkGames({ fetchNew: false }); // finish what an earlier visit downloaded
}
if (canSync && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
boot().catch(err => { $('loading').textContent = 'Could not load: ' + err.message; });
