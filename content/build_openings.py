#!/usr/bin/env python3
"""Opening repertoire for the chess-coach site.

All lines live below as Python data. Running this script:
  1. checks every line is legal (python-chess),
  2. checks every student move in "main"/"side" lines with Stockfish
     (flags anything more than 0.6 pawns worse than the engine's best move),
  3. checks that every "trap" line ends clearly winning (>= +3 or mate)
     for the side that springs the trap,
  4. checks notes (every student move has one, keys are valid),
  5. checks the tree: one student answer per position across main/side lines,
  6. checks ids are unique and chapters exist,
then writes ../site/data/openings.json and prints a summary.

Move text format: SAN moves separated by spaces. A note in {braces} belongs
to the move just before it.

Usage:
  .venv/bin/python content/build_openings.py            # full check + write
  .venv/bin/python content/build_openings.py --no-engine # skip Stockfish
Options: --depth N (default 18), --cache PATH (JSON cache of engine results).
"""

import argparse
import json
import os
import re
import sys
from collections import Counter, defaultdict

import chess
import chess.engine

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "site", "data", "openings.json")
STOCKFISH = "/opt/homebrew/bin/stockfish"
MAX_LOSS_CP = 60      # 0.6 pawns
TRAP_MIN_CP = 300     # +3 pawns

# --------------------------------------------------------------------------
# Chapters
# --------------------------------------------------------------------------

CHAPTERS = [
    {"id": "ck-main", "side": "black", "title": "Caro-Kann: main lines",
     "summary": "Against 1.e4 you play 1...c6 and 2...d5. Your light-squared bishop comes out to f5 (or g4) before you play ...e6, then you develop with ...Nd7, ...Ngf6 and castle. Solid first, active second."},
    {"id": "ck-side", "side": "black", "title": "Caro-Kann: White's other second moves",
     "summary": "What to do when White doesn't play 2.d4. The answer is almost always the same: ...d5 to hit e4, then normal development. Early queen moves and Bc4 aimed at f7 are met calmly by blocking or attacking the attackers."},
    {"id": "qp-d4", "side": "black", "title": "Against 1.d4: Slav and ...d5 setups",
     "summary": "Against 1.d4 you play ...d5, and against 2.c4 you add ...c6 (the Slav). Against the London, Colle and other quiet systems you use the same setup: ...Nf6, ...Bf5 before ...e6, then ...Nbd7, ...Bd6 and castle."},
    {"id": "qp-other", "side": "black", "title": "Against 1.e3, 1.Nf3, 1.c4 and other first moves",
     "summary": "Same plan against everything: ...d5, ...Nf6, ...c6, ...Bf5 and ...e6. You will often get a comfortable position. The work is to keep it: check what each White move attacks, and keep your pieces protected."},
    {"id": "it-main", "side": "white", "title": "Italian Game (1.e4 e5 2.Nf3 Nc6 3.Bc4)",
     "summary": "You play the slow Italian: c3, d3, castle, Re1, then Nbd2-f1-g3 and a4/Bb3. Build first, attack later. Watch out for Black's tricks against f2 and for pins on your f3 knight."},
    {"id": "e4-e5-other", "side": "white", "title": "1.e4 e5 2.Nf3: Black's other second moves",
     "summary": "Black doesn't always play 2...Nc6. Against the Philidor, Petroff, early queen moves and gambits, keep it simple: take the centre, develop with tempo, and grab material only when it is really free."},
    {"id": "e4-other", "side": "white", "title": "1.e4: Black's other first moves",
     "summary": "Simple, consistent answers: 2.c3 against the Sicilian, the Advance (3.e5) against the French and Caro-Kann, 3.Nc3 against the Scandinavian, and a classical centre (d4, Nc3, Nf3, Be2) against the rest."},
    {"id": "traps-black", "side": "black", "title": "Traps to know as Black",
     "summary": "Short lines where one natural-looking move loses on the spot. Some you spring, some you must avoid. Learn the pattern, not just the moves."},
    {"id": "traps-white", "side": "white", "title": "Traps to know as White",
     "summary": "Classic traps in 1.e4 e5 positions: some win material for you, some are traps Black sets for you. Learn to recognise them over the board."},
]

# --------------------------------------------------------------------------
# Lines
# --------------------------------------------------------------------------

LINES = []


def L(id, chapter, kind, name, text, plan, springer=None):
    """springer: for trap lines, the colour ("white"/"black") that wins."""
    LINES.append(dict(id=id, chapter=chapter, kind=kind, name=name,
                      text=text, plan=plan, springer=springer))


# ===================== Black: Caro-Kann main lines =========================

L("ck-advance-nf3", "ck-main", "main", "Advance Variation: 3.e5 Bf5 4.Nf3", """
e4
c6 {This is the Caro-Kann. ...c6 prepares ...d5, so you fight for the centre and your light-squared bishop stays free.}
d4
d5 {Attack the e4 pawn. This is the key idea of the whole opening.}
e5 {The Advance Variation. White grabs space and locks the centre.}
Bf5 {Bring the light-squared bishop out now, before ...e6. Once ...e6 is played, this bishop would be stuck behind your own pawns.}
Nf3
e6 {Now ...e6 is safe. It supports d5 and opens the way for your other bishop.}
Be2
c5 {Hit White's pawn chain from the side. In this structure ...c5 is your main way to fight back.}
O-O
Nc6 {Develop and add a second attacker on d4.}
c3 {White protects d4 with a pawn.}
cxd4 {Swap on d4. This opens the c-file for your rook later.}
cxd4
Nge7 {The f6 square is covered by the e5 pawn, so this knight goes to e7 instead.}
Nc3
Nc8 {Looks odd, but the knight is heading for b6, where it watches c4 and d5. It also frees e7 for your bishop.}
""", "Finish development with ...Be7 and ...O-O, then use the open c-file (...Rc8) and keep pressure on d4. White's e5 pawn takes space but can't move forward easily. Keep an eye on b7: White's queen likes to attack it from b3.")

L("ck-advance-bd3", "ck-main", "main", "Advance Variation: 3.e5 Bf5 4.Bd3", """
e4
c6 {The Caro-Kann: prepare ...d5 with a pawn behind it.}
d4
d5 {Attack e4.}
e5
Bf5 {Bishop out before ...e6, as always in the Advance.}
Bd3 {White offers a trade of light-squared bishops.}
Bxd3 {Take it. Trading off White's attacking bishop is good for you.}
Qxd3
e6 {The usual structure: e6 supports d5 and lets your dark-squared bishop out.}
Nf3
c5 {Hit d4. This is Black's main plan against the Advance.}
O-O
Nc6 {Another attacker on d4.}
c3
Qb6 {The queen joins the attack on d4 and also looks at b2. Now d4 is attacked three times.}
""", "Keep piling up on d4 with ...Nge7 and ...Nf5. Castle short once your pieces are out. If White ever stops defending d4, take it. Develop first, chase pawns second.")

L("ck-classical", "ck-main", "main", "Classical: 3.Nc3 dxe4 4.Nxe4 Bf5", """
e4
c6 {Prepare ...d5.}
d4
d5 {Attack e4.}
Nc3 {White defends e4 with a knight.}
dxe4 {Take the pawn. White takes back with the knight, and you get free development.}
Nxe4
Bf5 {Develop the bishop with a threat: it attacks the knight on e4.}
Ng3 {The knight steps away and attacks your bishop.}
Bg6 {Retreat to g6. The bishop is safe and stays on its good diagonal.}
h4 {White threatens h5, which would trap your bishop. Always watch for this.}
h6 {Give the bishop an escape square on h7. Now h5 can be met by ...Bh7.}
Nf3
Nd7 {Develop the knight to d7. It controls e5, so White's knight can't jump there.}
h5 {White pushes again and attacks the bishop.}
Bh7 {Step back to h7, the square you prepared.}
Bd3 {White offers to trade bishops.}
Bxd3 {Trade. White's bishop was aiming at your king side.}
Qxd3
e6 {Now the familiar setup: ...e6, then ...Ngf6, ...Be7 or ...Bd6, and castle.}
""", "Finish with ...Ngf6 and ...Be7 (or ...Qc7 and ...Bd6), then castle. White often castles queenside here; then you can castle kingside and play ...c5 to open lines. Your position has no weaknesses: develop, trade when it suits you, and play calmly.")

