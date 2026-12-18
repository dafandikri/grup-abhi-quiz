import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { formatInvite, generateInvite, openDeck, sealDeck, validInvite } from '../public/private-deck.mjs';

const words = 'BUKARE-SOTIWA-MELOKU-DARIPA';
const legacy = '1234-ABCD-5678-EFAB-9012-CDEF';
const deck = { questions: [{ id: 'fixture', prompt: 'Tes' }] };
const corrupt = value => (value[0] === 'a' ? 'b' : 'a') + value.slice(1);

test('invites use pronounceable chunks, accepting case, spaces and chat hyphens', () => {
  const typed = words.toLowerCase().replaceAll('-', ' – ');
  assert.ok(validInvite(typed));
  assert.equal(formatInvite(typed), words);
  assert.equal(formatInvite(legacy.toLowerCase()), legacy);
  for (let index = 0; index < 50; index++) {
    const generated = generateInvite();
    assert.ok(validInvite(generated));
    assert.match(generated, /^[A-Z]{6}(?:-[A-Z]{6}){3}$/);
  }
  assert.equal(validInvite('example'), false);
});

test('short custom invites accept spaced and compact spellings', async () => {
  const envelope = await sealDeck(deck, 'KopiPagi42', legacy);
  assert.deepEqual(await openDeck(envelope, 'kopi pagi 42'), deck);
  assert.equal(formatInvite('kopi-pagi-42'), 'KOPIPAGI42');
  assert.deepEqual(await openDeck(envelope, legacy), deck);
});

test('both invite formats unwrap one payload and tampered data fails authentication', async () => {
  const envelope = await sealDeck(deck, words, legacy);
  assert.equal(envelope.version, 2);
  assert.equal(envelope.slots.length, 2);
  assert.deepEqual(await openDeck(envelope, words.toLowerCase().replaceAll('-', ' ')), deck);
  assert.deepEqual(await openDeck(envelope, legacy), deck);
  await assert.rejects(openDeck(envelope, 'DUKARE-SOTIWA-MELOKU-DARIPA'), { name: 'OperationError' });
  await assert.rejects(openDeck({ ...envelope, payload: corrupt(envelope.payload) }, words), { name: 'OperationError' });
  const [slot, ...rest] = envelope.slots;
  await assert.rejects(openDeck({ ...envelope, slots: [{ ...slot, key: corrupt(slot.key) }, ...rest] }, words),
    { name: 'OperationError' });
  const modern = await sealDeck(deck, words);
  await assert.rejects(openDeck(modern, legacy), { name: 'OperationError' });
});

test('the client can still open a version one encrypted deck', async () => {
  const encoder = new TextEncoder();
  const salt = new Uint8Array(16).fill(1);
  const iv = new Uint8Array(12).fill(2);
  const input = await crypto.subtle.importKey('raw', encoder.encode(legacy.replaceAll('-', '')), 'PBKDF2',
    false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', iterations: 210_000, salt },
    input, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
  const payload = await crypto.subtle.encrypt({
    name: 'AES-GCM', iv, additionalData: encoder.encode('grup-abhi-quiz:deck:1'),
  }, key, encoder.encode(JSON.stringify(deck)));
  const encode = bytes => Buffer.from(bytes).toString('base64');
  assert.deepEqual(await openDeck({ version: 1, salt: encode(salt), iv: encode(iv), payload: encode(payload) }, legacy), deck);
});

test('the checked-in production bundle contains only encrypted data and two key slots', async () => {
  const production = JSON.parse(await readFile(new URL('../public/deck.encrypted.json', import.meta.url)));
  assert.deepEqual(Object.keys(production).sort(), ['iv', 'payload', 'slots', 'version']);
  assert.equal(production.version, 2);
  assert.deepEqual(production.slots.map(slot => slot.format).sort(), ['hex', 'words']);
});
