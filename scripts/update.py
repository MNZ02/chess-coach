#!/usr/bin/env python3
"""Fetch new Chess.com games, analyse them with Stockfish, and build the page data.

Usage:  .venv/bin/python scripts/update.py [--user axle02] [--no-fetch] [--workers 9]

Steps
  1. fetch:   download monthly archives into data/raw/ (the latest two months are always refreshed)
  2. analyse: every standard-chess game not yet in data/cache/ is analysed (cache key = game uuid + ANALYSIS_VERSION)
  3. build:   writes site/data/games.json and site/data/puzzles.json

Opening and endgame content are built separately by content/build_openings.py and content/build_endgames.py.
"""
import argparse, datetime, glob, io, json, os, sys, time, urllib.request
from multiprocessing import Pool

import chess, chess.engine, chess.pgn

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW, CACHE, OUT = (os.path.join(ROOT, p) for p in ("data/raw", "data/cache", "site/data"))
STOCKFISH = "/opt/homebrew/bin/stockfish"
UA = "chess-coach-personal-analysis"
ANALYSIS_VERSION = 3

V = {1: 1, 2: 3, 3: 3, 4: 5, 5: 9, 6: 0}
DRAWS = {"agreed", "repetition", "stalemate", "insufficient", "50move", "timevsinsufficient"}


# ---------------------------------------------------------------- fetch
def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read()


def fetch(user):
    os.makedirs(RAW, exist_ok=True)
    archives = json.loads(get(f"https://api.chess.com/pub/player/{user}/games/archives"))["archives"]
    recent = set(archives[-2:])
    n = 0
    for url in archives:
        name = "-".join(url.rstrip("/").split("/")[-2:]) + ".json"
        path = os.path.join(RAW, name)
        if os.path.exists(path) and url not in recent:
            continue
        with open(path, "wb") as f:
            f.write(get(url))
        n += 1
        time.sleep(0.3)
    print(f"fetch: {len(archives)} months, {n} downloaded")


# ---------------------------------------------------------------- analyse
def bal(b, me):
    return sum((V[p.piece_type] if p.color == me else -V[p.piece_type]) for p in b.piece_map().values())


def sc(score, me):
    return score.pov(me).score(mate_score=10000)


def clamp(x):
    return max(-1500, min(1500, x))


def worth(n):
    n = abs(n)
    return "the queen" if n >= 8 else "a rook" if n >= 5 else "a piece" if n >= 3 else ("two pawns" if n == 2 else "a pawn")


def phase(b):
    nonpawn = sum(V[p.piece_type] for p in b.piece_map().values() if p.piece_type not in (1, 6))
    if b.fullmove_number <= 12:
        return "opening"
    return "endgame" if nonpawn <= 26 else "middlegame"


def line(board, pv):
    t = board.copy(); out = []
    for m in pv:
        s = t.san(m); t.push(m); out.append([m.uci(), s])
    return out


