// Review: replay your own games, with every mistake marked, engine lines to step
// through, free play from any position, a quiz mode and the coach.
import { $, esc, ev, moveNo, moveList, replay, START } from './util.js';
import { Board } from './board.js';
import { FreePlay } from './play.js';
import { Coach } from './coach.js';
import { GRADES, ORDER, badge, evalGraph } from './grades.js';

const HOW = { win: 'You won', resigned: 'You resigned', checkmated: 'You got checkmated', timeout: 'You lost on time', abandoned: 'You abandoned', agreed: 'Draw agreed', repetition: 'Draw by repetition', stalemate: 'Stalemate', timevsinsufficient: 'Draw (timeout vs insufficient material)', insufficient: 'Draw (insufficient material)', '50move': 'Draw (50-move rule)', timeout_draw: 'Draw' };
let alt = false, G = [], F = [], gi = 0, ply = 0, V = null, quiz = false, shown = {}, board, fp, coach, el;
const S = { color: 'black', res: 'L', grp: '', tag: '' };
try { Object.assign(S, JSON.parse(localStorage.getItem('cc-review') || '{}')); } catch (err) { /* ignore */ }

const tagOk = m => !S.tag || m.tags.includes(S.tag);
const mKeys = g => Object.keys(g.mistakes).map(Number).filter(k => tagOk(g.mistakes[k])).sort((a, b) => a - b);
const fens = g => g.fens || (g.fens = replay(START, g.uci, true));
const vLine = g => { const m = g.mistakes[V.k]; return V.kind === 'best' ? m.bestLine : m.punLine; };

export function mountReview(host, games) {
  G = games; el = host;
  host.innerHTML = `<div class="filters">
    <label>Colour <select id="rColor"><option value="black">Black</option><option value="white">White</option><option value="all">Both</option></select></label>
    <label>Result <select id="rRes"><option value="L">Losses</option><option value="all">All games</option><option value="W">Wins</option><option value="D">Draws</option></select></label>
    <label>Opening <select id="rGrp"></select></label>
    <label>Mistake type <select id="rTag"></select></label>
    <button id="rQuiz" type="button" aria-pressed="false">Quiz me: hide the answer</button></div>
  <div class="play three"><section class="side"><p class="count" id="rCount"></p><ul class="list" id="rList"></ul></section>
    <section class="bcol"><div id="rBoard"></div>
      <div class="ctl"><button id="rStart" type="button" aria-label="Start">⏮</button><button id="rPrev" type="button" aria-label="Previous move">◀</button><button id="rNext" type="button" aria-label="Next move">▶</button><button id="rEnd" type="button" aria-label="End">⏭</button></div>
      <div class="ctl"><button id="rMPrev" type="button">Previous mistake</button><button id="rMNext" type="button">Next mistake</button><button id="rFlip" type="button">Flip board</button></div>
      <p class="ply" id="rPly"></p><svg id="rGraph" class="graph" role="img" aria-label="Evaluation graph: click to jump to a move"></svg></section>
    <section class="panel"><div class="info" id="rInfo"></div><div class="card" id="rCard"></div><div id="rSum"></div><div id="rCoach"></div>
      <div><h3>Moves</h3><div class="moves" id="rMoves"></div></div></section></div>`;
  board = new Board($('rBoard'), { onMove: (f, t, p) => onBoardMove(f, t, p) });
  fp = new FreePlay(() => draw());
  coach = new Coach($('rCoach'), coachCtx);
  ['rColor', 'rRes', 'rGrp', 'rTag'].forEach(id => $(id).addEventListener('change', e => {
    S[{ rColor: 'color', rRes: 'res', rGrp: 'grp', rTag: 'tag' }[id]] = e.target.value;
    try { localStorage.setItem('cc-review', JSON.stringify(S)); } catch (err) { /* ignore */ }
    options(); filter(); openGame(0);
  }));
  $('rList').addEventListener('click', e => { const li = e.target.closest('li[data-i]'); li && openGame(+li.dataset.i); });
  $('rList').addEventListener('keydown', e => { const li = e.target.closest('li[data-i]'); if (li && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openGame(+li.dataset.i); } });
  $('rMoves').addEventListener('click', e => { const t = e.target.closest('.mv'); if (t) { V = null; alt = false; fp.stop(); ply = +t.dataset.p; draw(); } });
  $('rMoves').addEventListener('keydown', e => { const t = e.target.closest('.mv'); if (t && e.key === 'Enter') { V = null; alt = false; fp.stop(); ply = +t.dataset.p; draw(); } });
  $('rCard').addEventListener('click', onCard);
  $('rSum').addEventListener('click', e => { const b = e.target.closest('[data-gc]'); if (b) jumpGrade(b.dataset.gc, b.dataset.who); });
  const graphRO = new ResizeObserver(() => drawGraph()); graphRO.observe($('rGraph'));
  $('rStart').onclick = () => { if (fp.active) fp.reset(); else { if (V) V.i = 0; else ply = 0; draw(); } };
  $('rEnd').onclick = () => step(999); $('rPrev').onclick = () => step(-1); $('rNext').onclick = () => step(1);
  $('rMNext').onclick = () => jump(1); $('rMPrev').onclick = () => jump(-1);
  $('rFlip').onclick = () => board.setFlip(!board.flip);
  $('rQuiz').onclick = () => { quiz = !quiz; $('rQuiz').classList.toggle('on', quiz); $('rQuiz').setAttribute('aria-pressed', quiz); draw(); };
  options(); filter(); openGame(0);
}

