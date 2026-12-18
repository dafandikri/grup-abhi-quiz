// Adapted from OpenKrillion's public/rules.mjs (33fdff4).
// Copyright (c) 2026 OpenKrillion contributors. See LICENSE.
export const SCORES = [10, 15, 30, 60, 85, 100];
export const ROUND_MS = 25000;
export const PREVIEW_MS = 3000;
export const ROUNDS = 7;

export const normalize = value => String(value).normalize('NFKD')
  .replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');

export function distance(a, b, limit = Infinity) {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  let previous;
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        next[j] = Math.min(next[j], previous[j - 2] + 1);
      }
    }
    if (Math.min(...next) > limit) return limit + 1;
    previous = row;
    row = next;
  }
  return row[b.length];
}

const digitGroups = key => key.match(/\d+/g)?.join('|') ?? '';

export function createAnswerMatcher(answers) {
  const exact = new Map();
  for (const answer of answers) {
    for (const word of [answer.label, ...answer.aliases]) {
      const key = normalize(word);
      if (!exact.has(key)) exact.set(key, answer);
    }
  }
  const fuzzy = [...exact]
    .filter(([key]) => key.length >= 5 && /[a-z]/.test(key))
    .map(([key, answer]) => ({ key, answer, digits: digitGroups(key) }));

  return input => {
    const key = normalize(input);
    if (!key || key.length > 120) return null;
    if (exact.has(key)) return { answer: exact.get(key), correction: false };
    if (key.length < 5 || !/[a-z]/.test(key)) return null;

    const digits = digitGroups(key);
    let best = null;
    let bestDistance = Infinity;
    let tied = false;
    for (const entry of fuzzy) {
      if (entry.digits !== digits) continue;
      const allowance = Math.min(key.length, entry.key.length) < 10 ? 1 : 2;
      const difference = distance(key, entry.key, allowance);
      if (difference > allowance || difference > bestDistance) continue;
      if (difference < bestDistance) {
        best = entry.answer;
        bestDistance = difference;
        tied = false;
      } else if (entry.answer !== best) {
        tied = true;
      }
    }
    return best && !tied ? { answer: best, correction: true } : null;
  };
}

export function matchAnswer(input, answers) {
  return createAnswerMatcher(answers)(input);
}

// OpenKrillion's score bands, with local result labels.
export function bandFor(score) {
  if (score >= 450) return 'Arsip hidup';
  if (score >= 351) return 'Anak lama';
  if (score >= 251) return 'Rajin baca';
  if (score >= 151) return 'Sering nimbrung';
  return 'Silent reader';
}
