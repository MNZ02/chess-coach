// Tactics: puzzles made from positions in your own games where you went wrong.
// Find the move Stockfish wanted; spaced repetition brings misses back.
import { $, esc, ev, moveList, fenPly, replay, shuffle } from './util.js';
import { Board, applyMove } from './board.js';
import { analyse, pov } from './engine.js';
import { FreePlay } from './play.js';
import { Coach } from './coach.js';
import { record, progress, status } from './store.js';

const HINT = { 'Missed free material': 'Something of theirs can be taken for free, or wins material.', 'Hangs material': 'Check which of your pieces are attacked or undefended before you move.', 'Queen lost': 'Your queen is in danger. Look at every attack on it, including pins.', 'Walks into mate': 'Your king is in danger. Look at every check your opponent could give next.', 'Fork / double attack': 'Look for an enemy piece that could attack two of yours at once.', 'f7 weakness': 'The f7 square next to your king is the weak point.', 'f2 weakness': 'The f2 square next to your king is the weak point.', 'Positional / tactical': 'Compare the threats of both sides before you choose.' };
let P = [], Q = [], cur = null, st = {}, board, fp, coach, el, go;
const S = { phase: '', color: '', tag: '', mode: 'due' };
const pid = p => 'pz:' + p.id;

export function mountTactics(host, puzzles, nav) {
  P = puzzles; el = host; go = nav;
  const tags = [...new Set(P.flatMap(p => p.tags))];
  host.innerHTML = `<div class="filters">
    <label>Show <select id="tMode"><option value="due">Due and new</option><option value="all">All puzzles</option><option value="missed">Ones I've missed</option></select></label>
    <label>Stage of game <select id="tPhase"><option value="">Any</option><option value="opening">Opening</option><option value="middlegame">Middlegame</option><option value="endgame">Endgame</option></select></label>
    <label>Colour <select id="tColor"><option value="">Both</option><option value="white">White</option><option value="black">Black</option></select></label>
    <label>Theme <select id="tTag"><option value="">Any theme</option>${tags.map(t => `<option>${esc(t)}</option>`).join('')}</select></label></div>
  <div class="play"><section class="bcol"><div id="tBoard"></div><div class="ctl"><button id="tFlip" type="button">Flip board</button><button id="tSkip" type="button">Skip</button></div><p class="ply" id="tPly"></p></section>
    <section class="panel"><p class="count" id="tCount"></p><div class="card" id="tCard"></div><div id="tCoach"></div></section></div>`;
  board = new Board($('tBoard'), { onMove: onMove });
  fp = new FreePlay(() => draw());
  coach = new Coach($('tCoach'), () => cur && ({ fen: fp.active ? fp.fen : (st.fen || cur.fen), color: cur.color[0], about: st.done ? `A puzzle from the student's own game. In the game they played ${cur.playedSan} here, a mistake (Stockfish ${ev(cur.before)} before, ${ev(cur.after)} after). The best move was ${cur.bestSan}. Engine note: ${cur.text}` : `A puzzle from the student's own game. They are trying to find the best move. Give hints about what to look for; do not reveal the answer unless they ask for it directly.` }));
  for (const id of ['tMode', 'tPhase', 'tColor', 'tTag']) $(id).addEventListener('change', e => { S[{ tMode: 'mode', tPhase: 'phase', tColor: 'color', tTag: 'tag' }[id]] = e.target.value; build(); next(); });
  $('tFlip').onclick = () => board.setFlip(!board.flip);
  $('tSkip').onclick = () => next();
  $('tCard').addEventListener('click', onCard);
  build(); next();
}

// Start a given set of puzzle ids (Today's session) or a phase.
export function startTactics(opts = {}) { Object.assign(S, { phase: '', color: '', tag: '', mode: 'due' }, opts); ['tMode', 'tPhase', 'tColor', 'tTag'].forEach(id => $(id).value = S[{ tMode: 'mode', tPhase: 'phase', tColor: 'color', tTag: 'tag' }[id]]); build(); next(); }
export const tacticsRows = () => Q.map(p => ({ Puzzle: p.id, Date: p.date, Colour: p.color, Stage: p.phase, Themes: p.tags.join(', '), Answer: p.bestSan, 'Played in game': p.playedSan, Status: status(pid(p)), Game: p.url }));
export function duePuzzles() { return P.filter(p => status(pid(p)) === 'due'); }
export const newPuzzles = () => P.filter(p => status(pid(p)) === 'new');