// New games were added to the list: show them without moving off the game that is open.
export function refreshReview() {
  const open = F[gi]; options(); filter();
  const i = F.indexOf(open);
  if (i >= 0) { gi = i; el.querySelectorAll('#rList li').forEach(li => li.classList.toggle('cur', +li.dataset.i === gi)); } else openGame(0);
}

export function reviewKeys(e) {
  if (e.key === 'ArrowLeft') step(-1); else if (e.key === 'ArrowRight') step(1);
  else if (e.key === 'ArrowDown') { e.preventDefault(); jump(1); } else if (e.key === 'ArrowUp') { e.preventDefault(); jump(-1); }
}
export const reviewRows = () => F.flatMap(g => mKeys(g).map(k => ({ Game: g.url, Date: g.date, Colour: g.color, Opponent: g.opp, Opening: g.group, Move: moveNo(k) + ' ' + g.san[k], Better: g.mistakes[k].bestSan, Tags: g.mistakes[k].tags.join(', '), Explanation: g.mistakes[k].text })));

// Open a specific game (used by Today's "latest games").
export function openById(id, toPly) {
  Object.assign(S, { color: 'all', res: 'all', grp: '', tag: '' }); options(); filter();
  const i = F.findIndex(g => g.id === id); if (i >= 0) openGame(i, toPly || undefined);
}

