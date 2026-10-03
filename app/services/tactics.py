"""
Deterministic tactical detectors built on python-chess.

Everything here is exact board logic (no engine, no LLM), so it can be
trusted when we tell the player "your knight is hanging". The engine says
*how much* a move costs; these detectors say *why*.

Material is counted in pawns (P=1, N=B=3, R=5, Q=9).
"""

from dataclasses import dataclass, field

import chess

PIECE_VALUES = {
    chess.PAWN: 1,
    chess.KNIGHT: 3,
    chess.BISHOP: 3,
    chess.ROOK: 5,
    chess.QUEEN: 9,
    chess.KING: 0,
}
# Used only to pick the least valuable attacker first; the king goes last.
_ORDER_VALUES = {**PIECE_VALUES, chess.KING: 100}

# Portuguese names and grammatical gender (True = feminine).
PIECE_NAMES_PT = {
    chess.PAWN: ("peão", False),
    chess.KNIGHT: ("cavalo", False),
    chess.BISHOP: ("bispo", False),
    chess.ROOK: ("torre", True),
    chess.QUEEN: ("dama", True),
    chess.KING: ("rei", False),
}

# SAN letters in Portuguese notation (C=cavalo, B=bispo, T=torre, D=dama, R=rei).
_SAN_PT = str.maketrans({"N": "C", "B": "B", "R": "T", "Q": "D", "K": "R"})


def san_pt(san: str) -> str:
    """Translate English SAN (Nf3, Qxd8+) into Portuguese SAN (Cf3, Dxd8+)."""
    return san.translate(_SAN_PT)


def piece_name(piece_type: chess.PieceType) -> str:
    return PIECE_NAMES_PT[piece_type][0]


def piece_phrase(piece_type: chess.PieceType, square: chess.Square | None, mine: bool) -> str:
    """'o teu cavalo em c3', 'a torre adversária em a8', ..."""
    name, feminine = PIECE_NAMES_PT[piece_type]
    if mine:
        text = f"{'a tua' if feminine else 'o teu'} {name}"
    else:
        text = f"{'a' if feminine else 'o'} {name} {'adversária' if feminine else 'adversário'}"
    if square is not None:
        text += f" em {chess.square_name(square)}"
    return text


def material_pt(pawns: int) -> str:
    """'1 peão', '3 pontos de material', ... (P=1, N=B=3, R=5, Q=9)."""
    return "1 peão" if pawns == 1 else f"{pawns} pontos de material"


# ---------------------------------------------------------------------------
# Static exchange evaluation
# ---------------------------------------------------------------------------

def _captures_to(board: chess.Board, square: chess.Square) -> list[chess.Move]:
    moves = []
    for move in board.generate_legal_captures(to_mask=chess.BB_SQUARES[square]):
        if move.promotion not in (None, chess.QUEEN):
            continue
        if board.is_en_passant(move):
            continue
        moves.append(move)
    return moves


def _capture_value(board: chess.Board, move: chess.Move) -> int:
    if board.is_en_passant(move):
        value = PIECE_VALUES[chess.PAWN]
    else:
        captured = board.piece_type_at(move.to_square)
        value = PIECE_VALUES[captured] if captured else 0
    if move.promotion:
        value += PIECE_VALUES[move.promotion] - PIECE_VALUES[chess.PAWN]
    return value


def _see_square(board: chess.Board, square: chess.Square) -> int:
    """Best material gain for the side to move from capturing on `square`
    (they may also decline, so the result is never negative)."""
    captures = _captures_to(board, square)
    if not captures:
        return 0
    move = min(captures, key=lambda m: _ORDER_VALUES[board.piece_type_at(m.from_square)])
    value = _capture_value(board, move)
    board.push(move)
    gain = value - _see_square(board, square)
    board.pop()
    return max(0, gain)


def see_capture(board: chess.Board, move: chess.Move) -> int:
    """Net material result of playing the capture `move` and letting both
    sides keep recapturing on that square with their cheapest piece.
    Can be negative (e.g. queen takes a defended pawn)."""
    board = board.copy(stack=False)
    value = _capture_value(board, move)
    board.push(move)
    return value - _see_square(board, move.to_square)


def attacker_gain_on(board: chess.Board, square: chess.Square) -> tuple[int, chess.Move | None]:
    """Best SEE gain (and the capture achieving it) for the side to move
    against the piece on `square`."""
    best_gain, best_move = 0, None
    for move in _captures_to(board, square):
        gain = see_capture(board, move)
        if gain > best_gain:
            best_gain, best_move = gain, move
    return best_gain, best_move


# ---------------------------------------------------------------------------
# Detectors
# ---------------------------------------------------------------------------

@dataclass
class EnPrise:
    square: chess.Square
    piece_type: chess.PieceType
    loss: int
    capture: chess.Move


