"""
Tests for the deterministic tactical detectors.

Each test uses a small, hand-checked position so a failure points at one
specific piece of chess logic.
"""

import chess

from app.services import tactics


def sq(name: str) -> chess.Square:
    return chess.parse_square(name)


def test_undefended_knight_attacked_by_pawn_is_en_prise() -> None:
    board = chess.Board("rnbqkb1r/ppp2ppp/3p1n2/4N3/4P3/8/PPPP1PPP/RNBQKB1R w KQkq - 0 4")
    found = {e.square: e.loss for e in tactics.pieces_en_prise(board, chess.WHITE)}
    assert found[sq("e5")] == 3


def test_defended_piece_attacked_by_equal_piece_is_safe() -> None:
    # White knight d4 defended by pawn e3, attacked only by black knight b5.
    board = chess.Board("4k3/8/8/1n6/3N4/4P3/8/4K3 w - - 0 1")
    assert tactics.pieces_en_prise(board, chess.WHITE) == []


def test_piece_attacked_by_lower_value_piece_is_en_prise_even_if_defended() -> None:
    # White rook d4 defended by pawn c3 but attacked by black pawn e5: SEE = 5 - 1 = 4.
    board = chess.Board("4k3/8/8/4p3/3R4/2P5/8/4K3 w - - 0 1")
    found = {e.square: e.loss for e in tactics.pieces_en_prise(board, chess.WHITE)}
    assert found[sq("d4")] == 4


def test_see_capture_of_defended_pawn_by_queen_loses_material() -> None:
    board = chess.Board("4k3/8/3p4/4p3/8/8/4Q3/4K3 w - - 0 1")
    assert tactics.see_capture(board, chess.Move.from_uci("e2e5")) == 1 - 9


def test_pinned_defender_does_not_count() -> None:
    # Black knight c6 is pinned by Bb5 to the king on e8 and attacked by the d5 pawn.
    board = chess.Board("4k3/8/2n5/1B1P4/8/8/8/4K3 b - - 0 1")
    found = {e.square: e.loss for e in tactics.pieces_en_prise(board, chess.BLACK)}
    assert found[sq("c6")] == 3
    assert (sq("c6"), sq("b5")) in tactics.absolute_pins(board, chess.BLACK)


def test_knight_fork_of_king_and_rook() -> None:
    board = chess.Board("r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1")
    forks = {f.move.uci(): f.targets for f in tactics.forks_available(board)}
    assert set(forks["b5c7"]) == {sq("a8"), sq("e8")}


def test_fork_onto_defended_square_is_not_a_fork() -> None:
    # Same idea but c7 is covered by the black queen on d8.
    board = chess.Board("r2qk3/8/8/1N6/8/8/8/4K3 w - - 0 1")
    forks = {f.move.uci() for f in tactics.forks_available(board)}
    assert "b5c7" not in forks


def test_scholars_mate_threat_detected() -> None:
    board = chess.Board("r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3")
    assert [m.uci() for m in tactics.mate_threats(board, chess.BLACK)] == ["h5f7"]


def test_mate_in_one_found() -> None:
    # Back-rank mate: Re8#.
    board = chess.Board("6k1/5ppp/8/8/8/8/8/4R1K1 w - - 0 1")
    assert [m.uci() for m in tactics.mates_in_one(board)] == ["e1e8"]


def test_winning_capture_of_hanging_piece() -> None:
    board = chess.Board("4k3/8/8/3b4/8/8/8/3RK3 w - - 0 1")
    captures = {m.uci(): gain for m, gain in tactics.winning_captures(board)}
    assert captures == {"d1d5": 3}


def test_position_insights_have_three_levels_and_portuguese_text() -> None:
    board = chess.Board("r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3")
    insights = tactics.position_insights(board)
    mate = insights["dangers"][0]
    assert mate["kind"] == "mate_threat"
    assert mate["solution"] == "O adversário ameaça mate com Dxf7#."
    assert mate["arrows"] == [["h5", "f7"]]
    assert {"nudge", "hint", "solution"} <= mate.keys()
    # The f7 pawn capture is the mate itself, so it is not repeated as "hanging".
    assert all(d["kind"] != "hanging" for d in insights["dangers"])


def test_san_pt_translation() -> None:
    assert tactics.san_pt("Nxe5+") == "Cxe5+"
    assert tactics.san_pt("Qd8#") == "Dd8#"
    assert tactics.san_pt("Rfe1") == "Tfe1"
    assert tactics.san_pt("Kg1") == "Rg1"
    assert tactics.san_pt("e8=Q") == "e8=D"
    assert tactics.san_pt("O-O") == "O-O"