function inColor(g) { return S.color === 'all' || g.color === S.color; }
function options() {
  const groups = [...new Set(G.filter(inColor).map(g => g.group))];
  if (S.grp && !groups.includes(S.grp)) S.grp = '';
  $('rGrp').innerHTML = '<option value="">All openings</option>' + groups.map(k => `<option>${esc(k)}</option>`).join('');
  const tc = {}; G.filter(inColor).forEach(g => Object.values(g.mistakes).forEach(m => m.tags.forEach(t => tc[t] = (tc[t] || 0) + 1)));
  if (S.tag && !tc[S.tag]) S.tag = '';
  $('rTag').innerHTML = '<option value="">Any mistake</option>' + Object.entries(tc).sort((a, b) => b[1] - a[1]).map(([t, n]) => `<option value="${esc(t)}">${esc(t)} (${n})</option>`).join('');
  $('rColor').value = S.color; $('rRes').value = S.res; $('rGrp').value = S.grp; $('rTag').value = S.tag;
}
function filter() {
  F = G.filter(g => inColor(g) && (S.res === 'all' || g.res === S.res) && (!S.grp || g.group === S.grp) && (!S.tag || mKeys(g).length));
  $('rCount').textContent = `${F.length} games, ${F.reduce((n, g) => n + mKeys(g).length, 0)} mistakes`;
  $('rList').innerHTML = F.map((g, i) => `<li tabindex="0" data-i="${i}"><span class="res ${g.res}">${g.res}</span> ${g.color === 'white' ? '♔' : '♚'}︎ vs <b>${esc(g.opp)}</b> (${esc(g.oppR)})<br>${esc(g.group)} · ${esc(g.date)} · ${mKeys(g).length} mistake${mKeys(g).length === 1 ? '' : 's'}${g.acc ? ` · accuracy ${myAcc(g)}` : ''}</li>`).join('') || '<li class="empty">No games match these filters.</li>';
}
const isMine = (g, i) => (i % 2 === 0) === (g.color === 'white');
const myAcc = g => g.acc ? (g.color === 'white' ? g.acc.w : g.acc.b) : null;
const sanOf = (fen, u) => { try { const m = new Chess(fen).move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); return m ? m.san : u; } catch (err) { return u; } };
function openGame(i, toPly) {
  V = null; alt = false; fp.stop(); gi = i; const g = F[i];
  if (g) { const k = mKeys(g); ply = toPly ?? (k.length ? k[0] : 0); board.setFlip(g.color === 'black'); }
  drawSummary(g);
  draw();
  const li = el.querySelector(`#rList li[data-i="${i}"]`); li && li.scrollIntoView({ block: 'nearest' });
}
function cur() {
  const g = F[gi]; if (!g) return {};
  let m = g.mistakes[ply], stage = 'before', k = ply;
  if (!m && g.mistakes[ply - 1]) { m = g.mistakes[ply - 1]; stage = 'after'; k = ply - 1; }
  return { g, m, stage, k };
}
function curPos() {
  const g = F[gi];
  if (V) { const L = vLine(g), base = V.kind === 'best' ? V.k : V.k + 1, P = replay(fens(g)[base], L.map(x => x[0]), true); return { fen: P[V.i], last: V.i ? L[V.i - 1][0] : '', label: 'from the engine line' }; }
  return { fen: fens(g)[ply], last: ply ? g.uci[ply - 1] : '', label: ply ? 'after ' + moveNo(ply - 1) + ' ' + g.san[ply - 1] : 'from the start' };
}
function onBoardMove(from, to, promo) {
  const g = F[gi]; if (!g) return;
  if (!fp.active) {
    const pos = curPos(), { m, stage, k } = cur();
    const note = m && stage === 'before' && !V ? `For comparison: <span class="g">${esc(m.bestSan)}</span> scores ${ev(m.before)}; the game move <span class="r">${esc(g.san[k])}</span> scores ${ev(m.after)}.` : '';
    fp.start(pos.fen, { last: pos.last, label: pos.label, color: g.color[0], note });
    V = null;
  }
  fp.move(from, to, promo);
}
function coachCtx() {
  const g = F[gi]; if (!g) return null;
  if (fp.active) return { fen: fp.fen, color: g.color[0], about: `The student is exploring their own line from one of their games (they play ${g.color}). Moves so far in this line: ${fp.hist.map(h => h.san).join(' ') || 'none'}.` };
  const { m, stage, k } = cur(), pos = curPos();
  let about = `From the student's game vs ${g.opp} (${g.opening || g.group}), the student plays ${g.color}. Game moves: ${g.san.slice(0, ply).join(' ')}.`;
  if (V) about += ` The board shows Stockfish's ${V.kind === 'best' ? 'better line instead of the student\'s move ' + g.san[V.k] : 'punishing line after the student\'s move ' + g.san[V.k]}.`;
  else if (m && stage === 'before') about += ` Here the student played ${g.san[k]}, a mistake (Stockfish: ${ev(m.before)} before, ${ev(m.after)} after, from the student's view). Stockfish's better move: ${m.bestSan}. Engine note: ${m.text}`;
  else if (m) about += ` The student just played ${g.san[k]}, a mistake (Stockfish: ${ev(m.before)} before, ${ev(m.after)} after). The opponent's best answer is ${m.replySan}. Engine note: ${m.text}`;
  return { fen: pos.fen, color: g.color[0], about };
}