L("ck-nd2", "ck-main", "main", "3.Nd2 dxe4 4.Nxe4 Bf5 5.Ng3 Bg6 6.Nf3", """
e4
c6 {Prepare ...d5.}
d4
d5 {Attack e4.}
Nd2 {White defends e4 with the other knight. You play exactly as against 3.Nc3.}
dxe4 {Take the pawn.}
Nxe4
Bf5 {Develop with a threat on the e4 knight.}
Ng3
Bg6 {Retreat but stay on the good diagonal.}
Nf3
Nd7 {Develop. The knight on d7 supports ...Ngf6 and later ...c5 or ...e5.}
Bd3 {A bishop trade offer.}
Bxd3 {Take it. One fewer attacker near your king.}
Qxd3
e6 {Solid: support the centre and open the f8 bishop.}
O-O
Ngf6 {The second knight comes out. If White swaps on f6 you can take back with the d7 knight.}
""", "Next play ...Be7 and ...O-O, then ...Qc7 and ...c5 (or ...e5) to free your game. Before each move, check that none of your pieces is loose when White trades on f6.")

L("ck-exchange", "ck-main", "main", "Exchange Variation: 3.exd5 cxd5 4.Bd3", """
e4
c6 {Prepare ...d5.}
d4
d5 {Attack e4.}
exd5 {The Exchange Variation.}
cxd5 {Take back with the c-pawn. You keep a pawn in the centre and the c-file opens for your rook.}
Bd3 {This bishop covers f5, so ...Bf5 would just let White trade it off. Your bishop will go to g4 instead.}
Nc6 {Develop and attack d4.}
c3
Nf6 {Develop the other knight. It protects d5 and h7.}
Bf4
Bg4 {Your bishop comes out actively and attacks the queen on d1.}
Qb3 {The queen leaves with a threat: it attacks b7, which is unprotected.}
Qd7 {Protect b7. Don't give White a free pawn.}
Nd2
e6 {Open the path for the dark-squared bishop.}
Ngf3
Bd6 {Offer to trade dark-squared bishops. White's Bf4 is one of their best pieces.}
""", "Castle short, then play on the queenside: ...Rab8 and ...b5-b4 (the 'minority attack') to create weak pawns in White's camp. Your bishop on g4 can take the f3 knight when that helps.")

L("ck-panov", "ck-main", "main", "Panov Attack: 3.exd5 cxd5 4.c4", """
e4
c6 {Prepare ...d5.}
d4
d5 {Attack e4.}
exd5
cxd5 {Take back with the c-pawn.}
c4 {The Panov. White attacks d5 again and wants open, active play.}
Nf6 {Defend d5 with a developing move.}
Nc3
e6 {Support d5 with a pawn and open the bishop.}
Nf3
Be7 {Develop and get ready to castle.}
cxd5 {White releases the tension.}
Nxd5 {Take back with the knight. It sits on a strong square in front of White's d-pawn.}
Bd3
Nc6 {Develop and attack d4.}
O-O
O-O {King safe. You are fully developed.}
""", "White's d4 pawn is now 'isolated': no pawns next to it can protect it. Keep a piece on d5 to block it, trade pieces, and attack d4 with ...Nf6, ...Qb6 or ...Qd6 and ...Rd8. The more pieces are traded, the weaker that pawn gets.")

L("ck-fantasy", "ck-main", "main", "Fantasy Variation: 3.f3 e6", """
e4
c6 {Prepare ...d5.}
d4
d5 {Attack e4.}
f3 {The Fantasy Variation. White props up e4 with a pawn and wants a big centre.}
e6 {A safe answer: support d5 and open the dark-squared bishop.}
Nc3
Bb4 {Pin the c3 knight to White's king. Now the knight can't really defend e4.}
Be3
dxe4 {Take on e4. The pinned knight can't take back.}
fxe4
Nf6 {Attack e4 again while developing.}
Bd3 {White defends e4.}
Nbd7 {Develop and prepare ...e5.}
Nf3
e5 {Strike at d4. White's king is still in the centre, so opening lines helps you.}
""", "Castle short next. White's f-pawn is gone, so their king is weak on the e1-h4 diagonal: watch for ...Qh4+ or ...Ng4 ideas. Open the centre with ...exd4 when it helps your pieces.")

# ===================== Black: Caro-Kann sidelines ==========================

L("ck-two-knights", "ck-side", "main", "Two Knights: 2.Nc3 d5 3.Nf3 Bg4", """
e4
c6 {Caro-Kann.}
Nc3 {White develops a knight instead of playing d4.}
d5 {Same idea as always: challenge e4.}
Nf3 {The Two Knights Variation.}
Bg4 {Pin the f3 knight to the queen on d1.}
h3 {White asks the bishop what it wants to do.}
Bxf3 {Trade bishop for knight. Simple and solid.}
Qxf3
e6 {Support d5 and get ready to develop the f8 bishop.}
d3
Nd7 {Develop the knight to d7 first, so a later e5 by White can't chase your f6 knight away.}
Be2
Ngf6 {Second knight out.}
O-O
Be7 {Develop and castle next move.}
""", "Castle short, then play ...Qc7 and ...e5 to take your share of the centre. White has two bishops, which like open positions, so keep the centre fairly closed. If White plays 3.exd5 instead, take back with ...cxd5 and develop normally.")

L("ck-bc4", "ck-side", "side", "2.Bc4 d5 3.Bb3 dxe4 4.Qh5 (Scholar's Mate try)", """
e4
c6 {Caro-Kann.}
Bc4 {White points the bishop at f7, your weakest square. Often the start of a Scholar's Mate try.}
d5 {Calmly attack the bishop and the e4 pawn at the same time.}
Bb3 {The bishop keeps aiming at f7 from b3.}
dxe4 {Take the free pawn in the centre.}
Qh5 {Now queen and bishop both hit f7. If you ignore it, Qxf7+ wins a pawn and drags your king into the open.}
e6 {Block the bishop's line to f7. Now f7 is attacked once and defended by your king. Don't play 4...Nf6?? here: 5.Qxf7+ wins.}
Nc3
Nf6 {Now develop with tempo: the knight attacks the queen.}
Qe2 {The queen retreats and attacks your e4 pawn.}
Nbd7 {Develop the other knight. White can win back the pawn, but you are well developed.}
Nxe4
Nxe4 {Trade knights.}
Qxe4
Nf6 {Bring the knight back with tempo on the queen. It also guards your king side.}
""", "Develop with ...Be7 or ...Bd6 and castle short. Later ...c5 or ...b5 gives you space. The lesson: when White aims queen and bishop at f7, block the line with ...e6, then develop with tempo by attacking the queen. If 3.exd5 cxd5 4.Bb5+, block with ...Bd7 or ...Nc6.")

L("ck-d3", "ck-side", "side", "2.d3 d5 3.Nd2 e5", """
e4
c6 {Caro-Kann.}
d3 {A quiet setup. White often follows with Nd2, g3 and Bg2.}
d5 {Challenge e4 as usual.}
Nd2
e5 {White isn't using the d4 square, so you can take the centre with both pawns.}
Ngf3
Bd6 {Develop the bishop where it protects e5.}
g3
Nf6 {Develop.}
Bg2
O-O {King safe.}
O-O
Re8 {The rook supports e5 and takes the e-file.}
""", "You have a nice centre. Develop with ...Nbd7 and ...Bc7 or ...a5, and keep e5 protected. If White plays exd5, take back with ...cxd5 to keep two central pawns.")

L("ck-c4", "ck-side", "side", "2.c4 d5 3.exd5 cxd5 4.cxd5 Nf6", """
e4
c6 {Caro-Kann.}
c4 {White tries to stop ...d5. You play it anyway.}
d5 {Challenge the centre.}
exd5
cxd5 {Take back.}
cxd5 {White takes again. The pawn on d5 is now White's.}
Nf6 {Don't take back with the queen: Nc3 would chase her. Develop first; the knight takes on d5 next.}
Nc3
Nxd5 {Win the pawn back.}
Nf3
Nc6 {Develop.}
Bb5 {White pins your c6 knight to your king.}
e6 {Open the bishop's path so you can castle.}
O-O
Be7 {Ready to castle.}
""", "Castle short, then ...Bd7 to break the pin. The position is open and equal. If White plays d4 later, it becomes like the Panov: block the d-pawn on d5 and attack it.")

L("ck-qh5", "ck-side", "side", "Early queen: 2.Qh5 d5", """
e4
c6 {Caro-Kann.}
Qh5 {An early queen move. It looks scary, but the queen can be chased and you gain time.}
d5 {Ignore the queen and take the centre. f7 is defended by your king and only attacked once.}
exd5
cxd5 {Take back.}
Bb5+ {Check.}
Nc6 {Block with a developing move.}
Nf3
Nf6 {Develop with tempo: the knight attacks the queen.}
Qh4
e6 {Open the bishop and keep d5 solid.}
O-O
Bd6 {Develop, and castle next move.}
""", "Castle short, then ...Bd7 or ...a6 to deal with the pin, and ...Qc7. Whenever White brings the queen out early, keep developing and attack it with your pieces. Same idea against 2.Qf3: play ...d5, then ...Nf6 and ...e6.")

