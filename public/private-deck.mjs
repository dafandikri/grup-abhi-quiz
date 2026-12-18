const STEPS = 210_000;
const encoder = new TextEncoder();
const LEGACY_AAD = encoder.encode('grup-abhi-quiz:deck:1');
const PAYLOAD_AAD = encoder.encode('grup-abhi-quiz:deck:2:payload');
const consonants = 'bcdfghjklmnprstwy';
const vowels = 'aeiou';
const phrasePattern = new RegExp(`^(?:[${consonants}][${vowels}]){12}$`, 'i');

export const normalizeInvite = value => String(value).toUpperCase().replace(/[\s\-\u2010-\u2015]/g, '');
const isLegacy = code => /^[0-9A-F]{24}$/.test(normalizeInvite(code));
const isPhrase = code => phrasePattern.test(normalizeInvite(code));
export const validInvite = code => typeof code === 'string' && /^[A-Z0-9]{8,64}$/.test(normalizeInvite(code));

export function formatInvite(code) {
  const normalized = normalizeInvite(code);
  if (!isLegacy(code) && !isPhrase(code)) return normalized;
  return normalized.match(isLegacy(code) ? /.{1,4}/g : /.{1,6}/g)?.join('-') ?? '';
}

export function generateInvite() {
  const alphabet = [consonants, vowels];
  let word = '';
  while (word.length < 24) {
    const choices = alphabet[word.length % 2];
    const byte = crypto.getRandomValues(new Uint8Array(1))[0];
    // Rejection sampling avoids bias when the alphabet size doesn't divide 256.
    if (byte < 256 - 256 % choices.length) word += choices[byte % choices.length];
  }
  return isLegacy(word) ? generateInvite() : formatInvite(word);
}

async function inviteKey(code, salt, use) {
  const input = await crypto.subtle.importKey('raw', encoder.encode(normalizeInvite(code)), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: STEPS }, input,
    { name: 'AES-GCM', length: 256 }, false, [use]);
}

const encode = bytes => btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(''));
const decode = value => Uint8Array.from(atob(value), char => char.charCodeAt(0));
const random = size => crypto.getRandomValues(new Uint8Array(size));
const slotData = format => encoder.encode('grup-abhi-quiz:deck:2:' + format);
const aesKey = (bytes, use) => crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, [use]);

async function makeSlot(format, code, deckKey) {
  const salt = random(16);
  const iv = random(12);
  const key = await inviteKey(code, salt, 'encrypt');
  const wrapped = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: slotData(format) }, key, deckKey);
  return { format, salt: encode(salt), iv: encode(iv), key: encode(new Uint8Array(wrapped)) };
}

export async function sealDeck(deck, code, legacyCode) {
  if (!validInvite(code) || isLegacy(code)) throw new Error('Use 8–64 letters or digits outside the legacy code format.');
  if (legacyCode !== undefined && !isLegacy(legacyCode)) throw new Error('Invalid legacy invitation.');
  const deckKey = random(32);
  const iv = random(12);
  const [key, slots] = await Promise.all([
    aesKey(deckKey, 'encrypt'),
    Promise.all([
      makeSlot('words', code, deckKey),
      ...(legacyCode === undefined ? [] : [makeSlot('hex', legacyCode, deckKey)]),
    ]),
  ]);
  const payload = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: PAYLOAD_AAD }, key,
    encoder.encode(JSON.stringify(deck)));
  return { version: 2, iv: encode(iv), payload: encode(new Uint8Array(payload)), slots };
}

async function unlockKey(envelope, code) {
  if (envelope?.version === 1 && isLegacy(code)) {
    return { key: await inviteKey(code, decode(envelope.salt), 'decrypt'), additionalData: LEGACY_AAD };
  }
  if (envelope?.version !== 2 || !validInvite(code)) throw new Error('Invalid deck or invitation.');
  const format = isLegacy(code) ? 'hex' : 'words';
  const slot = envelope.slots?.find(item => item.format === format);
  if (!slot) throw new DOMException('This invitation format is unavailable.', 'OperationError');
  const wrappingKey = await inviteKey(code, decode(slot.salt), 'decrypt');
  const deckKey = await crypto.subtle.decrypt({
    name: 'AES-GCM', iv: decode(slot.iv), additionalData: slotData(format),
  }, wrappingKey, decode(slot.key));
  return { key: await aesKey(deckKey, 'decrypt'), additionalData: PAYLOAD_AAD };
}

export async function openDeck(envelope, code) {
  const { key, additionalData } = await unlockKey(envelope, code);
  const bytes = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: decode(envelope.iv), additionalData },
    key, decode(envelope.payload));
  return JSON.parse(new TextDecoder().decode(bytes));
}
