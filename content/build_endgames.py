"""Endgame practice content for the chess coach page.

All exercises live in EXERCISES below as plain Python data. Running this file
checks every exercise (legal FEN, side to move, Stockfish score, key move,
move budget, ids) and writes site/data/endgames.json.

    .venv/bin/python content/build_endgames.py            # full check + write
    .venv/bin/python content/build_endgames.py --quick    # shorter engine time

The page plays the student's side against Stockfish (about 1 s a move, no
tablebases), so every goal below must be reachable against good defence.
"""

import json
import math
import re
import sys
from pathlib import Path

import chess
import chess.engine

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "site" / "data" / "endgames.json"
STOCKFISH = "/opt/homebrew/bin/stockfish"

CHAPTERS = [
    {
        "id": "mates",
        "title": "Basic checkmates",
        "summary": "How to finish the game when you are a queen or a rook up. "
        "Each mate has a simple plan you can learn once and use for ever.",
    },
    {
        "id": "pawns",
        "title": "King and pawn endings",
        "summary": "With only kings and pawns left, the king becomes a strong piece. "
        "Learn the opposition, key squares, the rule of the square and pawn breakthroughs.",
    },
    {
        "id": "rooks",
        "title": "Rook endings",
        "summary": "The most common endings in real games. "
        "Learn how to win (Lucena) and how to draw (Philidor), and where rooks belong.",
    },
    {
        "id": "queen",
        "title": "Queen vs pawn",
        "summary": "A queen beats a centre pawn on the 7th rank, step by step. "
        "But a rook pawn can save the game because of stalemate.",
    },
    {
        "id": "practical",
        "title": "Practical endings",
        "summary": "Turn an extra piece into a win, and don't throw a won game away with stalemate.",
    },
]

