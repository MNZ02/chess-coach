// Endgames: short lessons, then play the position out against Stockfish.
// The page checks the goal (checkmate, promote, win, or hold the draw) after every move.
import { $, esc, ev, moveList, fenPly } from './util.js';
import { Board, applyMove, applyUci } from './board.js';
import { analyse, pov, engineState } from './engine.js';
import { Coach } from './coach.js';
import { record, status } from './store.js';

const GOAL = { mate: 'Checkmate', promote: 'Promote a pawn and stay winning', win: 'Reach a winning position', draw: 'Hold the draw' };
let D = { chapters: [], exercises: [] }, ex = null, st = {}, board, coach, el, go, onDone = null, nEnd = 0;
const eid = x => 'eg:' + x.id;

export function mountEndgames(host, data, nav, endgamePuzzles) {
  D = data; el = host; go = nav; nEnd = endgamePuzzles;
  host.innerHTML = `<div class="play three"><section class="side"><div class="list ol" id="eList"></div></section>
    <section class="bcol"><div id="eBoard"></div><div class="ctl"><button id="eUndo" type="button">Take back</button><button id="eReset" type="button">Restart</button><button id="eFlip" type="button">Flip board</button></div><p class="ply" id="ePly"></p></section>
    <section class="panel"><div class="card" id="eCard"></div><div id="eCoach"></div></section></div>`;
  board = new Board($('eBoard'), { onMove });
  coach = new Coach($('eCoach'), () => ex && { fen: cur(), color: ex.side[0], about: `Endgame exercise "${ex.title}". Goal: ${GOAL[ex.goal]} within ${ex.maxMoves} moves. Lesson given to the student: ${ex.lesson}` });
  $('eList').addEventListener('click', e => { const b = e.target.closest('[data-e]'); if (b) begin(D.exercises.find(x => x.id === b.dataset.e)); if (e.target.closest('#eMine')) go('tactics', { phase: 'endgame' }); });
  $('eUndo').onclick = undo; $('eReset').onclick = () => ex && begin(ex);
  $('eFlip').onclick = () => board.setFlip(!board.flip);
  $('eCard').addEventListener('click', onCard);
  list();
  const first = D.exercises.find(x => status(eid(x)) === 'due') || D.exercises.find(x => status(eid(x)) === 'new') || D.exercises[0];
  if (first) begin(first, true);
}

export const nextEndgame = () => D.exercises.find(x => status(eid(x)) === 'due') || D.exercises.find(x => status(eid(x)) === 'new');
export const endgameRows = () => D.exercises.map(x => ({ Exercise: x.title, Chapter: D.chapters.find(c => c.id === x.chapter)?.title, Goal: GOAL[x.goal], Status: status(eid(x)) }));
export function playEndgame(id, cb) { const x = D.exercises.find(e => e.id === id); onDone = cb || null; if (x) begin(x); }

function list() {
  $('eList').innerHTML = D.chapters.map(c => {
    const xs = D.exercises.filter(x => x.chapter === c.id), done = xs.filter(x => ['known', 'learning'].includes(status(eid(x)))).length;
    return `<details${!ex || ex.chapter === c.id ? ' open' : ''}><summary><b>${esc(c.title)}</b> <span class="muted">${done}/${xs.length}</span></summary><p class="muted small">${esc(c.summary || '')}</p>
      ${xs.map(x => { const s = status(eid(x)); return `<button type="button" class="li${ex && ex.id === x.id ? ' cur' : ''}" data-e="${esc(x.id)}"><span>${esc(x.title)} <span class="muted">${'●'.repeat(x.level || 1)}</span></span><span class="pill ${s}">${{ new: 'New', due: 'Due', learning: 'Solved', known: 'Mastered' }[s]}</span></button>`; }).join('')}</details>`;
  }).join('') + (nEnd ? `<button type="button" class="li mine" id="eMine"><span>Endgame puzzles from your own games</span><span class="pill">${nEnd}</span></button>` : '');
}

