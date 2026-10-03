"""
Review of a single move: how bad was it, and why.

The browser runs Stockfish and sends us two numbers: the best evaluation
available before the move and the evaluation after the move, both from the
mover's point of view. We turn that into a classification using the
win-probability drop (the same idea Lichess uses), then use the tactical
detectors to explain the concrete reason in plain Portuguese.
"""

import math
from dataclasses import dataclass

import chess

from app.services import tactics
from app.services.tactics import material_pt, piece_phrase, san_pt

# (max win% drop, key, label, symbol), checked in order.
CLASSIFICATIONS = (
    (2.0, "excellent", "Excelente", "!"),
    (10.0, "good", "Bom lance", ""),
    (20.0, "inaccuracy", "Imprecisão", "?!"),
    (30.0, "mistake", "Erro", "?"),
    (math.inf, "blunder", "Erro grave", "??"),
)


@dataclass
class Score:
    """Engine score from a given side's point of view."""
    cp: int | None = None
    mate: int | None = None


def win_percent(score: Score) -> float:
    """Expected score in % (0-100) for the side the score belongs to."""
    if score.mate is not None:
        if score.mate > 0:
            return 100.0
        if score.mate < 0:
            return 0.0
        return 0.0  # "mate 0": the side to move is already mated
    cp = max(-1000, min(1000, score.cp or 0))
    return 50 + 50 * (2 / (1 + math.exp(-0.00368208 * cp)) - 1)


def pv_to_san(board: chess.Board, uci_moves: list[str], max_plies: int = 8) -> list[str]:
    """Convert a UCI principal variation to Portuguese SAN, stopping at the
    first illegal move (stale engine output should never crash a review)."""
    board = board.copy(stack=False)
    sans = []
    for uci in uci_moves[:max_plies]:
        try:
            move = chess.Move.from_uci(uci)
        except ValueError:
            break
        if move not in board.legal_moves:
            break
        sans.append(san_pt(board.san(move)))
        board.push(move)
    return sans


def _fact(kind: str, text: str, squares=(), arrows=()) -> dict:
    return {
        "kind": kind,
        "text": text,
        "squares": [chess.square_name(s) for s in squares],
        "arrows": [[chess.square_name(a), chess.square_name(b)] for a, b in arrows],
    }


def _parse_move(board: chess.Board, uci: str | None) -> chess.Move | None:
    if not uci:
        return None
    try:
        move = chess.Move.from_uci(uci)
    except ValueError:
        return None
    return move if move in board.legal_moves else None


def _why_move_is_good(board: chess.Board, move: chess.Move) -> str | None:
    """Short tactical reason a move is strong, if a detector recognises one."""
    after = board.copy(stack=False)
    after.push(move)
    if after.is_checkmate():
        return "é xeque-mate"
    if board.is_capture(move):
        gain = tactics.see_capture(board, move)
        if gain > 0:
            return f"ganha {material_pt(gain)}"
    fork = tactics.fork_after(board, move)
    if fork is not None:
        targets = " e ".join(piece_phrase(board.piece_type_at(t), t, mine=False) for t in fork.targets)
        return f"faz um garfo e ataca {targets}"
    return None