L("ck-e5", "ck-side", "side", "2.e5 d5 3.exd6 (en passant)", """
e4
c6 {Caro-Kann.}
e5 {White pushes early. The pawn can become a target.}
d5 {Play ...d5 anyway. If White plays 3.d4, it's the Advance Variation and you play ...Bf5.}
exd6 {En passant: a pawn that just moved two squares past an enemy pawn can be taken as if it moved one. White uses that rule here.}
exd6 {Take back with the e-pawn. This opens lines for your bishop and queen.}
d4
Nf6 {Develop.}
Nf3
Be7 {Simple development. ...Bd6 is also fine.}
Bd3
O-O {King safe.}
O-O
Bg4 {Develop the last minor piece and pin the f3 knight to the queen.}
""", "Next ...Nbd7, ...Re8 and ...Qc7. Your pieces come out easily. If White puts a rook on the e-file, put one there too.")

L("ck-bd3", "ck-side", "side", "2.d4 d5 3.Bd3 dxe4 4.Bxe4 Nf6", """
e4
c6 {Caro-Kann.}
d4
d5 {Attack e4.}
Bd3 {White defends e4 with the bishop instead of a knight.}
dxe4 {Take the pawn. The bishop has to take back.}
Bxe4
Nf6 {Attack the bishop while developing.}
Bd3 {The bishop retreats, but now nothing protects d4.}
Qxd4 {Free pawn! Always ask: is anything undefended? After Bd3, nobody guards d4.}
Nf3 {White attacks your queen.}
Qd8 {Go home safely. d8 is out of reach and still watches the d-file.}
O-O
Bg4 {Develop with a pin on the f3 knight.}
""", "You are a pawn up. Play ...e6, ...Nbd7, ...Be7 and castle. When ahead in material, develop and trade pieces; don't let White's lead in development turn into an attack. If White plays 5.Bf3 instead, develop with ...Nbd7 and ...e5.")

# ===================== Black: against 1.d4 =================================

L("slav-main", "qp-d4", "main", "Slav: 3.Nf3 Nf6 4.Nc3 dxc4 5.a4 Bf5", """
d4
d5 {Take your share of the centre. Against every quiet first move you start with ...d5.}
c4 {The Queen's Gambit. White offers a pawn to pull your d-pawn away from the centre.}
c6 {The Slav. ...c6 protects d5 with a pawn, and your light-squared bishop stays free for ...Bf5, just like in the Caro-Kann.}
Nf3
Nf6 {Develop and guard d5 again.}
Nc3
dxc4 {Now take on c4. White will win the pawn back, but meanwhile you get ...Bf5 in with no trouble.}
a4 {White stops ...b5, which would hold on to the pawn.}
Bf5 {Bishop out before ...e6, same as the Caro-Kann.}
e3
e6 {Now ...e6 opens the dark-squared bishop.}
Bxc4 {White wins the pawn back.}
Bb4 {Develop with a pin: the c3 knight is pinned to White's king and can't support e4.}
O-O
Nbd7 {Develop the last minor piece.}
Qe2 {White prepares e4.}
O-O {King safe. Your development is complete.}
""", "White wants to play e4. Meet it with ...Bg6 and keep your pieces active; ...Bxc3 or ...Ne4 can be useful. Put rooks on c8 and d8 or e8. When White pushes e4, have a piece ready to hit it.")

L("slav-e3", "qp-d4", "main", "Slav: 3.Nf3 Nf6 4.e3 Bf5", """
d4
d5 {Centre.}
c4
c6 {The Slav: protect d5 and keep the c8 bishop free.}
Nf3
Nf6 {Develop and guard d5.}
e3 {White blocks in their own dark-squared bishop. Your light bishop can come out freely.}
Bf5 {Bishop out before ...e6.}
Nc3
e6 {Support d5 and open the f8 bishop.}
Nh4 {White chases the bishop to win the 'bishop pair'.}
Bg6 {Step back to g6 and stay on the diagonal. If White takes, you take back toward the centre.}
Nxg6
hxg6 {Take back with the h-pawn. It opens the h-file for your rook and your pawns stay solid.}
Bd3
Nbd7 {Develop.}
O-O
Bd6 {The bishop's best square, aimed at White's king side.}
""", "Castle and play ...Qe7, then ...dxc4 and ...e5 to free your position. The open h-file can help your rook. If White's queen goes to b3, check whether b7 needs protection (...Qb6 or ...Qc7).")

L("slav-exchange", "qp-d4", "side", "Exchange Slav: 3.cxd5 cxd5", """
d4
d5 {Centre.}
c4
c6 {The Slav.}
cxd5 {The Exchange Slav. The position becomes symmetrical and quiet.}
cxd5 {Take back with the c-pawn to keep a pawn on d5.}
Nc3
Nf6 {Develop.}
Bf4
Nc6 {Develop, adding pressure on d4.}
e3
Bf5 {Bishop out before ...e6, the same rule as always.}
Nf3
e6 {Now open the f8 bishop.}
Bb5 {White pins your c6 knight to your king.}
Nd7 {Stops White's knight from jumping to e5 to attack your pinned knight.}
Qa4 {White adds pressure on c6.}
Qb6 {Protect c6 and attack b2.}
""", "Castle short next and use the c-file. Symmetrical positions are decided by small things: develop fully, put a rook on c8, and don't grab pawns while your pieces are undeveloped.")

L("london-nf3", "qp-d4", "main", "London System: 2.Bf4 Nf6 3.e3 Bf5 4.Nf3", """
d4
d5 {Centre.}
Bf4 {The London System. White wants a fixed setup: Bf4, e3, Nf3, Bd3, c3.}
Nf6 {Develop. You will mirror part of White's setup.}
e3
Bf5 {Bishop out before ...e6, the same plan as against everything else.}
Nf3
e6 {Support d5 and open the f8 bishop.}
Bd3 {White offers a bishop trade.}
Bxd3 {Trade. One fewer White attacking piece.}
Qxd3
Bd6 {Offer to trade White's other bishop too. The Bf4 is White's best piece in the London.}
Bxd6
Qxd6 {Take back with the queen.}
O-O
O-O {King safe.}
Nbd2
c5 {Hit the centre from the side. It gives your pieces room and opens the c-file.}
""", "Play ...Nc6 and ...Rc8 next, and think about ...cxd4 to open lines. With the bishops gone, the game is about knights and rooks: keep every piece protected and check every move for loose pieces.")

L("london-c4", "qp-d4", "side", "London System: 4.c4 e6 5.Qb3 Nc6", """
d4
d5 {Centre.}
Bf4
Nf6 {Develop.}
e3
Bf5 {Bishop out before ...e6.}
c4 {White hits d5 and opens a path for Qb3.}
e6 {Defend d5 and open your f8 bishop.}
Qb3 {The queen attacks b7. Your bishop has left c8, so b7 is unprotected.}
Nc6 {Counter-attack instead of defending. If 6.Qxb7?, then 6...Nb4! threatens ...Nc2+ (forking king and rook) and ...Rb8 to trap the queen.}
Nc3
Bb4 {Pin the c3 knight and develop. Now you can castle.}
Nf3
O-O {King safe, and you are ahead in development.}
""", "Look for ...Na5 to hit the queen and the c4 pawn, or ...Ne4 to add pressure on the pinned knight. Don't grab pawns until your king is safe and your rooks are connected.")

L("colle", "qp-d4", "main", "Colle System: 2.Nf3 Nf6 3.e3 Bf5", """
d4
d5 {Centre.}
Nf3
Nf6 {Develop. If White plays 3.c4, answer 3...c6 and you are in the Slav.}
e3 {The Colle System: e3, Bd3, O-O, Nbd2 and then e4.}
Bf5 {Put the bishop on f5 before White's Bd3 can stop it.}
Bd3
Bxd3 {Trade off White's best attacking piece.}
Qxd3
e6 {Support d5 and open the f8 bishop.}
O-O
Nbd7 {Develop. This knight supports e5 and backs up the f6 knight.}
Nbd2
Bd6 {Natural square, aimed at h2.}
e4 {White's planned central push.}
dxe4 {Take, so White doesn't get a big centre with e5 next.}
Nxe4
Nxe4 {Trade knights.}
Qxe4
c6 {White's queen now looks at b7. ...c6 blocks that line. Remember this pattern!}
""", "Next ...Qc7 and ...O-O, then ...Nf6 to chase the queen. The position is balanced and simple. White's d4 pawn is their only central pawn; challenge it later with ...c5 or ...e5.")

