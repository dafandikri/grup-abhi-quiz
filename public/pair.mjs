import { chatEdition } from './game.mjs';

export function startPair(item, names) {
  const players = names.map((name, i) => name.trim().slice(0, 20) || 'Pemain ' + (i + 1));
  if (players[0].toLowerCase() === players[1].toLowerCase()) throw new Error('Pakai dua nama yang berbeda.');
  return { number: item.number, signature: item.signature, names: players, picks: [], phase: 'pick' };
}

// Each pair is stored in turn order. The player who finishes a round starts the next.
export function pairStatus(item, state) {
  const { picks, phase } = state;
  const index = Math.floor((picks.length - (phase === 'reveal' ? 2 : 0)) / 2);
  const player = (index + picks.length % 2) % 2;
  const scores = [0, 0];
  const history = [];
  for (let i = 0; i < Math.floor(picks.length / 2); i++) {
    const q = item.questions[i];
    const answers = [0, 1].map(p => q.choices[picks[2 * i + (i + p) % 2]]);
    const hits = answers.map((answer, p) => {
      const correct = answer === q.answer.label;
      if (correct) scores[p] += 100;
      return correct;
    });
    history.push({ answers, hits });
  }
  return { index, player, scores, history };
}

export function pairStep(item, state, action) {
  const { phase, picks } = state;
  if (phase === 'pass' && action === 'ready') return { ...state, phase: 'pick' };
  if (phase === 'reveal' && action === 'next') {
    return { ...state, phase: picks.length === item.questions.length * 2 ? 'done' : 'pick' };
  }
  if (phase !== 'pick' || !Number.isInteger(action) || action < 0 || action > 3) return state;
  return { ...state, picks: [...picks, action], phase: picks.length % 2 ? 'reveal' : 'pass' };
}

export function restorePair(deck, state) {
  if (!state || !Array.isArray(state.names) || state.names.length !== 2
    || state.names.some(name => typeof name !== 'string' || !name.trim() || name.length > 20)
    || !Array.isArray(state.picks) || !Number.isSafeInteger(state.number)) return null;
  const item = chatEdition(deck, state.number);
  if (!item || item.signature !== state.signature || state.picks.length > item.questions.length * 2) return null;
  const n = state.picks.length;
  if (state.picks.some(p => !Number.isInteger(p) || p < 0 || p > 3)) return null;
  if (state.phase === 'pass' && n % 2 === 1) return state;
  if (state.phase === 'reveal' && n > 0 && !(n % 2)) return state;
  if (state.phase === 'done' && n === item.questions.length * 2) return state;
  if (state.phase === 'pick' && n < item.questions.length * 2) return state;
  return null;
}
