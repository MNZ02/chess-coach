// Small shared helpers.
export const $ = id => document.getElementById(id);
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const ev = v => v == null ? '…' : v <= -99 ? 'getting mated' : v >= 99 ? 'mating' : (v > 0 ? '+' : '') + v.toFixed(1);
export const moveNo = i => Math.floor(i / 2) + 1 + (i % 2 ? '...' : '.');
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const withTimeout = (p, ms) => Promise.race([p, new Promise(r => setTimeout(() => r(null), ms))]);
export const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1));[a[i], a[j]] = [a[j], a[i]]; } return a; };

// Ply index of the next move in a FEN (0 = White's first move).
export const fenPly = fen => { const f = fen.split(' '); return (+f[5] - 1) * 2 + (f[1] === 'b' ? 1 : 0); };

// Move list markup: numbers before White moves and before the first move.
export function moveList(sans, startPly, { cur = -1, cls = 'vm', data = 'v', marks = {} } = {}) {
  return sans.map((s, j) => {
    const p = startPly + j;
    const num = p % 2 === 0 || j === 0 ? moveNo(p) + ' ' : '';
    return `<span class="${cls}${j === cur ? ' cur' : ''}${marks[j] ? ' ' + marks[j] : ''}" data-${data}="${j + 1}" tabindex="0">${num}${esc(s)}</span>`;
  }).join(' ');
}

// Replay SAN or UCI moves from a FEN; returns [fen0, fen1, ...].
export function replay(start, moves, uci = false) {
  const c = new Chess(start); const out = [c.fen()];
  for (const m of moves) {
    const r = uci ? c.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] }) : c.move(m);
    if (!r) break;
    out.push(c.fen());
  }
  return out;
}

export const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export async function loadJSON(url, onProgress) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(url + ': ' + r.status);
  if (!r.body || !onProgress) return r.json();
  const rd = r.body.getReader(); let n = 0; const parts = [];
  for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; onProgress(n); }
  return JSON.parse(await new Blob(parts).text());
}

// Paragraphs from plain text (Claude's answers, notes): always text, never markup.
export function textBlocks(el, text) {
  el.replaceChildren(...String(text).split(/\n{2,}/).map(t => { const p = document.createElement('p'); p.textContent = t.trim(); return p; }));
}