L("veresov", "qp-d4", "side", "Veresov: 2.Nc3 Nf6 3.Bg5 c6", """
d4
d5 {Centre.}
Nc3 {White puts the knight in front of the c-pawn. Usually followed by Bg5 or Bf4.}
Nf6 {Develop.}
Bg5 {The Veresov. The bishop attacks your f6 knight. It's not a pin yet: your e7 pawn stands between the bishop and your queen.}
c6 {Solid: protect d5. Here ...Bf5 is less good, because after ...e6 the Bg5 would pin your knight (see the traps chapter).}
e3
Nbd7 {Develop. Now if White ever takes on f6, you can take back with a knight.}
Nf3
h6 {Ask the bishop: take on f6 or retreat.}
Bh4
e6 {Now your f6 knight IS pinned to your queen. That's fine as long as you don't move the knight.}
Bd3
Be7 {This breaks the pin. The f6 knight is free again.}
O-O
O-O {King safe.}
""", "Play ...c5 or ...b5 for space on the queenside, and ...Qc7. Whenever a White bishop sits on g5 or h4 and your e-pawn has moved, ask: is my f6 knight pinned to my queen? If yes, don't move it.")

L("jobava", "qp-d4", "side", "Jobava London: 2.Nc3 Nf6 3.Bf4 e6", """
d4
d5 {Centre.}
Nc3
Nf6 {Develop.}
Bf4 {The Jobava London. White's knight and bishop team up against c7.}
e6 {Open the bishop's path and get ready to castle.}
Nb5 {Threat! Nxc7+ would fork your king and the a8 rook, with the Bf4 backing it up.}
Na6 {Defend c7 with the knight.}
e3
c6 {Kick the knight back.}
Nc3
Qb6 {The queen attacks b2, which is unprotected.}
Rb1 {White guards b2 with the rook.}
c5 {Hit the centre. Your pieces get more room.}
Nf3
Be7 {Develop, then castle.}
""", "Castle short, bring the a6 knight back into play via c7, and keep pressure on d4. In every Jobava London, check c7 each move: if a White knight can land on b5, is c7 covered?")

# ===================== Black: other first moves ============================

L("vs-e3", "qp-other", "main", "1.e3 d5 2.Nf3 Nf6 3.c4 c6", """
e3 {A quiet first move. White keeps options open.}
d5 {Take the centre with your d-pawn, as always.}
Nf3
Nf6 {Develop.}
c4 {White hits d5.}
c6 {Support d5 with a pawn: the Slav setup.}
b3 {White prepares Bb2.}
Bf5 {Bishop out before ...e6.}
Bb2
e6 {Support d5 and open the f8 bishop.}
Be2
Nbd7 {Develop.}
O-O
Bd6 {The bishop aims at h2.}
d3
O-O {King safe. Your position is comfortable.}
""", "You are comfortable here, and many games against 1.e3 reach a position like this and then slip away. Plan: ...Qe7, ...e5 to take more centre, ...Rfe8. Before each move, check what White's last move attacks and keep every piece protected. When you are ahead, trade pieces and avoid risky pawn grabs.")

L("vs-nf3", "qp-other", "main", "1.Nf3 d5 2.g3 Nf6 3.Bg2 c6", """
Nf3
d5 {Centre.}
g3 {White plans Bg2: a 'fianchetto', the bishop on the long diagonal.}
Nf6 {Develop.}
Bg2
c6 {Blunt the Bg2: it now runs into your pawns on c6 and d5.}
O-O
Bf5 {Bishop out before ...e6.}
d3 {White prepares e4 to push your pieces around.}
e6 {Support d5 and open the f8 bishop.}
Nbd2
h6 {Give your bishop a retreat on h7, so e4 or Nh4 can't bother it.}
b3
Be7 {Develop.}
Bb2
O-O {King safe.}
""", "White often plays e4. Then keep your centre with ...Bh7, or take on e4 if it wins time. Develop with ...Nbd7, ...a5 and ...Qc7. If White is slow, ...e5 takes over the centre. If White plays 2.c4, answer 2...c6.")

L("vs-c4", "qp-other", "main", "1.c4 c6 2.Nf3 d5", """
c4 {The English Opening.}
c6 {Prepare ...d5 with a pawn behind it, the Slav idea again. If 2.e4, answer 2...d5.}
Nf3
d5 {Centre.}
e3
Nf6 {Develop.}
Nc3
e6 {Solid: with White's knight and c-pawn both aiming at d5, a strong c6-d5-e6 chain is the easiest setup.}
b3
Nbd7 {Develop.}
Bb2
Bd6 {The bishop aims at White's king side.}
Be2
O-O {King safe.}
""", "Next ...Qe7 and ...e5, or ...dxc4 followed by ...e5, to free your pieces. Your light-squared bishop stays on c8 for now; it comes out after ...e5, or via ...b6 and ...Bb7.")

L("vs-b3", "qp-other", "side", "1.b3 d5 2.Bb2 Nf6", """
b3 {The Larsen Opening. The bishop goes to b2 to watch the long diagonal.}
d5 {Centre.}
Bb2
Nf6 {Develop. This knight also blocks the Bb2's diagonal.}
e3
Bf5 {Bishop out before ...e6.}
Nf3
e6 {Support d5 and open the f8 bishop.}
Be2
h6 {Give your bishop a safe retreat on h7, in case of Nh4 or d3 and e4.}
O-O
Nbd7 {Develop.}
c4
c6 {Support d5 against the c4 attack. Your setup is complete: pawns on c6, d5 and e6.}
""", "Play ...Bd6 or ...Be7, castle, then ...Qe7 and ...e5. The Bb2 aims at your king side, so keep the f6 knight there and don't push your g-pawn without a reason.")

L("vs-d3", "qp-other", "side", "1.d3 d5 2.e4 dxe4", """
d3 {Often followed by e4 and a slow setup.}
d5 {Centre.}
e4 {White offers a pawn swap in the centre.}
dxe4 {Take. Now the queens face each other on the open d-file.}
dxe4
Qxd1+ {Trade queens with check. White's king must take and loses the right to castle.}
Kxd1
Nc6 {Develop quickly. With queens off, the side with more active pieces is better.}
Nf3
Bg4 {Develop with a pin: the f3 knight is pinned to White's king on d1.}
Be2
O-O-O+ {Castle long with check! Your rook lands on the open d-file next to White's king.}
""", "You are ahead in development and White's king is stuck in the middle. Bring the other knight to f6, the bishop to c5 or b4, and double your rooks on the d-file. Without queens, your king is a fighting piece too. If White plays 2.Nf3 instead, use the ...Nf6, ...c6, ...Bf5, ...e6 setup.")

# ===================== Black traps =========================================

L("trap-ck-nd6", "traps-black", "trap", "Avoid: 4...Nd7 5.Qe2 Ngf6?? 6.Nd6#", """
e4
c6 {Caro-Kann.}
d4
d5 {Attack e4.}
Nc3
dxe4 {Take.}
Nxe4
Nd7 {A real Caro-Kann move, but not ours: we play 4...Bf5. Here it leads to a famous trap.}
Qe2 {Looks quiet, but sets a trap. The queen now stands on the e-file, in front of your e7 pawn and king.}
Ngf6 {The natural move, and a blunder. Your e7 pawn is pinned to your king by the queen on e2, so it can't take a knight that lands on d6.}
Nd6# {Checkmate. The knight checks from d6, the e7 pawn can't take it, and your own pieces block every escape square.}
""", "Pattern: enemy queen on the e-file and your e-pawn still on e7 means that pawn can't capture. Before moving, check whether a knight can land on d6 (or f6) with check. The repertoire move 4...Bf5 avoids this whole idea.", springer="white")

L("trap-ck-scholar", "traps-black", "trap", "Spring: 2.Bc4 d5 3.Qf3?? dxc4", """
e4
c6 {Caro-Kann.}
Bc4 {White aims the bishop at f7, getting ready for a Scholar's Mate try.}
d5 {Attack the bishop and block its line to f7 at the same time.}
Qf3 {White ignores the threat and brings the queen out, hoping for Qxf7 mate.}
dxc4 {Take the free bishop. Qxf7+ is not mate now: your d5 pawn blocked the bishop, so your king just takes the queen.}
""", "When White sets up Bc4 with Qf3 or Qh5 against f7, ...d5 attacks the bishop and cuts its line to f7. Always check whether a piece that is 'attacking' you is actually hanging.", springer="black")