def analyse_game(job):
    g, user = job
    me = chess.WHITE if g["white"]["username"].lower() == user else chess.BLACK
    eng = chess.engine.SimpleEngine.popen_uci(STOCKFISH)
    eng.configure({"Threads": 1, "Hash": 64})
    p = chess.pgn.read_game(io.StringIO(g["pgn"]))
    b = p.board(); mistakes = {}; puzzles = []; san = []; uci = []; myloss = []
    for i, mv in enumerate(p.mainline_moves()):
        if b.turn == me:
            bb = b.copy(); bb.push(mv)
            if not bb.is_game_over():
                q1 = eng.analyse(b, chess.engine.Limit(depth=11)); q2 = eng.analyse(bb, chess.engine.Limit(depth=11))
                b0, a0 = sc(q1["score"], me), sc(q2["score"], me)
                myloss.append(max(0, clamp(b0) - clamp(a0)))
                if clamp(b0) - clamp(a0) >= 250 and b0 > -500 and a0 < 300:
                    d1 = eng.analyse(b, chess.engine.Limit(depth=18), multipv=5)
                    d2 = eng.analyse(bb, chess.engine.Limit(depth=17))
                    B, A = sc(d1[0]["score"], me), sc(d2["score"], me)
                    if clamp(B) - clamp(A) >= 250 and B > -500 and A < 300 and d1[0]["pv"][0] != mv:
                        best = d1[0]["pv"]; pun = d2.get("pv", [])
                        tb = b.copy(); start = bal(tb, me)
                        for m in best[:5]: tb.push(m)
                        gain = bal(tb, me) - start
                        tp = bb.copy()
                        for m in pun[:6]: tp.push(m)
                        loss = bal(tp, me) - start
                        mate = d2["score"].pov(me).is_mate() and d2["score"].pov(me).mate() < 0
                        tags = []; txt = []
                        punsan = bb.variation_san(pun[:6]) if pun else ""
                        bestsan = b.variation_san(best[:5])
                        if pun:
                            r = pun[0]; cap = bb.piece_at(r.to_square)
                            if cap and cap.color == me and cap.piece_type == 5 and loss <= -6: tags.append("Queen lost")
                            if mate: tags.append("Walks into mate")
                            f7 = chess.F7 if me == chess.BLACK else chess.F2
                            if any(m.to_square == f7 for m in pun[:3]): tags.append("f7 weakness" if me == chess.BLACK else "f2 weakness")
                            if not bb.is_capture(r):
                                t = bb.copy(); t.push(r)
                                att = [s for s in t.attacks(r.to_square) if t.piece_at(s) and t.piece_at(s).color == me and t.piece_at(s).piece_type in (2, 3, 4, 5, 6)]
                                if len(att) >= 2 and t.piece_at(r.to_square).piece_type in (1, 2, 3, 5): tags.append("Fork / double attack")
                        if mate:
                            txt.append(f"This allows checkmate: {punsan}.")
                        elif loss <= -1:
                            txt.append(f"Your opponent can answer {punsan}, and you end up {worth(loss)} down.")
                            if "Queen lost" not in tags and "Fork / double attack" not in tags and loss <= -2: tags.append("Hangs material")
                        else:
                            txt.append(f"No piece is lost straight away, but it lets your opponent take over: {punsan}.")
                        if gain >= 2 and B >= 200:
                            tags.append("Missed free material"); txt.append(f"Instead, {bestsan} wins {worth(gain)}.")
                        else:
                            txt.append(f"Better was {bestsan}.")
                        if not tags: tags.append("Positional / tactical")
                        mistakes[i] = dict(best=best[0].uci(), bestSan=b.san(best[0]), reply=pun[0].uci() if pun else None,
                                           replySan=bb.san(pun[0]) if pun else "", before=max(-99, min(99, B / 100)),
                                           after=max(-99, min(99, A / 100)), mate=bool(mate), tags=tags, text=" ".join(txt),
                                           bestLine=line(b, best[:8]), punLine=line(bb, pun[:8]))
                        # puzzle: every move within 0.5 pawns of the best one is accepted
                        accepted = [x["pv"][0].uci() for x in d1 if clamp(sc(x["score"], me)) >= clamp(B) - 50]
                        second = clamp(sc(d1[1]["score"], me)) if len(d1) > 1 else -1500
                        puzzles.append(dict(ply=i, fen=b.fen(), phase=phase(b), accepted=accepted,
                                            unique=clamp(B) - second >= 150, playedSan=b.san(mv)))
        uci.append(mv.uci()); san.append(b.san(mv)); b.push(mv)
    eng.quit()
    col = "white" if me else "black"; opp = "black" if me else "white"
    res = "W" if g[col]["result"] == "win" else ("D" if g[col]["result"] in DRAWS else "L")
    return dict(v=ANALYSIS_VERSION, id=g["uuid"], url=g["url"], end=g["end_time"], color=col, opp=g[opp]["username"],
                oppR=g[opp]["rating"], myR=g[col]["rating"], how=g[col]["result"], res=res, tc=g["time_control"],
                timeClass=g["time_class"], opening=p.headers.get("ECOUrl", "").split("/")[-1].replace("-", " "),
                san=san, uci=uci, mistakes=mistakes, puzzles=puzzles,
                acpl=round(sum(min(x, 1000) for x in myloss) / max(1, len(myloss))))


