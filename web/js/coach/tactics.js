// Deterministic tactical detectors built on chess.js.
//
// Everything here is exact board logic (no engine, no LLM), so it can be
// trusted when we tell the player "your knight is hanging". The engine says
// *how much* a move costs; these detectors say *why*.
//
// Material is counted in pawns (P=1, N=B=3, R=5, Q=9).

import { Chess } from "../vendor/chess.js";

export const PIECE_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
// Used only to pick the least valuable attacker first; the king goes last.
const ORDER_VALUES = { ...PIECE_VALUES, k: 100 };

// Portuguese names and grammatical gender.
const PIECE_NAMES = {
  p: ["peão", false],
  n: ["cavalo", false],
  b: ["bispo", false],
  r: ["torre", true],
  q: ["dama", true],
  k: ["rei", false],
};

const FILES = "abcdefgh";

// English SAN (Nf3, Qxd8+) -> Portuguese SAN (Cf3, Dxd8+).
export function sanPt(san) {
  return san.replace(/[NBRQK]/g, (c) => ({ N: "C", B: "B", R: "T", Q: "D", K: "R" }[c]));
}

export const isFeminine = (type) => PIECE_NAMES[type][1];
export const pieceName = (type) => PIECE_NAMES[type][0];

// "o teu cavalo em c3", "a torre adversária em a8", ...
export function piecePhrase(type, square, mine) {
  const [name, feminine] = PIECE_NAMES[type];
  let text = mine
    ? `${feminine ? "a tua" : "o teu"} ${name}`
    : `${feminine ? "a" : "o"} ${name} ${feminine ? "adversária" : "adversário"}`;
  if (square) text += ` em ${square}`;
  return text;
}

export function materialPt(pawns) {
  return pawns === 1 ? "1 peão" : `${pawns} pontos de material`;
}

const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const articlePiece = (type) => `${isFeminine(type) ? "a" : "o"} ${pieceName(type)}`;
const other = (color) => (color === "w" ? "b" : "w");
const moveInput = (m) => ({ from: m.from, to: m.to, promotion: m.promotion });

export function copyBoard(chess) {
  return new Chess(chess.fen(), { skipValidation: true });
}

function pieceSquares(chess, color, filter = () => true) {
  const squares = [];
  for (const row of chess.board()) {
    for (const cell of row) if (cell && cell.color === color && filter(cell.type)) squares.push(cell.square);
  }
  return squares;
}

function kingSquare(chess, color) {
  return chess.findPiece({ type: "k", color })[0];
}

// Copy of the board with `color` to move and no en passant (a "pass").
function withTurn(chess, color) {
  const parts = chess.fen().split(" ");
  parts[1] = color;
  parts[3] = "-";
  return new Chess(parts.join(" "), { skipValidation: true });
}

// ---------------------------------------------------------------- SEE

function capturesTo(chess, square) {
  return chess.moves({ verbose: true }).filter((m) =>
    m.to === square && m.captured && !m.isEnPassant() && (!m.promotion || m.promotion === "q"));
}

function captureValue(move) {
  let value = move.isEnPassant() ? PIECE_VALUES.p : PIECE_VALUES[move.captured] || 0;
  if (move.promotion) value += PIECE_VALUES[move.promotion] - PIECE_VALUES.p;
  return value;
}

// Best material gain for the side to move from capturing on `square`
// (they may also decline, so the result is never negative).
function seeSquare(chess, square) {
  const captures = capturesTo(chess, square);
  if (!captures.length) return 0;
  const move = captures.reduce((a, b) => (ORDER_VALUES[b.piece] < ORDER_VALUES[a.piece] ? b : a));
  const value = captureValue(move);
  chess.move(moveInput(move));
  const gain = value - seeSquare(chess, square);
  chess.undo();
  return Math.max(0, gain);
}

// Net material result of the capture `move` after both sides keep
// recapturing on that square with their cheapest piece. Can be negative.
export function seeCapture(chess, move) {
  const board = copyBoard(chess);
  const played = board.move(moveInput(move));
  return captureValue(played) - seeSquare(board, played.to);
}