L("trap-bg5-pin", "traps-black", "trap", "Avoid: the Bg5 pin costs the queen", """
d4
d5 {Centre.}
Nc3
Nf6 {Develop.}
Bg5
e6 {This removes the e7 pawn's shield. Now the Bg5 pins your f6 knight to your queen on d8.}
e4
dxe4 {Take the pawn.}
Nxe4 {White now attacks the pinned f6 knight twice.}
Nd5 {The blunder: moving the pinned knight 'out of danger' uncovers your queen. 5...Be7 was correct.}
Bxd8 {White wins the queen.}
""", "Bishop on g5, your knight on f6, your queen on d8: if the e7 square is empty, the knight is pinned. Don't move it. Break the pin with ...Be7, defend f6 with ...Nbd7 or ...Be7, or ask the bishop with ...h6.", springer="white")

L("trap-jobava-c7", "traps-black", "trap", "Avoid: Jobava 4.Nb5 and the c7 fork", """
d4
d5 {Centre.}
Nc3
Nf6 {Develop.}
Bf4
e6 {Fine so far.}
Nb5 {Threat: Nxc7+, forking king and rook.}
Be7 {A natural developing move, but it ignores the threat on c7. 4...Na6 was needed.}
Nxc7+ {Fork: check, and the a8 rook is attacked.}
Qxc7 {Taking the knight loses the queen to the bishop; moving the king loses the rook. Either way you lose a lot.}
Bxc7 {White wins the queen for a knight.}
""", "Against Nc3 + Bf4, or any knight that can reach b5, check c7 every move. Cover it with ...Na6, ...c6 or ...Bd6 before doing anything else.", springer="white")

# ===================== White: Italian Game =================================

L("it-giuoco", "it-main", "main", "Giuoco Pianissimo: 3...Bc5 4.c3 Nf6 5.d3", """
e4 {Take the centre and open lines for your queen and bishop.}
e5
Nf3 {Develop with a threat: the knight attacks e5.}
Nc6 {Black defends e5.}
Bc4 {The Italian Game. The bishop aims at f7, Black's weakest square.}
Bc5 {Black copies you. This bishop now aims at your f2.}
c3 {Prepare d4 later, and take the d4 square away from Black's knight.}
Nf6 {Black attacks e4.}
d3 {Protect e4 calmly. This is the slow 'Giuoco Pianissimo': build first, attack later.}
d6
O-O {King safe. Castle before starting any action.}
O-O
Re1 {The rook supports e4 and prepares d4 later.}
a6 {Black makes room for the bishop to retreat to a7.}
Bb3 {Tuck the bishop back before ...Na5 or ...b5 can hit it. On b3 it still aims at f7.}
Ba7
Nbd2 {The knight starts its trip: d2, then f1, then g3. It can't use c3 because your pawn is there.}
Re8
Nf1 {Next comes Ng3, where the knight eyes f5 and h5.}
h6 {Black stops Bg5 and Ng5 ideas.}
""", "Continue with Ng3, h3 and Be3 (to trade Black's strong a7 bishop), then choose between d4 in the centre or Nh4-f5 on the king side. Keep every piece protected and check each Black move for threats against f2 and e4.")

L("it-pin", "it-main", "side", "Giuoco Pianissimo: Black pins with ...Bg4", """
e4 {Centre.}
e5
Nf3 {Attack e5.}
Nc6
Bc4 {Aim at f7.}
Bc5
c3 {Prepare d4 and control d4.}
Nf6
d3 {Protect e4.}
d6
O-O {King safe.}
Bg4 {Black pins your f3 knight to your queen. If the knight moves (for example Nxe5??), ...Bxd1 wins your queen.}
h3 {Ask the bishop: trade on f3, or retreat.}
Bh5 {The bishop keeps the pin.}
Nbd2 {Develop. Now this knight can take back on f3, so the pin does no harm.}
O-O
Bb3 {Retreat before ...Na5 or ...b5 can hit it.}
a6
Re1 {Rook to the e-file. Next Nf1 and Ng3 will chase the h5 bishop.}
""", "Play Nf1 and Ng3 to chase the h5 bishop. Push g4 only when your king is safe and your pieces are ready. Golden rule: while your f3 knight is pinned to your queen, don't move it.")

L("it-two-knights", "it-main", "main", "Two Knights: 3...Nf6 4.d3", """
e4 {Centre.}
e5
Nf3 {Attack e5.}
Nc6
Bc4 {Aim at f7.}
Nf6 {The Two Knights Defence. Black attacks e4.}
d3 {Defend e4 calmly. (4.Ng5 attacking f7 is a famous sharp try; the quiet move keeps things simple.)}
Be7
O-O {King safe.}
O-O
Re1 {Support e4.}
d6
c3 {Same setup as always. It also makes room for your bishop to retreat to c2.}
Na5 {Black attacks your bishop.}
Bb5 {Move out of the knight's reach. Bb3 also works.}
a6
Ba4 {Stay on the a4-e8 diagonal.}
b5
Bc2 {Safe on c2, still pointing at Black's king side.}
""", "Bring the b1 knight to d2, f1 and g3, play h3, and later d4 to grab the centre. The Bc2 will help when you attack on the king side. If Black plays 4...Bc5, play 5.c3 and you are in the main Giuoco Pianissimo.")

L("it-ng4", "it-main", "side", "Black attacks f2 with ...Ng4", """
e4 {Centre.}
e5
Nf3 {Attack e5.}
Nc6
Bc4 {Aim at f7.}
Bc5
c3 {Prepare d4.}
Nf6
d3 {Protect e4.}
Ng4 {Black aims the knight and the c5 bishop at f2. Don't panic.}
d4 {Hit back in the centre. The pawn attacks the c5 bishop, so Black has no time for ...Nxf2.}
exd4
cxd4 {Take back. Now you have pawns on d4 and e4.}
Bb4+ {Check.}
Nc3 {Block with a developing move.}
O-O
O-O {King safe. You have a big centre and Black's g4 knight is out of play.}
""", "Play h3 to send the g4 knight back, then Be3 or Bg5 and Re1. With pawns on d4 and e4, push e5 when it gains space. Lesson: when Black aims two pieces at f2, look for a counter-attack in the centre before defending passively.")

L("it-d6", "it-main", "side", "3...d6: grab the centre with 4.d4", """
e4 {Centre.}
e5
Nf3 {Attack e5.}
Nc6
Bc4 {Aim at f7.}
d6 {A passive move. Black's f8 bishop is now blocked in.}
d4 {Black is passive, so grab the centre with d4.}
exd4
Nxd4 {Take back with the knight. You have the e4 pawn and active pieces.}
Nf6 {Black attacks e4.}
Nc3 {Defend e4 and develop.}
Be7
O-O {King safe.}
O-O
""", "Develop with Bf4 or Be3, h3 and Re1. You have more space. If Black plays ...Nxd4, take back with the queen. Watch for the trick ...Nxe4 followed by ...d5, forking your pieces: keep e4 protected.")

L("it-shilling", "it-main", "side", "Blackburne Shilling: 3...Nd4 4.Nxd4", """
e4 {Centre.}
e5
Nf3 {Attack e5.}
Nc6
Bc4 {Aim at f7.}
Nd4 {The Blackburne Shilling Gambit. It leaves e5 'hanging' on purpose. Don't take it: 4.Nxe5? Qg5! is a trap (see the traps chapter).}
Nxd4 {Simply trade off the knight. Black has no tricks now.}
exd4
O-O {King safe.}
Bc5 {Natural, but the bishop is loose: nothing protects it.}
Bxf7+ {A tactic: give the bishop with check...}
Kxf7
Qh5+ {...and now the queen checks the king and attacks the loose c5 bishop at the same time. A fork.}
g6
Qxc5 {Win the bishop back. You are a pawn up, Black's king can't castle, and the d4 pawn is weak too.}
""", "Take the d4 pawn with Qxd4 next, then develop with d3, Nc3 and Bf4. Lesson: a loose (unprotected) piece plus an open king means look for a check that also attacks the piece.")

L("it-h6", "it-main", "side", "Slow moves: 3...h6 (or 3...a6)", """
e4 {Centre.}
e5
Nf3 {Attack e5.}
Nc6
Bc4 {Aim at f7.}
h6 {A slow move. It stops Ng5 and Bg5, but doesn't develop a piece.}
c3 {Stick to the plan: c3, d3, castle.}
Nf6
d3 {Protect e4.}
Bc5
O-O {King safe.}
d6
Re1 {Rook behind the e-pawn.}
O-O
""", "Same plan as the main line: Bb3 or a4, Nbd2-f1-g3 and h3. Black lost time with ...h6, so you can play d4 a bit earlier. Against 3...a6, play exactly the same way.")

