"""
Natural-language coaching with Claude.

Claude never analyses the position by itself: language models miscalculate
chess. It receives the verified facts (engine evaluation, engine lines and
the tactical detectors' findings) and only turns them into a short lesson.
Without an API key the template summary from move_review is used instead.
"""

import json

import anthropic

from app.core.config import settings
from app.core.logging import get_logger

logger = get_logger(__name__)

SYSTEM_PROMPT = """És um treinador de xadrez paciente que ensina um jogador amador \
(cerca de 1000-1500 de rating) a pensar dois ou três lances à frente. Escreves em \
português de Portugal, tratas o jogador por "tu" e nunca usas travessões.

Recebes factos verificados por um motor de xadrez e por detetores táticos exatos. \
Usa apenas esses factos: não inventes lances, variantes nem avaliações que não estejam \
nos dados. Os lances estão em notação portuguesa (C=cavalo, B=bispo, T=torre, D=dama, R=rei).

Responde em 2 a 4 frases curtas:
1. O que aconteceu no lance, de forma concreta.
2. A ideia que o jogador devia ter visto (a ameaça, a peça desprotegida, o lance melhor).
3. Um hábito de pensamento reutilizável para próximas partidas (por exemplo: \
"antes de mexer uma peça, pergunta-te o que ela estava a defender").

Se o lance foi bom, diz porquê em 1 ou 2 frases e não inventes críticas."""


def coach_available() -> bool:
    return bool(settings.ANTHROPIC_API_KEY)


def _client() -> anthropic.AsyncAnthropic:
    return anthropic.AsyncAnthropic(api_key=settings.ANTHROPIC_API_KEY)


def build_prompt(fen: str, review: dict) -> str:
    payload = {
        "posicao_antes_fen": fen,
        "lance_jogado": review.get("move_san"),
        "classificacao": review.get("label"),
        "probabilidade_vitoria_antes_pct": review.get("win_before"),
        "probabilidade_vitoria_depois_pct": review.get("win_after"),
        "melhor_lance_do_motor": review.get("best_move_san"),
        "linha_principal_do_motor": review.get("best_line_san"),
        "melhor_resposta_do_adversario": review.get("reply_line_san"),
        "factos_taticos": [f.get("text") for f in review.get("facts", [])],
    }
    return (
        "Explica este lance ao jogador com base nestes dados:\n\n"
        + json.dumps(payload, ensure_ascii=False, indent=2)
    )


async def explain(fen: str, review: dict) -> dict:
    """
    Return {"text": ..., "source": "claude" | "template"}.

    Falls back to the template summary when no key is configured or the
    API call fails, so the coach panel always has something useful.
    """
    fallback = {"text": review.get("summary", ""), "source": "template"}
    if not coach_available():
        return fallback

    try:
        response = await _client().beta.messages.create(
            model=settings.COACH_MODEL,
            max_tokens=4000,
            system=SYSTEM_PROMPT,
            output_config={"effort": settings.COACH_EFFORT},
            betas=["server-side-fallback-2026-07-01"],
            fallbacks="default",
            messages=[{"role": "user", "content": build_prompt(fen, review)}],
        )
    except anthropic.AuthenticationError:
        logger.error("ANTHROPIC_API_KEY inválida; a usar explicação local.")
        return fallback
    except anthropic.RateLimitError:
        logger.warning("Limite de pedidos da API atingido; a usar explicação local.")
        return fallback
    except anthropic.APIStatusError as exc:
        logger.warning("Erro da API Claude (%s): %s", exc.status_code, exc.message)
        return fallback
    except anthropic.APIConnectionError:
        logger.warning("Sem ligação à API Claude; a usar explicação local.")
        return fallback

    if response.stop_reason == "refusal":
        return fallback
    text = "".join(block.text for block in response.content if block.type == "text").strip()
    return {"text": text, "source": "claude"} if text else fallback