// Best SEE gain (and the capture achieving it) for the side to move
// against the piece on `square`.
export function attackerGainOn(chess, square) {
  let best = { gain: 0, move: null };
  for (const move of capturesTo(chess, square)) {
    const gain = seeCapture(chess, move);
    if (gain > best.gain) best = { gain, move };
  }
  return best;
}

// ---------------------------------------------------------------- detectors

// Board with the opponent of `victim` to move, or null if `victim` is in check.
function asAttackerToMove(chess, victim) {
  if (chess.turn() !== victim) return copyBoard(chess);
  if (chess.inCheck()) return null;
  return withTurn(chess, other(victim));
}

// Pieces of `color` the opponent could win material against if it were
// the opponent's turn, sorted by how much would be lost.
export function piecesEnPrise(chess, color) {
  const board = asAttackerToMove(chess, color);
  if (!board) return [];
  const found = [];
  for (const square of pieceSquares(board, color, (t) => t !== "k")) {
    const { gain, move } = attackerGainOn(board, square);
    if (gain > 0 && move) found.push({ square, type: board.get(square).type, loss: gain, capture: move });
  }
  return found.sort((a, b) => b.loss - a.loss);
}

// Moves for the side to move that deliver immediate checkmate.
export function matesInOne(chess) {
  const board = copyBoard(chess);
  const mates = [];
  for (const move of board.moves({ verbose: true })) {
    board.move(moveInput(move));
    if (board.isCheckmate()) mates.push(move);
    board.undo();
  }
  return mates;
}

// Mates in one the opponent of `color` would have if `color` passed.
export function mateThreats(chess, color) {
  const board = asAttackerToMove(chess, color);
  return board ? matesInOne(board) : [];
}

// If `move` (by the side to move) attacks two or more valuable targets with
// the moved piece while that piece is safe, describe the fork.
export function forkAfter(chess, move) {
  const mover = chess.turn();
  const board = copyBoard(chess);
  const played = board.move(moveInput(move));
  const type = played.promotion || played.piece;
  if (seeSquare(board, played.to) > 0) return null; // the forking piece would just be lost
  const targets = [];
  for (const target of pieceSquares(board, other(mover))) {
    if (!board.attackers(target, mover).includes(played.to)) continue;
    const targetType = board.get(target).type;
    if (targetType === "k" || PIECE_VALUES[targetType] > PIECE_VALUES[type]) targets.push(target);
    else if (targetType !== "p" && !board.isAttacked(target, other(mover))) targets.push(target);
  }
  if (targets.length < 2) return null;
  return { move: played, type, targets: targets.sort() };
}

export function forksAvailable(chess) {
  return chess.moves({ verbose: true }).map((m) => forkAfter(chess, m)).filter(Boolean);
}

// Captures for the side to move that win material after exchanges.
export function winningCaptures(chess) {
  return chess.moves({ verbose: true })
    .filter((m) => m.captured)
    .map((move) => ({ move, gain: seeCapture(chess, move) }))
    .filter((c) => c.gain > 0)
    .sort((a, b) => b.gain - a.gain);
}

// [pinned square, pinning piece square] for pieces of `color` pinned to
// their own king. Pawns are ignored to keep the noise down.
export function absolutePins(chess, color) {
  const king = kingSquare(chess, color);
  if (!king) return [];
  const enemy = other(color);
  const before = new Set(chess.attackers(king, enemy));
  const pins = [];
  for (const square of pieceSquares(chess, color, (t) => t !== "k" && t !== "p")) {
    const board = copyBoard(chess);
    board.remove(square);
    // Removing a piece can only open lines through its own square.
    const pinner = board.attackers(king, enemy)
      .find((s) => !before.has(s) && ["b", "r", "q"].includes(board.get(s).type));
    if (pinner) pins.push([square, pinner]);
  }
  return pins;
}

// ---------------------------------------------------------------- insights

function sideWord(square) {
  const file = FILES.indexOf(square[0]);
  if (file <= 2) return "na ala da dama";
  if (file >= 5) return "na ala do rei";
  return "no centro";
}

const insight = (kind, severity, nudge, hint, solution, squares, arrows) =>
  ({ kind, severity, nudge, hint, solution, squares, arrows });