# ===================== White: Black's other second moves ===================

L("philidor", "e4-e5-other", "main", "Philidor: 2...d6 3.d4", """
e4 {Centre.}
e5
Nf3 {Attack e5.}
d6 {The Philidor Defence. Solid but passive.}
d4 {Attack e5 right away and grab the centre.}
exd4
Nxd4 {Take back with the knight; it's strong in the centre.}
Nf6
Nc3 {Defend e4 and develop.}
Be7
Bc4 {Develop the bishop on its active diagonal, aiming at f7.}
O-O
O-O {King safe.}
c6
Re1 {Put the rook behind your e-pawn.}
""", "Develop the last pieces with Bf4 or Bg5 and Qd2 or Qf3. You have more space; look for e5 or f4-f5 later. If Black plays 3...Bg4 instead, take on e5, and after ...Bxf3 Qxf3 look for Qb3 hitting b7 and f7.")

L("petroff", "e4-e5-other", "main", "Petroff: 2...Nf6 3.Nxe5 d6 4.Nf3", """
e4 {Centre.}
e5
Nf3 {Attack e5.}
Nf6 {The Petroff. Black counter-attacks e4 instead of defending e5.}
Nxe5 {Take the pawn.}
d6 {Correct: chase your knight before taking e4. (3...Nxe4? loses to 4.Qe2, see the traps.)}
Nf3 {Step back to safety.}
Nxe4 {Black wins the pawn back.}
d4 {Take the centre.}
d5
Bd3 {Develop and attack the e4 knight.}
Bd6
O-O {King safe.}
O-O
c4 {Attack d5, the pawn that supports Black's e4 knight.}
c6
Re1 {Now the e4 knight is attacked by the rook and the bishop.}
""", "Keep up the pressure on e4 and d5 with Nc3 and Qc2. Black's e4 knight looks strong, but you can chase it or trade it. Develop fully before going after pawns.")

L("qf6", "e4-e5-other", "side", "Early queen: 2...Qf6", """
e4 {Centre.}
e5
Nf3 {Attack e5.}
Qf6 {Black brings the queen out early to defend e5. You can chase it and gain time.}
Nc3 {Develop. This knight can jump to d5, hitting the queen and c7.}
Nc6
Bc4 {Develop, aiming at f7.}
d6
O-O {King safe.}
Bg4 {Black pins your f3 knight to your queen.}
Nd5 {Hit the queen. It has to move, and c7 is attacked too.}
Qd8
c3 {Support the d5 knight and prepare d4.}
Nf6 {Black attacks the d5 knight.}
Qb3 {Your queen steps out of the pin and attacks b7.}
Nxd5
Bxd5 {Take back. The queen still eyes b7, and the bishop hits the c6 knight and f7.}
""", "Black is behind in development. Keep making threats: Qxb7 is threatened now, and d4 opens the centre while Black's king is still in the middle. When the opponent's queen comes out early, develop with tempo by attacking it.")

L("elephant", "e4-e5-other", "side", "Elephant Gambit: 2...d5 3.exd5 Qxd5", """
e4 {Centre.}
e5
Nf3 {Attack e5.}
d5 {The Elephant Gambit. Risky for Black.}
exd5 {Take the pawn.}
Qxd5
Nc3 {Develop with tempo: the queen is attacked.}
Qa5
Bc4 {Develop, aiming at f7.}
Nf6
Ng5 {Now knight and bishop both attack f7. Black must give something.}
Be6 {Black blocks the bishop.}
Nxe6 {Take the bishop. Black must take back with a pawn.}
fxe6
O-O {King safe. Black's e6 pawn is weak and your Bc4 already attacks it.}
""", "Hit e6 with Re1 and Qe2, and play d3 and Bd2 to chase the a5 queen. You have the two bishops and Black's pawns are weak. If Black plays 3...e4 instead, play 4.Qe2 to attack the pawn.")

L("damiano", "e4-e5-other", "side", "Damiano: 2...f6 3.Nxe5 Qe7", """
e4 {Centre.}
e5
Nf3 {Attack e5.}
f6 {The Damiano Defence: a bad way to defend e5, because it weakens Black's king.}
Nxe5 {Take anyway! If 3...fxe5?, 4.Qh5+ wins (see the traps chapter).}
Qe7 {Black's best: attack your knight and the e4 pawn.}
Nf3 {Retreat to safety.}
Qxe4+
Be2 {Block the check with a developing move.}
Nc6
O-O {King safe. Black's king is stuck in the middle with a weak diagonal.}
""", "Play Re1, Nc3 and Bb5 or Bf1 to hit the queen with tempo, and open the centre with d4. Black's king is weak (the f-pawn moved) and Black is behind in development.")

# ===================== White: Black's other first moves ====================

L("alapin-d5", "e4-other", "main", "Sicilian, Alapin: 1...c5 2.c3 d5", """
e4 {Centre.}
c5 {The Sicilian Defence.}
c3 {The Alapin. You prepare d4, so that after ...cxd4 you take back with a pawn and keep a full centre.}
d5
exd5 {Take.}
Qxd5 {Black's queen comes to the centre. Nc3 can't chase it, because your c3 pawn is there.}
d4 {Take the centre.}
Nf6
Nf3 {Develop.}
e6
Be2 {Simple and safe.}
Nc6
O-O {King safe.}
cxd4
cxd4 {Take back with the pawn. Your d4 pawn is 'isolated' (no neighbours), but your pieces get free play.}
Be7
Nc3 {Develop with tempo: attack the queen.}
Qd6
""", "Develop with Be3 or Bg5 and Rc1, and later put a knight on e5. Your d4 pawn gives you space: use it to attack before Black trades everything. Against 2...Nc6, 2...d6 or 2...e6, play 3.d4 and build the same big centre (2...e6 3.d4 d5 4.e5 is a French Advance).")

L("alapin-nf6", "e4-other", "main", "Sicilian, Alapin: 1...c5 2.c3 Nf6", """
e4 {Centre.}
c5 {The Sicilian.}
c3 {The Alapin: prepare d4.}
Nf6 {Black attacks e4.}
e5 {Push with tempo, chasing the knight.}
Nd5
d4 {Build the centre.}
cxd4
Nf3 {Develop first; you take back on d4 next.}
Nc6
cxd4 {Now take back. Your pawns on d4 and e5 take a lot of space.}
d6 {Black attacks e5.}
Bc4 {Develop with tempo on the d5 knight.}
Nb6
Bb5 {Pin the c6 knight to Black's king.}
dxe5
Nxe5 {Take back. Now Black's c6 knight is attacked twice.}
Bd7
""", "Castle quickly and develop with Nc3 and Be3; trade on c6 or d7 when it helps you. Your d4 pawn and active pieces give you the easier game.")

L("french-advance", "e4-other", "main", "French, Advance: 1...e6 2.d4 d5 3.e5", """
e4 {Centre.}
e6 {The French Defence.}
d4 {Take the full centre.}
d5
e5 {The Advance Variation. You gain space, and Black's light-squared bishop is shut in behind e6.}
c5 {Black attacks the base of your pawn chain.}
c3 {Support d4 with a pawn.}
Nc6
Nf3 {Develop and defend d4 again.}
Qb6 {The queen attacks b2 and d4.}
a3 {Prepare b4 to gain space on the queenside.}
c4 {Black closes the queenside.}
Nbd2 {Develop the knight.}
Na5
Be2 {Simple development; next you castle.}
Bd7
O-O {King safe.}
""", "Black's pieces are on the queenside, so you play on the king side: Re1, Nf1, Ng3, and later h4 or a pawn push. Your e5 pawn takes f6 away from Black's knight, which makes defending Black's king harder.")

L("caro-advance", "e4-other", "main", "Caro-Kann, Advance: 1...c6 2.d4 d5 3.e5", """
e4 {Centre.}
c6 {The Caro-Kann: your own Black opening, so you already know Black's ideas.}
d4 {Take the centre.}
d5
e5 {The Advance: gain space.}
Bf5
Nf3 {Develop. Calm and solid.}
e6
Be2 {Develop and get ready to castle.}
c5 {Black hits d4.}
O-O {King safe.}
Nc6
c3 {Support d4.}
cxd4
cxd4 {Take back. You keep pawns on d4 and e5.}
Nge7
Nc3 {Develop the last knight.}
""", "Play Be3, Rc1 and Nh4 to chase or trade the f5 bishop. Black wants to win d4, so keep it well protected. You know this position from the Black side: use what you know about Black's plans to stop them.")

