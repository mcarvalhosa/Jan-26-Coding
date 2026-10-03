// Review of a single move: how bad was it, and why.
//
// Stockfish gives two numbers: the best evaluation available before the
// move and the evaluation after it, both from the mover's point of view.
// We turn that into a classification using the win-probability drop (the
// same idea Lichess uses), then use the tactical detectors to explain the
// concrete reason in plain Portuguese.

import { Chess } from "../vendor/chess.js";
import {
  attackerGainOn, copyBoard, forkAfter, isFeminine, materialPt, matesInOne,
  piecePhrase, piecesEnPrise, sanPt, seeCapture,
} from "./tactics.js";

// [max win% drop, key, label, symbol], checked in order.
const CLASSIFICATIONS = [
  [2, "excellent", "Excelente", "!"],
  [10, "good", "Bom lance", ""],
  [20, "inaccuracy", "Imprecisão", "?!"],
  [30, "mistake", "Erro", "?"],
  [Infinity, "blunder", "Erro grave", "??"],
];
const ERRORS = ["inaccuracy", "mistake", "blunder"];

const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const uciInput = (uci) => ({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });

// Expected score in % (0-100) for the side the score belongs to.
export function winPercent(score) {
  if (!score) return 50;
  if (score.mate !== undefined && score.mate !== null) return score.mate > 0 ? 100 : 0;
  const cp = Math.max(-1000, Math.min(1000, score.cp || 0));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

function tryMove(chess, uci) {
  try { return chess.move(uciInput(uci)); } catch { return null; }
}

// UCI line -> Portuguese SAN, stopping at the first illegal move (stale
// engine output should never crash a review).
export function pvToSan(fen, pv, maxPlies = 8) {
  const chess = new Chess(fen);
  const sans = [];
  for (const uci of pv.slice(0, maxPlies)) {
    const move = tryMove(chess, uci);
    if (!move) break;
    sans.push(sanPt(move.san));
  }
  return sans;
}

const fact = (kind, text, squares = [], arrows = []) => ({ kind, text, squares, arrows });

// Short tactical reason a move is strong, if a detector recognises one.
function whyMoveIsGood(chess, move) {
  const after = copyBoard(chess);
  after.move({ from: move.from, to: move.to, promotion: move.promotion });
  if (after.isCheckmate()) return "é xeque-mate";
  if (move.captured) {
    const gain = seeCapture(chess, move);
    if (gain > 0) return `ganha ${materialPt(gain)}`;
  }
  const fork = forkAfter(chess, move);
  if (fork) {
    const targets = fork.targets.map((t) => piecePhrase(chess.get(t).type, t, false)).join(" e ");
    return `faz um garfo e ataca ${targets}`;
  }
  return null;
}

/**
 * Classify a move and explain it.
 *
 * @param {object} input
 * @param {string} input.fen        position before the move
 * @param {string} input.move       move played (UCI)
 * @param {object} input.evalBefore best engine score before the move, mover's POV ({cp} or {mate})
 * @param {object} input.evalAfter  engine score after the move, mover's POV
 * @param {string} [input.bestMove] engine's best move before (UCI)
 * @param {string[]} [input.bestPv] engine's main line before
 * @param {string[]} [input.replyPv] engine's main line for the opponent after the move
 */
export function reviewMove({ fen, move: moveUci, evalBefore, evalAfter, bestMove: bestUci, bestPv = [], replyPv = [] }) {
  const before = new Chess(fen);
  const move = tryMove(copyBoard(before), moveUci);
  if (!move) throw new Error(`Lance ilegal: ${moveUci}`);
  const mover = before.turn();
  const best = bestUci ? tryMove(copyBoard(before), bestUci) : null;
  const isBest = best && best.lan === move.lan;

  const after = copyBoard(before);
  after.move(uciInput(moveUci));
  const moveSan = sanPt(move.san);

  // Game-ending moves are scored exactly, not by the engine.
  if (after.isCheckmate()) evalAfter = { mate: 1 };
  else if (after.isGameOver()) evalAfter = { cp: 0 };

  const winBefore = winPercent(evalBefore);
  const winAfter = winPercent(evalAfter);
  const drop = isBest ? 0 : Math.max(0, winBefore - winAfter);

  let [key, label, symbol] = ["best", "Melhor lance", "!"];
  if (!isBest) [, key, label, symbol] = CLASSIFICATIONS.find(([limit]) => drop < limit);

  const facts = [];
  const movedType = after.get(move.to)?.type;

  // --- What went wrong ---------------------------------------------------
  const opponentMates = matesInOne(after);
  if (opponentMates.length) {
    const mate = opponentMates[0];
    facts.push(fact("allows_mate",
      `Depois de ${moveSan}, o adversário tem xeque-mate com ${sanPt(mate.san)}.`,
      [mate.to], [[mate.from, mate.to]]));
  }

  if (move.captured) {
    const net = seeCapture(before, move);
    if (net < 0) {
      facts.push(fact("bad_trade",
        `A captura ${moveSan} perde material: depois das trocas em ${move.to} ficas com menos ${materialPt(-net)}.`,
        [move.to]));
    }
  } else {
    const { gain, move: capture } = attackerGainOn(after, move.to);
    if (gain > 0 && capture && movedType) {
      facts.push(fact("moved_piece_hangs",
        `${capitalize(piecePhrase(movedType, move.to, true))} fica pendurad${isFeminine(movedType) ? "a" : "o"}: ` +
          `o adversário joga ${sanPt(capture.san)} e ganha ${materialPt(gain)}.`,
        [move.to], [[capture.from, capture.to]]));
    }
  }

  const hangingBefore = new Set(piecesEnPrise(before, mover).map((e) => e.square));
  for (const entry of piecesEnPrise(after, mover)) {
    if (entry.square === move.to) continue;
    const phrase = piecePhrase(entry.type, entry.square, true);
    const capture = `${sanPt(entry.capture.san)} ganha ${materialPt(entry.loss)}`;
    if (hangingBefore.has(entry.square)) {
      if (ERRORS.includes(key)) {
        facts.push(fact("ignored_threat",
          `Não respondeste à ameaça: ${phrase} continua em perigo (${capture}).`,
          [entry.square], [[entry.capture.from, entry.capture.to]]));
      }
    } else {
      facts.push(fact("left_hanging",
        `Este lance deixou ${phrase} sem proteção: ${capture}.`,
        [entry.square], [[entry.capture.from, entry.capture.to]]));
    }
  }

  // --- What was good -----------------------------------------------------
  const playedReason = whyMoveIsGood(before, move);
  if (playedReason && ["best", "excellent", "good"].includes(key)) {
    facts.push(fact("good_idea", `${moveSan} ${playedReason}.`, [move.to], [[move.from, move.to]]));
  }

  // --- What was better ---------------------------------------------------
  const bestMoveSan = best ? sanPt(best.san) : null;
  if (best && !isBest && key !== "excellent") {
    const reason = whyMoveIsGood(before, best);
    const hadMate = evalBefore?.mate > 0 && !(evalAfter?.mate > 0);
    const text = hadMate ? `Havia mate forçado! Melhor era ${bestMoveSan}.`
      : reason ? `Melhor era ${bestMoveSan}, que ${reason}.`
      : `O motor preferia ${bestMoveSan}.`;
    facts.push(fact("better_move", text, [best.to], [[best.from, best.to]]));
  }

  const replyLine = pvToSan(after.fen(), replyPv);
  const bestLine = pvToSan(fen, bestPv);

  let summary;
  if (facts.length) summary = facts.slice(0, 2).map((f) => f.text).join(" ");
  else if (ERRORS.includes(key) && replyLine.length) summary = `${moveSan} piora a tua posição. A resposta forte é ${replyLine[0]}.`;
  else if (key === "best") summary = `${moveSan} é o lance que o motor também escolheria.`;
  else summary = `${moveSan} mantém a posição equilibrada.`;

  const round1 = (x) => Math.round(x * 10) / 10;
  return {
    move_san: moveSan,
    classification: key,
    label,
    symbol,
    win_before: round1(winBefore),
    win_after: round1(winAfter),
    win_drop: round1(drop),
    best_move_san: bestMoveSan,
    best_line_san: bestLine,
    reply_line_san: replyLine,
    best_pv: bestPv,
    reply_pv: replyPv,
    facts,
    summary,
  };
}
