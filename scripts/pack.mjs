import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { prepareDeck, today } from '../public/game.mjs';
import { sealDeck } from '../public/private-deck.mjs';

const inviteFile = new URL('../private/invite-code.txt', import.meta.url);
const deckFile = new URL('../private/deck.json', import.meta.url);
const startFile = new URL('../private/start-date.txt', import.meta.url);
const output = new URL('../public/deck.encrypted.json', import.meta.url);

async function readOrCreate(file, generate) {
  try {
    return (await readFile(file, 'utf8')).trim();
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    const value = generate();
    await writeFile(file, `${value}\n`, { mode: 0o600, flag: 'wx' });
    return value;
  }
}

const raw = JSON.parse(await readFile(deckFile, 'utf8'));
const startDate = await readOrCreate(startFile, today);
const deck = prepareDeck({ startDate, questions: raw });
const invite = await readOrCreate(inviteFile, () => randomBytes(12).toString('hex').toUpperCase().match(/.{4}/g).join('-'));
await mkdir(new URL('../public/', import.meta.url), { recursive: true });
await writeFile(output, JSON.stringify(await sealDeck(deck, invite)) + '\n');
console.log(`Sealed ${deck.questions.length} questions for editions starting ${startDate} WIB.`);
