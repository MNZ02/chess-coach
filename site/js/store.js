// Training progress: one record per item (opening line, puzzle, endgame), spaced
// repetition in Leitner boxes, plus one record per day for the streak.
// Saved to the person's private db area when available, else to this browser.
import { withTimeout, today } from './util.js';

const DAYS = [0, 1, 3, 7, 14, 30, 60];
const LS = 'chess-coach-progress-v1';
let db = null, uid = null;
export const progress = {};          // id -> record
export const store = { mode: 'local', ready: false };
const listeners = new Set();
export const onProgress = fn => listeners.add(fn);
const emit = () => listeners.forEach(f => f());

const key = id => id.replace(/[^A-Za-z0-9_.-]/g, '_');

export async function initStore() {
  try {
    const c = window.claude;
    if (c && c.use) {
      const [d, u] = await Promise.all([withTimeout(c.use('db'), 15000), withTimeout(c.use('user'), 15000)]);
      if (d && u) {
        const id = await withTimeout(u.id(), 10000);
        if (id) {
          const snap = await withTimeout(d.collection('data/users/' + id).get(), 10000);
          if (snap) {
            for (const s of snap.docs) { const v = s.data(); if (v && v.id) progress[v.id] = { ...v }; }
            db = d; uid = id; store.mode = 'cloud';
          }
        }
      }
    }
  } catch (err) { /* fall back to this browser */ }
  if (store.mode !== 'cloud') {
    try { Object.assign(progress, JSON.parse(localStorage.getItem(LS) || '{}')); } catch (err) { /* storage unavailable */ }
  }
  store.ready = true; emit();
}

function save(rec) {
  if (store.mode === 'cloud') {
    db.doc('data/users/' + uid + '/' + key(rec.id)).set(rec).catch(() => {});
  } else {
    try { localStorage.setItem(LS, JSON.stringify(progress)); } catch (err) { /* ignore */ }
  }
}

// Record an attempt. ok = solved without help.
export function record(id, ok, kind) {
  const now = Date.now();
  const r = progress[id] ? { ...progress[id] } : { id, kind, box: 0, seen: 0, right: 0, wrong: 0 };
  r.seen++; r.last = now;
  if (ok) { r.right++; r.box = Math.min(DAYS.length - 1, r.box + 1); r.due = now + DAYS[r.box] * 864e5; }
  else { r.wrong++; r.box = 0; r.due = now + 10 * 60e3; }
  progress[id] = r; save(r);
  const d = 'day:' + today();
  const day = progress[d] ? { ...progress[d] } : { id: d, kind: 'day', done: 0, right: 0, byKind: {} };
  day.done++; if (ok) day.right++;
  day.byKind = { ...day.byKind, [kind]: (day.byKind?.[kind] || 0) + 1 };
  progress[d] = day; save(day);
  emit();
  return r;
}

export const isDue = id => { const r = progress[id]; return !!r && r.due <= Date.now(); };
export const isNew = id => !progress[id];
export const status = id => { const r = progress[id]; if (!r) return 'new'; if (r.due <= Date.now()) return 'due'; return r.box >= 4 ? 'known' : 'learning'; };

export function streak() {
  let n = 0; const d = new Date();
  const fmt = x => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  if (!progress['day:' + fmt(d)]) d.setDate(d.getDate() - 1);
  while (progress['day:' + fmt(d)]) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
export const todayStats = () => progress['day:' + today()] || { done: 0, right: 0, byKind: {} };
