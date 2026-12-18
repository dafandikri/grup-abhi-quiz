import { createAnswerMatcher, matchAnswer, normalize, PREVIEW_MS, ROUNDS, ROUND_MS, SCORES } from './openkrillion-rules.mjs';

const DAY_MS = 86400000;
const TYPES = ['single', 'rank', 'single', 'rank', 'single', 'rank', 'single'];
const ROUND_ENDS = [null, 'submitted', 'skipped', 'expired'];
const catalogs = new WeakMap();
const matchers = new WeakMap();
export const MAX_SCORE = ROUNDS * 100;
export const RARITY = ['Sering banget', 'Sering', 'Cukup sering', 'Jarang', 'Langka', 'Paling langka'];

const jakarta = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit',
});

export function today(now = Date.now()) {
  const parts = Object.fromEntries(jakarta.formatToParts(now).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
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

export function prepareDeck({ startDate, questions, setsOnly = false } = {}) {
  const startTime = Date.parse(startDate);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !Number.isFinite(startTime) || today(startTime) !== startDate) {
    throw new Error('Use a valid ISO start date.');
  }
  if (!Array.isArray(questions)) throw new Error('Expected an array of quiz questions.');
  const ids = new Set();
  const launchRounds = new Set();
  let chatCount = 0;
  const pools = { single: [], rank: [] };
  const text = value => typeof value === 'string' && Boolean(value.trim());

  for (const question of questions) {
    const { id, type, prompt, reveal, category, clue, source, launchRound } = question ?? {};
    if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(id) || ids.has(id)
      || !TYPES.includes(type) || !text(prompt) || !text(reveal) || !text(category)
      || (clue !== undefined && !text(clue)) || (source !== undefined && !text(source))) {
      throw new Error(`Invalid or duplicate question: ${id}`);
    }
    ids.add(id);
    if (launchRound !== undefined) {
      if (!Number.isInteger(launchRound) || TYPES[launchRound - 1] !== type || launchRounds.has(launchRound)) {
        throw new Error(`Invalid or duplicate launch round: ${id}`);
      }
      launchRounds.add(launchRound);
    }

    const answers = type === 'rank' ? question.answers : [question.answer];
    if (!Array.isArray(answers) || (type === 'rank' && (answers.length < 4 || answers.length > 20))) {
      throw new Error(`Invalid answer list: ${id}`);
    }
    const used = new Set();
    const clean = Array.from(answers, answer => {
      const aliases = Array.isArray(answer?.aliases) ? [...answer.aliases] : null;
      if (!text(answer?.label) || !aliases?.every(text)
        || (type === 'rank' && (!Number.isSafeInteger(answer.count) || answer.count < 1))) {
        throw new Error(`Invalid answer: ${id}`);
      }
      const keys = new Set([answer.label, ...aliases].map(normalize));
      if ([...keys].some(key => !key || key.length > 120 || used.has(key))) {
        throw new Error(`Invalid or overlapping answer aliases: ${id}`);
      }
      for (const key of keys) used.add(key);
      return type === 'rank'
        ? { label: answer.label, aliases, count: answer.count }
        : { label: answer.label, aliases };
    });
    const entry = { id, type, prompt, reveal, category };
    if (question.sourceUrl !== undefined) {
      if (!source || !text(question.sourceUrl) || new URL(question.sourceUrl).protocol !== 'https:') {
        throw new Error(`Invalid source link: ${id}`);
      }
      entry.sourceUrl = question.sourceUrl;
    }
    if (clue) entry.clue = clue;
    if (source) entry.source = source;
    if (launchRound !== undefined) entry.launchRound = launchRound;
    if (type === 'rank') entry.answers = clean;
    else entry.answer = clean[0];
    if (question.choices !== undefined) {
      const { choices } = question;
      if (type !== 'single' || launchRound !== undefined || !Array.isArray(choices)
        || choices.length !== 4 || !choices.includes(entry.answer.label)
        || choices.some(value => !text(value) || value !== value.trim() || value.length > 120 || !normalize(value))
        || new Set(choices.map(normalize)).size !== choices.length) {
        throw new Error(`Invalid chat choices: ${id}`);
      }
      if (question.setTitle !== undefined) {
        if (!text(question.setTitle)) throw new Error(`Invalid set title: ${id}`);
        entry.setTitle = question.setTitle;
      }
      if (question.crossPlatform === true) entry.crossPlatform = true;
      entry.choices = [...choices];
      chatCount++;
    }
    pools[type].push(entry);
  }

  if (chatCount % ROUNDS) throw new Error("Chat sets must have seven rounds.");
  if (setsOnly === true) {
    if (!chatCount || chatCount !== questions.length) throw new Error('Expected only complete choice sets.');
    return { startDate, questions: pools.single, setsOnly: true };
  }
  if (pools.single.length - chatCount < 4 || pools.rank.length < 3) throw new Error('Need at least four single and three rank questions.');
  return { startDate, questions: [...pools.single, ...pools.rank] };
}