// Coach insights for the side to move: dangers first, then chances. Each
// carries three disclosure levels (nudge, hint, solution) so the UI can
// give as little help as the player asks for.
export function positionInsights(fen) {
  const chess = new Chess(fen);
  const me = chess.turn();
  const dangers = [];
  const chances = [];
  if (chess.isGameOver()) return { dangers, chances };

  if (chess.inCheck()) {
    const king = kingSquare(chess, me);
    const checker = chess.attackers(king, other(me))[0];
    dangers.push(insight(
      "check", "high",
      "Estás em xeque: tens de resolver isso primeiro.",
      "Podes fugir com o rei, bloquear ou capturar a peça que dá xeque.",
      `Estás em xeque de ${piecePhrase(chess.get(checker).type, checker, false)}.`,
      [checker], [[checker, king]],
    ));
  }

  const threatenedMates = mateThreats(chess, me);
  for (const mate of threatenedMates.slice(0, 1)) {
    dangers.push(insight(
      "mate_threat", "high",
      "Cuidado: o adversário tem uma ameaça muito perigosa.",
      "Verifica a segurança do teu rei.",
      `O adversário ameaça mate com ${sanPt(mate.san)}.`,
      [mate.to], [[mate.from, mate.to]],
    ));
  }

  const mateKeys = new Set(threatenedMates.map((m) => m.lan));
  for (const threat of piecesEnPrise(chess, me).filter((t) => !mateKeys.has(t.capture.lan)).slice(0, 3)) {
    dangers.push(insight(
      "hanging", threat.loss >= 3 ? "high" : "medium",
      "Atenção: tens material em perigo.",
      `Olha para as tuas peças ${sideWord(threat.square)}.`,
      `${capitalize(piecePhrase(threat.type, threat.square, true))} pode ser capturad${isFeminine(threat.type) ? "a" : "o"}: ` +
        `perdes ${materialPt(threat.loss)} se não fizeres nada (ex.: ${sanPt(threat.capture.san)}).`,
      [threat.square], [[threat.capture.from, threat.capture.to]],
    ));
  }

  for (const [pinned, pinner] of absolutePins(chess, me).slice(0, 2)) {
    const type = chess.get(pinned).type;
    dangers.push(insight(
      "pin", "low",
      "Uma das tuas peças não se pode mexer livremente.",
      `Há uma cravada ${sideWord(pinned)}.`,
      `${capitalize(piecePhrase(type, pinned, true))} está cravad${isFeminine(type) ? "a" : "o"} ao rei por ` +
        `${piecePhrase(chess.get(pinner).type, pinner, false)}.`,
      [pinned, pinner], [[pinner, pinned]],
    ));
  }

  for (const mate of matesInOne(chess).slice(0, 1)) {
    chances.push(insight(
      "mate", "high",
      "Há um lance que acaba o jogo!",
      `Procura um xeque com ${articlePiece(mate.piece)}.`,
      `${sanPt(mate.san)} é xeque-mate.`,
      [mate.to], [[mate.from, mate.to]],
    ));
  }

  for (const { move, gain } of winningCaptures(chess).slice(0, 2)) {
    const victim = move.captured;
    chances.push(insight(
      "win_material", gain >= 3 ? "high" : "medium",
      "Há material para ganhar nesta posição.",
      `Olha para ${piecePhrase(victim, null, false)} ${sideWord(move.to)}.`,
      `${sanPt(move.san)} ganha ${materialPt(gain)}: ${piecePhrase(victim, move.to, false)} não está bem ` +
        `defendid${isFeminine(victim) ? "a" : "o"}.`,
      [move.to], [[move.from, move.to]],
    ));
  }

  for (const fork of forksAvailable(chess).slice(0, 2)) {
    const targets = fork.targets.map((t) => piecePhrase(chess.get(t).type, t, false)).join(", ");
    chances.push(insight(
      "fork", "medium",
      "Há uma oportunidade tática: procura um ataque duplo.",
      `Procura um lance de ${articlePiece(fork.type)} que ataque duas peças ao mesmo tempo.`,
      `${sanPt(fork.move.san)} faz um garfo: ataca ${targets}.`,
      [fork.move.to, ...fork.targets],
      [[fork.move.from, fork.move.to], ...fork.targets.map((t) => [fork.move.to, t])],
    ));
  }

  return { dangers, chances };
}
