// A chessboard: renders a FEN, draws arrows, and lets the person move pieces
// (drag, or tap a piece then a square). Legal moves come from chess.js.
// The board never changes its own position: it calls onMove(from, to, promotion)
// and the owner decides what to show next with set().
const GL = { q: '♛', r: '♜', b: '♝', n: '♞', k: '♚', p: '♟' };
const COL = { red: '#d7263d', green: '#1f9d55', blue: '#2f6fd6', grey: '#6b5f55' };
let uid = 0;

export class Board {
  constructor(host, { onMove } = {}) {
    this.id = 'b' + (++uid);
    this.onMove = onMove;
    this.fen = ''; this.flip = false; this.interactive = true; this.locked = false;
    this.sel = null; this.tg = []; this.drag = null; this.opts = {};
    host.innerHTML = `<div class="bwrap"><div class="board"></div>
      <svg class="arrows" viewBox="0 0 8 8" aria-hidden="true"><defs>${Object.entries(COL).map(([k, c]) =>
        `<marker id="${this.id}-${k}" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="2.6" markerHeight="2.6" orient="auto"><path d="M0 0L10 5L0 10z" fill="${c}"/></marker>`).join('')}</defs><g></g></svg>
      <div class="promo" hidden></div></div>`;
    this.wrap = host.firstElementChild;
    this.grid = this.wrap.querySelector('.board');
    this.svg = this.wrap.querySelector('svg g');
    this.promo = this.wrap.querySelector('.promo');
    this.bind();
  }

  // opts: { flip, last: 'e2e4', arrows: [{from,to,color}], interactive, frame: 'green'|'blue'|'ink'|'' , marks: {sq: 'good'|'bad'} }
  set(fen, opts = {}) {
    this.fen = fen; this.opts = opts;
    if ('flip' in opts) this.flip = opts.flip;
    this.interactive = opts.interactive !== false;
    this.sel = null; this.tg = [];
    this.render();
  }
  setFlip(f) { this.flip = f; this.render(); }
  lock(v) { this.locked = v; this.wrap.classList.toggle('busy', v); }

  xy(s) { const f = s.charCodeAt(0) - 97, r = +s[1] - 1; return this.flip ? [7 - f, r] : [f, 7 - r]; }

  render() {
    const o = this.opts, last = o.last || '', hl = new Set(last ? [last.slice(0, 2), last.slice(2, 4)] : []);
    const pcs = {}; let r = 7;
    for (const row of this.fen.split(' ')[0].split('/')) { let f = 0; for (const c of row) { if (/\d/.test(c)) f += +c; else { pcs['abcdefgh'[f] + (r + 1)] = c; f++; } } r--; }
    let inCheck = null;
    if (window.Chess && this.fen) { const c = new Chess(this.fen); if (c.in_check()) { const k = c.turn() === 'w' ? 'K' : 'k'; inCheck = Object.keys(pcs).find(s => pcs[s] === k); } }
    let h = '';
    for (let row = 0; row < 8; row++) for (let col = 0; col < 8; col++) {
      const f = this.flip ? 7 - col : col, rk = this.flip ? row : 7 - row, s = 'abcdefgh'[f] + (rk + 1), p = pcs[s];
      const cls = ['sq', (f + rk) % 2 ? 'l' : 'd', hl.has(s) && 'hl', this.sel === s && 'sel', this.tg.includes(s) && ('t' + (p ? ' o' : '')), inCheck === s && 'chk', o.marks?.[s]].filter(Boolean).join(' ');
      h += `<div data-s="${s}" class="${cls}">${p ? `<span class="pc ${p === p.toUpperCase() ? 'w' : 'b'}">${GL[p.toLowerCase()]}︎</span>` : ''}${row === 7 ? `<span class="co f">${'abcdefgh'[f]}</span>` : ''}${col === 0 ? `<span class="co r">${rk + 1}</span>` : ''}${o.badge && o.badge.sq === s ? `<span class="gd sqb" style="background:${o.badge.color}">${o.badge.sym}</span>` : ''}</div>`;
    }
    this.grid.innerHTML = h;
    this.wrap.dataset.frame = o.frame || '';
    this.svg.innerHTML = (o.arrows || []).map(a => this.arrow(a)).join('');
  }

