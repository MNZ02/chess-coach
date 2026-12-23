// Openings: your repertoire as lines. Learn mode shows each of your moves with an
// arrow and the reason; Drill mode tests you, and lines you miss come back sooner.
import { $, esc, moveList, replay, START, sleep } from './util.js';
import { Board, applyMove } from './board.js';
import { FreePlay } from './play.js';
import { Coach } from './coach.js';
import { record, status, progress } from './store.js';

let D = { chapters: [], lines: [] }, CH = {}, line = null, st = {}, board, fp, coach, el, onDone = null;
const S = { side: '', show: '' };
const oid = l => 'op:' + l.id;
const PILL = { new: 'New', learning: 'Learning', due: 'Due', known: 'Known' };

export function mountOpenings(host, data) {
  D = data; el = host; CH = Object.fromEntries(D.chapters.map(c => [c.id, c]));
  host.innerHTML = `<div class="filters">
    <label>Colour <select id="oSide"><option value="">Both</option><option value="black">Black</option><option value="white">White</option></select></label>
    <label>Show <select id="oShow"><option value="">All lines</option><option value="due">Due for review</option><option value="new">Not learned yet</option><option value="trap">Traps only</option></select></label></div>
  <div class="play three"><section class="side"><div class="list ol" id="oList"></div></section>
    <section class="bcol"><div id="oBoard"></div><div class="ctl"><button id="oRestart" type="button">Restart line</button><button id="oFlip" type="button">Flip board</button></div><p class="ply" id="oPly"></p></section>
    <section class="panel"><div class="card" id="oCard"></div><div id="oCoach"></div><div><h3>Notes so far</h3><div id="oLog" class="log"></div></div></section></div>`;
  board = new Board($('oBoard'), { onMove });
  fp = new FreePlay(() => draw());
  coach = new Coach($('oCoach'), () => line && { fen: fp.active ? fp.fen : st.fens[st.i], color: line.side[0], about: `Opening training. Line: "${line.name}" (${CH[line.chapter]?.title || ''}). The student plays ${line.side}. Moves so far: ${line.moves.slice(0, st.i).join(' ') || 'none'}.${st.i < line.moves.length ? ' The repertoire move next is ' + line.moves[st.i] + '.' : ' The line is finished. Plan: ' + (line.plan || '')}` });
  $('oSide').onchange = e => { S.side = e.target.value; list(); };
  $('oShow').onchange = e => { S.show = e.target.value; list(); };
  $('oList').addEventListener('click', e => { const b = e.target.closest('[data-l]'); if (b) begin(D.lines.find(l => l.id === b.dataset.l), status(oid(D.lines.find(l => l.id === b.dataset.l))) === 'new' ? 'learn' : 'drill'); });
  $('oRestart').onclick = () => line && begin(line, st.mode);
  $('oFlip').onclick = () => board.setFlip(!board.flip);
  $('oCard').addEventListener('click', onCard);
  list();
  const first = D.lines.find(l => status(oid(l)) === 'due') || D.lines.find(l => status(oid(l)) === 'new') || D.lines[0];
  if (first) begin(first, status(oid(first)) === 'new' ? 'learn' : 'drill', true);
}

export const dueLines = () => D.lines.filter(l => status(oid(l)) === 'due');
export const newLines = () => D.lines.filter(l => status(oid(l)) === 'new');
export const openingRows = () => D.lines.map(l => ({ Line: l.name, Chapter: CH[l.chapter]?.title, Colour: l.side, Kind: l.kind, Moves: l.moves.join(' '), Status: status(oid(l)) }));
// Start a line from elsewhere (Today). cb is called when it ends.
export function playLine(id, mode, cb) { const l = D.lines.find(x => x.id === id); onDone = cb || null; if (l) begin(l, mode || (status(oid(l)) === 'new' ? 'learn' : 'drill')); }

