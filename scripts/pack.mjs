import { readFile, writeFile, mkdir, rename, unlink } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { prepareDeck, today } from '../public/game.mjs';
import { generateInvite, sealDeck } from '../public/private-deck.mjs';

const phraseFile = new URL('../private/invite-phrase.txt', import.meta.url);
const legacyFile = new URL('../private/invite-code.txt', import.meta.url);
const deckFile = new URL('../private/deck.json', import.meta.url);
const startFile = new URL('../private/start-date.txt', import.meta.url);
const output = new URL('../public/deck.encrypted.json', import.meta.url);
const staging = new URL(`../public/.deck-${randomUUID()}.tmp`, import.meta.url);

async function optionalText(file) {
  try {
    return (await readFile(file, 'utf8')).trim();
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

async function readOrCreate(file, generate) {
  const existing = await optionalText(file);
  if (existing !== undefined) return existing;
  const value = generate();
  try {
    await writeFile(file, value + '\n', { mode: 0o600, flag: 'wx' });
    return value;
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    return (await readFile(file, 'utf8')).trim();
  }
}

const raw = JSON.parse(await readFile(deckFile, 'utf8'));
const startDate = await readOrCreate(startFile, today);
const deck = prepareDeck({ startDate, questions: raw });
const invite = await readOrCreate(phraseFile, generateInvite);
const legacy = await optionalText(legacyFile);
const envelope = await sealDeck(deck, invite, legacy);
await mkdir(new URL('../public/', import.meta.url), { recursive: true });
try {
  await writeFile(staging, JSON.stringify(envelope) + '\n', { flag: 'wx' });
  await rename(staging, output);
} finally {
  await unlink(staging).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
}
console.log(`Sealed ${deck.questions.length} questions for editions starting ${startDate} WIB.`);
console.log('The new invitation is in private/invite-phrase.txt.');