EXERCISES = [
    # ------------------------------------------------------------------ mates
    {
        "id": "kq-k-1",
        "chapter": "mates",
        "title": "Queen and king vs king",
        "fen": "8/8/8/4k3/8/8/8/4K2Q w - - 0 1",
        "side": "white",
        "goal": "mate",
        "maxMoves": 15,
        "level": 1,
        "lesson": "A queen can't give mate alone: your king has to help. "
        "Step 1: put your queen a knight's jump from the enemy king to build a box it can't leave. "
        "Step 2: when the king moves, move the queen the same way so the box gets smaller. "
        "Step 3: once the king is stuck on the edge, stop chasing and walk your king up. "
        "Step 4: give mate on the edge, with your king guarding the queen. "
        "Before every queen move, check that the enemy king can still move, or it's stalemate.",
        "hints": [
            "Don't start with checks. Build a box first.",
            "Put your queen a knight's jump away from the black king on e5.",
            "Qc6 traps the king. Keep the queen a knight's jump away as it moves, until it reaches the edge.",
        ],
        "success": "Box with the queen, shrink the box, then bring your king to finish.",
    },
    {
        "id": "kq-k-2",
        "chapter": "mates",
        "title": "Queen mate as Black",
        "fen": "k6q/8/8/3K4/8/8/8/8 b - - 0 1",
        "side": "black",
        "goal": "mate",
        "maxMoves": 15,
        "level": 2,
        "lesson": "Same plan as Black, but your king starts far away in the corner. "
        "Step 1: use your queen to box in the white king. "
        "Step 2: shrink the box one step at a time until the white king is on the edge. "
        "Step 3: march your king over; the queen can't mate without it. "
        "Step 4: mate on the edge, with your king guarding the queen. "
        "Each move, check that White still has a legal move, or it's stalemate.",
        "hints": [
            "Your queen on h8 can build a box around the white king on d5.",
            "Qf6 is a knight's jump from the white king. Now it can't cross to the f-file or the 6th rank.",
            "Shrink the box until the king is on an edge, then walk your king (Kb7, Kc6 ...) toward it.",
        ],
        "success": "You boxed the king in, shrank the box and brought your king to help.",
    },
    {
        "id": "kq-k-stalemate",
        "chapter": "mates",
        "title": "Queen mate: watch out for stalemate",
        "fen": "7k/8/8/8/8/8/5Q2/4K3 w - - 0 1",
        "side": "white",
        "goal": "mate",
        "maxMoves": 12,
        "level": 2,
        "lesson": "Stalemate is when the player to move has no legal move and is not in check. "
        "It is a draw, and it throws away a won game. "
        "The black king in the corner has very few squares, so it is easy to take them all by accident. "
        "Before every move, ask: 'After this, can Black still move?' "
        "Keep the king trapped on the edge with the queen, walk your king up, and only then give mate.",
        "hints": [
            "Look at Qf7. After it, can the black king move? No, and it is not in check: stalemate.",
            "A quiet move like Qg3 keeps the black king trapped on the h-file but still lets it move.",
            "After Qg3, walk your king up the board. Mate usually comes with Qg7, protected by your king.",
        ],
        "success": "You checked Black's moves before each move and avoided stalemate.",
    },
    {
        "id": "kr-k-1",
        "chapter": "mates",
        "title": "Rook mate: finish on the edge",
        "fen": "8/8/8/8/8/3k4/r7/5K2 b - - 0 1",
        "side": "black",
        "goal": "mate",
        "maxMoves": 8,
        "level": 1,
        "lesson": "A rook and king mate the enemy king on the edge of the board. "
        "The rook holds a whole line, and your king must stand straight in front of the enemy king, "
        "with one square between them. Then a rook check along the edge is mate. "
        "Here your rook on a2 already traps the white king on the 1st rank. "
        "Walk your king over to face the white king, then check.",
        "hints": [
            "Leave the rook on the 2nd rank. It is already doing its job.",
            "Bring your king toward the white king: Ke3 is a good start.",
            "When your king stands right in front of the white king, one square between them, play Ra1 mate.",
        ],
        "success": "Rook on the edge line plus your king facing theirs: mate.",
    },
    {
        "id": "kr-k-2",
        "chapter": "mates",
        "title": "Rook mate: build a wall",
        "fen": "8/8/8/8/8/k7/8/2K4R w - - 0 1",
        "side": "white",
        "goal": "mate",
        "maxMoves": 15,
        "level": 2,
        "lesson": "The black king is near a corner. Keep it there. "
        "Step 1: put the rook on a line that works like a wall, so the king can't escape to the middle. "
        "Step 2: walk your king toward the black king. "
        "Step 3: when the kings face each other with one square between them, check with the rook along the edge. "
        "If you need to wait a move, slide the rook along its line, far from the enemy king.",
        "hints": [
            "The black king on a3 can still run to the middle. Build a wall first.",
            "Rh4 keeps the black king on the bottom three ranks.",
            "Then walk your king toward c3 to push the black king into the corner. Mate comes with a rook check on the edge.",
        ],
        "success": "Wall first, king second, then a check on the edge.",
    },
    {
        "id": "kr-k-3",
        "chapter": "mates",
        "title": "Rook mate from the middle",
        "fen": "8/8/8/4k3/8/8/4K3/R7 w - - 0 1",
        "side": "white",
        "goal": "mate",
        "maxMoves": 24,
        "level": 3,
        "lesson": "This is the full rook mate from the middle; it takes patience, not tricks. "
        "Step 1: bring your king close and use the rook to cut the enemy king into a box. "
        "Step 2: when the kings face each other with one square between them, check with the rook to shrink the box by one line. "
        "Step 3: if the enemy king attacks your rook, move the rook far away along the same line. "
        "Step 4: if you need to wait a move, make a quiet rook move. "
        "Repeat until the check on the edge is mate.",
        "hints": [
            "Your king must help. Start by walking it toward the black king: Ke3.",
            "Use the rook to cut off a line next to the black king. A check like Ra5+ pushes it back toward the edge.",
            "When the kings face each other with one square between them, check with the rook to push the king back a line.",
        ],
        "success": "Box, king up, check, repeat: that is how a rook mates.",
    },
    {
        "id": "ladder-1",
        "chapter": "mates",
        "title": "Two rooks: the ladder",
        "fen": "8/8/8/3k4/8/8/8/R3K2R w - - 0 1",
        "side": "white",
        "goal": "mate",
        "maxMoves": 12,
        "level": 1,
        "lesson": "Two rooks can mate without help from the king, like climbing a ladder. "
        "One rook holds a rank so the king can't come back. "
        "The other rook checks on the next rank up, and the king must step up. "
        "Then the first rook jumps ahead and checks. "
        "Repeat until the king hits the edge. "
        "If the king walks next to a rook, move that rook to the far side of the same rank.",
        "hints": [
            "Push the black king up to the 8th rank. First stop it from coming down: Rh4.",
            "Now check with the other rook one rank higher: Ra5+.",
            "Keep going: each check pushes the king up one rank. Mate comes on the 8th rank.",
        ],
        "success": "One rook holds, the other checks: the ladder.",
    },
    {
        "id": "ladder-2",
        "chapter": "mates",
        "title": "Two rooks: the ladder as Black",
        "fen": "r3k2r/8/8/8/3K4/8/8/8 b - - 0 1",
        "side": "black",
        "goal": "mate",
        "maxMoves": 12,
        "level": 1,
        "lesson": "Same ladder as Black: your rooks push the white king down to the 1st rank. "
        "One rook holds a rank so the king can't come back up. "
        "The other rook checks one rank lower. "
        "Then they swap roles. "
        "If the white king walks next to one of your rooks, move that rook to the far side of the same rank. "
        "Your king doesn't need to help.",
        "hints": [
            "Push the white king down to the 1st rank. First stop it from coming up: Rh5.",
            "Now check with the other rook one rank lower: Ra4+.",
            "Keep checking one rank lower each time. Mate comes on the 1st rank.",
        ],
        "success": "Hold with one rook, check with the other: the ladder works both ways.",
    },
    {
        "id": "back-rank-1",
        "chapter": "mates",
        "title": "Back-rank mate",
        "fen": "6k1/5ppp/8/8/8/8/r4PPP/1R4K1 w - - 0 1",
        "side": "white",
        "goal": "mate",
        "maxMoves": 3,
        "level": 1,
        "lesson": "A back-rank mate happens when a king is stuck behind its own pawns. "
        "A rook or queen checks along the back rank and the king has nowhere to go. "
        "Look at Black: the king on g8 is boxed in by the pawns on f7, g7 and h7, "
        "and the black rook on a2 is too far away to help. "
        "Always look for this in your games. To protect your own king, make a little escape square (like h3) when you have time.",
        "hints": [
            "Which rank can the black king not leave?",
            "The 8th rank is open, and the black rook can't block a check there.",
            "Rook to b8.",
        ],
        "keyMove": "Rb8#",
        "success": "A king stuck behind its own pawns can be mated with one check on the back rank.",
    },
    {
        "id": "back-rank-2",
        "chapter": "mates",
        "title": "Back-rank mate with a sacrifice",
        "fen": "3r2k1/3r1ppp/8/8/8/8/5PPP/2R3K1 b - - 0 1",
        "side": "black",
        "goal": "mate",
        "maxMoves": 4,
        "level": 2,
        "lesson": "Now you are Black. White's king on g1 is stuck behind the pawns on f2, g2 and h2. "
        "Only the rook on c1 guards White's 1st rank. You have two rooks on the d-file. "
        "When one defender faces two attackers, give up the first attacker to pull the defender away, "
        "then mate with the second.",
        "hints": [
            "White's king has no escape square. What guards White's 1st rank?",
            "Only the rook on c1. You have two rooks lined up on the d-file.",
            "Play Rd1+. After Rxd1, take back with your other rook: mate.",
        ],
        "keyMove": "Rd1+",
        "success": "Two attackers beat one defender: give up one rook, mate with the other.",
    },
    # ------------------------------------------------------------------ pawns
    {
        "id": "kp-king-first",
        "chapter": "pawns",
        "title": "King first, pawn second",
        "fen": "8/8/4k3/8/8/4K3/4P3/8 w - - 0 1",
        "side": "white",
        "goal": "promote",
        "maxMoves": 20,
        "level": 1,
        "lesson": "With king and pawn against a lone king, your king must lead the way. Don't rush the pawn. "
        "Step 1: walk your king in front of the pawn. "
        "Step 2: aim for the squares two ranks in front of the pawn (here d4, e4 and f4). "
        "Step 3: push the pawn only when your king guards the squares in front of it. "
        "A pawn that runs ahead of its king usually gets caught.",
        "hints": [
            "Move the king, not the pawn.",
            "Walk your king to e4, d4 or f4.",
            "Keep your king ahead of the pawn all the way. Push the pawn only when the king guards its path.",
        ],
        "success": "King in front, pawn behind: that is how a pawn gets home.",
    },
    {
        "id": "kp-opposition-1",
        "chapter": "pawns",
        "title": "Take the opposition",
        "fen": "8/3kp3/8/8/3K4/8/8/8 b - - 0 1",
        "side": "black",
        "goal": "promote",
        "maxMoves": 20,
        "level": 2,
        "lesson": "The opposition: two kings face each other with one square between them. "
        "The player who has to move must step aside and let the other king through. "
        "So you want the kings facing each other with the OTHER player to move. "
        "Here, play Kd6 so your king faces the white king on d4 and White has to move. "
        "Then go around the white king toward the squares two ranks in front of your pawn (d5, e5, f5), "
        "and push the pawn only when your king protects it.",
        "hints": [
            "Don't move the pawn yet. Its spare moves may be useful later.",
            "Put your king on the same file as the white king, with one square between them.",
            "Play Kd6. When the white king steps aside, step forward past it.",
        ],
        "keyMove": "Kd6",
        "success": "Facing the enemy king with them to move (the opposition) lets your king through.",
    },
    {
        "id": "kp-defend-opposition",
        "chapter": "pawns",
        "title": "Defend with the opposition",
        "fen": "4k3/8/8/4K3/4P3/8/8/8 b - - 0 1",
        "side": "black",
        "goal": "draw",
        "maxMoves": 15,
        "level": 2,
        "lesson": "Now you defend against king and pawn. Stand in front of the pawn and fight for the opposition. "
        "Step 1: play Ke7, so the kings face each other with one square between them and White must move. "
        "Step 2: whenever the white king steps to the side, step the same way to face it again. "
        "Step 3: if you are pushed back, go straight back toward the square in front of the pawn, never to the side. "
        "Done right, White can't get through and it ends in a draw (often stalemate).",
        "hints": [
            "Kings facing each other with one square between: whoever has to move loses ground.",
            "Put your king on the same file as the white king, with one square between them.",
            "Play Ke7.",
        ],
        "keyMove": "Ke7",
        "success": "Stay in front of the pawn and keep the opposition: it's a draw.",
    },
    {
        "id": "kp-square",
        "chapter": "pawns",
        "title": "Rule of the square",
        "fen": "8/8/8/4k3/P7/8/8/7K b - - 0 1",
        "side": "black",
        "goal": "draw",
        "maxMoves": 10,
        "level": 1,
        "lesson": "Can your king catch a passed pawn? Use the rule of the square. "
        "Picture a square from the pawn to its promotion square, as wide as it is tall: here a4, a8, e8, e4. "
        "If your king can step into that square on your move, it catches the pawn. "
        "Your king on e5 is inside it, and the white king on h1 is too far away to help. "
        "Walk toward the pawn and take it.",
        "hints": [
            "Forget the white king. Only the a-pawn matters.",
            "Move toward the pawn. A diagonal step covers ground fastest.",
            "Kd5 or Kd6, then keep heading for the a-file and take the pawn.",
        ],
        "success": "The rule of the square tells you at a glance whether your king can catch a pawn.",
    },
    {
        "id": "kp-key-squares",
        "chapter": "pawns",
        "title": "Key squares",
        "fen": "3k4/8/8/8/8/8/3P4/3K4 w - - 0 1",
        "side": "white",
        "goal": "promote",
        "maxMoves": 20,
        "level": 2,
        "lesson": "Every pawn has key squares. If your king reaches one, the pawn will promote, whatever the other side does. "
        "For a pawn on the 2nd rank, the key squares are the three squares two ranks in front of it: here c4, d4 and e4. "
        "So it is a race: get your king to a key square before the black king can block them. "
        "Leave the pawn at home for now; it may need its spare moves later. "
        "Walk the king forward diagonally: it gets there faster.",
        "hints": [
            "Don't push the pawn yet. The king goes first.",
            "Aim your king at c4, d4 or e4.",
            "Ke2 or Kc2, then keep walking up toward the key squares.",
        ],
        "success": "Reach a key square with your king and the pawn will promote.",
    },
    {
        "id": "kp-rook-pawn",
        "chapter": "pawns",
        "title": "Rook pawn: run to the corner",
        "fen": "8/4k3/8/6K1/7P/8/8/8 b - - 0 1",
        "side": "black",
        "goal": "draw",
        "maxMoves": 15,
        "level": 2,
        "lesson": "A rook pawn (a-pawn or h-pawn) is the hardest pawn to win with. "
        "If the defending king gets to the corner in front of it, it is a draw: "
        "White can't push your king out without giving stalemate. "
        "Here White has the h-pawn. Run toward the corner on h8 (g8 and f8 work too). "
        "Once you are there, just shuffle between those squares.",
        "hints": [
            "Head for the corner in front of the pawn: h8.",
            "Kf7 is a good start. Your king now guards g6 and g7.",
            "Once on g8 or h8, move back and forth. If White takes all your moves, it is stalemate.",
        ],
        "success": "Against a rook pawn, the corner is safe: get there and it's a draw.",
    },
    {
        "id": "kp-outside-passer",
        "chapter": "pawns",
        "title": "The outside passed pawn",
        "fen": "8/8/4k1p1/7p/P3K2P/6P1/8/8 w - - 0 1",
        "side": "white",
        "goal": "promote",
        "maxMoves": 25,
        "level": 2,
        "lesson": "An outside passed pawn is a passed pawn far away from the other pawns. "
        "It works as a decoy: the enemy king must run over to stop it, and then your king eats the pawns on the other side. "
        "Step 1: push the a-pawn. "
        "Step 2: when the black king goes after it, march your king to the black pawns on g6 and h5. "
        "Step 3: win them, then promote one of your own pawns.",
        "hints": [
            "Your a-pawn is far away from everything. Use it.",
            "Push it: a5. The black king has to go and stop it.",
            "When the black king leaves, take your king to the g6 and h5 pawns and win them.",
        ],
        "success": "A far-away passed pawn drags the enemy king away from the real fight.",
    },
    {
        "id": "kp-breakthrough",
        "chapter": "pawns",
        "title": "Pawn breakthrough",
        "fen": "7k/8/8/8/ppp5/8/PPP5/7K b - - 0 1",
        "side": "black",
        "goal": "promote",
        "maxMoves": 8,
        "level": 3,
        "lesson": "Three pawns against three, face to face, and the kings are far away. "
        "One clever pawn sacrifice breaks through and makes a new queen. "
        "Push the middle pawn first. "
        "If White takes it with one pawn, push the pawn on the other side. "
        "If White takes again, the last pawn has a free path to the 1st rank.",
        "hints": [
            "Look at the middle pawn on b4.",
            "Play b3. White has to take it, or you take on a2 or c2.",
            "If axb3, play c3. If cxb3, play a3. One of your pawns gets through.",
        ],
        "keyMove": "b3",
        "success": "Breakthrough: sacrifice the middle pawn and an outside pawn runs through.",
    },
    {
        "id": "kp-distant-opposition",
        "chapter": "pawns",
        "title": "The distant opposition",
        "fen": "1k6/8/8/8/8/8/4P3/2K5 b - - 0 1",
        "side": "black",
        "goal": "draw",
        "maxMoves": 15,
        "level": 3,
        "lesson": "The opposition also works from far away. "
        "If the kings stand on the same file with an odd number of squares between them (1, 3 or 5), "
        "the player who has to move is the one who loses ground. "
        "Here White wants to bring the king to d4, e4 or f4, the key squares of the e2-pawn. "
        "Play Kc7: now 5 squares separate the kings on the c-file and White must move. "
        "Then copy the white king so that after each of your moves the gap is odd again. "
        "As the kings get closer, this turns into the normal opposition and White can't get through.",
        "hints": [
            "Count the squares between the kings when they are on the same file.",
            "An odd number of squares between the kings, with White to move, means you have the opposition.",
            "Play Kc7. If the white king goes to d2, answer Kd6.",
        ],
        "keyMove": "Kc7",
        "success": "The opposition works from far away too: keep an odd gap between the kings.",
    },
    # ------------------------------------------------------------------ rooks
    {
        "id": "rook-lucena",
        "chapter": "rooks",
        "title": "Lucena: build a bridge",
        "fen": "2r5/R7/8/8/8/8/1p1K4/1k6 b - - 0 1",
        "side": "black",
        "goal": "promote",
        "maxMoves": 20,
        "level": 3,
        "lesson": "The Lucena position is how you win with rook and pawn against rook. "
        "Your king sits on b1, in front of your b2-pawn, and the white king is cut off, but if your king steps out, the white rook checks it again and again. "
        "The answer is to build a bridge. "
        "Step 1: check the white king one more file away with Rd8+, then put your rook on the 5th rank with Rd5. "
        "Step 2: walk your king out (Kc2, then down the board). "
        "Step 3: when the white rook checks, block on the 5th rank with your rook, and the pawn queens.",
        "hints": [
            "Your king needs a shelter from rook checks before it leaves b1.",
            "First check the white king away from the pawn: Rd8+.",
            "Then Rd5, walk your king out, and block the checks with your rook on the 5th rank.",
        ],
        "success": "Build a bridge: your rook blocks the checks and the pawn queens.",
    },
    {
        "id": "rook-philidor",
        "chapter": "rooks",
        "title": "Philidor: the third-rank defence",
        "fen": "4k3/7R/r7/4PK2/8/8/8/8 b - - 0 1",
        "side": "black",
        "goal": "draw",
        "maxMoves": 15,
        "level": 3,
        "lesson": "The Philidor position is how you draw with rook against rook and pawn. Your king stands in front of the pawn. "
        "Step 1: keep your rook on the 6th rank (your third rank), so the white king can't step up to the 6th rank. "
        "Step 2: wait by moving the rook along the 6th rank, far from the white king. "
        "Step 3: the moment White pushes the pawn to e6, the white king has no shelter left. "
        "Drop your rook to the back (for example Ra1) and check the king from behind until White gives up.",
        "hints": [
            "Don't let the white king reach the 6th rank.",
            "Keep your rook on the 6th rank, far from the white king: a6, b6 or c6.",
            "When the pawn moves to e6, go to the 1st rank with your rook and keep checking from behind.",
        ],
        "success": "Rook on your third rank, then checks from behind once the pawn moves: the Philidor draw.",
    },
    {
        "id": "rook-behind-passer",
        "chapter": "rooks",
        "title": "Rook behind the passed pawn",
        "fen": "8/r4pk1/P5p1/8/2K5/6P1/5P2/R7 w - - 0 1",
        "side": "white",
        "goal": "promote",
        "maxMoves": 20,
        "level": 2,
        "lesson": "Rooks belong behind passed pawns. Your rook on a1 is behind the a-pawn: "
        "every time the pawn moves up, your rook gets more space. "
        "The black rook on a7 is in front of the pawn, so it can only sit and watch. "
        "Step 1: keep your rook behind the pawn. "
        "Step 2: bring your king over to help, toward b6 and b7. "
        "Step 3: when the black rook has to leave the a-file, push the pawn and queen it.",
        "hints": [
            "Your rook is already in the right place. Now use your king.",
            "Walk your king toward b6: Kb5, then Kb6.",
            "When your king attacks the black rook, it must leave. Then push the pawn.",
        ],
        "success": "Rook behind the passed pawn and king next to it: the pawn goes through.",
    },
    {
        "id": "rook-cut-off",
        "chapter": "rooks",
        "title": "Cut the king off",
        "fen": "7r/8/6k1/2KP4/8/8/8/4R3 w - - 0 1",
        "side": "white",
        "goal": "promote",
        "maxMoves": 20,
        "level": 2,
        "lesson": "With rook and pawn against rook, job one is to keep the enemy king away from your pawn. "
        "Your rook on e1 holds the e-file, so the black king on g6 can't cross over to stop the d-pawn. "
        "Step 1: keep the king cut off (on the e-file, or one file closer with Rf1). "
        "Step 2: walk your king and pawn up the board together. "
        "Step 3: the black rook will give checks. Step next to or in front of your pawn and keep going.",
        "hints": [
            "Never let the black king cross the e-file.",
            "Push the pawn with your king right next to it.",
            "If the black rook checks, move your king next to the pawn. When the checks run out, push the pawn.",
        ],
        "success": "Cut the king off first, then king and pawn walk up together.",
    },
    # ------------------------------------------------------------------ queen
    {
        "id": "queen-vs-centre-pawn",
        "chapter": "queen",
        "title": "Queen vs centre pawn",
        "fen": "7q/3PK3/8/8/8/8/1k6/8 b - - 0 1",
        "side": "black",
        "goal": "mate",
        "maxMoves": 32,
        "level": 3,
        "lesson": "A queen beats a centre pawn on the 7th rank, even with its king next to it. The plan is a staircase. "
        "Step 1: check or pin until the white king has to stand in front of its own pawn, on d8. "
        "Step 2: the pawn is now blocked, so you get a free move: bring your king one step closer. "
        "Step 3: repeat, chasing the king back to d8 and then taking another king step. "
        "Step 4: when your king is close, win the pawn and give mate.",
        "hints": [
            "Use checks to force the white king onto d8, in front of its pawn.",
            "Each time the white king sits on d8, you have a free move: bring your king closer.",
            "When the white king steps off d8, check or pin again so it has to go back. Never let the pawn queen.",
        ],
        "success": "Check until the king blocks its own pawn, then step closer with your king.",
    },
    {
        "id": "queen-vs-rook-pawn",
        "chapter": "queen",
        "title": "Rook pawn: the stalemate save",
        "fen": "7K/8/8/8/8/8/p7/1k4Q1 b - - 0 1",
        "side": "black",
        "goal": "draw",
        "maxMoves": 15,
        "level": 2,
        "lesson": "A queen usually beats a pawn. But a rook pawn (a- or h-pawn) on its 7th rank, with its king next to it, "
        "is a draw when the enemy king is far away. "
        "The reason is stalemate: when your king hides on a1 in front of the pawn, White can't come closer without "
        "taking away all your moves. "
        "Step 1: stay next to your pawn. "
        "Step 2: when checked, go to b2, b1 or a1. "
        "Step 3: never run away from the pawn.",
        "hints": [
            "Your king must stay next to the a-pawn.",
            "Kc2 runs away from the pawn and loses it.",
            "Play Kb2. If White checks again, go to a1 or b1 and keep guarding the pawn.",
        ],
        "keyMove": "Kb2",
        "success": "A rook pawn and a king in the corner can save the game because of stalemate.",
    },
    # -------------------------------------------------------------- practical
    {
        "id": "bishop-pawn-convert",
        "chapter": "practical",
        "title": "Extra bishop: walk the pawn home",
        "fen": "8/8/8/3k4/8/3BK3/3P4/8 w - - 0 1",
        "side": "white",
        "goal": "promote",
        "maxMoves": 20,
        "level": 1,
        "lesson": "With an extra piece, the simplest plan is to make a new queen. "
        "Use your king and bishop to clear the way for the pawn. "
        "Step 1: use bishop checks to push the black king back. "
        "Step 2: keep your king next to the pawn. "
        "Step 3: push the pawn only to squares your king or bishop protects. "
        "No hurry: Black can't stop it if you go step by step.",
        "hints": [
            "Don't push the pawn yet. Push the black king back first.",
            "Be4+ is a safe check: your king on e3 protects the bishop.",
            "Then walk the pawn up with your king right next to it.",
        ],
        "success": "With an extra piece, king and bishop clear the path and the pawn walks home.",
    },
    {
        "id": "dont-stalemate-1",
        "chapter": "practical",
        "title": "Don't stalemate!",
        "fen": "8/8/8/8/4q3/1k6/8/K7 b - - 0 1",
        "side": "black",
        "goal": "mate",
        "maxMoves": 3,
        "level": 1,
        "lesson": "Stalemate: the player to move has no legal move and is not in check. It is a draw. "
        "It happens most when one side has only a king left. "
        "Look at the white king on a1: right now it has no legal move. "
        "So if you play a quiet move, it is stalemate. "
        "When the enemy king has no moves, you must give check, and here that check can be mate.",
        "hints": [
            "Count White's moves after your move. Zero moves and no check means a draw.",
            "You need a check right now.",
            "Check along the 1st rank: Qe1 is mate (Qh1 works too).",
        ],
        "success": "When the enemy king has no moves, check now, or it's stalemate.",
    },
]