def review_move(
    fen: str,
    move_uci: str,
    eval_before: Score,
    eval_after: Score,
    best_move_uci: str | None = None,
    best_pv: list[str] | None = None,
    reply_pv: list[str] | None = None,
) -> dict:
    """
    Classify a move and explain it.

    Args:
        fen: Position before the move.
        move_uci: The move played.
        eval_before: Best engine score before the move (mover's POV).
        eval_after: Engine score after the move (mover's POV).
        best_move_uci: Engine's best move in the position before.
        best_pv: Engine's main line from the position before.
        reply_pv: Engine's main line for the opponent after the move.

    Raises:
        ValueError: if the FEN or the move is invalid.
    """
    before = chess.Board(fen)
    move = _parse_move(before, move_uci)
    if move is None:
        raise ValueError(f"Lance ilegal: {move_uci}")
    mover = before.turn
    best_move = _parse_move(before, best_move_uci)

    after = before.copy(stack=False)
    after.push(move)
    move_san = san_pt(before.san(move))

    # Game-ending moves are scored exactly, not by the engine.
    if after.is_checkmate():
        eval_after = Score(mate=1)
    elif after.is_game_over():
        eval_after = Score(cp=0)

    win_before = win_percent(eval_before)
    win_after = win_percent(eval_after)
    drop = 0.0 if move == best_move else max(0.0, win_before - win_after)

    if move == best_move:
        key, label, symbol = "best", "Melhor lance", "!"
    else:
        key, label, symbol = next((k, l, s) for limit, k, l, s in CLASSIFICATIONS if drop < limit)

    facts: list[dict] = []
    moved_type = after.piece_type_at(move.to_square)

    # --- What went wrong -------------------------------------------------
    opponent_mates = tactics.mates_in_one(after.copy(stack=False))
    if opponent_mates:
        mate = opponent_mates[0]
        facts.append(_fact(
            "allows_mate",
            f"Depois de {move_san}, o adversário tem xeque-mate com {san_pt(after.san(mate))}.",
            [mate.to_square], [(mate.from_square, mate.to_square)],
        ))

    if before.is_capture(move):
        net = tactics.see_capture(before, move)
        if net < 0:
            facts.append(_fact(
                "bad_trade",
                f"A captura {move_san} perde material: depois das trocas em "
                f"{chess.square_name(move.to_square)} ficas com menos {material_pt(-net)}.",
                [move.to_square],
            ))
    else:
        gain, capture = tactics.attacker_gain_on(after, move.to_square)
        if gain > 0 and capture is not None and moved_type is not None:
            facts.append(_fact(
                "moved_piece_hangs",
                f"{piece_phrase(moved_type, move.to_square, mine=True).capitalize()} fica pendurad"
                f"{'a' if tactics.PIECE_NAMES_PT[moved_type][1] else 'o'}: o adversário joga "
                f"{san_pt(after.san(capture))} e ganha {material_pt(gain)}.",
                [move.to_square], [(capture.from_square, capture.to_square)],
            ))

    hanging_before = {e.square for e in tactics.pieces_en_prise(before, mover)}
    hanging_after = tactics.pieces_en_prise(after, mover)
    for entry in hanging_after:
        if entry.square == move.to_square:
            continue
        phrase = piece_phrase(entry.piece_type, entry.square, mine=True)
        if entry.square in hanging_before:
            if key in ("inaccuracy", "mistake", "blunder"):
                facts.append(_fact(
                    "ignored_threat",
                    f"Não respondeste à ameaça: {phrase} continua em perigo "
                    f"({san_pt(after.san(entry.capture))} ganha {material_pt(entry.loss)}).",
                    [entry.square], [(entry.capture.from_square, entry.capture.to_square)],
                ))
        else:
            facts.append(_fact(
                "left_hanging",
                f"Este lance deixou {phrase} sem proteção: "
                f"{san_pt(after.san(entry.capture))} ganha {material_pt(entry.loss)}.",
                [entry.square], [(entry.capture.from_square, entry.capture.to_square)],
            ))

    # --- What was good ----------------------------------------------------
    played_reason = _why_move_is_good(before, move)
    if played_reason and key in ("best", "excellent", "good"):
        facts.append(_fact("good_idea", f"{move_san} {played_reason}.", [move.to_square],
                           [(move.from_square, move.to_square)]))

    # --- What was better --------------------------------------------------
    best_move_san = san_pt(before.san(best_move)) if best_move else None
    if best_move and move != best_move and key not in ("excellent",):
        reason = _why_move_is_good(before, best_move)
        if eval_before.mate is not None and eval_before.mate > 0 and \
                (eval_after.mate is None or eval_after.mate <= 0):
            text = f"Havia mate forçado! Melhor era {best_move_san}."
        elif reason:
            text = f"Melhor era {best_move_san}, que {reason}."
        else:
            text = f"O motor preferia {best_move_san}."
        facts.append(_fact("better_move", text, [best_move.to_square],
                           [(best_move.from_square, best_move.to_square)]))

    reply_line = pv_to_san(after, reply_pv or [])
    best_line = pv_to_san(before, best_pv or [])

    if facts:
        summary = " ".join(f["text"] for f in facts[:2])
    elif key in ("inaccuracy", "mistake", "blunder") and reply_line:
        summary = f"{move_san} piora a tua posição. A resposta forte é {reply_line[0]}."
    else:
        summary = f"{move_san} mantém a posição equilibrada." if key != "best" else \
            f"{move_san} é o lance que o motor também escolheria."

    return {
        "move_san": move_san,
        "classification": key,
        "label": label,
        "symbol": symbol,
        "win_before": round(win_before, 1),
        "win_after": round(win_after, 1),
        "win_drop": round(drop, 1),
        "best_move_san": best_move_san,
        "best_line_san": best_line,
        "reply_line_san": reply_line,
        "facts": facts,
        "summary": summary,
    }