function list() {
  const ok = l => (!S.side || l.side === S.side) && (!S.show || (S.show === 'trap' ? l.kind === 'trap' : status(oid(l)) === S.show));
  const sides = [['black', 'As Black'], ['white', 'As White']];
  let h = '';
  for (const [side, label] of sides) {
    const chs = D.chapters.filter(c => c.side === side && D.lines.some(l => l.chapter === c.id && ok(l)));
    if (!chs.length) continue;
    h += `<h3 class="sideh">${label}</h3>`;
    for (const c of chs) {
      const ls = D.lines.filter(l => l.chapter === c.id && ok(l));
      const known = ls.filter(l => status(oid(l)) === 'known').length;
      h += `<details${line && line.chapter === c.id ? ' open' : ''}><summary><b>${esc(c.title)}</b> <span class="muted">${known}/${ls.length}</span></summary><p class="muted small">${esc(c.summary || '')}</p>
        ${ls.map(l => { const s = status(oid(l)); return `<button type="button" class="li${line && line.id === l.id ? ' cur' : ''}" data-l="${esc(l.id)}"><span>${esc(l.name)}${l.kind === 'trap' ? ' <span class="pill trap">Trap</span>' : ''}</span><span class="pill ${s}">${PILL[s]}</span></button>`; }).join('')}</details>`;
    }
  }
  $('oList').innerHTML = h || '<p class="empty">No lines match.</p>';
}

const mine = i => (i % 2 === 0 ? 'white' : 'black') === line.side;
// "Avoid" traps show a blunder by your side: they are watched move by move, never drilled.
const watchOnly = l => /^avoid/i.test(l.name);

function begin(l, mode, quiet) {
  line = l; fp.stop(); coach.reset();
  if (watchOnly(l)) mode = 'watch';
  st = { mode, i: 0, fens: replay(START, l.moves), errors: 0, wrong: null, done: false, log: [], token: {} };
  board.setFlip(l.side === 'black');
  list(); draw();
  if (!quiet) el.querySelector('.bcol').scrollIntoView({ block: 'nearest' });
  advance();
}

async function advance() {
  const tok = st.token;
  if (st.mode === 'watch') return draw();
  while (st.i < line.moves.length && !mine(st.i)) {
    draw(); await sleep(st.i === 0 ? 300 : 550);
    if (tok !== st.token) return;
    log(st.i); st.i++;
  }
  if (st.i >= line.moves.length) finish();
  draw();
}
function log(i) { const n = line.notes?.[String(i)]; st.log.unshift({ i, san: line.moves[i], note: n || '', mine: mine(i) }); }