// New puzzles were added: put them in the set and keep the current puzzle on the board.
export function refreshTactics() { build(); if (!cur) next(); }

function build() {
  const ok = p => (!S.phase || p.phase === S.phase) && (!S.color || p.color === S.color) && (!S.tag || p.tags.includes(S.tag));
  const all = P.filter(ok);
  if (S.mode === 'missed') Q = all.filter(p => progress[pid(p)]?.wrong).sort((a, b) => (progress[pid(a)].due || 0) - (progress[pid(b)].due || 0));
  else if (S.mode === 'all') Q = all;
  else {
    const due = all.filter(p => status(pid(p)) === 'due').sort((a, b) => progress[pid(a)].due - progress[pid(b)].due);
    const fresh = shuffle(all.filter(p => status(pid(p)) === 'new').slice(0, 300)).sort((a, b) => (b.unique - a.unique));
    Q = [...due, ...fresh];
  }
  $('tCount').textContent = `${Q.length} puzzles in this set · ${all.filter(p => status(pid(p)) === 'due').length} due for review`;
}
function next() {
  const i = cur ? Q.indexOf(cur) : -1, open = p => status(pid(p)) !== 'known' && p !== cur;
  cur = Q.slice(i + 1).find(open) || Q.find(open) || Q[(i + 1) % Math.max(1, Q.length)] || null;
  start();
}
function start() {
  fp.stop(); coach.reset();
  st = cur ? { fen: cur.fen, tries: 0, hints: 0, done: false, wrongs: [], line: null, li: 0, msg: '' } : {};
  if (cur) board.setFlip(cur.color === 'black');
  draw();
}

async function onMove(from, to, promo) {
  if (!cur) return;
  if (fp.active) return fp.move(from, to, promo);
  if (st.done) { // after solving, moving a piece starts free play
    fp.start(st.fen, { last: st.last, label: 'after the puzzle', color: cur.color[0] });
    return fp.move(from, to, promo);
  }
  const m = applyMove(cur.fen, from, to, promo); if (!m) return;
  if (cur.accepted.includes(m.uci) || m.chess.in_checkmate()) {
    const ok = st.tries === 0 && st.hints === 0;
    record(pid(cur), ok, 'puzzle');
    st.done = true; st.solvedWith = m.san; st.fen = m.fen; st.last = m.uci;
    st.line = m.uci === cur.best ? cur.line : null; st.li = 1;
    board.flash(to, 'good');
    return draw();
  }
  st.tries++; board.flash(to, 'bad');
  const entry = { san: m.san, score: null, game: m.san === cur.playedSan };
  st.wrongs.push(entry); draw();
  if (!entry.game) {
    try { const r = await analyse(m.fen, { movetime: 800 }); entry.score = r.lines[0] ? pov(r.lines[0].score, m.fen, cur.color[0]) : null; } catch (err) { /* engine unavailable */ }
    draw();
  }
}

function onCard(e) {
  if (fp.active && fp.handle(e)) return;
  const b = e.target.closest('button,.vm'); if (!b || !cur) return;
  if (b.id === 'tHint') { st.hints++; return draw(); }
  if (b.id === 'tShow') { record(pid(cur), false, 'puzzle'); st.done = true; st.gaveUp = true; const m = applyMove(cur.fen, cur.best.slice(0, 2), cur.best.slice(2, 4), cur.best[4]); st.fen = m.fen; st.last = m.uci; st.line = cur.line; st.li = 1; return draw(); }
  if (b.id === 'tNext') return next();
  if (b.id === 'tRetry') return start();
  if (b.id === 'tGame') return go('review', { game: cur.game, ply: cur.ply });
  if (b.id === 'tPlay') { fp.start(st.fen, { last: st.last, label: 'after the puzzle', color: cur.color[0], engineFirst: true }); return draw(); }
  if (b.id === 'tExit') { fp.stop(); return draw(); }
  if (b.dataset.v && st.line) { st.li = +b.dataset.v; const f = replay(cur.fen, st.line.map(x => x[0]), true); st.fen = f[st.li]; st.last = st.line[st.li - 1][0]; return draw(); }
}

