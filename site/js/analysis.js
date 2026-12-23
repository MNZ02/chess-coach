// Game analysis on the device: a port of scripts/update.py (analyse_game, grade_game,
// accuracy, build). Keep the two in step: same thresholds, same texts, same record shapes.
// One difference: possible mistakes are picked from the depth-14 grading pass instead of a
// separate depth-11 pass, which roughly halves the work on a phone.
//
// `engines` is one or more engines working side by side. Each has go(fen, { depth, multipv }), which must resolve to lines sorted best first:
// [{ cp, mate, pv: [uci...] }], scored from the side to move.
const V = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const DRAWS = new Set(['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient']);
const MOVE_DEPTH = 14;

export const fromUci = u => ({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
const toUci = m => m.from + m.to + (m.promotion || '');
const clamp = x => Math.max(-1500, Math.min(1500, x));
const other = c => (c === 'w' ? 'b' : 'w');
const pawns = cp => Math.max(-99, Math.min(99, cp / 100));
export const winpct = cp => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clamp(cp))) - 1);
const scoreOf = l => (l.mate != null ? (l.mate > 0 ? 10000 - l.mate : -10000 - l.mate) : l.cp);

function material(c, me) {
  let n = 0;
  for (const row of c.board()) for (const p of row) if (p) n += p.color === me ? V[p.type] : -V[p.type];
  return n;
}
function worth(n) {
  n = Math.abs(n);
  return n >= 8 ? 'the queen' : n >= 5 ? 'a rook' : n >= 3 ? 'a piece' : n === 2 ? 'two pawns' : 'a pawn';
}
function phase(c) {
  let n = 0;
  for (const row of c.board()) for (const p of row) if (p && p.type !== 'p') n += V[p.type];
  return +c.fen().split(' ')[5] <= 12 ? 'opening' : n <= 26 ? 'endgame' : 'middlegame';
}
// FEN with the en-passant square only when a capture is possible, as python-chess writes it.
function cleanFen(c) {
  const f = c.fen().split(' ');
  if (f[3] !== '-' && !c.moves({ verbose: true }).some(m => m.flags.includes('e'))) f[3] = '-';
  return f.join(' ');
}
const epd = c => cleanFen(c).split(' ').slice(0, 4).join(' ');

function lineOf(fen, pv) {
  const c = new Chess(fen), out = [];
  for (const u of pv) { const m = c.move(fromUci(u)); if (!m) break; out.push([u, m.san]); }
  return out;
}
// "7... a4 8. Bxa4 bxa4"
function variationSan(fen, pv) {
  const f = fen.split(' '); let n = +f[5], white = f[1] === 'w';
  return lineOf(fen, pv).map(([, san], i) => {
    const s = white ? `${n}. ${san}` : i === 0 ? `${n}... ${san}` : san;
    if (!white) n++;
    white = !white;
    return s;
  }).join(' ');
}
// Squares attacked by the piece on `from`, whoever stands on them.
function attacks(c, from) {
  const p = c.get(from), f0 = from.charCodeAt(0) - 97, r0 = +from[1] - 1, out = [];
  const at = (f, r) => (f < 0 || f > 7 || r < 0 || r > 7 ? null : 'abcdefgh'[f] + (r + 1));
  const D = [[1, 1], [1, -1], [-1, 1], [-1, -1]], O = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const one = ds => ds.forEach(([a, b]) => { const s = at(f0 + a, r0 + b); if (s) out.push(s); });
  if (p.type === 'p') one([[1, p.color === 'w' ? 1 : -1], [-1, p.color === 'w' ? 1 : -1]]);
  else if (p.type === 'n') one([[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]]);
  else if (p.type === 'k') one([...D, ...O]);
  else for (const [a, b] of p.type === 'b' ? D : p.type === 'r' ? O : [...D, ...O]) {
    for (let i = 1; ; i++) { const s = at(f0 + a * i, r0 + b * i); if (!s) break; out.push(s); if (c.get(s)) break; }
  }
  return out;
}

