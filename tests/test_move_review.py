"""
Tests for move classification and explanation facts.
"""

import chess
from fastapi.testclient import TestClient

from app.main import app
from app.services.move_review import Score, review_move, win_percent

client = TestClient(app)


def test_win_percent_is_symmetric_and_bounded() -> None:
    assert win_percent(Score(cp=0)) == 50
    assert abs(win_percent(Score(cp=300)) + win_percent(Score(cp=-300)) - 100) < 1e-9
    assert win_percent(Score(mate=3)) == 100
    assert win_percent(Score(mate=-1)) == 0


def test_hanging_the_queen_is_a_blunder_with_explanation() -> None:
    # 1.e4 d6 2.Qg4?? and the c8 bishop takes the queen.
    fen = "rnbqkbnr/ppp1pppp/3p4/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2"
    review = review_move(
        fen, "d1g4",
        eval_before=Score(cp=30), eval_after=Score(cp=-850),
        best_move_uci="g1f3", best_pv=["g1f3", "b8c6"], reply_pv=["c8g4"],
    )
    assert review["classification"] == "blunder"
    assert review["move_san"] == "Dg4"
    kinds = [f["kind"] for f in review["facts"]]
    assert "moved_piece_hangs" in kinds
    assert review["best_move_san"] == "Cf3"
    assert review["best_line_san"] == ["Cf3", "Cc6"]


def test_playing_the_engine_move_is_best() -> None:
    fen = chess.STARTING_FEN
    review = review_move(fen, "e2e4", Score(cp=30), Score(cp=25), best_move_uci="e2e4")
    assert review["classification"] == "best"
    assert review["win_drop"] == 0


def test_allowing_mate_is_reported() -> None:
    # Fool's mate: 1.f3 e5 2.g4?? Qh4#.
    fen = "rnbqkbnr/pppp1ppp/8/4p3/8/5P2/PPPPP1PP/RNBQKBNR w KQkq - 0 2"
    review = review_move(fen, "g2g4", Score(cp=-50), Score(mate=-1), best_move_uci="e2e4")
    assert review["classification"] == "blunder"
    assert review["facts"][0]["kind"] == "allows_mate"
    assert "Dh4#" in review["facts"][0]["text"]


def test_delivering_mate_is_scored_as_win() -> None:
    fen = "6k1/5ppp/8/8/8/8/8/4R1K1 w - - 0 1"
    review = review_move(fen, "e1e8", Score(mate=1), Score(cp=0), best_move_uci="e1e8")
    assert review["classification"] == "best"
    assert review["win_after"] == 100


def test_move_endpoint_rejects_illegal_move() -> None:
    response = client.post("/api/analysis/move", json={
        "fen": chess.STARTING_FEN, "move": "e2e5",
        "eval_before": {"cp": 0}, "eval_after": {"cp": 0},
    })
    assert response.status_code == 422


def test_position_endpoint_returns_insights() -> None:
    response = client.post("/api/analysis/position", json={
        "fen": "r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1",
    })
    assert response.status_code == 200
    body = response.json()
    assert any(c["kind"] == "fork" for c in body["chances"])


def test_position_endpoint_rejects_bad_fen() -> None:
    assert client.post("/api/analysis/position", json={"fen": "not a fen"}).status_code == 422


def test_coach_falls_back_to_template_without_key(monkeypatch) -> None:
    from app.core.config import settings
    monkeypatch.setattr(settings, "ANTHROPIC_API_KEY", "")
    review = {"summary": "Resumo local.", "facts": []}
    response = client.post("/api/coach/explain", json={"fen": chess.STARTING_FEN, "review": review})
    assert response.json() == {"text": "Resumo local.", "source": "template"}


def test_status_and_index_are_served() -> None:
    assert set(client.get("/api/status").json()) == {"engine_ready", "coach_available"}
    index = client.get("/")
    assert index.status_code == 200
    assert "Treinador de Xadrez" in index.text


def test_coach_uses_claude_when_configured(monkeypatch) -> None:
    from types import SimpleNamespace

    from app.core.config import settings
    from app.services import coach

    calls = {}

    class FakeMessages:
        async def create(self, **kwargs):
            calls.update(kwargs)
            return SimpleNamespace(
                stop_reason="end_turn",
                content=[SimpleNamespace(type="thinking", thinking=""),
                         SimpleNamespace(type="text", text="Antes de mexer o bispo, verifica quem o ataca.")],
            )

    monkeypatch.setattr(settings, "ANTHROPIC_API_KEY", "test-key")
    monkeypatch.setattr(coach, "_client", lambda: SimpleNamespace(beta=SimpleNamespace(messages=FakeMessages())))
    review = {"move_san": "Ba6", "label": "Erro grave", "summary": "x",
              "facts": [{"text": "O teu bispo em a6 fica pendurado."}]}
    response = client.post("/api/coach/explain", json={"fen": chess.STARTING_FEN, "review": review})
    assert response.json() == {"text": "Antes de mexer o bispo, verifica quem o ataca.", "source": "claude"}
    assert calls["model"] == settings.COACH_MODEL
    assert calls["fallbacks"] == "default"
    assert "O teu bispo em a6 fica pendurado." in calls["messages"][0]["content"]