L("scandinavian", "e4-other", "main", "Scandinavian: 1...d5 2.exd5 Qxd5 3.Nc3", """
e4 {Centre.}
d5 {The Scandinavian.}
exd5 {Take.}
Qxd5
Nc3 {Develop with tempo: attack the queen.}
Qa5
d4 {Take the centre.}
Nf6
Nf3 {Develop.}
Bf5
Bc4 {Develop.}
e6
Bd2 {Develop the last minor piece. If the c3 knight moves, this bishop attacks the a5 queen.}
c6
""", "Castle (short is safest), then Qe2 and Rfe1, or Ne5. Black's queen on a5 can become a target: watch for Nd5 or Nb5 that uncover your Bd2 against it. Black lost time with the queen, so develop fast. Against 2...Nf6, play 3.d4 and develop the same way.")

L("alekhine", "e4-other", "main", "Alekhine: 1...Nf6 2.e5 Nd5 3.d4 d6 4.Nf3", """
e4 {Centre.}
Nf6 {Alekhine's Defence. Black invites your pawns forward, planning to attack them.}
e5 {Accept: chase the knight with tempo.}
Nd5
d4 {Build the centre.}
d6 {Black attacks e5.}
Nf3 {Defend e5 and develop. Simple and solid.}
Bg4 {Black pins your knight.}
Be2 {Break the pin and develop.}
e6
O-O {King safe.}
Be7
c4 {Chase the knight again and take more space.}
Nb6
h3 {Ask the bishop.}
Bh5
Nc3 {Develop.}
O-O
""", "Play Be3, b3, and exd6 when it helps, then Qd2 or Rc1. You have more space. Don't push every pawn; keep the centre protected and develop your pieces first.")

L("pirc", "e4-other", "main", "Pirc: 1...d6 2.d4 Nf6 3.Nc3", """
e4 {Centre.}
d6 {The Pirc Defence.}
d4 {Take the full centre.}
Nf6 {Black attacks e4.}
Nc3 {Defend e4 and develop.}
g6
Nf3 {Develop.}
Bg7
Be2 {Simple and solid: the Classical System.}
O-O
O-O {King safe.}
c6 {Black prepares ...b5.}
a4 {Stop ...b5.}
""", "Add h3, Be3 or Bf4, and Re1; think about e5 later to grab space. You have the bigger centre, so keep it protected.")

L("modern", "e4-other", "side", "Modern: 1...g6 2.d4 Bg7 3.Nc3", """
e4 {Centre.}
g6 {The Modern Defence.}
d4 {Take the centre.}
Bg7
Nc3 {Develop and defend e4.}
d6
Nf3 {Develop.}
Nf6
Be2 {Same classical setup as against the Pirc.}
O-O
O-O {King safe. This is the same position as in the Pirc line.}
""", "Continue as in the Pirc: h3, Be3, Re1 or a4. Use your space and don't rush.")

L("nimzowitsch", "e4-other", "side", "1...Nc6 2.Nf3 d6 3.d4", """
e4 {Centre.}
Nc6 {The Nimzowitsch Defence, a rare first move.}
Nf3 {Develop. If Black plays 2...e5, play 3.Bc4 and you are in the Italian.}
d6
d4 {Take the full centre.}
Nf6
Nc3 {Defend e4.}
Bg4 {Black pins your knight.}
Be2 {Break the pin and develop.}
e6
O-O {King safe.}
Be7
h3 {Ask the bishop to decide.}
""", "Play d5 when it chases the c6 knight, or Be3 and Qd2. You have a big centre and easy development.")

# ===================== White traps =========================================

L("trap-legal", "traps-white", "trap", "Spring: Legal's Mate", """
e4 {Centre.}
e5
Nf3 {Attack e5.}
d6
Bc4 {Aim at f7.}
Bg4 {Black pins your knight to your queen.}
Nc3 {Develop.}
g6 {A slow move. Black's position has holes now.}
Nxe5 {The trick: move the 'pinned' knight anyway! You offer your queen as bait.}
Bxd1 {Black grabs the queen: the mistake. After 5...dxe5 6.Qxg4 you'd simply be a pawn up.}
Bxf7+ {Check. The king must go to e7.}
Ke7
Nd5# {Checkmate! The bishop on f7 and the knights on e5 and d5 cover every square.}
""", "Legal's Mate: a pinned knight moves anyway because the queen is bait. It works when f7 is weak, your Bc4 aims at it, and a second knight can reach d5. Lesson for Black: a pin only holds if moving the pinned piece really loses something. Always check what happens after you take a 'free' queen.", springer="white")

L("trap-shilling", "traps-white", "trap", "Avoid: Blackburne Shilling 4.Nxe5?", """
e4 {Centre.}
e5
Nf3 {Attack e5.}
Nc6
Bc4 {Aim at f7.}
Nd4 {The Blackburne Shilling. It looks like a blunder: e5 is unprotected now.}
Nxe5 {The greedy move, and the mistake. Correct is 4.Nxd4 or 4.O-O.}
Qg5 {Now Black attacks your e5 knight and your g2 pawn at once.}
Nxf7 {Greedy again. It forks queen and rook, but it's far too slow. 5.O-O limited the damage.}
Qxg2 {Black takes g2 and attacks your rook.}
Rf1 {Save the rook.}
Qxe4+ {Check.}
Be2 {Block the check.}
Nf3# {Checkmate: the knight checks, and your own pieces block your king's escape squares.}
""", "When an opponent leaves a pawn 'hanging' in the opening, ask why. Here the d4 knight sets up ...Qg5 and ...Nf3 ideas. The simple answer: trade the knight with Nxd4, or castle.", springer="black")

L("trap-petroff-qe2", "traps-white", "trap", "Spring: Petroff 3...Nxe4? 4.Qe2", """
e4 {Centre.}
e5
Nf3 {Attack e5.}
Nf6
Nxe5 {Take the pawn.}
Nxe4 {Black copies you. This is a mistake.}
Qe2 {Attack the e4 knight. Your queen is also on the same file as Black's king.}
Nf6 {Black retreats: the blunder.}
Nc6+ {Discovered check! Your queen checks the king, and the knight attacks Black's queen. You win the queen next move.}
""", "In the Petroff, if Black takes 3...Nxe4 at once, play 4.Qe2. After 4...Qe7 5.Qxe4 d6 6.d4 you are a pawn up; after 4...Nf6?? 5.Nc6+ wins the queen. Pattern: your queen and the enemy king on the same open file, with your own piece in between, means a discovered check is coming.", springer="white")

L("trap-damiano", "traps-white", "trap", "Spring: Damiano 2...f6? 3.Nxe5 fxe5? 4.Qh5+", """
e4 {Centre.}
e5
Nf3 {Attack e5.}
f6 {A weakening move: the e8-h5 diagonal is now open.}
Nxe5 {Sacrifice the knight! Black's king is weak after ...f6.}
fxe5 {Taking is the mistake.}
Qh5+ {Check. Black must block with ...g6 or walk the king.}
g6
Qxe5+ {Check again, and the queen now also attacks the h8 rook.}
Qe7
Qxh8 {Win the rook. You gave a knight and got a rook and two pawns.}
""", "After ...f6, the e8-h5 diagonal is open, so Qh5+ hits hard. When a pawn in front of the king moves early, look for checks on that diagonal. If Black declines with 3...Qe7, play 4.Nf3.", springer="white")

L("trap-qh4", "traps-white", "trap", "Spring: 2...Qh4?? gives away the queen", """
e4 {Centre.}
e5
Nf3 {Develop. The knight now covers e5, g5, h4 and d4.}
Qh4 {Black's queen attacks e4, but lands on a square your knight attacks.}
Nxh4 {Free queen. Before every move, look at what your pieces attack: sometimes the opponent has just put something there for free.}
""", "Check every move: did the opponent just put a piece on a square I attack? At this level, a quick look at every capture, every move, wins many games.", springer="white")

L("trap-milner-barry", "traps-white", "trap", "Spring: French Advance 6.Bd3 and 9.Bb5+", """
e4 {Centre.}
e6
d4 {Take the centre.}
d5
e5 {The Advance.}
c5
c3 {Support d4.}
Nc6
Nf3 {Develop.}
Qb6
Bd3 {Not our main move (6.a3). It leaves d4 with fewer defenders, but sets a trap.}
cxd4
cxd4 {Take back.}
Nxd4 {Black grabs a pawn.}
Nxd4 {Trade knights.}
Qxd4 {The mistake: the queen takes another pawn, but now stands on the d-file in front of your queen.}
Bb5+ {Discovered attack with check: the bishop checks the king, and your queen on d1 now attacks Black's queen on d4. Next move you take it.}
""", "When the enemy queen grabs a pawn on the same file as your queen, with your own bishop in between, look for a bishop move with check. That uncovers the attack on the queen.", springer="white")

