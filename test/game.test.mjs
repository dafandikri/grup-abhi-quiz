import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  beginRound, clock, dateOffset, editionFor, gradeAnswers, MAX_SCORE, newRun, prepareDeck,
  scoreFor, shareText, submitGuess, today,
} from '../public/game.mjs';
import { matchAnswer, PREVIEW_MS, ROUND_MS } from '../public/openkrillion-rules.mjs';
import { openDeck, sealDeck } from '../public/private-deck.mjs';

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

test('sharing contains only the edition, scores, symbols, and play URL', () => {
  const text = shareText(editionFor(deck, date), [100, 30, 0, 0, 0, 0, 0], 'https://example.com/quiz/');
  assert.match(text, /^Grup Abhi #1 · 130\/700\n/u);
  assert.ok(text.endsWith('https://example.com/quiz/'));
  assert.ok(!text.includes('Tebak'));
});

test('encrypted decks require the code and reject modified data', async () => {
  const code = '1234-ABCD-5678-EFAB-9012-CDEF';
  const envelope = await sealDeck(deck, code);
  assert.deepEqual(await openDeck(envelope, code.toLowerCase()), deck);
  await assert.rejects(openDeck(envelope, 'FFFF-FFFF-FFFF-FFFF-FFFF-FFFF'));
  const payload = (envelope.payload[0] === 'a' ? 'b' : 'a') + envelope.payload.slice(1);
  await assert.rejects(openDeck({ ...envelope, payload }, code));
  const production = JSON.parse(await readFile(new URL('../public/deck.encrypted.json', import.meta.url)));
  assert.deepEqual(Object.keys(production).sort(), ['iv', 'payload', 'salt', 'version']);
});
