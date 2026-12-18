import { normalize, matchAnswer, PREVIEW_MS, ROUNDS, ROUND_MS, SCORES } from './openkrillion-rules.mjs';

const DAY_MS = 86400000;
const TYPES = ['single', 'rank', 'single', 'rank', 'single', 'rank', 'single'];
export const MAX_SCORE = ROUNDS * 100;
export const RARITY = ['Sering banget', 'Sering', 'Cukup sering', 'Jarang', 'Langka', 'Paling langka'];

const jakarta = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit',
});

export function today(now = Date.now()) {
  return jakarta.format(now);
}

export function dateOffset(date, offset) {
  return new Date(Date.parse(date) + offset * DAY_MS).toISOString().slice(0, 10);
}

export function dayNumber(startDate, date) {
  return Math.round((Date.parse(date) - Date.parse(startDate)) / DAY_MS) + 1;
}

function hash(text) {
  let value = 2166136261;
  for (const char of text) value = Math.imul(value ^ char.charCodeAt(0), 16777619);
  return value >>> 0;
}

export function gradeAnswers(question) {
  if (question.type === 'single') return [{ ...question.answer, points: 100 }];
  const frequencies = [...new Set(question.answers.map(answer => answer.count))].sort((a, b) => b - a);
  return question.answers.map(answer => {
    const tier = frequencies.length === 1 ? 2 : Math.round(frequencies.indexOf(answer.count) * 5 / (frequencies.length - 1));
    return { ...answer, tier, points: SCORES[tier] };
  });
}

export function prepareDeck({ startDate, questions }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || today(Date.parse(startDate)) !== startDate) {
    throw new Error('Use a valid ISO start date.');
  }
  if (!Array.isArray(questions)) throw new Error('Expected an array of quiz questions.');
  const ids = new Set();
  const pools = { single: [], rank: [] };

  for (const question of questions) {
    const { id, type, prompt, reveal, category, clue } = question;
    const text = value => typeof value === 'string' && value.trim();
    if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(id) || ids.has(id) || !TYPES.includes(type)
      || !text(prompt) || !text(reveal) || !text(category) || (clue !== undefined && !text(clue))) {
      throw new Error(`Invalid or duplicate question: ${id}`);
    }
    ids.add(id);

    const answers = type === 'rank' ? question.answers : [question.answer];
    if (!Array.isArray(answers) || (type === 'rank' && (answers.length < 4 || answers.length > 20))) {
      throw new Error(`Invalid answer list: ${id}`);
    }
    const used = new Set();
    const clean = answers.map(answer => {
      if (!text(answer?.label) || !Array.isArray(answer.aliases) || !answer.aliases.every(text)
        || (type === 'rank' && (!Number.isSafeInteger(answer.count) || answer.count < 1))) {
        throw new Error(`Invalid answer: ${id}`);
      }
      const keys = new Set([answer.label, ...answer.aliases].map(normalize));
      if (keys.has('') || [...keys].some(key => used.has(key))) throw new Error(`Overlapping answer aliases: ${id}`);
      for (const key of keys) used.add(key);
      return type === 'rank'
        ? { label: answer.label, aliases: answer.aliases, count: answer.count }
        : { label: answer.label, aliases: answer.aliases };
    });
    const entry = { id, type, prompt, reveal, category };
    if (clue) entry.clue = clue;
    if (type === 'rank') entry.answers = clean;
    else entry.answer = clean[0];
    pools[type].push(entry);
  }

  if (pools.single.length < 4 || pools.rank.length < 3) throw new Error('Need at least four single and three rank questions.');
  return { startDate, questions: [...pools.single, ...pools.rank] };
}

export function editionFor(deck, date) {
  const number = dayNumber(deck.startDate, date);
  if (!Number.isSafeInteger(number) || number < 1) throw new Error('Edition is before launch.');
  const pools = Object.fromEntries(['single', 'rank'].map(type => [type, deck.questions
    .filter(question => question.type === type)
    .sort((a, b) => hash(a.id) - hash(b.id) || a.id.localeCompare(b.id))]));
  const index = { single: (number - 1) * 4, rank: (number - 1) * 3 };
  const questions = TYPES.map(type => {
    const pool = pools[type];
    const question = pool[index[type]++ % pool.length];
    return { ...question, answers: gradeAnswers(question) };
  });
  return { date, number, questions, signature: questions.map(question => question.id).join(',') };
}

export function newRun(edition) {
  return {
    signature: edition.signature, index: 0,
    rounds: edition.questions.map(() => ({ guesses: [], end: null, roundStart: null })),
  };
}

export function beginRound(round, now = Date.now()) {
  if (!round.end && round.roundStart === null) round.roundStart = now + PREVIEW_MS;
}

export function clock(round, now = Date.now()) {
  if (round.end || round.roundStart === null) return { phase: 'idle', time: 0 };
  if (now < round.roundStart) return { phase: 'preview', time: round.roundStart - now };
  const remaining = Math.max(0, round.roundStart + ROUND_MS - now);
  return { phase: remaining ? 'answer' : 'expired', time: remaining };
}

export function evaluate(question, input) {
  const result = matchAnswer(input, question.answers);
  return { raw: input, answer: result?.answer ?? null, correction: result?.correction ?? false };
}

export function guessesFor(question, round) {
  return round.guesses.map(input => evaluate(question, input));
}

export function submitGuess(question, round, input, now = Date.now()) {
  if (clock(round, now).phase !== 'answer') return 'unavailable';
  const raw = input.trim().slice(0, 120);
  const key = normalize(raw);
  if (!key) return 'blank';
  const incoming = evaluate(question, raw);
  const existing = guessesFor(question, round);
  if (existing.some(guess => normalize(guess.raw) === key || (incoming.answer && guess.answer === incoming.answer))) {
    return 'repeat';
  }
  round.guesses.push(raw);
  if (question.type === 'single' || round.guesses.length >= 3) round.end = 'submitted';
  return incoming.answer ? 'hit' : 'miss';
}

export function scoreFor(question, round) {
  return Math.max(0, ...guessesFor(question, round).map(guess => guess.answer?.points ?? 0));
}

export function scoresFor(edition, run) {
  return run.rounds.map((round, index) => scoreFor(edition.questions[index], round));
}

export function shareText(edition, scores, url) {
  const symbols = ['⬛', '🟦', '🟦', '🟩', '🟨', '🟧', '🟪'];
  const trail = scores.map(score => symbols[SCORES.indexOf(score) + 1]).join('');
  return `Grup Abhi #${edition.number} · ${scores.reduce((sum, score) => sum + score, 0)}/${MAX_SCORE}\n${trail}\n${url}`;
}