# --------------------------------------------------------------------------
# Validation
# --------------------------------------------------------------------------

GOALS = {"mate", "promote", "draw", "win"}
WIN_MIN = 500  # centipawns: mate/promote/win positions must be at least +5
DRAW_BAND = 150  # draw positions must be within -1.5 .. +1.5
KEY_TOLERANCE = 30  # key move within 0.3 pawns of the best move
SAN_TOKEN = re.compile(r"\b(?:[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8]|[a-h][1-8])(?:=[QRBN])?[+#]?")
SQUARE = re.compile(r"\b([a-h][1-8])\b")
PIECE_SQUARE = re.compile(r"\b(king|queen|rook|bishop|knight|pawn|pawns)\s+on\s+([a-h][1-8])", re.I)
PIECE_TYPES = {"king": chess.KING, "queen": chess.QUEEN, "rook": chess.ROOK,
               "bishop": chess.BISHOP, "knight": chess.KNIGHT, "pawn": chess.PAWN, "pawns": chess.PAWN}


def cp(score):
    """Score (PovScore already turned to the student's side) as centipawns."""
    return score.score(mate_score=100000)


def fmt(score):
    m = score.mate()
    if m is not None:
        return f"#{m}"
    return f"{score.score() / 100:+.2f}"


def text_checks(ex, board):
    """Cheap consistency checks of lesson/hints against the board."""
    warns = []
    text = " ".join([ex["lesson"], *ex["hints"], ex["success"]])
    # "the rook on c1", "pawns on f2, g2" -> a piece of that type must stand there.
    for m in PIECE_SQUARE.finditer(text):
        sq = chess.parse_square(m.group(2).lower())
        piece = board.piece_at(sq)
        if piece is None or piece.piece_type != PIECE_TYPES[m.group(1).lower()]:
            warns.append(f"text says {m.group(1)} on {m.group(2)} but board has {piece}")
    return warns


