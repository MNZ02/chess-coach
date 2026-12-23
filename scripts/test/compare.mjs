// Checks site/js/analysis.js against the results of scripts/update.py.
//   node scripts/test/compare.mjs <chess.js 0.10.3 file> [number of games to analyse with Stockfish]
// Part 1 re-grades every cached game from the cached Stockfish positions: must match exactly.
// Part 2 analyses a few recent games end to end with the in-browser Stockfish build and reports how close it gets.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { cpus } from 'node:os';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const json = p => JSON.parse(readFileSync(path.join(ROOT, p), 'utf8'));
globalThis.Chess = createRequire(import.meta.url)(path.resolve(process.argv[2])).Chess;
const A = await import(path.join(ROOT, 'site/js/analysis.js'));
const { linesFrom } = await import(path.join(ROOT, 'site/js/uci.js'));
const USER = 'axle02', book = A.bookMoves(json('site/data/openings.json'));
const base = new Map(json('site/data/games.json').games.map(g => [g.id, g]));
const raw = readdirSync(path.join(ROOT, 'data/raw')).sort().flatMap(f => json('data/raw/' + f).games).filter(g => base.has(g.uuid));

let same = 0; const diffs = [];
for (const g of raw) {
  const f = `data/cache/${g.uuid}.pos.json`; if (!existsSync(path.join(ROOT, f))) continue;
  const want = base.get(g.uuid), game = A.readGame(g, USER), got = A.gradeMoves(game, json(f).pos, book);
  const bad = ['cls', 'ev', 'bm', 'acc'].filter(k => JSON.stringify(got[k]) !== JSON.stringify(want[k]));
  if (JSON.stringify(game.uci) !== JSON.stringify(want.uci)) bad.push('uci');
  if (JSON.stringify(game.san) !== JSON.stringify(want.san)) bad.push('san');
  if (bad.length) diffs.push([g.url, bad.join(), got.cls, want.cls, JSON.stringify(got.acc), JSON.stringify(want.acc)]); else same++;
}
console.log(`grading: ${same} of ${raw.length} games identical`); diffs.slice(0, 5).forEach(d => console.log(d.join('\n  ')));

const N = +(process.argv[3] || 0);
if (N) {
  const start = () => {
    const p = spawn(process.execPath, [path.join(ROOT, 'site/vendor/stockfish/stockfish-19-lite-single.js')]);
    let buf = '', on = () => {};
    p.stdout.on('data', d => { buf += d; const l = buf.split('\n'); buf = l.pop(); l.forEach(x => on(x.trim())); });
    const send = s => p.stdin.write(s + '\n');
    send('uci');
    return { stop: () => p.kill(), go: (fen, o) => new Promise(res => { on = linesFrom(res); send('setoption name MultiPV value ' + o.multipv); send('position fen ' + fen); send('go depth ' + o.depth); }) };
  };
  let hit = 0, want = 0, got = 0, text = 0, grade = 0, moves = 0, acc = 0;
  const todo = raw.sort((a, b) => b.end_time - a.end_time).slice(0, N);
  const one = async (g, engine) => {
    const t = Date.now(), r = await A.analyseGame(g, USER, book, [engine]), w = base.get(g.uuid);
    const a = Object.keys(r.game.mistakes), b = Object.keys(w.mistakes); got += a.length; want += b.length;
    for (const k of a) if (w.mistakes[k]) { hit++; if (w.mistakes[k].best === r.game.mistakes[k].best) text++; }
    [...w.cls].forEach((c, i) => { moves++; if (c === r.game.cls[i]) grade++; });
    const side = w.color[0]; acc += Math.abs(r.game.acc[side] - w.acc[side]);
    const missing = Object.keys(w).filter(k => !(k in r.game)); if (missing.length) console.log('missing fields', missing);
    console.log(`${g.url} ${w.san.length} plies ${((Date.now() - t) / 1000).toFixed(1)}s mistakes ${a} | python ${b} | accuracy ${r.game.acc[side]} vs ${w.acc[side]}`);
  };
  // one engine per game at a time, on at most half the cores
  await Promise.all(Array.from({ length: Math.min(N, Math.max(1, cpus().length >> 1)) }, async () => { const e = start(); while (todo.length) await one(todo.shift(), e); e.stop(); }));
  console.log(`mistakes: ${hit} shared, ${got} here, ${want} in Python; same best move ${text}/${hit}; same grade ${(100 * grade / moves).toFixed(0)}%; accuracy off by ${(acc / N).toFixed(1)} on average`);
}