function onMove(from, to, promo) {
  if (!line) return;
  if (fp.active) return fp.move(from, to, promo);
  if (st.done) { fp.start(st.fens[st.i], { last: lastUci(), label: 'from the end of the line', color: line.side[0] }); return fp.move(from, to, promo); }
  if (!mine(st.i)) return;
  const m = applyMove(st.fens[st.i], from, to, promo); if (!m) return;
  const want = line.moves[st.i];
  if (m.san.replace(/[+#]/g, '') === want.replace(/[+#]/g, '')) {
    board.flash(to, 'good'); log(st.i); st.i++; st.wrong = null; advance();
  } else {
    st.errors++; st.wrong = m.san; board.flash(to, 'bad'); draw();
  }
}
function lastUci() { if (!st.i) return ''; const c = new Chess(st.fens[st.i - 1]); const m = c.move(line.moves[st.i - 1]); return m ? m.from + m.to : ''; }
function expectArrow() { const c = new Chess(st.fens[st.i]); const m = c.move(line.moves[st.i]); return m ? [{ from: m.from, to: m.to, color: 'green' }] : []; }

function finish() {
  if (st.done) return;
  st.done = true;
  const ok = st.errors === 0;
  record(oid(line), st.mode === 'drill' ? ok : true, 'opening');
  list();
  if (onDone) { const cb = onDone; onDone = null; setTimeout(() => cb(ok), 0); }
}

function onCard(e) {
  if (fp.active && fp.handle(e)) return;
  const b = e.target.closest('button'); if (!b || !line) return;
  if (b.id === 'oStep') { log(st.i); st.i++; if (st.i >= line.moves.length) finish(); return draw(); }
  if (b.id === 'oDrill') return begin(line, 'drill');
  if (b.id === 'oLearn') return begin(line, 'learn');
  if (b.id === 'oNext') { const n = D.lines.find(l => l !== line && status(oid(l)) === 'due') || D.lines.find(l => l !== line && status(oid(l)) === 'new'); if (n) begin(n, status(oid(n)) === 'new' ? 'learn' : 'drill'); return; }
  if (b.id === 'oPlay') { fp.start(st.fens[st.i], { last: lastUci(), label: 'from the end of the line', color: line.side[0], engineFirst: true }); return draw(); }
  if (b.id === 'oExit') { fp.stop(); return draw(); }
}

function draw() {
  if (!line) { $('oCard').innerHTML = '<p class="empty">Pick a line on the left.</p>'; return; }
  const ch = CH[line.chapter] || {};
  const logHtml = st.log.map(x => `<p><b class="${x.mine ? 'g' : ''}">${esc(x.san)}</b>${x.note ? ' ' + esc(x.note) : ''}</p>`).join('');
  $('oLog').innerHTML = logHtml || '<p class="empty">Notes appear here as the moves are played.</p>';
  if (fp.active) { board.set(fp.fen, fp.boardOpts()); $('oPly').textContent = 'Your own game from the end of the line'; $('oCard').innerHTML = fp.panel('<button type="button" id="oExit">Back to the line</button>'); return; }
  const yourTurn = !st.done && st.mode !== 'watch' && mine(st.i);
  const arrows = yourTurn && (st.mode === 'learn' || st.wrong) ? expectArrow() : [];
  board.set(st.fens[st.i], { last: lastUci(), arrows, interactive: yourTurn || st.done, frame: st.done ? 'green' : '' });
  $('oPly').textContent = `${ch.title || ''} · ${st.mode === 'learn' ? 'Learn mode' : 'Drill mode'}`;
  const moves = `<p class="vline">${moveList(line.moves.slice(0, st.i), 0, { cur: st.i - 1 }) || '<span class="empty">Start position</span>'}</p>`;
  const note = line.notes?.[String(st.i)];
  let body;
  if (st.mode === 'watch' && !st.done) {
    const nx = line.moves[st.i];
    body = `<h2>Watch the trap</h2>${moves}<p>This shows a mistake to avoid, so you watch it instead of playing it. Step through the moves and read the notes.</p>
      <div class="ctl"><button id="oStep" type="button">▶ Next move: ${esc(nx)}</button></div>`;
    $('oCard').innerHTML = `<p class="muted small">${esc(line.name)} · <span class="pill trap">Trap</span></p>` + body;
    board.set(st.fens[st.i], { last: lastUci(), interactive: false });
    $('oPly').textContent = `${ch.title || ''} · Watch mode`;
    return;
  }
  if (st.done) {
    body = `<h2>${st.mode === 'drill' && st.errors === 0 ? '✓ Line played perfectly' : st.mode === 'drill' ? `Line finished with ${st.errors} slip${st.errors > 1 ? 's' : ''}` : 'Line learned'}</h2>
      ${moves}<p><b>The plan from here:</b> ${esc(line.plan || '')}</p>
      <p class="muted">${st.mode === 'watch' ? 'Remember the pattern: it comes back in a few days as a reminder.' : st.mode === 'drill' ? (st.errors ? 'It comes back for review soon.' : 'It comes back in a few days to make it stick.') : 'Drill it from memory next. It is also due tomorrow.'}</p>
      <div class="ctl">${st.mode === 'watch' ? '' : st.mode === 'learn' ? '<button id="oDrill" type="button">Drill it now</button>' : '<button id="oDrill" type="button">Drill again</button>'}<button id="oNext" type="button">Next line</button><button id="oPlay" type="button">Play on against Stockfish</button></div>`;
  } else if (yourTurn) {
    const want = line.moves[st.i];
    if (st.wrong) body = `<h2>Not this time</h2>${moves}<p><span class="r">${esc(st.wrong)}</span> is not the move in your repertoire. Play <span class="g">${esc(want)}</span> (green arrow).</p>${note ? `<p>${esc(note)}</p>` : ''}`;
    else if (st.mode === 'learn') body = `<h2>Play ${esc(want)}</h2>${moves}${note ? `<p>${esc(note)}</p>` : ''}<p class="muted">Follow the green arrow: drag the piece or tap it, then tap the square.</p>`;
    else body = `<h2>Your move</h2>${moves}<p>What do you play here as ${line.side}? ${st.errors ? `<span class="muted">(${st.errors} slip${st.errors > 1 ? 's' : ''} so far)</span>` : ''}</p>`;
    body += `<div class="ctl"><button id="${st.mode === 'learn' ? 'oDrill' : 'oLearn'}" type="button">${st.mode === 'learn' ? 'Switch to drill mode' : 'Switch to learn mode'}</button></div>`;
  } else body = `<h2>Your opponent is moving…</h2>${moves}`;
  $('oCard').innerHTML = `<p class="muted small">${esc(line.name)}${line.kind === 'trap' ? ' · <span class="pill trap">Trap</span>' : ''}</p>` + body;
}