  arrow({ from, to, color = 'green' }) {
    const [a, b] = [this.xy(from), this.xy(to)];
    const x1 = a[0] + .5, y1 = a[1] + .5, x2 = b[0] + .5, y2 = b[1] + .5, L = Math.hypot(x2 - x1, y2 - y1), k = (L - .32) / L;
    return `<line x1="${x1}" y1="${y1}" x2="${x1 + (x2 - x1) * k}" y2="${y1 + (y2 - y1) * k}" stroke="${COL[color]}" stroke-width=".17" stroke-linecap="round" opacity=".85" marker-end="url(#${this.id}-${color})"/>`;
  }

  flash(sq, kind) {
    const el = this.grid.querySelector(`[data-s="${sq}"]`); if (!el) return;
    el.classList.add(kind); setTimeout(() => el.classList.remove(kind), 700);
  }

  canTouch() { return this.interactive && !this.locked && window.Chess && this.fen; }

  async attempt(from, to) {
    const c = new Chess(this.fen);
    const mv = c.moves({ square: from, verbose: true }).filter(m => m.to === to);
    this.sel = null; this.tg = [];
    if (!mv.length) return this.render();
    let promo;
    if (mv[0].promotion) { promo = await this.pickPromotion(c.turn()); if (!promo) return this.render(); }
    this.render();
    this.onMove && this.onMove(from, to, promo);
  }

  pickPromotion(color) {
    return new Promise(res => {
      this.promo.hidden = false;
      this.promo.innerHTML = '<p>Promote to</p>' + ['q', 'r', 'b', 'n'].map(p => `<button type="button" data-p="${p}" aria-label="${{ q: 'Queen', r: 'Rook', b: 'Bishop', n: 'Knight' }[p]}"><span class="pc ${color === 'w' ? 'w' : 'b'}">${GL[p]}︎</span></button>`).join('') + '<button type="button" data-p="" class="x">Cancel</button>';
      this.promo.onclick = e => { const b = e.target.closest('button'); if (!b) return; this.promo.hidden = true; res(b.dataset.p || null); };
    });
  }

  bind() {
    const g = this.grid;
    const ghostAt = e => { this.drag.gh.style.left = e.clientX + 'px'; this.drag.gh.style.top = e.clientY + 'px'; };
    g.addEventListener('pointerdown', e => {
      const sq = e.target.closest('.sq'); if (!sq || !this.canTouch()) return;
      const s = sq.dataset.s;
      if (this.sel && this.tg.includes(s)) { e.preventDefault(); this.attempt(this.sel, s); return; }
      const c = new Chess(this.fen), p = c.get(s);
      if (!p || p.color !== c.turn()) { this.sel = null; this.tg = []; return this.render(); }
      this.sel = s; this.tg = c.moves({ square: s, verbose: true }).map(m => m.to); this.render();
      const pc = g.querySelector(`[data-s="${s}"] .pc`); if (!pc) return;
      const gh = pc.cloneNode(true); gh.classList.add('ghost'); gh.style.fontSize = getComputedStyle(pc).fontSize;
      document.body.appendChild(gh); pc.style.opacity = '.3';
      this.drag = { s, gh }; ghostAt(e);
      try { g.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      e.preventDefault();
    });
    g.addEventListener('pointermove', e => { if (this.drag) ghostAt(e); });
    g.addEventListener('pointerup', e => {
      if (!this.drag) return;
      this.drag.gh.remove(); const from = this.drag.s; this.drag = null;
      const el = document.elementFromPoint(e.clientX, e.clientY), sq = el && el.closest('.sq');
      if (sq && g.contains(sq) && sq.dataset.s !== from && this.tg.includes(sq.dataset.s)) this.attempt(from, sq.dataset.s);
      else this.render();
    });
    g.addEventListener('pointercancel', () => { if (this.drag) { this.drag.gh.remove(); this.drag = null; this.render(); } });
  }
}

// Apply a move to a FEN with chess.js; returns {fen, san, uci} or null.
export function applyMove(fen, from, to, promotion) {
  const c = new Chess(fen);
  const m = c.move({ from, to, promotion: promotion || 'q' });
  return m ? { fen: c.fen(), san: m.san, uci: from + to + (m.promotion || ''), flags: m.flags, promotion: m.promotion, chess: c } : null;
}
export function applyUci(fen, u) { return applyMove(fen, u.slice(0, 2), u.slice(2, 4), u[4]); }
export function applySan(fen, san) {
  const c = new Chess(fen); const m = c.move(san);
  return m ? { fen: c.fen(), san: m.san, uci: m.from + m.to + (m.promotion || ''), chess: c } : null;
}