function draw() {
  if (!cur) { board.set('8/8/8/8/8/8/8/8 w - - 0 1', { interactive: false }); $('tCard').innerHTML = '<h2>No puzzles here</h2><p class="empty">Nothing matches these filters right now. Try "All puzzles".</p>'; $('tPly').textContent = ''; return; }
  const me = cur.color === 'white' ? 'White' : 'Black', s = status(pid(cur));
  if (fp.active) { board.set(fp.fen, fp.boardOpts()); $('tPly').textContent = 'Your own line'; $('tCard').innerHTML = fp.panel('<button type="button" id="tExit">Back to the puzzle</button>'); return; }
  if (!st.done) {
    const marks = st.hints >= 2 ? { [cur.best.slice(0, 2)]: 'hint' } : {};
    board.set(cur.fen, { marks });
    $('tPly').textContent = `${me} to move · from your game on ${cur.date}`;
    const wr = st.wrongs.map(w => `<li><b>${esc(w.san)}</b>: ${w.game ? `that's what you played in the game. ${esc(cur.text)}` : w.score == null ? 'not the best. Checking…' : `not the best (${ev(w.score)} for you). Try again.`}</li>`).join('');
    $('tCard').innerHTML = `<h2>Find the best move for ${me}</h2>
      <p>${cur.unique ? 'One move is clearly best here.' : 'More than one move is fine here; the main thing is to avoid the mistake you made in the game.'} ${s === 'new' ? '' : `<span class="pill">${s === 'due' ? 'Review' : 'Seen before'}</span>`}</p>
      ${st.hints ? `<p class="hintp">Hint: ${esc(HINT[cur.tags[0]] || HINT['Positional / tactical'])}${st.hints >= 2 ? ' The highlighted piece is the one to move.' : ''}</p>` : ''}
      ${wr ? `<ul class="tries">${wr}</ul>` : ''}
      <div class="ctl"><button id="tHint" type="button"${st.hints >= 2 ? ' disabled' : ''}>${st.hints ? 'Another hint' : 'Hint'}</button><button id="tShow" type="button">Show the answer</button></div>`;
    return;
  }
  const L = st.line, nextMv = L && L[st.li];
  board.set(st.fen, { last: st.last, frame: 'green', arrows: nextMv ? [{ from: nextMv[0].slice(0, 2), to: nextMv[0].slice(2, 4), color: 'green' }] : [] });
  $('tPly').textContent = 'Drag or tap a piece to keep playing against Stockfish';
  const solvedTxt = st.gaveUp ? `The answer is <span class="g">${esc(cur.bestSan)}</span>.` : `<span class="g">✓ ${esc(st.solvedWith)}</span> is right${st.tries || st.hints ? ' (this one comes back soon, since it took help)' : ''}.`;
  $('tCard').innerHTML = `<h2>${st.gaveUp ? 'Here is the answer' : 'Solved'}</h2>
    <div class="tags">${cur.tags.map(t => `<span class="tag">${esc(t)}</span>`).join('')}</div>
    <p>${solvedTxt}${st.solvedWith && st.solvedWith !== cur.bestSan ? ` Stockfish's first choice was ${esc(cur.bestSan)}, but your move is just as good.` : ''}</p>
    <p>In the game you played <span class="r">${esc(cur.playedSan)}</span> (${ev(cur.before)} → ${ev(cur.after)} for you). ${esc(cur.text)}</p>
    ${L ? `<p>Engine line, click to step through it:</p><p class="vline">${moveList(L.map(x => x[1]), fenPly(cur.fen), { cur: st.li - 1 })}</p>` : ''}
    <div class="ctl"><button id="tNext" type="button">Next puzzle</button><button id="tPlay" type="button">Play on against Stockfish</button><button id="tGame" type="button">See it in the game</button></div>`;
}
