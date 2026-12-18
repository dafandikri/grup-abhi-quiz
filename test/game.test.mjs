import test from 'node:test';
import assert from 'node:assert/strict';
import {
  beginRound, dailyChatFor, sharedDailyChat, challengeFor, chatEdition, chatSetCount, clock, dateOffset, editionFor, gradeAnswers, MAX_SCORE, mixFor, newRun, prepareDeck,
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

const chatQuestions = Array.from({ length: 14 }, (_, i) => ({
  ...makeQuestion('single', i + 20), choices: [exact.label, 'Jagung bakarr', 'Tahu', 'Tempe'],
}));
const withChat = extra => prepareDeck({ startDate: date, questions: [...questions, ...extra] });

test('chat sets rotate independently, preserve daily and shuffle schedules and share no answers', () => {
  const expanded = withChat(chatQuestions);
  assert.equal(chatEdition(deck), null);
  assert.equal(editionFor(expanded, date).signature, editionFor(deck, date).signature);
  assert.equal(mixFor(expanded).signature, mixFor(deck).signature);
  const first = chatEdition(expanded);
  const second = chatEdition(expanded, 2);
  assert.equal(new Set([...first.questions, ...second.questions]).size, 14);
  assert.deepEqual(chatEdition(expanded, 3).questions, first.questions);
  const share = shareText(second, [0, 0, 0, 0, 100, 100, 100], 'link');
  assert.match(share, /Tebak Chat #2.*300\/700/);
  assert.doesNotMatch(share, /Jagung|Tempe/);
});

test('chat choices are exact, untimed, restorable, and restricted to the four offered choices', () => {
  const item = chatEdition(withChat(chatQuestions));
  const run = newRun(item);
  const q = item.questions[0];
  const round = run.rounds[0];
  beginRound(round, 1000, { previewMs: 0, untimed: true });
  assert.equal(submitGuess(q, round, 'Other', 90000), 'unavailable');
  assert.equal(submitGuess(q, round, q.choices[1], 90000), 'miss');
  assert.equal(scoreFor(q, round), 0);
  assert.deepEqual(restoreRun(item, run), run);
  round.guesses[0] = 'Other';
  assert.equal(restoreRun(item, run), null);
  assert.throws(() => withChat(chatQuestions.slice(1)));
  assert.throws(() => withChat([{ ...chatQuestions[0], choices: ['x','y','z','w'] }, ...chatQuestions.slice(1)]));
});

test('duel links reproduce the same questions and target without an invite or answer key', () => {
  const expanded = withChat(chatQuestions);
  const item = chatEdition(expanded, 2);
  const text = shareText(item, [100, 100, 0, 0, 0, 0, 0], 'https://example.org/#undangan=private');
  const fragment = new URL(text.split('\n').at(-1)).hash;
  assert.match(fragment, /^#duel=2\.2\.\d+$/);
  const duel = challengeFor(expanded, fragment);
  assert.deepEqual(duel.questions, item.questions);
  assert.equal(duel.target, 200);
  assert.equal(challengeFor(expanded, fragment.replace('2.2.', '2.9.')), null);
  assert.equal(challengeFor(deck, fragment), null);
  assert.equal(challengeFor(withChat([...chatQuestions].reverse()), fragment), null);
});

test('set picker gets the right number and title for each cycle', () => {
  const named = chatQuestions.map((q, i) => ({ ...q, setTitle: i < 7 ? 'Set A' : 'Set B' }));
  const expanded = withChat(named);
  assert.equal(chatSetCount(deck), 0);
  assert.equal(chatSetCount(expanded), 2);
  assert.equal(chatEdition(expanded, 2).title, 'Set B');
  assert.equal(chatEdition(expanded, 3).title, 'Set A');
  assert.throws(() => withChat([{ ...named[0], setTitle: ' ' }, ...named.slice(1)]));
});

test('sets-only group supports sourced questions and group-specific challenge links', () => {
  const sourceUrl = 'https://example.org/course';
  const sets = chatQuestions.slice(0,7).map(q => ({ ...q, source: 'Course', sourceUrl }));
  const prepare = questions => prepareDeck({ startDate: date, setsOnly: true, questions });
  const campus = prepare(sets);
  assert.deepEqual(prepareDeck(campus), campus);
  assert.throws(() => prepare([]));
  assert.throws(() => prepare([...sets, ...questions]));
  assert.throws(() => prepare(sets.map(q => ({ ...q, sourceUrl: 'javascript:alert(0)' }))));
  const item = chatEdition(campus);
  assert.equal(item.questions[0].sourceUrl, sourceUrl);
  const shared = shareText(item, [0,0,0,0,0,0,100], 'https://example.org/?group=babi', 'Grup Babi');
  assert.match(shared, /^Grup Babi/);
  assert.match(shared, /group=babi#duel=/);
  assert.equal(challengeFor(deck, new URL(shared.split('\n').at(-1)).hash), null);
});

test('daily chat covers both archives evenly without repeating questions in a cycle', () => {
  const cards = Array.from({ length: 63 }, (_, i) => ({
    ...chatQuestions[0], id: 'card-' + i, crossPlatform: i < 35,
  }));
  const expanded = withChat(cards);
  const reversed = withChat([...cards].reverse());
  let previous = [];
  for (let cycle = 0; cycle < 3; cycle++) {
    const seen = new Set();
    for (let day = 0; day < 9; day++) {
      const when = dateOffset(date, cycle * 9 + day);
      const item = dailyChatFor(expanded, when);
      assert.equal(item.signature, dailyChatFor(reversed, when).signature);
      assert.equal(item.questions.length, 7);
      assert.ok([3, 4].includes(item.questions.filter(q => q.crossPlatform).length));
      const ids = item.questions.map(q => q.id);
      assert.ok(ids.every(id => !previous.includes(id)));
      ids.forEach(id => seen.add(id));
      previous = ids;
    }
    assert.equal(seen.size, 63);
  }
  assert.equal(dailyChatFor(deck, date), null);
  assert.equal(dailyChatFor(expanded, dateOffset(date, -1)), null);
  assert.equal(dailyChatFor({ ...expanded, setsOnly: true }, date), null);
});

test('daily chat saves are independent and links expire with the archive', () => {
  const expanded = withChat(chatQuestions.map(q => ({ ...q, crossPlatform: true })));
  const item = dailyChatFor(expanded, date);
  const run = newRun(item);
  beginRound(run.rounds[0], 1000, { previewMs: 0, untimed: true });
  assert.deepEqual(restoreRun(item, run), run);
  assert.equal(restoreRun(editionFor(expanded, date), run), null);
  assert.equal(restoreRun(chatEdition(expanded), run), null);
  const share = shareText(item, Array(7).fill(100), 'https://example.org/#undangan=secret');
  assert.match(share, /LINE × Discord #1.*700\/700/);
  assert.doesNotMatch(share, /secret|Jagung|Tempe/);
  const fragment = new URL(share.split('\n').at(-1)).hash;
  assert.equal(sharedDailyChat(expanded, fragment, dateOffset(date, 30)).signature, item.signature);
  for (const offset of [-1, 31]) assert.equal(sharedDailyChat(expanded, fragment, dateOffset(date, offset)), null);
  assert.equal(sharedDailyChat(expanded, fragment + '0', date), null);
});