def all_games(user):
    games = []
    for f in sorted(glob.glob(os.path.join(RAW, "*.json"))):
        games += json.load(open(f))["games"]
    seen = set(); out = []
    for g in games:
        if g.get("rules") != "chess" or not g.get("pgn") or g["uuid"] in seen: continue
        if user not in (g["white"]["username"].lower(), g["black"]["username"].lower()): continue
        seen.add(g["uuid"]); out.append(g)
    return out


def cached(uuid):
    path = os.path.join(CACHE, uuid + ".json")
    if os.path.exists(path):
        d = json.load(open(path))
        if d.get("v") == ANALYSIS_VERSION: return d
    return None


def analyse(user, workers):
    os.makedirs(CACHE, exist_ok=True)
    todo = [g for g in all_games(user) if not cached(g["uuid"])]
    print(f"analyse: {len(todo)} new games")
    t = time.time()
    with Pool(workers) as pool:
        for n, r in enumerate(pool.imap_unordered(analyse_game, [(g, user) for g in todo]), 1):
            json.dump(r, open(os.path.join(CACHE, r["id"] + ".json"), "w"))
            if n % 25 == 0 or n == len(todo): print(f"  {n}/{len(todo)}  {time.time() - t:.0f}s", flush=True)


# ---------------------------------------------------------------- move grades
# Every move of both players gets a grade, in the spirit of Chess.com's Game Review
# (our own thresholds; theirs are not public). Grades are based on how much the move
# lowers the mover's winning chances, Lichess's win% formula applied to Stockfish scores.
#   B brilliant  G great  T best  E excellent  O good  K book  F forced
#   I inaccuracy  M mistake  X miss  U blunder
MOVES_VERSION = 3
MOVE_DEPTH = 14


def winpct(cp):
    import math
    return 50 + 50 * (2 / (1 + math.exp(-0.00368208 * max(-1500, min(1500, cp)))) - 1)


def book_moves():
    """(position, move) pairs from the repertoire's main and side lines count as book moves."""
    path = os.path.join(OUT, "openings.json")
    out = set()
    if not os.path.exists(path): return out
    for l in json.load(open(path))["lines"]:
        if l["kind"] == "trap": continue
        b = chess.Board()
        for s in l["moves"]:
            m = b.parse_san(s); out.add((b.epd(), m.uci())); b.push(m)
    return out


def score_of(info, board):
    """Score from the side to move, in centipawns (mate = +-10000)."""
    return info["score"].pov(board.turn).score(mate_score=10000)


POS_VERSION = 1


def position_scores(g, moves):
    """Stockfish on every position of the game, cached: [best uci, score, second score, pv uci list]."""
    path = os.path.join(CACHE, g["uuid"] + ".pos.json")
    if os.path.exists(path):
        d = json.load(open(path))
        if d.get("v") == POS_VERSION: return d["pos"]
    eng = chess.engine.SimpleEngine.popen_uci(STOCKFISH); eng.configure({"Threads": 1, "Hash": 64})
    b = chess.Board(); pos = []
    for i in range(len(moves) + 1):
        if b.is_game_over():
            pos.append([None, -10000 if b.is_checkmate() else 0, None, []])
        else:
            info = eng.analyse(b, chess.engine.Limit(depth=MOVE_DEPTH), multipv=2)
            pos.append([info[0]["pv"][0].uci(), score_of(info[0], b), score_of(info[1], b) if len(info) > 1 else None, [m.uci() for m in info[0]["pv"][:4]]])
        if i < len(moves): b.push(moves[i])
    eng.quit()
    json.dump({"v": POS_VERSION, "pos": pos}, open(path, "w"))
    return pos


