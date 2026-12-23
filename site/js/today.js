// Today: the daily plan (what is due), progress, streak, latest games and what the data says.
import { $, esc } from './util.js';
import { canSync, sync, checkGames, lastChecked } from './sync.js';
import { streak, todayStats, store, status } from './store.js';

const TARGET = { opening: 5, puzzle: 10, endgame: 1 };
let el, ctx;

export function mountToday(host, c) { el = host; ctx = c; draw(); }

// The "Check for new games" button and its status line; updated on its own while analysing.
export function drawSync() {
  const b = $('syncBtn'); if (!b) return;
  const busy = sync.state === 'busy', t = lastChecked();
  b.disabled = busy; b.textContent = busy ? 'Working…' : 'Check for new games';
  $('syncTxt').textContent = sync.text || (t ? `Last checked ${t}.` : 'Gets your latest Chess.com games and finds your mistakes. Keep the app open while it works.');
  $('syncTxt').classList.toggle('err', sync.state === 'error');
}

export function draw() {
  if (!el) return;
  const { games, meta, openings, puzzles, endgames, go } = ctx;
  const t = todayStats(), by = t.byKind || {};
  const dueO = openings.lines.filter(l => status('op:' + l.id) === 'due').length, newO = openings.lines.filter(l => status('op:' + l.id) === 'new').length;
  const dueP = puzzles.filter(p => status('pz:' + p.id) === 'due').length, newP = puzzles.filter(p => status('pz:' + p.id) === 'new').length;
  const nextE = endgames.exercises.find(x => status('eg:' + x.id) === 'due') || endgames.exercises.find(x => status('eg:' + x.id) === 'new');
  const knownO = openings.lines.filter(l => ['known', 'learning'].includes(status('op:' + l.id))).length;
  const doneE = endgames.exercises.filter(x => ['known', 'learning'].includes(status('eg:' + x.id))).length;
  const bar = (n, of) => `<div class="track"><i style="width:${Math.min(100, Math.round(100 * n / of))}%"></i></div>`;
  const task = (kind, title, sub, btn, view, n) => `<div class="task"><div><h3>${title}</h3><p class="muted">${sub}</p>${bar(n, TARGET[kind])}<p class="small muted">${n} of ${TARGET[kind]} done today</p></div><button type="button" data-go="${view}">${btn}</button></div>`;

  const recent = games.slice(0, 30), older = games.slice(30, 130);
  const mpg = a => a.length ? (a.reduce((n, g) => n + Object.keys(g.mistakes).length, 0) / a.length) : 0;
  const accOf = a => { const v = a.filter(g => g.acc).map(g => g.color === 'white' ? g.acc.w : g.acc.b).filter(x => x != null); return v.length ? v.reduce((x, y) => x + y, 0) / v.length : null; };
  const acc10 = accOf(games.slice(0, 10)), accPrev = accOf(games.slice(10, 40));
  const tags = {}; recent.forEach(g => Object.values(g.mistakes).forEach(m => m.tags.forEach(x => tags[x] = (tags[x] || 0) + 1)));
  const topTags = Object.entries(tags).sort((a, b) => b[1] - a[1]).slice(0, 4);
  const groups = (color) => {
    const g = {}; games.filter(x => x.color === color).forEach(x => { (g[x.group] ??= { W: 0, L: 0, D: 0, n: 0 }); g[x.group][x.res]++; g[x.group].n++; });
    return Object.entries(g).filter(([, v]) => v.n >= 6).sort((a, b) => b[1].n - a[1].n).map(([k, v]) => { const s = Math.round(100 * (v.W + v.D / 2) / v.n); return `<div class="bar ${s >= 50 ? 'good' : s < 40 ? 'bad' : ''}"><span><b>${esc(k)}</b> ${s}% <span class="muted">(${v.W}–${v.L}–${v.D})</span></span><div class="track"><i style="width:${s}%"></i></div></div>`; }).join('');
  };

  el.innerHTML = `<section class="hero band"><div>
      <h1>Today's training</h1>
      <p class="lead">${streak() ? `<b>${streak()}-day streak.</b> ` : ''}${t.done ? `${t.done} exercises done today, ${t.right} without help.` : 'About 20 minutes: a few opening lines, ten puzzles from your own games and one endgame.'}</p>
      <p class="small">${store.mode === 'cloud' ? 'Progress is saved to your Claude account, so it follows you to any device.' : canSync ? 'Progress is saved on this device.' : 'Progress is saved in this browser only.'}</p>
      ${canSync ? '<div class="sync"><button type="button" id="syncBtn"></button><p class="small" id="syncTxt" role="status"></p></div>' : ''}</div>
    <div class="tasks">
      ${task('opening', 'Openings', dueO ? `${dueO} line${dueO > 1 ? 's' : ''} due for review${newO ? `, ${newO} still to learn` : ''}` : newO ? `${newO} lines still to learn · ${knownO} learned` : 'All lines learned. Drill any of them to keep them fresh.', dueO ? 'Review lines' : 'Learn a line', 'openings', by.opening || 0)}
      ${task('puzzle', 'Puzzles from your games', `${dueP ? dueP + ' due for review, ' : ''}${newP} new`, 'Solve puzzles', 'tactics', by.puzzle || 0)}
      ${task('endgame', 'Endgame', nextE ? `Next: ${esc(nextE.title)} · ${doneE} of ${endgames.exercises.length} solved` : `All ${endgames.exercises.length} solved`, 'Practise', 'endgames', by.endgame || 0)}
    </div></section>
  <section class="band two">
    <div><h2>Your latest games</h2><ul class="list games">${games.slice(0, 8).map(g => `<li><button type="button" data-game="${esc(g.id)}"><span class="res ${g.res}">${g.res}</span> ${g.color === 'white' ? '♔' : '♚'}︎ vs <b>${esc(g.opp)}</b> (${esc(g.oppR)}) <span class="muted">· ${esc(g.group)} · ${esc(g.date)} · ${Object.keys(g.mistakes).length} mistake${Object.keys(g.mistakes).length === 1 ? '' : 's'}</span></button></li>`).join('')}</ul>
      ${canSync ? '' : `<p class="small muted">Games up to ${esc(meta.built)}. To add new games, tell Claude "update my chess games".</p>`}</div>
    <div><h2>What your games say</h2>
      <p class="big">${mpg(recent).toFixed(1)} <span class="small muted">big mistakes per game in your last ${recent.length} games${older.length ? `, ${mpg(recent) < mpg(older) ? 'down' : 'up'} from ${mpg(older).toFixed(1)} before` : ''}</span></p>
      ${acc10 != null ? `<p>Your accuracy: <b>${acc10.toFixed(1)}</b> on average over your last 10 games${accPrev != null ? ` (${accPrev.toFixed(1)} in the 30 before)` : ''}.</p>` : ''}
      ${topTags.length ? `<p class="muted small">Most common lately:</p><div class="tags">${topTags.map(([k, n]) => `<span class="tag">${esc(k)} · ${n}</span>`).join('')}</div>` : ''}
      <h3>Score by opening as Black</h3>${groups('black')}
      <h3>Score by opening as White</h3>${groups('white')}</div>
  </section>`;
  if (canSync) { $('syncBtn').onclick = () => checkGames(); drawSync(); }
  el.querySelectorAll('[data-go]').forEach(b => b.onclick = () => go(b.dataset.go));
  el.querySelectorAll('[data-game]').forEach(b => b.onclick = () => go('review', { game: b.dataset.game, ply: 0 }));
}