// (position, move) pairs from the repertoire count as book moves; traps do not.
export function bookMoves(openings) {
  const out = new Set();
  for (const l of openings.lines) {
    if (l.kind === 'trap') continue;
    const c = new Chess();
    for (const s of l.moves) { const k = epd(c), m = c.move(s); if (!m) break; out.add(k + '|' + toUci(m)); }
  }
  return out;
}

// Replay a Chess.com game: positions before each move and after the last.
export function readGame(raw, user) {
  const c = new Chess();
  if (!c.load_pgn(raw.pgn, { sloppy: true })) throw new Error('Could not read the moves of ' + raw.url);
  const head = c.header(), hist = c.history({ verbose: true });
  const r = head.FEN ? new Chess(head.FEN) : new Chess(), fens = [r.fen()];
  for (const m of hist) { r.move({ from: m.from, to: m.to, promotion: m.promotion }); fens.push(r.fen()); }
  return { me: raw.white.username.toLowerCase() === user ? 'w' : 'b', head, hist, fens, uci: hist.map(toUci), san: hist.map(m => m.san) };
}

// Each engine takes the next item until none are left.
async function share(items, engines, work) {
  let next = 0;
  await Promise.all(engines.map(async e => { while (next < items.length) { const i = next++; await work(items[i], i, e); } }));
}

// Stockfish on every position: [best, score, second score, first 4 moves of the line].
async function positionScores(game, engines, tick) {
  const pos = []; let n = 0;
  await share(game.fens, engines, async (fen, i, engine) => {
    const c = new Chess(fen);
    if (c.game_over() && (c.in_checkmate() || c.in_stalemate() || c.insufficient_material())) pos[i] = [null, c.in_checkmate() ? -10000 : 0, null, []];
    else {
      const l = await engine.go(fen, { depth: MOVE_DEPTH, multipv: 2 });
      pos[i] = [l[0].pv[0], scoreOf(l[0]), l[1] ? scoreOf(l[1]) : null, l[0].pv.slice(0, 4)];
    }
    tick(++n);
  });
  return pos;
}

// Grade every move of both players. The codes are explained in grades.js.
export function gradeMoves(game, pos, book) {
  const { hist, fens, uci } = game, drops = { w: [], b: [] }, ev = [], bm = [];
  let cls = '', prevDrop = 0, prevBefore = 50;
  hist.forEach((mv, i) => {
    const c = new Chess(fens[i]), us = mv.color, [best, sBest, sSecond] = pos[i], played = -pos[i + 1][1];
    const wb = winpct(sBest), wp = uci[i] === best ? wb : winpct(played), drop = Math.max(0, wb - wp);
    const start = material(c, us), recapture = i > 0 && mv.flags.includes('c') && hist[i - 1].to === mv.to;
    // sacrifice test: a piece is given up and stays given up two and four plies later
    const t = new Chess(fens[i + 1]), bals = [], reply = pos[i + 1][3];
    for (let k = 0; k < Math.min(4, reply.length); k++) { if (!t.move(fromUci(reply[k]))) break; if (k % 2) bals.push(material(t, us)); }
    const sac = bals.length === 2 && bals.every(x => x <= start - 2) && !mv.promotion && reply[0]?.slice(2, 4) === mv.to && !'pk'.includes(mv.piece) && !recapture;
    let g;
    if (c.moves().length === 1) g = 'F';
    else if (i < 30 && book.has(epd(c) + '|' + uci[i])) g = 'K';
    else if (drop <= 2 && sac && wp >= 45 && wb >= 30 && wb <= 90) g = 'B';
    else if (uci[i] === best && sSecond != null && wb - winpct(sSecond) >= 15 && !recapture && wb < 97) g = 'G';
    else if (uci[i] === best || drop <= 1) g = 'T';
    else if (drop <= 3) g = 'E';
    else if (drop <= 6) g = 'O';
    else if (prevDrop >= 10 && drop >= 10 && wp >= prevBefore - 10) g = 'X';
    else if (drop <= 10) g = 'I';
    else if (drop <= 20) g = 'M';
    else g = 'U';
    cls += g; bm.push(best || ''); drops[us].push(drop);
    prevDrop = drop; prevBefore = 100 - wb;
    ev.push(Math.max(-1000, Math.min(1000, us === 'w' ? played : -played)));
  });
  return { cls, ev, bm, acc: accuracy(ev, drops, hist) };
}