def _as_attacker_to_move(board: chess.Board, victim: chess.Color) -> chess.Board | None:
    """Copy of the board with the opponent of `victim` to move (a null move
    if needed). None when that is impossible because `victim` is in check."""
    board = board.copy(stack=False)
    if board.turn == victim:
        if board.is_check():
            return None
        board.push(chess.Move.null())
    return board


def pieces_en_prise(board: chess.Board, color: chess.Color) -> list[EnPrise]:
    """Pieces of `color` that the opponent could win material against if
    it were the opponent's turn, sorted by how much would be lost."""
    attacker_board = _as_attacker_to_move(board, color)
    if attacker_board is None:
        return []
    found = []
    for square in chess.SquareSet(attacker_board.occupied_co[color] & ~attacker_board.kings):
        gain, move = attacker_gain_on(attacker_board, square)
        if gain > 0 and move is not None:
            found.append(EnPrise(square, attacker_board.piece_type_at(square), gain, move))
    found.sort(key=lambda e: e.loss, reverse=True)
    return found


def mates_in_one(board: chess.Board) -> list[chess.Move]:
    """Moves for the side to move that deliver immediate checkmate."""
    mates = []
    for move in board.legal_moves:
        board.push(move)
        if board.is_checkmate():
            mates.append(move)
        board.pop()
    return mates


def mate_threats(board: chess.Board, color: chess.Color) -> list[chess.Move]:
    """Mates in one the opponent of `color` would have if `color` passed."""
    attacker_board = _as_attacker_to_move(board, color)
    return mates_in_one(attacker_board) if attacker_board is not None else []


@dataclass
class Fork:
    move: chess.Move
    piece_type: chess.PieceType
    targets: list[chess.Square] = field(default_factory=list)


def fork_after(board: chess.Board, move: chess.Move) -> Fork | None:
    """If `move` (by the side to move) attacks two or more valuable targets
    with the moved piece while that piece is safe, describe the fork."""
    mover = board.turn
    piece_type = board.piece_type_at(move.from_square)
    if piece_type is None:
        return None
    if move.promotion:
        piece_type = move.promotion
    after = board.copy(stack=False)
    after.push(move)
    # The forking piece must not simply be lost.
    if _see_square(after, move.to_square) > 0:
        return None
    targets = []
    for target in after.attacks(move.to_square) & after.occupied_co[not mover]:
        target_type = after.piece_type_at(target)
        if target_type == chess.KING:
            targets.append(target)
        elif PIECE_VALUES[target_type] > PIECE_VALUES[piece_type]:
            targets.append(target)
        elif not after.is_attacked_by(not mover, target) and target_type != chess.PAWN:
            targets.append(target)
    if len(targets) < 2:
        return None
    return Fork(move, piece_type, sorted(targets))


def forks_available(board: chess.Board) -> list[Fork]:
    forks = []
    for move in board.legal_moves:
        fork = fork_after(board, move)
        if fork is not None:
            forks.append(fork)
    return forks


def winning_captures(board: chess.Board) -> list[tuple[chess.Move, int]]:
    """Captures for the side to move that win material after exchanges."""
    found = []
    for move in board.generate_legal_captures():
        gain = see_capture(board, move)
        if gain > 0:
            found.append((move, gain))
    found.sort(key=lambda item: item[1], reverse=True)
    return found


def absolute_pins(board: chess.Board, color: chess.Color) -> list[tuple[chess.Square, chess.Square]]:
    """(pinned square, pinning piece square) for pieces of `color` pinned
    to their own king. Pawns are ignored to keep the noise down."""
    pins = []
    king = board.king(color)
    if king is None:
        return pins
    for square in chess.SquareSet(board.occupied_co[color] & ~board.kings & ~board.pawns):
        if board.is_pinned(color, square):
            ray = board.pin(color, square)
            pinner = next((s for s in ray & board.occupied_co[not color]
                           if board.piece_type_at(s) in (chess.BISHOP, chess.ROOK, chess.QUEEN)), None)
            if pinner is not None:
                pins.append((square, pinner))
    return pins


# ---------------------------------------------------------------------------
# Position insights for the coach panel
# ---------------------------------------------------------------------------

def _side_word(square: chess.Square) -> str:
    file = chess.square_file(square)
    if file <= 2:
        return "na ala da dama"
    if file >= 5:
        return "na ala do rei"
    return "no centro"


def _insight(kind: str, severity: str, nudge: str, hint: str, solution: str,
             squares: list[chess.Square], arrows: list[tuple[chess.Square, chess.Square]]) -> dict:
    return {
        "kind": kind,
        "severity": severity,
        "nudge": nudge,
        "hint": hint,
        "solution": solution,
        "squares": [chess.square_name(s) for s in squares],
        "arrows": [[chess.square_name(a), chess.square_name(b)] for a, b in arrows],
    }


