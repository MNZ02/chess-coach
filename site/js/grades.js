// Move grades (computed by scripts/update.py), in the spirit of Chess.com's Game Review.
export const GRADES = {
  B: { name: 'Brilliant', sym: '!!', color: '#1baca6', you: 'Brilliant! You gave up material, and Stockfish agrees it is the best way to play.', they: 'A brilliant move by your opponent: a sacrifice that works.' },
  G: { name: 'Great', sym: '!', color: '#5c8bb0', you: 'Great move: the only move that keeps your position this good.', they: 'A great move by your opponent: the only good move here.' },
  T: { name: 'Best', sym: '★', color: '#81b64c', you: 'The best move: Stockfish\'s first choice.', they: 'Your opponent found the best move.' },
  E: { name: 'Excellent', sym: '✓', color: '#81b64c', you: 'Excellent: nearly as good as the best move.', they: 'An excellent move by your opponent.' },
  O: { name: 'Good', sym: '✓', color: '#95af8a', you: 'Good: a solid move, a little weaker than the best one.', they: 'A good move by your opponent.' },
  K: { name: 'Book', sym: '≡', color: '#a88865', you: 'A book move from your opening repertoire.', they: 'A normal opening move.' },
  F: { name: 'Forced', sym: '→', color: '#8b8b8b', you: 'The only legal move.', they: 'Your opponent\'s only legal move.' },
  I: { name: 'Inaccuracy', sym: '?!', color: '#e6b422', you: 'An inaccuracy: a better move was there.', they: 'An inaccuracy by your opponent.' },
  M: { name: 'Mistake', sym: '?', color: '#ff8c42', you: 'A mistake: this gives away a good part of your chances.', they: 'A mistake by your opponent. Can you punish it?' },
  X: { name: 'Miss', sym: '×', color: '#ff6b5c', you: 'A miss: your opponent had just gone wrong, and this lets the chance slip.', they: 'Your opponent missed the chance you gave them.' },
  U: { name: 'Blunder', sym: '??', color: '#e8372a', you: 'A blunder: this loses a lot, often material or the game.', they: 'A blunder by your opponent! Look for how to punish it.' },
};
export const ORDER = ['B', 'G', 'T', 'E', 'O', 'K', 'F', 'I', 'M', 'X', 'U'];
export const winpct = cp => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * Math.max(-1500, Math.min(1500, cp)))) - 1);
export const badge = code => { const g = GRADES[code]; return g ? `<span class="gd" style="background:${g.color}" title="${g.name}">${g.sym}</span>` : ''; };

// Eval graph: White's winning chances over the game; click to jump to a move.
export function evalGraph(svg, ev, ply, onPick) {
  const w = svg.clientWidth || 300, h = 64, n = ev.length;
  if (!n) { svg.innerHTML = ''; return; }
  const x = i => (i / n) * w, y = cp => h - (winpct(cp) / 100) * h;
  const pts = [[0, h / 2], ...ev.map((e, i) => [x(i + 1), y(e)])];
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  svg.innerHTML = `<rect width="${w}" height="${h}" fill="#3a3a3a"/>
    <path d="M0 ${h} ${pts.map(p => `L${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ')} L${w} ${h}Z" fill="#f2f2f2"/>
    <line x1="0" x2="${w}" y1="${h / 2}" y2="${h / 2}" stroke="#888" stroke-dasharray="3 3"/>
    <line x1="${x(ply)}" x2="${x(ply)}" y1="0" y2="${h}" stroke="#1f9d55" stroke-width="2"/>`;
  svg.onclick = e => { const r = svg.getBoundingClientRect(); onPick(Math.max(0, Math.min(n, Math.round(((e.clientX - r.left) / r.width) * n)))); };
}
