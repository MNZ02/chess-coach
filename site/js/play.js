// Free play from any position: the person moves, Stockfish answers for the other side.
// Shared by Review, Tactics and Openings ("try your own move", "play on from here").
import { esc, ev, moveList, fenPly } from './util.js';
import { applyMove, applyUci } from './board.js';
import { analyse, pov, engineState } from './engine.js';

export class FreePlay {
  constructor(onChange) { this.onChange = onChange; this.active = false; this.auto = true; }

  // engineFirst: if it is the other side's turn, Stockfish moves first.
  start(fen, { last = '', label = '', color, note = '', engineFirst = false } = {}) {
    Object.assign(this, { active: true, startFen: fen, startLast: last, label, color: color || fen.split(' ')[1], note, hist: [], hint: null, score: null, scoreAfter: null, status: '', busy: false });
    this.token = {};
    if (engineFirst && fen.split(' ')[1] !== this.color) this.reply(fen, null);
  }
  stop() { this.active = false; this.token = {}; }
  get fen() { const l = this.hist[this.hist.length - 1]; return l ? l.fen : this.startFen; }
  get last() { const l = this.hist[this.hist.length - 1]; return l ? l.uci : this.startLast; }

  boardOpts() { return { last: this.last, frame: 'ink', interactive: !this.busy, arrows: this.hint ? [{ from: this.hint.slice(0, 2), to: this.hint.slice(2, 4), color: 'green' }] : [] }; }

  async move(from, to, promo) {
    if (this.busy) return;
    const m = applyMove(this.fen, from, to, promo); if (!m) return;
    this.hist.push({ fen: m.fen, san: m.san, uci: m.uci, by: 'you' });
    this.hint = null; this.score = null; this.status = '';
    if (m.chess.game_over() || !this.auto) return this.onChange();
    return this.reply(m.fen, m.san);
  }

  async reply(fen, afterSan) {
    const tok = this.token; this.busy = true;
    this.status = engineState.status === 'ready' ? 'Stockfish is thinking…' : 'Loading Stockfish (about 3 MB, first time only)…';
    this.onChange();
    try {
      const r = await analyse(fen, { movetime: 900 });
      if (tok !== this.token) return;
      const reply = r.best && r.best !== '(none)' ? applyUci(fen, r.best) : null;
      if (reply) this.hist.push({ fen: reply.fen, san: reply.san, uci: reply.uci, by: 'sf' });
      this.score = r.lines[0] ? pov(r.lines[0].score, fen, this.color) : null; this.scoreAfter = afterSan; this.status = '';
    } catch (err) {
      if (tok === this.token) { this.auto = false; this.status = 'Stockfish could not load here, so you are moving both sides yourself.'; }
    } finally { if (tok === this.token) this.busy = false; }
    this.onChange();
  }

  async showHint() {
    if (this.busy) return;
    const tok = this.token, fen = this.fen; this.busy = true; this.status = engineState.status === 'ready' ? 'Stockfish is looking…' : 'Loading Stockfish (about 3 MB, first time only)…'; this.onChange();
    try { const r = await analyse(fen, { movetime: 1500 }); if (tok === this.token) { this.hint = r.best; this.score = r.lines[0] ? pov(r.lines[0].score, fen, this.color) : null; this.scoreAfter = null; this.status = ''; } }
    catch (err) { if (tok === this.token) this.status = 'Stockfish could not load here.'; }
    finally { if (tok === this.token) this.busy = false; }
    this.onChange();
  }
  undo() { if (this.busy) return; const h = this.hist; if (h.length && h[h.length - 1].by === 'sf') h.pop(); if (h.length && h[h.length - 1].by === 'you') h.pop(); this.hint = null; this.score = null; this.status = ''; this.onChange(); }
  reset() { if (this.busy) return; this.hist = []; this.hint = null; this.score = null; this.status = ''; this.onChange(); }

  panel(extra = '') {
    const c = new Chess(this.fen); let st = this.status;
    if (c.in_checkmate()) st = c.turn() === this.color ? 'You got checkmated.' : 'Checkmate! You win this line.';
    else if (c.game_over()) st = 'The game would be drawn here.';
    const mv = moveList(this.hist.map(h => h.san), fenPly(this.startFen), { cur: this.hist.length - 1, marks: Object.fromEntries(this.hist.map((h, j) => [j, h.by === 'sf' ? 'sf' : ''])) });
    return `<h2>Your own line</h2>
      <p>${this.auto ? 'Move a piece. Stockfish answers for your opponent.' : 'You are moving both sides.'}${this.label ? ' Starting ' + esc(this.label) + '.' : ''}</p>
      <p class="vline">${mv || '<span class="empty">No moves yet</span>'}</p>
      ${this.score != null ? `<p class="ev">Stockfish's score for you${this.scoreAfter ? ' after ' + esc(this.scoreAfter) : ' here'}: <b>${ev(this.score)}</b>${this.hint ? ' · the green arrow is the best move' : ''}</p>` : ''}
      ${this.note ? `<p class="ev">${this.note}</p>` : ''}
      ${st ? `<p><b>${esc(st)}</b></p>` : ''}
      <div class="ctl"><button type="button" data-fp="undo"${this.hist.length ? '' : ' disabled'}>Undo</button><button type="button" data-fp="hint">Show best move</button>
      <button type="button" data-fp="auto" class="${this.auto ? 'on' : ''}" aria-pressed="${this.auto}">Stockfish replies: ${this.auto ? 'on' : 'off'}</button>
      <button type="button" data-fp="reset">Start over</button>${extra}</div>`;
  }

  // Returns true if the click was one of this panel's buttons.
  handle(e) {
    const b = e.target.closest('[data-fp]'); if (!b) return false;
    const a = b.dataset.fp;
    if (a === 'undo') this.undo(); else if (a === 'hint') this.showHint(); else if (a === 'reset') this.reset();
    else if (a === 'auto') { this.auto = !this.auto; this.onChange(); }
    else return false;
    return true;
  }
}