def grade_game(job):
    g, book = job
    p = chess.pgn.read_game(io.StringIO(g["pgn"]))
    moves = list(p.mainline_moves())
    pos = position_scores(g, moves)
    b = p.board(); cls = []; ev = []; bm = []; drops = {True: [], False: []}; prev_drop = 0; prev_wp_before = 50
    for i, mv in enumerate(moves):
        white = b.turn == chess.WHITE
        best, s_best, s_second, _ = pos[i]
        s_played = -pos[i + 1][1]
        wb, wp = winpct(s_best), winpct(s_played)
        if mv.uci() == best: wp = wb
        drop = max(0.0, wb - wp)
        legal = b.legal_moves.count()
        bal0 = bal(b, b.turn)
        recapture = i > 0 and b.is_capture(mv) and moves[i - 1].to_square == mv.to_square and b.piece_at(mv.to_square) is not None
        after = b.copy(); after.push(mv)
        # sacrifice test: a piece (not a pawn) is given up and stays given up, both after
        # the opponent's reply plus your answer and two moves later, while you stay fine
        t = after.copy(); bals = []
        for k, u in enumerate(pos[i + 1][3][:4]):
            m = chess.Move.from_uci(u)
            if not t.is_legal(m): break
            t.push(m)
            if k % 2 == 1: bals.append(bal(t, b.turn))
        piece = b.piece_at(mv.from_square)
        reply = pos[i + 1][3][0] if pos[i + 1][3] else None
        taken = reply is not None and chess.Move.from_uci(reply).to_square == mv.to_square  # the moved piece gets taken
        sac = (len(bals) == 2 and all(x <= bal0 - 2 for x in bals) and not mv.promotion and taken
               and piece is not None and piece.piece_type not in (chess.PAWN, chess.KING) and not recapture)
        if legal == 1: c = "F"
        elif (b.epd(), mv.uci()) in book and i < 30: c = "K"
        elif drop <= 2 and sac and wp >= 45 and 30 <= wb <= 90: c = "B"
        elif mv.uci() == best and s_second is not None and wb - winpct(s_second) >= 15 and not recapture and wb < 97: c = "G"
        elif mv.uci() == best or drop <= 1: c = "T"
        elif drop <= 3: c = "E"
        elif drop <= 6: c = "O"
        elif prev_drop >= 10 and drop >= 10 and wp >= prev_wp_before - 10: c = "X"
        elif drop <= 10: c = "I"
        elif drop <= 20: c = "M"
        else: c = "U"
        cls.append(c); bm.append(best or "")
        drops[white].append(drop)
        prev_drop, prev_wp_before = drop, 100 - wb  # what the next mover had before this move
        b.push(mv)
        e = s_played if white else -s_played
        ev.append(max(-1000, min(1000, e)))
    return dict(v=MOVES_VERSION, id=g["uuid"], cls="".join(cls), ev=ev, bm=bm, acc=accuracy(ev, drops))