function catalogFor(deck) {
  const cached = catalogs.get(deck);
  if (cached) return cached;

  const byId = new Map();
  const chat = [];
  const pools = { single: [], rank: [] };
  const launch = new Map();
  for (const question of deck.questions) {
    const graded = { ...question, answers: gradeAnswers(question) };
    if (graded.choices) {
      chat.push(graded);
      continue;
    }
    matchers.set(graded, createAnswerMatcher(graded.answers));
    byId.set(graded.id, graded);
    pools[graded.type].push(graded);
    if (graded.launchRound) launch.set(graded.launchRound, graded);
  }
  for (const [type, pool] of Object.entries(pools)) {
    pool.sort((a, b) => hash(a.id) - hash(b.id) || a.id.localeCompare(b.id));
    if (launch.size) {
      // Put hand-picked launch questions into the rotation once, in their reserved slots.
      const remaining = pool.filter(question => !question.launchRound);
      const opening = TYPES.flatMap((slotType, slot) => (
        slotType === type ? [launch.get(slot + 1) ?? remaining.shift()] : []
      ));
      pools[type] = [...opening, ...remaining];
    }
  }
  const catalog = { byId, pools, chat };
  catalogs.set(deck, catalog);
  return catalog;
}

export function chatSetCount(deck) {
  return catalogFor(deck).chat.length / ROUNDS;
}

export function chatEdition(deck, number = 1) {
  const { chat } = catalogFor(deck);
  if (!chat.length || !Number.isSafeInteger(number) || number < 1) return null;
  const offset = ((number - 1) % (chat.length / ROUNDS)) * ROUNDS;
  const questions = chat.slice(offset, offset + ROUNDS);
  return { kind: 'chat', number, questions, title: questions[0].setTitle, signature: 'chat:' + number + ':' + questions.map(q => q.id).join(',') };
}

export function dailyChatFor(deck, date) {
  const number = dayNumber(deck.startDate, date);
  if (deck.setsOnly || !Number.isSafeInteger(number) || number < 1 || dateOffset(date, 0) !== date) return null;
  const { chat } = catalogFor(deck);
  const ordered = [...chat].sort((a, b) => hash(a.id) - hash(b.id) || a.id.localeCompare(b.id));
  const cross = ordered.filter(q => q.crossPlatform);
  if (!cross.length) return null;
  const line = ordered.filter(q => !q.crossPlatform);
  const cycle = Math.floor((number - 1) * ROUNDS / chat.length);
  const start = (number - 1) * ROUNDS % chat.length;
  // Spread both pools proportionally. Shift one pool each cycle to change the pairings.
  const quota = i => Math.ceil(i * cross.length / chat.length);
  const questions = Array.from({ length: ROUNDS }, (_, offset) => {
    const i = start + offset;
    const used = quota(i);
    if (quota(i + 1) === used) return line[i - used];
    return cross[(used + cycle) % cross.length];
  });
  const signature = 'daily-chat:' + date + ':' + questions.map(q => q.id).join(',');
  return { kind: 'daily-chat', date, number, questions, title: 'LINE × Discord', signature };
}

export function sharedDailyChat(deck, fragment, current = today()) {
  const match = /^#harian=([0-9]{4}-[0-9]{2}-[0-9]{2})[.]([0-9]+)$/.exec(fragment);
  if (!match || match[1] > current || match[1] < dateOffset(current, -30)) return null;
  const item = dailyChatFor(deck, match[1]);
  return item && String(hash(item.signature)) === match[2] ? item : null;
}

