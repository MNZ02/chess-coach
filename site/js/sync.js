// "Check for new games": downloads new games from Chess.com and analyses them on this device.
// Only in the phone app: a Claude artifact can't contact Chess.com.
//
// IndexedDB holds two stores: `pending` (downloaded, not analysed yet) and `done`
// ({ id, end, game, puzzles }). Each game is saved as soon as it is analysed, so closing
// the app loses at most the game in progress; the rest continue next time.
import { Engine, standalone } from './engine.js';
import { analyseGame, bookMoves } from './analysis.js';

export const canSync = standalone && 'indexedDB' in window;
export const sync = { state: 'idle', text: '', pending: 0 }; // idle | busy | error
const listeners = new Set();
export const onSync = fn => listeners.add(fn);
const set = s => { Object.assign(sync, s); listeners.forEach(f => f()); };

let ctx = null, book = null, onGame = () => {};
const API = 'https://api.chess.com/pub/player/';
// Engines side by side: half the cores, 3 at most, to leave the phone responsive and cool.
const ENGINES = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 2) >> 1));
const CHECKED = 'cc-last-check';

let dbp = null;
const open = () => dbp ||= new Promise((res, rej) => {
  const r = indexedDB.open('chess-coach-games', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('pending', { keyPath: 'uuid' }); r.result.createObjectStore('done', { keyPath: 'id' }); };
  r.onsuccess = () => res(r.result); r.onerror = () => { dbp = null; rej(r.error); };
});
const tx = async (stores, mode, fn) => {
  const t = (await open()).transaction(stores, mode), out = fn(t);
  return new Promise((res, rej) => { t.oncomplete = () => res(out?.result); t.onerror = t.onabort = () => rej(t.error || new Error('Storage is full')); });
};
const all = store => tx([store], 'readonly', t => t.objectStore(store).getAll());

function merge({ game, puzzles }) {
  if (ctx.games.some(g => g.id === game.id)) return false;
  const at = (list, before) => { const i = list.findIndex(before); return i < 0 ? list.length : i; };
  ctx.games.splice(at(ctx.games, g => g.end < game.end), 0, game);
  ctx.puzzles.splice(at(ctx.puzzles, p => p.date <= game.date), 0, ...puzzles);
  return true;
}

// Add games analysed earlier on this device to the published ones. Call before the views mount.
export async function initSync(context, gameAdded) {
  ctx = context; onGame = gameAdded;
  if (!canSync) return;
  try {
    const published = new Set(ctx.games.map(g => g.id)), done = await all('done');
    done.filter(d => !published.has(d.id)).forEach(merge);
    // games that a later publish now includes don't need their copy here
    const old = done.filter(d => published.has(d.id));
    if (old.length) await tx(['done'], 'readwrite', t => { old.forEach(d => t.objectStore('done').delete(d.id)); });
    sync.pending = (await all('pending')).length;
  } catch (err) { /* storage unavailable: published games still work */ }
}

export function lastChecked() {
  let t = 0; try { t = +localStorage.getItem(CHECKED) || 0; } catch (err) { /* ignore */ }
  return t ? new Date(t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '';
}

async function get(url) {
  let r;
  try { r = await fetch(url, { cache: 'no-cache' }); } catch (err) { throw new Error("Couldn't reach Chess.com. Check your connection and try again."); }
  if (!r.ok) throw new Error(r.status === 429 ? 'Chess.com is busy. Try again in a minute.' : `Chess.com answered with an error (${r.status}). Try again later.`);
  return r.json();
}

// Download games we don't have, from the month of the newest known game onwards.
async function download(user) {
  const waiting = await all('pending'), known = new Set([...ctx.games.map(g => g.id), ...waiting.map(g => g.uuid)]);
  const newest = Math.max(0, ...ctx.games.map(g => g.end), ...waiting.map(g => g.end_time));
  const from = new Date((newest - 2 * 86400) * 1000).toISOString().slice(0, 7).replace('-', '/'); // 2 days back: month edges depend on the time zone
  const { archives } = await get(API + user + '/games/archives'), fresh = [];
  for (const url of archives.filter(u => u.split('/').slice(-2).join('/') >= from)) {
    for (const g of (await get(url)).games) {
      if (g.rules !== 'chess' || !g.pgn || known.has(g.uuid)) continue;
      known.add(g.uuid); fresh.push(g);
    }
  }
  if (fresh.length) await tx(['pending'], 'readwrite', t => { fresh.forEach(g => t.objectStore('pending').put(g)); });
  try { localStorage.setItem(CHECKED, Date.now()); } catch (err) { /* ignore */ }
}

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

// fetchNew = false only finishes games downloaded earlier.
export async function checkGames({ fetchNew = true } = {}) {
  if (!canSync || sync.state === 'busy') return;
  let engines = [], lock = null, added = 0, mistakes = 0, failed = 0;
  const awake = async () => { try { if (document.visibilityState === 'visible') lock = await navigator.wakeLock?.request('screen'); } catch (err) { /* not supported or refused */ } };
  document.addEventListener('visibilitychange', awake);
  try {
    set({ state: 'busy', text: fetchNew ? 'Checking Chess.com…' : 'Continuing…' });
    navigator.storage?.persist?.().catch(() => {});
    const user = ctx.meta.user;
    if (fetchNew) await download(user);
    const todo = (await all('pending')).sort((a, b) => b.end_time - a.end_time);
    sync.pending = todo.length;
    if (todo.length) {
      await awake();
      book ||= bookMoves(ctx.openings); engines = Array.from({ length: ENGINES }, () => new Engine());
      for (const [i, raw] of todo.entries()) {
        const label = `Analysing game ${i + 1} of ${todo.length}`;
        set({ text: `${label}…` });
        let r;
        try { r = await analyseGame(raw, user, book, engines, f => set({ text: `${label}: ${Math.round(100 * f)}%` })); }
        catch (err) {
          if (engines.some(e => !e.boot)) throw err; // Stockfish itself is gone: keep the rest for later
          failed++; console.error(raw.url, err); continue; // stays in `pending` and is tried again next time
        }
        await tx(['pending', 'done'], 'readwrite', t => { t.objectStore('done').put({ id: raw.uuid, end: raw.end_time, ...r }); t.objectStore('pending').delete(raw.uuid); });
        sync.pending--;
        if (merge(r)) { added++; mistakes += Object.keys(r.game.mistakes).length; onGame(r.game); }
      }
    }
    set({ state: failed ? 'error' : 'idle', text: (added ? `${plural(added, 'new game')} added, with ${plural(mistakes, 'mistake')} to look at.` : failed ? '' : 'No new games since last time.') + (failed ? ` ${plural(failed, 'game')} couldn't be analysed.` : '') });
  } catch (err) {
    set({ state: 'error', text: `${added ? `${plural(added, 'new game')} added, then: ` : ''}${err.message}` });
  } finally {
    engines.forEach(e => e.stop()); document.removeEventListener('visibilitychange', awake); lock?.release?.().catch(() => {});
  }
}