function draw() {
  const { g, m, stage, k } = cur();
  el.querySelectorAll('#rList li').forEach(li => li.classList.toggle('cur', +li.dataset.i === gi));
  if (!g) { $('rInfo').textContent = ''; $('rCard').innerHTML = '<p class="empty">Pick a game.</p>'; $('rMoves').innerHTML = ''; return; }
  $('rInfo').innerHTML = `<b>${HOW[g.how] || esc(g.how)}</b> as ${g.color} vs <b>${esc(g.opp)}</b> (${esc(g.oppR)}) · you ${esc(g.myR)} · ${esc(g.date)} · ${esc(g.tc.replace('+', '|'))}<br>${esc(g.opening || g.group)} · <a href="${esc(g.url)}" target="_blank" rel="noopener">Open on Chess.com</a>`;
  const pos = curPos();
  if (coach.fen && coach.fen !== pos.fen && !fp.active) coach.reset();
  if (fp.active) {
    board.set(fp.fen, fp.boardOpts());
    $('rPly').textContent = 'Your own line, starting ' + fp.label;
    $('rCard').innerHTML = fp.panel('<button type="button" id="rExit">Back to the game</button>');
  } else if (V) drawVar(g);
  else {
    const mm = alt ? null : m;
    const hide = quiz && mm && stage === 'before' && !shown[g.id + k];
    const arrows = alt && g.bm ? [{ from: g.uci[ply].slice(0, 2), to: g.uci[ply].slice(2, 4), color: 'red' }, { from: g.bm[ply].slice(0, 2), to: g.bm[ply].slice(2, 4), color: 'green' }] : mm && !hide ? (stage === 'before' ? [{ from: g.uci[k].slice(0, 2), to: g.uci[k].slice(2, 4), color: 'red' }, { from: m.best.slice(0, 2), to: m.best.slice(2, 4), color: 'green' }] : (m.reply ? [{ from: m.reply.slice(0, 2), to: m.reply.slice(2, 4), color: 'blue' }] : [])) : [];
    const gc = !alt && ply && g.cls ? GRADES[g.cls[ply - 1]] : null;
    board.set(pos.fen, { last: pos.last, arrows, badge: gc ? { sq: g.uci[ply - 1].slice(2, 4), sym: gc.sym, color: gc.color } : null });
    $('rPly').textContent = (ply ? `After ${moveNo(ply - 1)} ${g.san[ply - 1]}` : 'Starting position') + ' · Drag or tap a piece to try your own move';
    if (!mm) $('rCard').innerHTML = gradeCard(g);
    else if (hide) $('rCard').innerHTML = `<h2>Move ${moveNo(k)}: your turn</h2><p>You are ${g.color}. In the game you played a move here that threw away <b>${(m.before - Math.max(m.after, -15)).toFixed(1)}</b> pawns of value. Look for what your opponent is threatening and what you can take. Try a move on the board, or reveal the answer.</p><div class="ctl"><button id="rReveal" type="button">Reveal the answer</button></div>`;
    else $('rCard').innerHTML = `<h2>${g.cls ? badge(g.cls[k]) + ' ' : ''}Move ${moveNo(k)}: you played <span class="r">${esc(g.san[k])}</span>${g.cls ? ' (' + GRADES[g.cls[k]].name.toLowerCase() + ')' : ''}</h2><div class="tags">${m.tags.map(t => `<span class="tag${t === 'Missed free material' ? ' m' : ''}">${esc(t)}</span>`).join('')}</div>
      <div class="ev">Engine score for you: <b>${ev(m.before)}</b> before → <b>${ev(m.after)}</b> after</div>
      <p>${stage === 'before' ? `<span class="r">Red</span> is your move, <span class="g">green</span> is the better move <b>${esc(m.bestSan)}</b>. Step forward to see how it gets punished.` : `<span class="bl">Blue</span> is how your opponent should punish it: <b>${esc(m.replySan)}</b>.`}</p>
      <p>${esc(m.text)}</p>
      <div class="ctl"><button id="rBest" type="button">▶ What if you played ${esc(m.bestSan)}</button><button id="rPun" type="button">See how ${esc(g.san[k])} gets punished</button></div>`;
  }
  const xs = new Set(Object.keys(g.mistakes).map(Number));
  let mv = ''; for (let i = 0; i < g.san.length; i += 2) { mv += `<span class="n">${i / 2 + 1}.</span>`; for (const j of [i, i + 1]) mv += j < g.san.length ? `<span class="mv${xs.has(j) && !g.cls ? ' x' : ''}${ply === j + 1 && !V && !fp.active && !alt ? ' cur' : ''}" data-p="${j + 1}" tabindex="0">${esc(g.san[j])}${g.cls ? badge(g.cls[j]) : ''}</span>` : '<span></span>'; }
  const box = $('rMoves'); box.innerHTML = mv; const c = box.querySelector('.cur'); if (c) box.scrollTop = c.offsetTop - box.clientHeight / 2;
  drawGraph();
}

