import test from 'node:test';
import assert from 'node:assert/strict';
import {
  beginRound, clock, dateOffset, editionFor, gradeAnswers, MAX_SCORE, mixFor, newRun, prepareDeck,
  restoreMix, restoreRun, scoreFor, shareText, submitGuess, today,
} from '../public/game.mjs';
import { matchAnswer, PREVIEW_MS, ROUND_MS } from '../public/openkrillion-rules.mjs';

const ranking = [
  { label: 'Sate', aliases: ['Satay'], count: 40 },
  { label: 'Bakso', aliases: [], count: 20 },
  { label: 'Sup ayam', aliases: [], count: 20 },
  { label: 'Rujak', aliases: [], count: 2 },
];
const exact = { label: 'Jagung bakar', aliases: ['Jagung panggang'] };
const makeQuestion = (type, n) => ({
  id: `${type}-${n}`, category: 'Makanan', prompt: 'Tebak makanannya.', reveal: 'Contoh untuk pengujian.',
  type, ...(type === 'rank' ? { answers: ranking } : { answer: exact }),
});
const questions = [
  ...Array.from({ length: 8 }, (_, n) => makeQuestion('single', n)),
  ...Array.from({ length: 6 }, (_, n) => makeQuestion('rank', n)),
];
const date = '2026-12-18';
const deck = prepareDeck({ startDate: date, questions });

test('editions roll at Jakarta midnight with stable seven-round schedules', () => {
  assert.equal(today(Date.parse('2026-12-18T16:59:59Z')), date);
  assert.equal(today(Date.parse('2026-12-18T17:00:00Z')), dateOffset(date, 1));
  const first = editionFor(deck, date);
  const second = editionFor(deck, dateOffset(date, 1));
  assert.equal(first.questions.length, 7);
  assert.equal(first.questions.filter(question => question.type === 'rank').length, 3);
  assert.equal(new Set([...first.questions, ...second.questions].map(question => question.id)).size, 14);
  const reordered = prepareDeck({ startDate: date, questions: [...questions].reverse() });
  assert.equal(first.signature, editionFor(reordered, date).signature);
  assert.equal(MAX_SCORE, 700);
});

test('curated launch rounds keep their slots, receipts, and single place in the daily rotation', () => {
  const curated = questions.map(question => question.id === 'single-2'
    ? { ...question, source: 'Catatan grup · 18 Desember', launchRound: 3 }
    : question);
  const launchDeck = prepareDeck({ startDate: date, questions: curated });
  const first = editionFor(launchDeck, date);
  const second = editionFor(launchDeck, dateOffset(date, 1));
  assert.equal(first.questions[2].id, 'single-2');
  assert.equal(first.questions[2].source, curated.find(question => question.id === 'single-2').source);
  assert.equal(new Set([...first.questions, ...second.questions].map(question => question.id)).size, 14);
  assert.throws(() => prepareDeck({ startDate: date, questions: [...curated, {
    ...makeQuestion('single', 100), launchRound: 3,
  }] }), /duplicate launch round/);
});

test('mix picks unseen questions first, balances categories, and can restore by ID', () => {
  const categorized = questions.map((question, i) => ({ ...question, category: ['Kantin', 'Game', 'Film'][i % 3] }));
  const mixDeck = prepareDeck({ startDate: date, questions: categorized });
  const reordered = prepareDeck({ startDate: date, questions: [...categorized].reverse() });
  const seed = 'chat-party';
  const first = mixFor(mixDeck, { seed });
  const recentIds = first.questions.map(question => question.id);
  const second = mixFor(mixDeck, { seed, number: 2, recentIds });
  assert.equal(first.kind, 'mix');
  assert.equal(first.signature, mixFor(reordered, { seed }).signature);
  assert.equal(new Set(first.questions.map(question => question.category)).size, 3);
  assert.ok(second.questions.every(question => !recentIds.includes(question.id)));

  const questionIds = second.questions.map(question => question.id);
  const saved = { seed, number: 2, questionIds };
  assert.deepEqual(restoreMix(reordered, saved), second);
  assert.equal(restoreMix(reordered, { ...saved, questionIds: [...questionIds].reverse().slice(1) }), null);
  assert.equal(restoreMix(reordered, { ...saved, questionIds: ['deleted', ...questionIds.slice(1)] }), null);

  const third = mixFor(mixDeck, { seed, number: 3, recentIds: [...recentIds, ...questionIds] });
  assert.deepEqual(new Set(third.questions.map(question => question.id)), new Set(recentIds));
});

test('rarity scoring is inverse to message counts and groups ties', () => {
  const grades = gradeAnswers({ type: 'rank', answers: ranking });
  assert.equal(grades[0].points, 10);
  assert.equal(grades[1].points, grades[2].points);
  assert.equal(grades[3].points, 100);
});

