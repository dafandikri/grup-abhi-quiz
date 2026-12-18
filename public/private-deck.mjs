const STEPS = 210_000;
const encoder = new TextEncoder();
const associatedData = encoder.encode('grup-abhi-quiz:deck:1');

export const normalizeInvite = value => String(value).toUpperCase().replace(/[\s-]/g, '');
export const validInvite = value => /^[0-9A-F]{24}$/.test(normalizeInvite(value));

async function inviteKey(code, salt, use) {
  const input = await crypto.subtle.importKey('raw', encoder.encode(normalizeInvite(code)), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: STEPS }, input,
    { name: 'AES-GCM', length: 256 }, false, [use]);
}

const encode = bytes => btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(''));
const decode = value => Uint8Array.from(atob(value), char => char.charCodeAt(0));

export async function sealDeck(deck, code) {
  if (!validInvite(code)) throw new Error('Invite code must contain 24 hexadecimal characters.');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await inviteKey(code, salt, 'encrypt');
  const payload = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: associatedData }, key,
    encoder.encode(JSON.stringify(deck)));
  return { version: 1, salt: encode(salt), iv: encode(iv), payload: encode(new Uint8Array(payload)) };
}

export async function openDeck(envelope, code) {
  if (envelope?.version !== 1 || !validInvite(code)) throw new Error('Invalid deck or invitation.');
  const key = await inviteKey(code, decode(envelope.salt), 'decrypt');
  const bytes = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: decode(envelope.iv), additionalData: associatedData },
    key, decode(envelope.payload));
  return JSON.parse(new TextDecoder().decode(bytes));
}