function drawGraph() {
  const g = F[gi], svg = $('rGraph'); if (!svg) return;
  svg.hidden = !(g && g.ev);
  if (g && g.ev) evalGraph(svg, g.ev, V || fp.active ? (V ? V.k : ply) : ply, p => { V = null; alt = false; fp.stop(); ply = p; draw(); });
}

function drawSummary(g) {
  if (!g || !g.cls) { $('rSum').innerHTML = ''; return; }
  const cnt = { you: {}, opp: {} };
  [...g.cls].forEach((c, i) => { const w = isMine(g, i) ? 'you' : 'opp'; cnt[w][c] = (cnt[w][c] || 0) + 1; });
  const oppAcc = g.color === 'white' ? g.acc.b : g.acc.w;
  const cell = (c, who) => cnt[who][c] ? `<button type="button" data-gc="${c}" data-who="${who}" title="Jump to the next ${GRADES[c].name.toLowerCase()} move">${cnt[who][c]}</button>` : '<span class="muted">0</span>';
  $('rSum').innerHTML = `<details class="card sum" open><summary><b>Game review</b><span>Accuracy: you <b>${myAcc(g)}</b> · opponent <b>${oppAcc}</b></span></summary>
    <table><thead><tr><th scope="col">Move</th><th scope="col">You</th><th scope="col">Opponent</th></tr></thead><tbody>
    ${ORDER.filter(c => cnt.you[c] || cnt.opp[c]).map(c => `<tr><td>${badge(c)} ${GRADES[c].name}</td><td>${cell(c, 'you')}</td><td>${cell(c, 'opp')}</td></tr>`).join('')}</tbody></table>
    <p class="muted small">Click a number to jump to those moves. Grades and accuracy are worked out with Stockfish in the spirit of Chess.com's Game Review, so they can differ a little from Chess.com's.</p></details>`;
}

function jumpGrade(code, who) {
  const g = F[gi]; if (!g || !g.cls) return;
  const idx = [...g.cls].map((c, i) => i).filter(i => g.cls[i] === code && isMine(g, i) === (who === 'you'));
  if (!idx.length) return;
  const nextI = idx.find(i => i > ply - 1) ?? idx[0];
  V = null; alt = false; fp.stop(); ply = nextI + 1; draw();
}

function gradeCard(g) {
  const ks = mKeys(g), nxt = ks.filter(x => x >= ply);
  const tail = ks.length ? `<p class="muted small">Press <b>Next mistake</b> to jump to ${nxt.length ? 'move ' + moveNo(nxt[0]) + ' ' + esc(g.san[nxt[0]]) : 'the next game'}.</p>` : '';
  if (!g.cls) return `<h2>No big mistake on this move</h2>${tail}`;
  if (alt) {
    const c = GRADES[g.cls[ply]];
    return `<h2>${badge(g.cls[ply])} ${moveNo(ply)} ${esc(g.san[ply])}: ${c.name}</h2>
      <p><span class="r">Red</span> is the move ${isMine(g, ply) ? 'you' : 'your opponent'} played. <span class="g">Green</span> is Stockfish's choice, <b>${esc(sanOf(fens(g)[ply], g.bm[ply]))}</b>.</p>
      <div class="ctl"><button id="rAltBack" type="button">Back</button></div>`;
  }
  if (!ply) return `<h2>Start of the game</h2><p>Press ▶ to step through the moves. Every move gets a grade, shown on the board and in the move list.</p>${tail}`;
  const i = ply - 1, code = g.cls[i], c = GRADES[code], mine = isMine(g, i);
  const better = g.bm[i] && g.bm[i] !== g.uci[i] && !'BGTKF'.includes(code);
  const e = g.ev[i], forMe = (g.color === 'white' ? e : -e);
  return `<h2>${badge(code)} ${moveNo(i)} ${esc(g.san[i])}: ${c.name}</h2>
    <p class="muted small">${mine ? 'Your move' : "Your opponent's move"}</p>
    <p>${esc(mine ? c.you : c.they)}</p>
    <p class="ev">Stockfish's score for you now: <b>${ev(Math.abs(forMe) >= 1000 ? Math.sign(forMe) * 99 : forMe / 100)}</b></p>
    ${better ? `<div class="ctl"><button id="rAlt" type="button">Show the better move: ${esc(sanOf(fens(g)[i], g.bm[i]))}</button></div>` : ''}${tail}`;
}