// Lichess's game accuracy: mean of a volatility-weighted mean and a harmonic mean.
function accuracy(ev, drops, hist) {
  const wps = [50, ...ev.map(winpct)], n = ev.length, size = Math.max(2, Math.min(8, Math.floor(n / 10))), out = {};
  const weight = i => {
    const lo = Math.max(0, Math.min(i, wps.length - size)), w = wps.slice(lo, lo + size), avg = w.reduce((a, b) => a + b, 0) / w.length;
    return Math.max(0.5, Math.min(12, Math.sqrt(w.reduce((a, x) => a + (x - avg) ** 2, 0) / w.length)));
  };
  for (const key of ['w', 'b']) {
    const idx = hist.map((m, i) => i).filter(i => hist[i].color === key);
    if (!idx.length) { out[key] = null; continue; }
    const accs = drops[key].map(d => Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * d) - 3.1669))), w = idx.map(weight);
    const wmean = accs.reduce((a, x, i) => a + x * w[i], 0) / w.reduce((a, b) => a + b, 0);
    const hmean = accs.length / accs.reduce((a, x) => a + 1 / Math.max(x, 1), 0);
    out[key] = Math.round((wmean + hmean) * 5) / 10;
  }
  return out;
}

// A confirmed mistake: d1 = lines before the move (5 lines), d2 = best line after it.
export function describeMistake(game, i, d1, d2) {
  const { me, uci, san, fens } = game, fen = fens[i], after = fens[i + 1], b = new Chess(fen), bb = new Chess(after);
  const B = scoreOf(d1[0]), A = -scoreOf(d2[0]);
  if (!(clamp(B) - clamp(A) >= 250 && B > -500 && A < 300 && d1[0].pv[0] !== uci[i])) return null;
  const best = d1[0].pv, pun = d2[0].pv, start = material(b, me);
  const balance = (from, pv) => { const c = new Chess(from); pv.forEach(u => c.move(fromUci(u))); return material(c, me) - start; };
  const gain = balance(fen, best.slice(0, 5)), loss = balance(after, pun.slice(0, 6));
  const mate = d2[0].mate != null && d2[0].mate > 0, tags = [], txt = [];
  const punSan = variationSan(after, pun.slice(0, 6)), bestSan = variationSan(fen, best.slice(0, 5));
  const r = fromUci(pun[0]), cap = bb.get(r.to), home = me === 'b' ? 'f7' : 'f2';
  if (cap && cap.color === me && cap.type === 'q' && loss <= -6) tags.push('Queen lost');
  if (mate) tags.push('Walks into mate');
  if (pun.slice(0, 3).some(u => u.slice(2, 4) === home)) tags.push(home + ' weakness');
  const t = new Chess(after), rm = t.move(r);
  if (rm && !/[ce]/.test(rm.flags) && 'pnbq'.includes(t.get(r.to).type)
    && attacks(t, r.to).filter(s => { const p = t.get(s); return p && p.color === me && p.type !== 'p'; }).length >= 2) tags.push('Fork / double attack');
  if (mate) txt.push(`This allows checkmate: ${punSan}.`);
  else if (loss <= -1) {
    txt.push(`Your opponent can answer ${punSan}, and you end up ${worth(loss)} down.`);
    if (!tags.includes('Queen lost') && !tags.includes('Fork / double attack') && loss <= -2) tags.push('Hangs material');
  } else txt.push(`No piece is lost straight away, but it lets your opponent take over: ${punSan}.`);
  if (gain >= 2 && B >= 200) { tags.push('Missed free material'); txt.push(`Instead, ${bestSan} wins ${worth(gain)}.`); }
  else txt.push(`Better was ${bestSan}.`);
  if (!tags.length) tags.push('Positional / tactical');
  const bestLine = lineOf(fen, best.slice(0, 8)), punLine = lineOf(after, pun.slice(0, 8));
  return {
    mistake: { best: best[0], bestSan: bestLine[0][1], reply: pun[0], replySan: punLine[0][1], before: pawns(B), after: pawns(A), mate, tags, text: txt.join(' '), bestLine, punLine },
    puzzle: { ply: i, fen: cleanFen(b), phase: phase(b), playedSan: san[i],
      accepted: d1.filter(x => clamp(scoreOf(x)) >= clamp(B) - 50).map(x => x.pv[0]),
      unique: clamp(B) - (d1[1] ? clamp(scoreOf(d1[1])) : -1500) >= 150 },
  };
}