const cur = () => st.hist?.length ? st.hist[st.hist.length - 1].fen : ex?.fen;
const myMoves = () => st.hist.filter(h => h.by === 'you').length;

function begin(x, quiet) {
  ex = x; st = { hist: [], started: false, result: null, reason: '', hints: 0, undos: 0, busy: false, token: {}, score: null, keyNote: '' };
  board.setFlip(x.side === 'black');
  list(); draw();
  if (!quiet) el.querySelector('.bcol').scrollIntoView({ block: 'nearest' });
}

async function onMove(from, to, promo) {
  if (!ex || st.result || st.busy) return;
  const fen = cur(); if (fen.split(' ')[1] !== ex.side[0]) return;
  const m = applyMove(fen, from, to, promo); if (!m) return;
  st.started = true;
  if (!st.hist.length && ex.keyMove && m.san.replace(/[+#]/g, '') !== ex.keyMove.replace(/[+#]/g, '')) st.keyNote = `The key first move here is ${ex.keyMove}. Keep going, but think about why.`;
  else if (!st.hist.length) st.keyNote = '';
  st.hist.push({ fen: m.fen, san: m.san, uci: m.uci, by: 'you' });
  const c = m.chess;
  if (c.in_checkmate()) return end(true, 'Checkmate!');
  if (c.game_over()) return ex.goal === 'draw' ? end(true, 'Drawn by the rules: that is a successful defence.') : end(false, c.in_stalemate() ? 'Stalemate: the opponent has no legal move but is not in check, so it is only a draw.' : 'The game is drawn by the rules.');
  const tok = st.token; st.busy = true; st.status = engineState.status === 'ready' ? 'Stockfish is thinking…' : 'Loading Stockfish (about 3 MB, first time only)…'; draw();
  try {
    if (ex.goal === 'promote' && m.promotion) {
      const r = await analyse(m.fen, { movetime: 800 }); if (tok !== st.token) return;
      const s = r.lines[0] ? pov(r.lines[0].score, m.fen, ex.side[0]) : 0;
      st.busy = false;
      return s >= 3 ? end(true, `Promoted, and Stockfish rates it ${ev(s)} for you.`) : end(false, `You promoted, but the new piece can be won or the win is gone (${ev(s)} for you).`);
    }
    const r = await analyse(m.fen, { movetime: 700 }); if (tok !== st.token) return;
    st.score = r.lines[0] ? pov(r.lines[0].score, m.fen, ex.side[0]) : null;
    const rep = r.best && r.best !== '(none)' ? applyUci(m.fen, r.best) : null;
    if (rep) st.hist.push({ fen: rep.fen, san: rep.san, uci: rep.uci, by: 'sf' });
    st.busy = false; st.status = '';
    if (rep && rep.chess.in_checkmate()) return end(false, 'You got checkmated.');
    if (rep && rep.chess.game_over()) return ex.goal === 'draw' ? end(true, 'Drawn by the rules: that is a successful defence.') : end(false, 'The game is drawn by the rules, so the win slipped away.');
    if (ex.goal === 'win' && st.score != null && st.score >= 5) return end(true, `Stockfish now rates it ${ev(st.score)} for you: the win is in the bag.`);
    if (ex.goal === 'draw' && st.score != null && st.score <= -4) return end(false, `The position is now lost (${ev(st.score)} for you).`);
    if (ex.goal === 'promote' && st.score != null && st.score <= 1 && myMoves() > 2) return end(false, `The win has slipped away (${ev(st.score)} for you).`);
    if (myMoves() >= ex.maxMoves) return ex.goal === 'draw' ? end(true, `You held for ${ex.maxMoves} moves.`) : end(false, `You ran out of moves (${ex.maxMoves}). Try to be more direct.`);
  } catch (err) {
    if (tok === st.token) { st.busy = false; st.status = 'Stockfish could not load here, so this exercise cannot run. Try again later.'; }
  }
  draw();
}

function end(ok, reason) {
  st.busy = false; st.status = '';
  st.result = ok ? 'win' : 'fail'; st.reason = reason;
  record(eid(ex), ok && st.hints === 0 && st.undos === 0, 'endgame');
  list(); draw();
  if (onDone) { const cb = onDone; onDone = null; setTimeout(() => cb(ok), 0); }
}
function undo() {
  if (!ex || st.busy || st.result) return;
  if (st.hist.length && st.hist[st.hist.length - 1].by === 'sf') st.hist.pop();
  if (st.hist.length) { st.hist.pop(); st.undos++; }
  st.token = {}; draw();
}
function onCard(e) {
  const b = e.target.closest('button'); if (!b || !ex) return;
  if (b.id === 'eHint') { st.hints++; return draw(); }
  if (b.id === 'eAgain') return begin(ex);
  if (b.id === 'eNext') { const i = D.exercises.indexOf(ex); const n = D.exercises.slice(i + 1).find(x => status(eid(x)) !== 'known') || nextEndgame(); if (n) begin(n); }
}

function draw() {
  if (!ex) { $('eCard').innerHTML = '<p class="empty">Pick an exercise on the left.</p>'; return; }
  const fen = cur(), last = st.hist.length ? st.hist[st.hist.length - 1].uci : '';
  const yourTurn = !st.result && !st.busy && fen.split(' ')[1] === ex.side[0];
  board.set(fen, { last, interactive: yourTurn, frame: st.result === 'win' ? 'green' : st.result === 'fail' ? 'red' : '' });
  $('ePly').textContent = `You are ${ex.side} · goal: ${GOAL[ex.goal]} · move ${myMoves()} of ${ex.maxMoves}`;
  const hints = (ex.hints || []).slice(0, st.hints).map(h => `<p class="hintp">${esc(h)}</p>`).join('');
  const mv = st.hist.length ? `<p class="vline">${moveList(st.hist.map(h => h.san), fenPly(ex.fen), { cur: st.hist.length - 1 })}</p>` : '';
  let body = `<p class="muted small">${esc(D.chapters.find(c => c.id === ex.chapter)?.title || '')}</p><h2>${esc(ex.title)}</h2>
    <p class="goal">Goal: <b>${GOAL[ex.goal]}</b> within ${ex.maxMoves} moves, playing ${ex.side}.</p>`;
  if (!st.result) {
    body += `${st.started ? '' : `<p>${esc(ex.lesson)}</p><p class="muted">Make your first move on the board when you're ready.</p>`}${mv}
      ${st.keyNote ? `<p class="hintp">${esc(st.keyNote)}</p>` : ''}${hints}
      ${st.score != null ? `<p class="ev">Stockfish: <b>${ev(st.score)}</b> for you</p>` : ''}${st.status ? `<p><b>${esc(st.status)}</b></p>` : ''}
      <div class="ctl"><button id="eHint" type="button"${st.hints >= (ex.hints || []).length ? ' disabled' : ''}>${st.hints ? 'Another hint' : 'Hint'}</button></div>
      ${st.started ? `<details><summary>Lesson</summary><p>${esc(ex.lesson)}</p></details>` : ''}`;
  } else {
    body += `${mv}<p><b class="${st.result === 'win' ? 'g' : 'r'}">${st.result === 'win' ? '✓ Done.' : 'Not this time.'}</b> ${esc(st.reason)}</p>
      ${st.result === 'win' ? `<p>${esc(ex.success || '')}</p>${st.hints || st.undos ? '<p class="muted">You used hints or take-backs, so this one comes back soon.</p>' : ''}` : `<details open><summary>Lesson</summary><p>${esc(ex.lesson)}</p></details>`}
      <div class="ctl"><button id="eAgain" type="button">Try again</button><button id="eNext" type="button">Next exercise</button></div>`;
  }
  $('eCard').innerHTML = body;
}
