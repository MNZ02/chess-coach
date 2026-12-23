// "Ask the coach": Claude explains the position on the board in plain words.
// Claude gets a piece list (so it never has to decode a FEN), the legal moves,
// what the page knows about the position, and two tools backed by the in-page
// Stockfish, so every concrete line it gives is checked by the engine.
import { esc, withTimeout, textBlocks } from './util.js';
import { analyse, pov } from './engine.js';
import { applySan } from './board.js';

let sample = null, checked = false;
export async function initCoach() {
  try { sample = window.claude?.use ? await withTimeout(window.claude.use('sample'), 20000) : null; } catch (err) { sample = null; }
  checked = true;
  document.querySelectorAll('.coach').forEach(el => el.hidden = !sample);
}

const NAMES = { k: 'King', q: 'Queen', r: 'Rook', b: 'Bishop', n: 'Knight', p: 'Pawn' };
function pieceList(fen) {
  const c = new Chess(fen), side = { w: {}, b: {} };
  for (const f of 'abcdefgh') for (let r = 1; r <= 8; r++) { const p = c.get(f + r); if (p) (side[p.color][p.type] ||= []).push(f + r); }
  const fmt = s => 'kqrbnp'.split('').filter(t => s[t]).map(t => `${NAMES[t]}${s[t].length > 1 ? 's' : ''} ${s[t].join(' ')}`).join('; ');
  return `White: ${fmt(side.w)}\nBlack: ${fmt(side.b)}`;
}

function sanLine(fen, pv, n = 6) {
  const c = new Chess(fen); const out = [];
  for (const u of pv.slice(0, n)) { const m = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); if (!m) break; out.push(m.san); }
  return out.join(' ');
}

const STYLE = `You are a friendly, honest chess coach. Your student is a beginner rated about 460 on Chess.com.
Rules:
- Use the piece list below as the truth about the board. Do not guess piece positions.
- Before you claim any concrete line, threat or evaluation, check it with the engine tools. Never invent variations.
- Explain ideas in plain words: what is attacked, what is undefended, what the threat is, the plan. Name moves in standard algebraic notation (e.g. Nf3, Qxd5).
- Speak to the student as "you" (they play the colour named below).
- Answer in at most 150 words of plain text: no markdown, no headings, no bullet symbols, no bold. Short paragraphs.`;

export class Coach {
  constructor(host, getCtx) {
    this.getCtx = getCtx; this.msgs = []; this.fen = null; this.ctrl = null;
    host.classList.add('coach'); host.hidden = checked && !sample;
    host.innerHTML = `<h3>Ask the coach</h3>
      <div class="qs"><button type="button" data-q="Why was the move played in the game a mistake, and what should I have noticed?">Why was my move bad?</button>
      <button type="button" data-q="What is the plan for me in this position? What should I be thinking about?">What's the plan?</button>
      <button type="button" data-q="What are the threats here, for both sides?">What are the threats?</button></div>
      <form class="ask"><label class="vh" for="${this.uid = 'q' + Math.random().toString(36).slice(2, 8)}">Your question</label>
      <input id="${this.uid}" type="text" placeholder="Ask anything about this position" autocomplete="off"><button type="submit">Ask</button></form>
      <div class="ans" aria-live="polite"></div>`;
    this.ans = host.querySelector('.ans');
    host.querySelector('.qs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) this.ask(b.dataset.q); });
    host.querySelector('form').addEventListener('submit', e => { e.preventDefault(); const i = host.querySelector('input'); const q = i.value.trim(); if (q) { i.value = ''; this.ask(q); } });
    this.host = host;
  }

  // Called by views when the position changes: forget the old conversation.
  reset() { if (this.ctrl) this.ctrl.abort(); this.msgs = []; this.fen = null; this.ans.replaceChildren(); }

  async ask(question) {
    if (!sample) return;
    const ctx = this.getCtx(); if (!ctx || !ctx.fen) return;
    if (ctx.fen !== this.fen) { this.msgs = []; this.fen = ctx.fen; }
    if (this.ctrl) this.ctrl.abort();
    const ctrl = this.ctrl = new AbortController();
    const me = ctx.color === 'w' ? 'White' : 'Black', fen = ctx.fen;
    const c = new Chess(fen), legal = c.moves();
    const first = !this.msgs.length;
    const content = first ? `${STYLE}

The student plays ${me}. ${c.turn() === ctx.color ? 'It is the student\'s move.' : 'It is the opponent\'s move.'}
Position (FEN, for the tools only): ${fen}
Pieces:
${pieceList(fen)}
Legal moves for the side to move: ${legal.join(', ') || 'none'}${c.in_check() ? '\nThe side to move is in check.' : ''}
${ctx.about ? '\nWhat the page knows:\n' + ctx.about : ''}

Question: ${question}` : question;
    this.msgs.push({ role: 'user', content });
    const qEl = document.createElement('p'); qEl.className = 'q'; qEl.textContent = question;
    const aEl = document.createElement('div'); aEl.className = 'a'; aEl.textContent = 'Thinking…';
    this.ans.append(qEl, aEl); aEl.scrollIntoView({ block: 'nearest' });
    const tools = [
      { name: 'engine_best_lines', description: 'Stockfish\'s top 3 lines in the current position, with scores in pawns from the student\'s point of view (positive = good for the student).',
        inputSchema: { type: 'object', properties: {} },
        execute: async () => { const r = await analyse(fen, { movetime: 1500, multipv: 3 }); return r.lines.map(l => ({ line: sanLine(fen, l.pv), score: l.mateIn != null ? (pov(l.mateIn > 0 ? 1 : -1, fen, ctx.color) > 0 ? `student mates in ${Math.abs(l.mateIn)}` : `student gets mated in ${Math.abs(l.mateIn)}`) : pov(l.score, fen, ctx.color) })); } },
      { name: 'evaluate_move', description: 'Play one move (SAN) for the side to move in the current position, then return Stockfish\'s score from the student\'s point of view and the best reply line.',
        inputSchema: { type: 'object', properties: { move: { type: 'string', description: 'Move in SAN, e.g. Nf3' } }, required: ['move'] },
        execute: async ({ move }) => {
          const m = applySan(fen, move); if (!m) throw new Error(`${move} is not legal here. Legal moves: ${legal.join(', ')}`);
          if (m.chess.game_over()) return { result: m.chess.in_checkmate() ? 'checkmate' : 'draw' };
          const r = await analyse(m.fen, { movetime: 1200 }); const l = r.lines[0];
          return { move: m.san, score: l ? pov(l.score, m.fen, ctx.color) : null, bestReplyLine: l ? sanLine(m.fen, l.pv) : '' };
        } },
    ];
    try {
      const r = await sample(this.msgs, { tools, signal: ctrl.signal, modelTier: 'default', onText: ({ text }) => { if (text) textBlocks(aEl, text); } });
      textBlocks(aEl, r.text || '(No answer)');
      this.msgs.push({ role: 'assistant', content: r.text || '' });
    } catch (err) {
      this.msgs.pop();
      if (err && err.name === 'AbortError') { aEl.remove(); qEl.remove(); return; }
      if (err && err.code === 'not_granted') { this.host.hidden = true; return; }
      aEl.textContent = err && err.code === 'rate_limited' ? 'The coach is busy right now. Try again in a minute.' : 'The coach could not answer: ' + (err?.message || 'unknown error');
    } finally { if (this.ctrl === ctrl) this.ctrl = null; }
  }
}
