/* Gera puzzles fora da thread principal para o ecrã não congelar. */
importScripts('logic.js');
self.onmessage = (e) => {
  const { id, diff, level } = e.data;
  try {
    self.postMessage({ id, puzzle: Logic.serialize(Logic.generate(diff, level)) });
  } catch (err) {
    self.postMessage({ id, error: String(err) });
  }
};
