"""
Analysis API: tactical insights, move reviews and coach explanations.

The chess engine itself runs in the browser; these endpoints add the
exact tactical reasoning and the natural-language layer on top of it.
"""

import chess
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from app.services import coach
from app.services.engine_assets import engine_ready
from app.services.move_review import Score, review_move
from app.services.tactics import position_insights

router = APIRouter()


class ScoreIn(BaseModel):
    cp: int | None = None
    mate: int | None = None


class PositionIn(BaseModel):
    fen: str


class MoveReviewIn(BaseModel):
    fen: str = Field(description="Posição antes do lance")
    move: str = Field(description="Lance jogado em UCI, ex.: e2e4")
    eval_before: ScoreIn = Field(description="Melhor avaliação antes do lance (ponto de vista de quem joga)")
    eval_after: ScoreIn = Field(description="Avaliação depois do lance (ponto de vista de quem jogou)")
    best_move: str | None = None
    best_pv: list[str] = []
    reply_pv: list[str] = []


class ExplainIn(BaseModel):
    fen: str
    review: dict


def _board(fen: str) -> chess.Board:
    try:
        board = chess.Board(fen)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=f"FEN inválido: {exc}") from exc
    if not board.is_valid():
        raise HTTPException(status_code=422, detail="Posição ilegal")
    return board


@router.get("/status")
async def status() -> dict[str, bool]:
    """Whether the browser engine files are ready and the Claude coach is enabled."""
    return {"engine_ready": engine_ready(), "coach_available": coach.coach_available()}


@router.post("/analysis/position")
async def analyse_position(body: PositionIn) -> dict:
    """Dangers and chances for the side to move, each with 3 hint levels."""
    return position_insights(_board(body.fen))


@router.post("/analysis/move")
async def analyse_move(body: MoveReviewIn) -> dict:
    """Classify a move from the engine's numbers and explain why."""
    _board(body.fen)
    try:
        return review_move(
            body.fen,
            body.move,
            Score(**body.eval_before.model_dump()),
            Score(**body.eval_after.model_dump()),
            best_move_uci=body.best_move,
            best_pv=body.best_pv,
            reply_pv=body.reply_pv,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.post("/coach/explain")
async def explain_move(body: ExplainIn) -> dict:
    """Turn a move review into a short lesson (Claude if configured)."""
    _board(body.fen)
    return await coach.explain(body.fen, body.review)
