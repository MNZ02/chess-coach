// Collects one search's UCI output. Returns a line handler that calls done(lines) at "bestmove",
// with lines sorted best first: [{ cp, mate, pv }], scored from the side to move.
export function linesFrom(done) {
  const lines = [];
  return l => {
    if (l.startsWith('info') && l.includes(' pv ') && !/ (lower|upper)bound/.test(l)) {
      const m = l.match(/ score (cp|mate) (-?\d+)/); if (!m) return;
      const k = +(l.match(/ multipv (\d+)/) || [0, 1])[1];
      lines[k - 1] = { cp: m[1] === 'cp' ? +m[2] : null, mate: m[1] === 'mate' ? +m[2] : null, pv: l.split(' pv ')[1].trim().split(' ') };
    } else if (l.startsWith('bestmove')) done(lines.filter(Boolean), l.split(' ')[1]);
  };
}