def notes_for_review(ex, board):
    """Print every square and move named in the text so a human can re-read it."""
    text = " ".join([ex["lesson"], *ex["hints"]])
    moves = []
    for tok in sorted(set(SAN_TOKEN.findall(text))):
        if re.fullmatch(r"[a-h][1-8]", tok):
            continue
        try:
            board.parse_san(tok)
            moves.append(f"{tok}(legal now)")
        except ValueError:
            moves.append(f"{tok}(later)")
    return moves


def validate(engine, limit):
    ids = set()
    chapter_ids = {c["id"] for c in CHAPTERS}
    rows = []
    errors = 0
    for ex in EXERCISES:
        warns = []
        for field in ("id", "chapter", "title", "fen", "side", "goal", "maxMoves", "level", "lesson", "hints", "success"):
            if field not in ex:
                warns.append(f"missing {field}")
        if ex["id"] in ids:
            warns.append("duplicate id")
        ids.add(ex["id"])
        if ex["chapter"] not in chapter_ids:
            warns.append("unknown chapter")
        if ex["goal"] not in GOALS:
            warns.append("unknown goal")
        if ex["level"] not in (1, 2, 3):
            warns.append("bad level")
        if len(ex["hints"]) != 3:
            warns.append("need 3 hints")

        board = chess.Board(ex["fen"])
        if not board.is_valid():
            warns.append(f"invalid position: {board.status()!r}")
        side = chess.WHITE if ex["side"] == "white" else chess.BLACK
        if board.turn != side:
            warns.append("side to move != side")
        if board.is_game_over(claim_draw=True):
            warns.append("already game over")
        warns += text_checks(ex, board)

        info = engine.analyse(board, limit)
        if ex["goal"] == "mate" and info["score"].pov(side).mate() is None:
            # Long mates (queen vs pawn) need more time before Stockfish proves them.
            info = engine.analyse(board, chess.engine.Limit(depth=40, time=limit.time * 5))
        if ex["goal"] in ("promote", "win") and cp(info["score"].pov(side)) < WIN_MIN:
            # Rook endings sit near the threshold at low depth: look deeper before warning.
            info = engine.analyse(board, chess.engine.Limit(depth=40, time=limit.time * 5))
        score = info["score"].pov(side)
        best = info["pv"][0]
        mate = score.mate()
        value = cp(score)
        if ex["goal"] in ("mate", "promote", "win"):
            if not (value >= WIN_MIN or (mate is not None and mate > 0)):
                warns.append(f"not clearly winning ({fmt(score)})")
        if ex["goal"] == "mate":
            if mate is None or mate <= 0:
                warns.append("no forced mate found")
            else:
                need = max(math.ceil(1.5 * mate), mate + 2)
                if ex["maxMoves"] < need:
                    warns.append(f"maxMoves {ex['maxMoves']} < {need} (mate in {mate})")
                if ex["maxMoves"] > max(2 * mate + 8, 25):
                    warns.append(f"maxMoves {ex['maxMoves']} looks too loose for mate in {mate}")
        if ex["goal"] == "draw":
            if mate is not None or abs(value) > DRAW_BAND:
                warns.append(f"draw position scored {fmt(score)}")
        if ex["goal"] in ("promote", "draw", "win") and not 4 <= ex["maxMoves"] <= 40:
            warns.append("maxMoves out of range")

        key_txt = ""
        if "keyMove" in ex:
            try:
                key = board.parse_san(ex["keyMove"])
            except ValueError:
                warns.append(f"keyMove {ex['keyMove']} illegal")
                key = None
            if key is not None:
                if board.san(key) != ex["keyMove"]:
                    warns.append(f"keyMove should be written {board.san(key)}")
                kinfo = engine.analyse(board, limit, root_moves=[key])
                kscore = kinfo["score"].pov(side)
                kval = cp(kscore)
                ok = key == best or kval >= value - KEY_TOLERANCE
                if mate is not None and mate > 0 and kscore.mate() is not None and kscore.mate() > 0:
                    ok = True  # keeps the forced mate
                if ex["goal"] == "draw" and kscore.mate() is None and abs(kval) <= DRAW_BAND:
                    ok = True  # keeps the draw
                if not ok:
                    warns.append(f"keyMove {ex['keyMove']} scores {fmt(kscore)} vs best {board.san(best)} {fmt(score)}")
                key_txt = f"{ex['keyMove']}={fmt(kscore)}"

        errors += bool(warns)
        rows.append({
            "id": ex["id"], "side": ex["side"], "goal": ex["goal"], "score": fmt(score),
            "mate": str(mate) if mate is not None else "-", "max": ex["maxMoves"],
            "best": board.san(best), "depth": info.get("depth"), "key": key_txt,
            "moves": notes_for_review(ex, board), "warn": "; ".join(warns),
        })
        print(f"checked {ex['id']:<24} {fmt(score):>7}  depth {info.get('depth')}", flush=True)
    return rows, errors