def accuracy(ev, drops):
    """Lichess's game accuracy: the mean of a volatility-weighted mean and a harmonic mean of move accuracies."""
    import math, statistics
    wps = [50.0] + [winpct(e) for e in ev]  # White's win% before each move and after the last
    n = len(ev); size = max(2, min(8, n // 10))
    weights = []
    for i in range(n):
        lo = max(0, min(i, len(wps) - size)); win = wps[lo:lo + size]
        weights.append(max(0.5, min(12.0, statistics.pstdev(win))))
    out = {}
    for white, key in ((True, "w"), (False, "b")):
        idx = [i for i in range(n) if (i % 2 == 0) == white]
        if not idx: out[key] = None; continue
        accs = [max(0.0, min(100.0, 103.1668 * math.exp(-0.04354 * drops[white][k]) - 3.1669)) for k in range(len(idx))]
        w = [weights[i] for i in idx]
        wmean = sum(a * x for a, x in zip(accs, w)) / sum(w)
        hmean = len(accs) / sum(1 / max(a, 1.0) for a in accs)
        out[key] = round((wmean + hmean) / 2, 1)
    return out


def graded(uuid):
    path = os.path.join(CACHE, uuid + ".moves.json")
    if os.path.exists(path):
        d = json.load(open(path))
        if d.get("v") == MOVES_VERSION: return d
    return None


def grade(user, workers):
    book = book_moves()
    todo = [g for g in all_games(user) if not graded(g["uuid"])]
    print(f"grade: {len(todo)} games to grade move by move")
    t = time.time()
    with Pool(workers) as pool:
        for n, r in enumerate(pool.imap_unordered(grade_game, [(g, book) for g in todo]), 1):
            json.dump(r, open(os.path.join(CACHE, r["id"] + ".moves.json"), "w"))
            if n % 25 == 0 or n == len(todo): print(f"  {n}/{len(todo)}  {time.time() - t:.0f}s", flush=True)


# ---------------------------------------------------------------- build
def group(color, san):
    if len(san) < 2: return "Other"
    w, b = san[0], san[1]
    if color == "black":
        if w == "e4": return "Caro-Kann" if b == "c6" else "1.e4 e5" if b == "e5" else "1.e4 other"
        return "vs 1.d4" if w == "d4" else "vs other first moves"
    if w == "e4": return "1.e4 e5" if b == "e5" else "1.e4 other"
    return "1.d4" if w == "d4" else "Other first moves"


def build(user):
    os.makedirs(OUT, exist_ok=True)
    games, puzzles = [], []
    for g in all_games(user):
        d = cached(g["uuid"])
        if not d: continue
        date = datetime.datetime.fromtimestamp(d["end"]).strftime("%Y-%m-%d")
        grp = group(d["color"], d["san"])
        games.append(dict(id=d["id"], url=d["url"], date=date, end=d["end"], color=d["color"], opp=d["opp"], oppR=d["oppR"],
                          myR=d["myR"], how=d["how"], res=d["res"], tc=d["tc"], timeClass=d["timeClass"], group=grp,
                          opening=d["opening"], acpl=d["acpl"], san=d["san"], uci=d["uci"], mistakes=d["mistakes"]))
        mv = graded(g["uuid"])
        if mv: games[-1].update(cls=mv["cls"], ev=mv["ev"], bm=mv["bm"], acc=mv["acc"])
        for p in d["puzzles"]:
            m = d["mistakes"].get(str(p["ply"])) or d["mistakes"].get(p["ply"])
            if not m or m["before"] < -2: continue  # skip positions that were already lost
            puzzles.append(dict(id=f'{d["id"][:8]}-{p["ply"]}', game=d["id"], ply=p["ply"], url=d["url"], date=date,
                                color=d["color"], fen=p["fen"], phase=p["phase"], unique=p["unique"], accepted=p["accepted"],
                                best=m["best"], bestSan=m["bestSan"], playedSan=p["playedSan"], before=m["before"],
                                after=m["after"], tags=m["tags"], text=m["text"], line=m["bestLine"]))
    games.sort(key=lambda x: -x["end"])
    puzzles.sort(key=lambda x: x["date"], reverse=True)
    meta = dict(user=user, built=datetime.datetime.now().strftime("%Y-%m-%d %H:%M"), games=len(games), puzzles=len(puzzles))
    json.dump(dict(meta=meta, games=games), open(os.path.join(OUT, "games.json"), "w"), separators=(",", ":"))
    json.dump(dict(meta=meta, puzzles=puzzles), open(os.path.join(OUT, "puzzles.json"), "w"), separators=(",", ":"))
    from collections import Counter
    print(f"build: {len(games)} games, {len(puzzles)} puzzles", dict(Counter(p["phase"] for p in puzzles)))


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--user", default="axle02")
    ap.add_argument("--no-fetch", action="store_true")
    ap.add_argument("--workers", type=int, default=max(1, (os.cpu_count() or 2) - 1))
    a = ap.parse_args()
    user = a.user.lower()
    if not a.no_fetch: fetch(user)
    analyse(user, a.workers)
    grade(user, a.workers)
    build(user)