export function editionFor(deck, date) {
  const number = dayNumber(deck.startDate, date);
  if (!Number.isSafeInteger(number) || number < 1) throw new Error('Edition is before launch.');
  const { pools } = catalogFor(deck);
  const index = { single: (number - 1) * 4, rank: (number - 1) * 3 };
  const questions = TYPES.map(type => {
    const pool = pools[type];
    return pool[index[type]++ % pool.length];
  });
  return { date, number, questions, signature: questions.map(question => question.id).join(',') };
}

function mixEdition(number, seed, questions) {
  const ids = questions.map(question => question.id).join(',');
  return { kind: 'mix', number, questions, signature: `mix:${number}:${seed}:${ids}` };
}

export function mixFor(deck, { number = 1, seed = number, recentIds = [] } = {}) {
  const { pools } = catalogFor(deck);
  const ordered = Object.fromEntries(Object.entries(pools).map(([type, pool]) => [
    type,
    [...pool].sort((a, b) => hash(`${seed}:${a.id}`) - hash(`${seed}:${b.id}`) || a.id.localeCompare(b.id)),
  ]));
  // Unseen questions come first. Once a type is exhausted, use its least recently seen items.
  const seenAt = new Map(recentIds.map((id, index) => [id, index]));
  const selected = new Set();
  const categoryCounts = new Map();
  const questions = TYPES.map(type => {
    const available = ordered[type].filter(question => !selected.has(question.id));
    const recency = question => seenAt.get(question.id) ?? -1;
    const categoryUses = question => categoryCounts.get(question.category) ?? 0;
    const question = available.reduce((best, candidate) => {
      if (recency(candidate) < recency(best)) return candidate;
      if (recency(candidate) === recency(best) && categoryUses(candidate) < categoryUses(best)) return candidate;
      return best;
    });
    selected.add(question.id);
    categoryCounts.set(question.category, categoryUses(question) + 1);
    return question;
  });
  return mixEdition(number, seed, questions);
}

export function restoreMix(deck, saved) {
  const { number, seed = number, questionIds } = saved ?? {};
  if (!Number.isSafeInteger(number) || number < 1 || !Array.isArray(questionIds)
    || questionIds.length !== ROUNDS || new Set(questionIds).size !== ROUNDS) return null;
  if (!(Number.isSafeInteger(seed) || (typeof seed === 'string' && seed.length > 0 && seed.length <= 128))) return null;
  const { byId } = catalogFor(deck);
  const questions = Array.from(questionIds, id => byId.get(id));
  if (questions.some((question, slot) => question?.type !== TYPES[slot])) return null;
  return mixEdition(number, seed, questions);
}

export function newRun(edition) {
  return {
    signature: edition.signature, index: 0,
    rounds: edition.questions.map(() => ({ guesses: [], end: null, roundStart: null })),
  };
}

export function attemptsFor(question) {
  return question.type === 'rank' ? 3 : 1;
}

export function restoreRun(edition, saved) {
  const { signature, index, rounds } = saved ?? {};
  const length = edition.questions.length;
  if (signature !== edition.signature || !Number.isInteger(index) || index < 0 || index > length
    || !Array.isArray(rounds) || rounds.length !== length) return null;
  const clean = [];
  for (let slot = 0; slot < length; slot++) {
    const { guesses: inputs, end, roundStart, untimed } = rounds[slot] ?? {};
    const attempts = attemptsFor(edition.questions[slot]);
    if (!Array.isArray(inputs) || inputs.length > attempts || !ROUND_ENDS.includes(end)) return null;
    const guesses = [...inputs];
    if (guesses.some(guess => typeof guess !== 'string' || guess.length > 120 || !normalize(guess))) return null;

    const choices = edition.questions[slot].choices;
    if (choices && guesses.some(value => !choices.includes(value))) return null;
    const started = roundStart !== null;
    if (started && (!Number.isSafeInteger(roundStart) || roundStart < 0)) return null;
    if (choices && started && !untimed) return null;
    if (untimed !== undefined && (untimed !== true || !['mix', 'chat', 'daily-chat'].includes(edition.kind) || !started || end === 'expired')) return null;
    if ((slot < index && !end) || (slot > index && started) || (!started && (end || guesses.length))) return null;
    if ((end === 'submitted' && !guesses.length) || (!end && guesses.length >= attempts)) return null;
    clean.push({ guesses, end, roundStart, ...(untimed && { untimed }) });
  }
  return { signature, index, rounds: clean };
}