def main():
    quick = "--quick" in sys.argv
    limit = chess.engine.Limit(depth=30, time=1.0 if quick else 6.0)
    engine = chess.engine.SimpleEngine.popen_uci(STOCKFISH)
    engine.configure({"Threads": 1, "Hash": 256})  # one thread: same result every run
    try:
        rows, errors = validate(engine, limit)
    finally:
        engine.quit()

    print()
    head = f"{'id':<24} {'side':<5} {'goal':<7} {'score':>7} {'mate':>4} {'max':>3} {'d':>3}  {'best':<7} {'key':<12} warnings"
    print(head)
    print("-" * len(head))
    for r in rows:
        print(f"{r['id']:<24} {r['side']:<5} {r['goal']:<7} {r['score']:>7} {r['mate']:>4} {r['max']:>3} "
              f"{r['depth'] or 0:>3}  {r['best']:<7} {r['key']:<12} {r['warn'] or 'none'}")
    if "--moves" in sys.argv:
        print("\nMoves named in lessons/hints (for re-reading against the board):")
        for r in rows:
            print(f"  {r['id']:<24} {', '.join(r['moves'])}")

    counts = {c["id"]: sum(e["chapter"] == c["id"] for e in EXERCISES) for c in CHAPTERS}
    print("\nExercises per chapter:", counts, "total", len(EXERCISES))
    if errors:
        print(f"\n{errors} exercise(s) with warnings: JSON not written.")
        sys.exit(1)

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({"chapters": CHAPTERS, "exercises": EXERCISES}, indent=2, ensure_ascii=False) + "\n")
    print(f"\nWrote {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