test('clock and guess limits preserve the best rank answer', () => {
  const edition = editionFor(deck, date);
  const round = newRun(edition).rounds[1];
  const question = edition.questions[1];
  beginRound(round, 100);
  const opened = 100 + PREVIEW_MS;
  assert.equal(clock(round, opened - 1).phase, 'preview');
  assert.equal(clock(round, opened + ROUND_MS).phase, 'expired');
  assert.equal(submitGuess(question, round, 'Sate', opened - 1), 'unavailable');
  assert.equal(submitGuess(question, round, 'Satay', opened), 'hit');
  assert.equal(submitGuess(question, round, 'Sate', opened), 'repeat');
  assert.equal(submitGuess(question, round, 'Rujak', opened + 1), 'hit');
  assert.equal(submitGuess(question, round, 'Apel', opened + 2), 'miss');
  assert.equal(round.end, 'submitted');
  assert.equal(scoreFor(question, round), 100);
  assert.equal(submitGuess(question, round, 'Bakso', opened + 3), 'unavailable');

  const factual = newRun(edition).rounds[0];
  beginRound(factual, 100);
  assert.equal(submitGuess(edition.questions[0], factual, 'Jagung panggang', opened), 'hit');
  assert.equal(factual.end, 'submitted');
});

test('alias normalization matches known spellings and rejects ambiguous typos', () => {
  assert.equal(matchAnswer('SÁTAY!', ranking).answer.label, 'Sate');
  assert.equal(matchAnswer('rujakk', ranking).answer.label, 'Rujak');
  assert.equal(matchAnswer('masako', [
    { label: 'Masaki', aliases: ['Masakoz'] },
    { label: 'Masaka', aliases: [] },
  ]), null);
});

test('fuzzy matching accepts a transposition but respects explicit aliases, digits, and edit bounds', () => {
  const lodho = { label: 'Ayam Lodho', aliases: ['ayam lodo', 'lodo', 'lodho'] };
  assert.deepEqual(matchAnswer(' AYAM LODO! ', [lodho]), { answer: lodho, correction: false });
  assert.deepEqual(matchAnswer('rujka', ranking), { answer: ranking[3], correction: true });
  assert.equal(matchAnswer('Bekasi 12009', [{ label: 'Bekasi 12005', aliases: [] }]), null);
  assert.equal(matchAnswer('12009', [{ label: '12005', aliases: [] }]), null);
  assert.equal(matchAnswer('karuoke', [{ label: 'karaoke', aliases: [] }, { label: 'Karokke', aliases: [] }])?.answer.label, 'karaoke');
  assert.equal(matchAnswer('kadouke', [{ label: 'karaoke', aliases: [] }]), null);
});

test('saved runs restore legacy timed rounds and modern untimed mix rounds without accepting impossible progress', () => {
  const daily = editionFor(deck, date);
  const legacy = newRun(daily);
  beginRound(legacy.rounds[0], 100);
  const resumed = restoreRun(daily, legacy);
  assert.deepEqual(resumed, legacy);
  assert.notEqual(resumed.rounds[0].guesses, legacy.rounds[0].guesses);
  assert.equal(clock(resumed.rounds[0], 100 + PREVIEW_MS).time, ROUND_MS);
  assert.equal(restoreRun(daily, { ...legacy, index: 1 }), null);

  const mix = mixFor(deck, { seed: 'relaxed' });
  const relaxed = newRun(mix);
  beginRound(relaxed.rounds[0], 100, { previewMs: 0, untimed: true });
  const restored = restoreRun(mix, JSON.parse(JSON.stringify(relaxed)));
  assert.deepEqual(clock(restored.rounds[0], 100 + ROUND_MS * 5), { phase: 'answer', time: null });
  assert.equal(submitGuess(mix.questions[0], restored.rounds[0], 'Jagung bakar', 100 + ROUND_MS * 5), 'hit');

  legacy.rounds[0].untimed = true;
  assert.equal(restoreRun(daily, legacy), null);
});

test('sharing contains only the edition, scores, symbols, and play URL', () => {
  const text = shareText(editionFor(deck, date), [100, 30, 0, 0, 0, 0, 0], 'https://example.com/quiz/');
  assert.match(text, /^Grup Abhi #1 · 130\/700\n/u);
  assert.ok(text.endsWith('https://example.com/quiz/'));
  assert.ok(!text.includes('Tebak'));
  assert.match(shareText(mixFor(deck), [100, 0, 0, 0, 0, 0, 0], 'https://example.com/quiz/'), /Grup Abhi · Acak #1/u);
});