function drawVar(g) {
  const m = g.mistakes[V.k], L = vLine(g), i = V.i, best = V.kind === 'best', base = best ? V.k : V.k + 1, pos = curPos();
  const next = L[i];
  board.set(pos.fen, { last: pos.last || (best ? (V.k ? g.uci[V.k - 1] : '') : g.uci[V.k]), frame: best ? 'green' : 'blue', arrows: next ? [{ from: next[0].slice(0, 2), to: next[0].slice(2, 4), color: best ? 'green' : 'blue' }] : [] });
  $('rPly').textContent = (i ? `Engine line: after ${moveNo(base + i - 1)} ${L[i - 1][1]}` : (best ? `Before your move ${moveNo(V.k)}` : `After your move ${moveNo(V.k)} ${g.san[V.k]}`)) + ' · Drag or tap a piece to try your own move';
  $('rCard').innerHTML = `<h2>${best ? `What if you played <span class="g">${esc(m.bestSan)}</span>` : `How <span class="r">${esc(g.san[V.k])}</span> gets punished`}</h2>
    <p>${next ? `The ${best ? 'green' : 'blue'} arrow is the next move in Stockfish's line. Press ▶ or the right arrow key to play it.` : 'That is the end of the engine line.'}</p>
    <p class="vline">${moveList(L.map(x => x[1]), base, { cur: i - 1 })}</p>
    <p class="ev">Where this leads: <b>${ev(best ? m.before : m.after)}</b> for you (instead of ${best ? ev(m.after) + ' after ' + esc(g.san[V.k]) : ev(m.before) + ' with ' + esc(m.bestSan)})</p>
    <div class="ctl"><button id="rSwap" type="button">${best ? `See how ${esc(g.san[V.k])} gets punished` : `What if you played ${esc(m.bestSan)}`}</button><button id="rVExit" type="button">Back to the game</button></div>`;
}

function onCard(e) {
  const g = F[gi]; if (!g) return;
  if (fp.active && fp.handle(e)) return;
  const b = e.target.closest('button,.vm'); if (!b) return;
  const { k } = cur();
  if (b.id === 'rExit') { fp.stop(); return draw(); }
  if (b.id === 'rAlt') { ply = ply - 1; alt = true; return draw(); }
  if (b.id === 'rAltBack') { alt = false; ply = ply + 1; return draw(); }
  if (b.id === 'rReveal') { shown[g.id + k] = 1; return draw(); }
  if (b.id === 'rBest' || b.id === 'rPun') { V = { kind: b.id === 'rBest' ? 'best' : 'pun', k, i: 1 }; return draw(); }
  if (b.id === 'rSwap') { V = { kind: V.kind === 'best' ? 'pun' : 'best', k: V.k, i: 1 }; return draw(); }
  if (b.id === 'rVExit') { ply = V.k; V = null; return draw(); }
  if (b.dataset.v && V) { V.i = +b.dataset.v; draw(); }
}
function step(d) {
  const g = F[gi]; if (!g) return;
  if (fp.active) { if (d < 0) fp.undo(); return; }
  alt = false;
  if (V) { V.i = Math.max(0, Math.min(vLine(g).length, V.i + d)); return draw(); }
  ply = Math.max(0, Math.min(g.san.length, ply + d)); draw();
}
function jump(dir) {
  const g = F[gi]; if (!g) return;
  fp.stop(); alt = false;
  if (V) { ply = V.k + (V.kind === 'pun' ? 1 : 0); V = null; }
  const ks = mKeys(g), { m, k } = cur();
  const t = dir > 0 ? ks.find(x => x > (m ? k : ply - 1)) : ks.filter(x => x < (m ? k : ply)).pop();
  if (t !== undefined) { ply = t; return draw(); }
  for (let i = gi + dir; i >= 0 && i < F.length; i += dir) { const kk = mKeys(F[i]); if (kk.length) return openGame(i, dir > 0 ? kk[0] : kk[kk.length - 1]); }
}