export function beginRound(round, now = Date.now(), { previewMs = PREVIEW_MS, untimed = false } = {}) {
  if (round.end || round.roundStart !== null) return;
  round.roundStart = now + (Number.isSafeInteger(previewMs) ? Math.max(0, Math.min(previewMs, PREVIEW_MS)) : PREVIEW_MS);
  if (untimed) round.untimed = true;
}

export function clock(round, now = Date.now()) {
  if (round.end || round.roundStart === null) return { phase: 'idle', time: 0 };
  if (now < round.roundStart) return { phase: 'preview', time: round.roundStart - now };
  if (round.untimed) return { phase: 'answer', time: null };
  const remaining = Math.max(0, round.roundStart + ROUND_MS - now);
  return { phase: remaining ? 'answer' : 'expired', time: remaining };
}

export function evaluate(question, input) {
  if (question.choices) {
    return { raw: input, answer: question.answers.find(answer => answer.label === input) ?? null, correction: false };
  }
  const matcher = matchers.get(question);
  const result = matcher ? matcher(input) : matchAnswer(input, question.answers);
  return { raw: input, answer: result?.answer ?? null, correction: result?.correction ?? false };
}

export function guessesFor(question, round) {
  return round.guesses.map(input => evaluate(question, input));
}

export function submitGuess(question, round, input, now = Date.now()) {
  if (clock(round, now).phase !== 'answer') return 'unavailable';
  const raw = input.trim().slice(0, 120);
  const key = normalize(raw);
  if (question.choices && !question.choices.includes(raw)) return 'unavailable';
  if (!key) return 'blank';
  const incoming = evaluate(question, raw);
  const existing = guessesFor(question, round);
  if (existing.some(guess => normalize(guess.raw) === key || (incoming.answer && guess.answer === incoming.answer))) {
    return 'repeat';
  }
  round.guesses.push(raw);
  if (round.guesses.length >= attemptsFor(question)) round.end = 'submitted';
  return incoming.answer ? 'hit' : 'miss';
}

export function scoreFor(question, round) {
  return Math.max(0, ...guessesFor(question, round).map(guess => guess.answer?.points ?? 0));
}

export function scoresFor(edition, run) {
  return run.rounds.map((round, index) => scoreFor(edition.questions[index], round));
}

export function challengeFor(deck, fragment) {
  const code = new URLSearchParams(fragment.replace(/^#/, '')).get('duel');
  const match = /^(\d{1,16})\.([0-7])\.(\d{1,10})$/.exec(code);
  if (!match) return null;
  const item = chatEdition(deck, Number(match[1]));
  if (!item || String(hash(item.signature)) !== match[3]) return null;
  return { ...item, target: Number(match[2]) * 100 };
}

export function shareText(edition, scores, url, group = 'Grup Abhi') {
  if (edition.kind === 'chat') {
    const code = [edition.number, scores.filter(Boolean).length, hash(edition.signature)].join('.');
    url = url.split('#')[0] + '#duel=' + code;
  }
  if (edition.kind === 'daily-chat') {
    url = url.split('#')[0] + '#harian=' + edition.date + '.' + hash(edition.signature);
  }
  const symbols = ['⬛', '🟦', '🟦', '🟩', '🟨', '🟧', '🟪'];
  const trail = scores.map(score => symbols[SCORES.indexOf(score) + 1]).join('');
  const label = edition.kind === 'daily-chat' ? `${group} · LINE × Discord #${edition.number}`
    : edition.kind === 'chat' ? `${group} · Tebak Chat #${edition.number}`
    : edition.kind === 'mix' ? `${group} · Acak #${edition.number}` : `${group} #${edition.number}`;
  return `${label} · ${scores.reduce((sum, score) => sum + score, 0)}/${MAX_SCORE}\n${trail}\n${url}`;
}
