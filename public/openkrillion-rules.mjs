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
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    if (Math.min(...next) > limit) return limit + 1;
    row = next;
  }
  return row[b.length];
}

export function matchAnswer(input, answers) {
  const key = normalize(input);
  if (!key || key.length > 120) return null;

  const entries = answers.flatMap(answer => [answer.label, ...answer.aliases]
    .map(word => ({ key: normalize(word), answer })));
  const exact = entries.find(entry => entry.key === key);
  if (exact) return { answer: exact.answer, correction: false };

  const allowance = key.length < 5 ? 0 : key.length < 8 ? 1 : 2;
  if (!allowance) return null;

  // Collapse aliases before checking ties so a typo shared between two answers
  // is rejected even when one of those answers has multiple similar aliases.
  const candidates = new Map();
  for (const entry of entries) {
    const difference = distance(key, entry.key, allowance);
    if (difference <= allowance && difference < (candidates.get(entry.answer) ?? Infinity)) {
      candidates.set(entry.answer, difference);
    }
  }
  const [best, other] = [...candidates.entries()].sort((a, b) => a[1] - b[1]);
  if (!best || other?.[1] === best[1]) return null;
  return { answer: best[0], correction: true };
}

// OpenKrillion's score bands, with local result labels.
export function bandFor(score) {
  if (score >= 450) return 'Arsip hidup';
  if (score >= 351) return 'Anak lama';
  if (score >= 251) return 'Rajin baca';
  if (score >= 151) return 'Sering nimbrung';
  return 'Silent reader';
}