# --------------------------------------------------------------------------
# Parsing and checks
# --------------------------------------------------------------------------

TOKEN_RE = re.compile(r"\{[^}]*\}|[^\s{}]+")


def parse_text(text):
    moves, notes = [], {}
    for tok in TOKEN_RE.findall(text):
        if tok.startswith("{"):
            if not moves:
                raise ValueError("note before first move")
            idx = len(moves) - 1
            if idx in notes:
                raise ValueError(f"two notes on ply {idx}")
            notes[idx] = " ".join(tok[1:-1].split())
        else:
            moves.append(tok)
    return moves, notes


class Engine:
    def __init__(self, depth, cache_path):
        self.depth = depth
        self.cache_path = cache_path
        self.cache = {}
        if cache_path and os.path.exists(cache_path):
            with open(cache_path) as f:
                self.cache = json.load(f)
        self.eng = chess.engine.SimpleEngine.popen_uci(STOCKFISH)
        self.eng.configure({"Threads": max(1, (os.cpu_count() or 2) - 2), "Hash": 512})

    @staticmethod
    def _cp(score):
        return score.score(mate_score=100000)

    def best(self, board):
        key = f"best|{self.depth}|{board.fen()}"
        if key not in self.cache:
            info = self.eng.analyse(board, chess.engine.Limit(depth=self.depth))
            self.cache[key] = [info["pv"][0].uci(), self._cp(info["score"].pov(board.turn))]
        return self.cache[key]

    def with_move(self, board, move):
        key = f"move|{self.depth}|{board.fen()}|{move.uci()}"
        if key not in self.cache:
            info = self.eng.analyse(board, chess.engine.Limit(depth=self.depth), root_moves=[move])
            self.cache[key] = self._cp(info["score"].pov(board.turn))
        return self.cache[key]

    def final(self, board, pov):
        if board.is_checkmate():
            return -100000 if board.turn == pov else 100000
        key = f"final|{self.depth}|{board.fen()}"
        if key not in self.cache:
            info = self.eng.analyse(board, chess.engine.Limit(depth=self.depth))
            self.cache[key] = self._cp(info["score"].white())
        v = self.cache[key]
        return v if pov == chess.WHITE else -v

    def close(self):
        self.eng.quit()
        if self.cache_path:
            with open(self.cache_path, "w") as f:
                json.dump(self.cache, f)


def fmt_cp(v):
    if abs(v) >= 90000:
        return "mate"
    return f"{v / 100:+.2f}"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--no-engine", action="store_true")
    ap.add_argument("--depth", type=int, default=18)
    ap.add_argument("--cache", default=None)
    args = ap.parse_args()

    errors, warnings = [], []
    chapters = {c["id"]: c for c in CHAPTERS}
    if len(chapters) != len(CHAPTERS):
        errors.append("duplicate chapter id")

    # ids, chapters, parse, legality, notes
    seen = set()
    parsed = []
    for ln in LINES:
        lid = ln["id"]
        if lid in seen:
            errors.append(f"{lid}: duplicate line id")
        seen.add(lid)
        ch = chapters.get(ln["chapter"])
        if not ch:
            errors.append(f"{lid}: unknown chapter {ln['chapter']}")
            continue
        if ln["kind"] not in ("main", "side", "trap"):
            errors.append(f"{lid}: bad kind {ln['kind']}")
        side = ch["side"]
        color = chess.WHITE if side == "white" else chess.BLACK
        try:
            moves, notes = parse_text(ln["text"])
        except ValueError as e:
            errors.append(f"{lid}: {e}")
            continue
        board = chess.Board()
        boards = []  # board before each ply
        for i, san in enumerate(moves):
            try:
                mv = board.parse_san(san)
            except ValueError:
                errors.append(f"{lid}: illegal move {i}:{san} in {board.fen()}")
                break
            if board.san(mv) != san:
                errors.append(f"{lid}: ply {i} written '{san}', canonical SAN is '{board.san(mv)}'")
            boards.append((board.copy(), mv))
            board.push(mv)
        else:
            for i in range(len(moves)):
                if (i % 2 == 0) == (color == chess.WHITE) and i not in notes:
                    errors.append(f"{lid}: student move {i}:{moves[i]} has no note")
            for k in notes:
                if not 0 <= k < len(moves):
                    errors.append(f"{lid}: note key {k} out of range")
            if ln["kind"] == "trap" and ln["springer"] not in ("white", "black"):
                errors.append(f"{lid}: trap line needs springer")
            parsed.append(dict(ln=ln, side=side, color=color, moves=moves,
                               notes=notes, boards=boards, final=board))

    # tree consistency (main + side lines): one student answer per position
    answers = defaultdict(dict)  # (epd, color) -> {uci: [line ids]}
    for p in parsed:
        for i, (b, mv) in enumerate(p["boards"]):
            if b.turn != p["color"]:
                continue
            key = (b.epd(), p["color"])
            answers[key].setdefault(mv.uci(), []).append((p["ln"]["id"], p["ln"]["kind"]))
    trap_deviations = []
    for (epd, color), mvs in answers.items():
        rep = {u: ids for u, ids in mvs.items() if any(k != "trap" for _, k in ids)}
        if len(rep) > 1:
            desc = "; ".join(f"{chess.Board(epd + ' 0 1').san(chess.Move.from_uci(u))}: {[i for i, _ in ids]}"
                             for u, ids in rep.items())
            errors.append(f"tree conflict at {epd}: {desc}")
        elif rep and len(mvs) > 1:
            for u, ids in mvs.items():
                if u not in rep:
                    trap_deviations.append(f"{[i for i, _ in ids]} deviates from repertoire at {epd}")

    if errors:
        print("ERRORS:")
        for e in errors:
            print("  -", e)
        sys.exit(1)

    # engine checks
    if not args.no_engine:
        eng = Engine(args.depth, args.cache)
        try:
            checked = 0
            for p in parsed:
                ln = p["ln"]
                if ln["kind"] in ("main", "side"):
                    for i, (b, mv) in enumerate(p["boards"]):
                        if b.turn != p["color"]:
                            continue
                        best_uci, best_cp = eng.best(b)
                        played_cp = best_cp if mv.uci() == best_uci else eng.with_move(b, mv)
                        loss = best_cp - played_cp
                        checked += 1
                        if loss > MAX_LOSS_CP:
                            warnings.append(
                                f"{ln['id']}: ply {i} {p['moves'][i]} loses {loss / 100:.2f} "
                                f"(best {b.san(chess.Move.from_uci(best_uci))} {fmt_cp(best_cp)})")
                else:
                    pov = chess.WHITE if ln["springer"] == "white" else chess.BLACK
                    v = eng.final(p["final"], pov)
                    print(f"  trap {ln['id']:<22} final eval for {ln['springer']}: {fmt_cp(v)}")
                    if v < TRAP_MIN_CP:
                        warnings.append(f"{ln['id']}: trap ends only {fmt_cp(v)} for {ln['springer']}")
            print(f"  engine checked {checked} student moves at depth {args.depth}")
        finally:
            eng.close()

    # write JSON
    out = {"chapters": CHAPTERS, "lines": []}
    for p in parsed:
        ln = p["ln"]
        out["lines"].append({
            "id": ln["id"],
            "chapter": ln["chapter"],
            "side": p["side"],
            "kind": ln["kind"],
            "name": ln["name"],
            "moves": p["moves"],
            "notes": {str(k): v for k, v in sorted(p["notes"].items())},
            "plan": ln["plan"],
        })
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w") as f:
        json.dump(out, f, indent=1, ensure_ascii=False)
        f.write("\n")

    # summary
    print("\nSummary")
    per = Counter((ln["chapter"], ln["kind"]) for ln in LINES)
    for c in CHAPTERS:
        kinds = {k: per[(c["id"], k)] for k in ("main", "side", "trap") if per[(c["id"], k)]}
        total = sum(kinds.values())
        print(f"  {c['id']:<12} {c['side']:<5} {total:>2} lines  {kinds}")
    print(f"  total: {len(LINES)} lines, {len(CHAPTERS)} chapters -> {os.path.relpath(OUT, os.getcwd())}")
    for t in trap_deviations:
        print(f"  info (trap, expected): {t}")
    if args.no_engine:
        print("  engine checks skipped (--no-engine)")
    if warnings:
        print(f"WARNINGS ({len(warnings)}):")
        for w in warnings:
            print("  -", w)
    else:
        print("  warnings: none")


if __name__ == "__main__":
    main()
