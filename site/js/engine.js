// Stockfish in a Web Worker. The phone app serves its own WASM build (vendor/stockfish);
// inside a Claude artifact the page can't fetch WASM, so it falls back to the slower
// pure-JavaScript build from unpkg. Requests are queued, so callers never interleave on one engine.
import { linesFrom } from './uci.js';

const ASM_URL = 'https://unpkg.com/stockfish@19.0.1/bin/stockfish-19-asm.js';
const WASM_JS = 'vendor/stockfish/stockfish-19-lite-single.js';
export const standalone = !window.claude;

function connect(makeWorker, timeout) {
  return new Promise((res, rej) => {
    let worker;
    const fail = m => { clearTimeout(to); worker?.terminate(); rej(new Error(m)); };
    const to = setTimeout(() => fail('Stockfish took too long to load'), timeout);
    try {
      worker = makeWorker();
      const e = { worker, onLine: null, onFail: null };
      worker.onmessage = ev => {
        const l = String(ev.data);
        if (l === 'uciok') { clearTimeout(to); worker.postMessage('setoption name Hash value 32'); worker.onerror = () => e.onFail?.(new Error('Stockfish stopped working')); res(e); }
        else e.onLine?.(l);
      };
      worker.onerror = () => fail('Stockfish could not load here');
      worker.postMessage('uci');
    } catch (err) { fail(err.message); }
  });
}
const wasm = () => connect(() => new Worker(WASM_JS), 45000);
const asm = () => connect(() => new Worker(URL.createObjectURL(new Blob([`importScripts(${JSON.stringify(ASM_URL)})`], { type: 'text/javascript' }))), 90000);

export class Engine {
  constructor(onState = () => {}) { this.queue = Promise.resolve(); this.boot = null; this.onState = onState; }
  start() {
    if (this.boot) return this.boot;
    this.onState('loading');
    this.boot = standalone ? wasm().catch(asm) : asm();
    this.boot.then(() => this.onState('ready'), () => { this.boot = null; this.onState('failed'); });
    return this.boot;
  }
  // Search one position by depth or movetime. Resolves to { best, lines } (see uci.js).
  search(fen, { depth, movetime, multipv = 1 }) {
    const job = this.queue.then(() => this.start()).then(e => new Promise((res, rej) => {
      const done = f => x => { e.onLine = e.onFail = null; f(x); };
      e.onLine = linesFrom((lines, best) => done(res)({ best, lines }));
      e.onFail = done(err => { this.boot = null; rej(err); });
      e.worker.postMessage('setoption name MultiPV value ' + multipv);
      e.worker.postMessage('position fen ' + fen);
      e.worker.postMessage(depth ? 'go depth ' + depth : 'go movetime ' + movetime);
    }));
    this.queue = job.catch(() => {});
    return job;
  }
  go(fen, opts) { return this.search(fen, opts).then(r => r.lines); }
  stop() { this.boot?.then(e => e.worker.terminate(), () => {}); this.boot = null; }
}

// The engine the boards and the coach share.
export const engineState = { status: 'off' }; // off | loading | ready | failed
const listeners = new Set();
export const onEngineState = fn => listeners.add(fn);
const main = new Engine(s => { engineState.status = s; listeners.forEach(f => f(s)); });
export const warmEngine = () => main.start().catch(() => {});

// Analyse a position. Scores are from the side to move, in pawns (mate = ±99, mateIn set).
// Returns { best, lines: [{ score, mateIn, pv: [uci...] }] } with lines sorted best first.
export async function analyse(fen, { movetime = 1000, multipv = 1 } = {}) {
  const { best, lines } = await main.search(fen, { movetime, multipv });
  return { best, lines: lines.map(l => ({ score: l.mate == null ? l.cp / 100 : l.mate > 0 ? 99 : -99, mateIn: l.mate, pv: l.pv })) };
}

// Score of a FEN's side-to-move result from a given colour's point of view ('w' | 'b').
export const pov = (score, fen, color) => score == null ? null : (fen.split(' ')[1] === color ? score : -score);