function group(color, san) {
  if (san.length < 2) return 'Other';
  const [w, b] = san;
  if (color === 'black') {
    if (w === 'e4') return b === 'c6' ? 'Caro-Kann' : b === 'e5' ? '1.e4 e5' : '1.e4 other';
    return w === 'd4' ? 'vs 1.d4' : 'vs other first moves';
  }
  if (w === 'e4') return b === 'e5' ? '1.e4 e5' : '1.e4 other';
  return w === 'd4' ? '1.d4' : 'Other first moves';
}

// Analyse one raw Chess.com game. Returns { game, puzzles } shaped like games.json / puzzles.json.
export async function analyseGame(raw, user, book, engines, onProgress = () => {}) {
  const game = readGame(raw, user), { me, uci, san, hist, fens } = game, total = fens.length;
  const pos = await positionScores(game, engines, n => onProgress(0.75 * n / total));
  const mistakes = {}, found = [], losses = [], suspects = [];
  hist.forEach((mv, i) => {
    if (mv.color !== me || !pos[i + 1][0]) return;
    const before = pos[i][1], after = -pos[i + 1][1], lost = clamp(before) - clamp(after);
    losses.push(Math.max(0, lost));
    if (lost >= 250 && before > -500 && after < 300) suspects.push(i);
  });
  let checked = 0;
  await share(suspects, engines, async (i, _, engine) => {
    const d1 = await engine.go(fens[i], { depth: 18, multipv: 5 }), d2 = await engine.go(fens[i + 1], { depth: 17, multipv: 1 });
    const r = describeMistake(game, i, d1, d2);
    if (r) { mistakes[i] = r.mistake; found.push(r.puzzle); }
    onProgress(0.75 + 0.25 * ++checked / suspects.length);
  });
  const color = me === 'w' ? 'white' : 'black', opp = raw[me === 'w' ? 'black' : 'white'], mine = raw[color], d = new Date(raw.end_time * 1000);
  const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const out = {
    id: raw.uuid, url: raw.url, date, end: raw.end_time, color, opp: opp.username, oppR: opp.rating, myR: mine.rating, how: mine.result,
    res: mine.result === 'win' ? 'W' : DRAWS.has(mine.result) ? 'D' : 'L', tc: raw.time_control, timeClass: raw.time_class, group: group(color, san),
    opening: (game.head.ECOUrl || '').split('/').pop().replace(/-/g, ' '),
    acpl: Math.round(losses.reduce((a, x) => a + Math.min(x, 1000), 0) / Math.max(1, losses.length)), san, uci, mistakes,
    ...gradeMoves(game, pos, book),
  };
  const puzzles = found.sort((a, b) => a.ply - b.ply).filter(p => mistakes[p.ply].before >= -2).map(p => {
    const m = mistakes[p.ply];
    return { id: `${raw.uuid.slice(0, 8)}-${p.ply}`, game: raw.uuid, ply: p.ply, url: raw.url, date, color, fen: p.fen, phase: p.phase, unique: p.unique, accepted: p.accepted,
      best: m.best, bestSan: m.bestSan, playedSan: p.playedSan, before: m.before, after: m.after, tags: m.tags, text: m.text, line: m.bestLine };
  });
  return { game: out, puzzles };
}