def position_insights(board: chess.Board) -> dict:
    """
    Coach insights for the side to move: dangers first, then chances.

    Each insight carries three disclosure levels (nudge, hint, solution) so
    the UI can give as little help as the player asks for.
    """
    me = board.turn
    dangers: list[dict] = []
    chances: list[dict] = []

    if board.is_game_over():
        return {"dangers": dangers, "chances": chances}

    if board.is_check():
        checkers = list(board.checkers())
        dangers.append(_insight(
            "check", "high",
            "Estás em xeque: tens de resolver isso primeiro.",
            "Podes fugir com o rei, bloquear ou capturar a peça que dá xeque.",
            f"Estás em xeque de {piece_phrase(board.piece_type_at(checkers[0]), checkers[0], mine=False)}.",
            checkers, [(checkers[0], board.king(me))],
        ))

    threatened_mates = mate_threats(board, me)
    for mate in threatened_mates[:1]:
        dangers.append(_insight(
            "mate_threat", "high",
            "Cuidado: o adversário tem uma ameaça muito perigosa.",
            "Verifica a segurança do teu rei.",
            f"O adversário ameaça mate com {san_pt(_san_for_opponent(board, mate))}.",
            [mate.to_square], [(mate.from_square, mate.to_square)],
        ))

    for threat in [t for t in pieces_en_prise(board, me) if t.capture not in threatened_mates][:3]:
        dangers.append(_insight(
            "hanging", "high" if threat.loss >= 3 else "medium",
            "Atenção: tens material em perigo.",
            f"Olha para as tuas peças {_side_word(threat.square)}.",
            f"{piece_phrase(threat.piece_type, threat.square, mine=True).capitalize()} pode ser capturad"
            f"{'a' if PIECE_NAMES_PT[threat.piece_type][1] else 'o'}: perdes {material_pt(threat.loss)}"
            f" se não fizeres nada (ex.: {san_pt(_san_for_opponent(board, threat.capture))}).",
            [threat.square], [(threat.capture.from_square, threat.capture.to_square)],
        ))

    for pinned, pinner in absolute_pins(board, me)[:2]:
        dangers.append(_insight(
            "pin", "low",
            "Uma das tuas peças não se pode mexer livremente.",
            f"Há uma cravada {_side_word(pinned)}.",
            f"{piece_phrase(board.piece_type_at(pinned), pinned, mine=True).capitalize()} está cravad"
            f"{'a' if PIECE_NAMES_PT[board.piece_type_at(pinned)][1] else 'o'} ao rei por "
            f"{piece_phrase(board.piece_type_at(pinner), pinner, mine=False)}.",
            [pinned, pinner], [(pinner, pinned)],
        ))

    for mate in mates_in_one(board)[:1]:
        chances.append(_insight(
            "mate", "high",
            "Há um lance que acaba o jogo!",
            f"Procura um xeque com {_article_piece(board.piece_type_at(mate.from_square))}.",
            f"{san_pt(board.san(mate))} é xeque-mate.",
            [mate.to_square], [(mate.from_square, mate.to_square)],
        ))

    for move, gain in winning_captures(board)[:2]:
        victim = board.piece_type_at(move.to_square) or chess.PAWN
        chances.append(_insight(
            "win_material", "high" if gain >= 3 else "medium",
            "Há material para ganhar nesta posição.",
            f"Olha para {piece_phrase(victim, None, mine=False)} {_side_word(move.to_square)}.",
            f"{san_pt(board.san(move))} ganha {material_pt(gain)}: "
            f"{piece_phrase(victim, move.to_square, mine=False)} não está bem defendid"
            f"{'a' if PIECE_NAMES_PT[victim][1] else 'o'}.",
            [move.to_square], [(move.from_square, move.to_square)],
        ))

    for fork in forks_available(board)[:2]:
        targets = ", ".join(piece_phrase(board.piece_type_at(t), t, mine=False) for t in fork.targets)
        chances.append(_insight(
            "fork", "medium",
            "Há uma oportunidade tática: procura um ataque duplo.",
            f"Procura um lance de {_article_piece(fork.piece_type)} que ataque duas peças ao mesmo tempo.",
            f"{san_pt(board.san(fork.move))} faz um garfo: ataca {targets}.",
            [fork.move.to_square, *fork.targets],
            [(fork.move.from_square, fork.move.to_square)] + [(fork.move.to_square, t) for t in fork.targets],
        ))

    return {"dangers": dangers, "chances": chances}


def _article_piece(piece_type: chess.PieceType) -> str:
    name, feminine = PIECE_NAMES_PT[piece_type]
    return f"{'a' if feminine else 'o'} {name}"


def _san_for_opponent(board: chess.Board, move: chess.Move) -> str:
    """SAN of a move by the opponent of the side to move (via a null move)."""
    other = board.copy(stack=False)
    other.push(chess.Move.null())
    return other.san(move)
