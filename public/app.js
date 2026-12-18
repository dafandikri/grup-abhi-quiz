import { bandFor, ROUNDS, ROUND_MS } from './openkrillion-rules.mjs';
import {
  beginRound, clock, dateOffset, dayNumber, editionFor, guessesFor, MAX_SCORE, newRun,
  prepareDeck, RARITY, scoreFor, scoresFor, shareText, submitGuess, today,
} from './game.mjs';
import { normalizeInvite, openDeck, validInvite } from './private-deck.mjs';
import { createScene } from './scene.mjs';

const $ = id => document.getElementById(id);
const formatDate = new Intl.DateTimeFormat('id-ID', {
  dateStyle: 'full', timeZone: 'Asia/Jakarta',
});
const namespace = 'grup-abhi-quiz:v1:';
const inviteKey = namespace + 'invite';
const page = new URL('./', window.location.href).href;
const shareUrl = document.querySelector('link[rel="canonical"]').href;
const scene = createScene($('club-scene'));

let deck;
let envelope;
let edition;
let run;
let view;
let phase;
let latestDate;

function make(tag, className, content) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (content !== undefined) element.textContent = content;
  return element;
}

function showMessage(id, message) {
  const element = $(id);
  element.textContent = message;
  element.hidden = !message;
}

function setView(next, focus = true) {
  view = next;
  document.body.dataset.screen = view;
  for (const name of ['access', 'home', 'round', 'result', 'archive']) {
    $('view-' + name).hidden = name !== view;
  }
  $('app-nav').hidden = !deck;
  $('app-nav').removeAttribute('open');
  for (const route of ['home', 'archive']) {
    const nav = $('nav-' + route);
    if (view === route) nav.setAttribute('aria-current', 'page');
    else nav.removeAttribute('aria-current');
  }
  showMessage('app-error', '');
  scene.update({ view: view === 'access' ? 'gate' : view, round: run?.index ?? 0, score: 0, points: 0 });
  window.scrollTo(0, 0);
  if (focus) {
    const heading = $('view-' + view).querySelector('h1, h2');
    heading?.setAttribute('tabindex', '-1');
    heading?.focus({ preventScroll: true });
  }
}

function cacheGet(storage, key) {
  try { return window[storage].getItem(key); } catch { return null; }
}

function cacheSet(storage, key, value) {
  try {
    if (value === null) window[storage].removeItem(key);
    else window[storage].setItem(key, value);
  } catch {
    // Storage restrictions affect resume, so keep playing in memory.
  }
}

const inMemory = new Map();
const keyFor = date => namespace + 'run:' + date;

function savedRun(item) {
  if (inMemory.has(item.date)) return inMemory.get(item.date);
  try {
    const saved = JSON.parse(cacheGet('localStorage', keyFor(item.date)));
    if (saved?.signature === item.signature && Number.isInteger(saved.index)
      && saved.index >= 0 && saved.index <= ROUNDS && saved.rounds?.length === ROUNDS
      && saved.rounds.every(round => Array.isArray(round.guesses) && round.guesses.length <= 3
        && round.guesses.every(guess => typeof guess === 'string')
        && [null, 'submitted', 'skipped', 'expired'].includes(round.end)
        && (round.roundStart === null || Number.isFinite(round.roundStart)))) return saved;
  } catch {
    // A stale or invalid local run starts fresh.
  }
  return null;
}

function saveRun() {
  inMemory.set(edition.date, run);
  cacheSet('localStorage', keyFor(edition.date), JSON.stringify(run));
}

function dateLabel(date) {
  return formatDate.format(new Date(date + 'T12:00:00+07:00'));
}

function todayEdition() {
  const date = today();
  latestDate = date;
  return editionFor(deck, date < deck.startDate ? deck.startDate : date);
}

function showHome(focus = true) {
  const item = todayEdition();
  const saved = savedRun(item);
  const done = saved?.index === ROUNDS;
  $('home-edition').textContent = '#' + String(item.number).padStart(2, '0');
  $('home-date').textContent = dateLabel(item.date);
  showMessage('home-status', done ? 'Selesai' : '');
  $('start-game').textContent = done ? 'Lihat skorku' : saved ? 'Lanjut main' : 'Gas!';
  setView('home', focus);
}

function enterEdition(date) {
  edition = editionFor(deck, date);
  run = savedRun(edition) ?? newRun(edition);
  if (run.index === ROUNDS) {
    showResult();
    return;
  }
  beginRound(run.rounds[run.index]);
  saveRun();
  showRound();
}

function showArchive() {
  const current = todayEdition();
  const entries = [];
  for (let age = 1; age <= Math.min(30, current.number - 1); age++) {
    const item = editionFor(deck, dateOffset(current.date, -age));
    const saved = savedRun(item);
    const row = make('button', 'archive-row');
    row.type = 'button';
    const title = make('span', 'archive-date');
    title.append(make('strong', '', 'Edisi #' + item.number), make('span', '', dateLabel(item.date)));
    const detail = saved?.index === ROUNDS
      ? scoresFor(item, saved).reduce((sum, points) => sum + points, 0) + ' poin'
      : saved ? 'Lanjut' : 'Main';
    row.append(title, make('span', 'archive-action', detail));
    row.addEventListener('click', () => enterEdition(item.date));
    entries.push(row);
  }
  $('archive-list').replaceChildren(...(entries.length ? entries : [
    make('p', 'archive-empty', 'Arsip mulai besok.'),
  ]));
  setView('archive');
}

function syncTimer(refresh = false) {
  if (view !== 'round') return;
  const round = run.rounds[run.index];
  const state = clock(round);
  if (state.phase === 'expired') {
    round.end = 'expired';
    saveRun();
    renderRound();
    $('round-next').focus({ preventScroll: true });
    return;
  }
  if (state.phase === 'idle') {
    $('round-timer').textContent = '—';
    $('round-timer-track').value = 0;
    $('round-timer-track').classList.remove('is-urgent');
  } else {
    const seconds = Math.ceil(state.time / 1000);
    $('round-timer').textContent = state.phase === 'preview' ? '25' : seconds;
    $('round-timer-track').value = state.phase === 'preview' ? 25 : state.time / 1000;
    $('round-ready-count').textContent = seconds;
    $('round-timer-track').classList.toggle('is-urgent', state.phase === 'answer' && seconds <= 5);
  }

  if (refresh || phase !== state.phase) {
    phase = state.phase;
    $('view-round').dataset.phase = phase;
    const preview = phase === 'preview';
    $('round-ready').hidden = !preview;
    $('round-panel').hidden = false;
    $('answer-input').disabled = preview || !!round.end;
    $('answer-submit').disabled = preview || !!round.end;
    $('round-skip').disabled = preview || !!round.end;
    if (phase === 'answer' && !$('answer-form').hidden && !$('answer-form').contains(document.activeElement)
      && (document.activeElement === document.body || document.activeElement === $('round-prompt'))
      && matchMedia('(pointer: fine)').matches) {
      $('answer-input').focus({ preventScroll: true });
    }
  }
}

function renderRound(message = '') {
  const question = edition.questions[run.index];
  const round = run.rounds[run.index];
  const guesses = guessesFor(question, round);
  const points = scoreFor(question, round);
  const attempts = question.type === 'rank' ? 3 : 1;

  $('round-edition').textContent = '#' + edition.number;
  $('round-progress').textContent = 'Ronde ' + (run.index + 1) + ' / ' + ROUNDS;
  $('round-steps').replaceChildren(...edition.questions.map((_, index) => {
    const state = index === run.index ? ' is-current' : index < run.index ? ' is-complete' : '';
    const step = make('span', 'step' + state);
    step.setAttribute('aria-hidden', 'true');
    return step;
  }));
  $('round-category').textContent = question.category;
  $('round-prompt').textContent = question.prompt;
  showMessage('round-clue', question.clue ?? '');
  $('round-rule').textContent = question.type === 'rank'
    ? (attempts - guesses.length) + ' tebakan tersisa · ambil skor tertinggi'
    : '1 tebakan · 100 poin';
  const score = scoresFor(edition, run).reduce((sum, value) => sum + value, 0);
  $('round-score').textContent = score;
  scene.update({ view: round.end ? 'landed' : 'round', round: run.index, score, points });
  $('answer-form').hidden = !!round.end;
  $('round-skip').hidden = !!round.end;
  $('round-next').hidden = !round.end;
  $('round-next').textContent = run.index === ROUNDS - 1 ? 'Lihat hasil' : 'Ronde berikutnya';
  const feedback = guesses.map(({ raw, answer, correction }) => {
    const description = answer ? answer.label + (correction ? ' (ejaan disesuaikan)' : '') : '“' + raw + '” belum tepat';
    const row = make('div', 'feedback-item ' + (answer ? 'is-hit' : 'is-miss'));
    row.append(make('span', '', description),
      make('strong', '', answer ? '+' + answer.points + (answer.tier === undefined ? '' : ' · ' + RARITY[answer.tier]) : '0 poin'));
    return row;
  });
  if (message) feedback.push(make('div', 'feedback-item is-miss', message));
  $('round-feedback').replaceChildren(...feedback);

  const reveal = $('round-reveal');
  reveal.hidden = !round.end;
  reveal.replaceChildren();
  if (round.end) {
    const reason = round.end === 'expired' ? 'Waktu habis' : round.end === 'skipped' ? 'Ronde dilewati' : 'Ronde selesai';
    reveal.append(make('strong', '', reason + ' · ' + points + ' poin'));
  }
  syncTimer(true);
}

function showRound() {
  phase = null;
  $('answer-input').value = '';
  setView('round', false);
  renderRound();
  $('round-prompt').tabIndex = -1;
  $('round-prompt').focus({ preventScroll: true });
}

function showResult() {
  const scores = scoresFor(edition, run);
  const total = scores.reduce((sum, score) => sum + score, 0);
  $('result-edition').textContent = 'Edisi #' + edition.number;
  $('result-score').textContent = total;
  $('result-max').textContent = 'dari ' + MAX_SCORE + ' poin';
  if ($('result-band')) $('result-band').textContent = bandFor(total);
  $('result-rounds').replaceChildren(...scores.map((score, index) => {
    const row = make('div', 'result-row' + (score ? ' is-hit' : ''));
    row.style.setProperty('--ratio', score / 100);
    row.append(make('span', '', String(index + 1).padStart(2, '0')), make('strong', '', score));
    row.setAttribute('aria-label', 'Ronde ' + (index + 1) + ', ' + score + ' poin');
    return row;
  }));
  $('result-review').replaceChildren(...edition.questions.map((question, index) => {
    const detail = make('details', 'review-item');
    const summary = make('summary', '', (index + 1) + '. ' + question.prompt);
    const body = make('div', 'review-body');
    body.append(make('p', '', question.reveal));
    const correct = new Set(guessesFor(question, run.rounds[index]).map(guess => guess.answer));
    const ranked = [...question.answers].sort((a, b) => b.points - a.points || (a.count ?? 0) - (b.count ?? 0)
      || a.label.localeCompare(b.label, 'id'));
    for (const answer of ranked) {
      const row = make('div', 'answer-row' + (correct.has(answer) ? ' is-hit' : ''));
      const label = make('span', 'answer-label', answer.label);
      if (answer.count !== undefined) label.append(make('small', '', answer.count + ' pesan'));
      row.append(label, make('strong', 'answer-points', answer.points + ' poin'));
      body.append(row);
    }
    detail.append(summary, body);
    return detail;
  }));
  showMessage('share-feedback', '');
  setView('result');
  scene.update({ view: 'result', round: ROUNDS, score: total, points: 0 });
}

async function unlock(code, remembered = false) {
  const button = $('access-form').querySelector('button[type="submit"]');
  if (!validInvite(code)) {
    if (!remembered) showMessage('access-error', 'Masukkan kode undangan.');
    return;
  }
  button.disabled = true;
  button.setAttribute('aria-busy', 'true');
  showMessage('access-error', '');
  try {
    if (!envelope) {
      const response = await fetch(new URL('./deck.encrypted.json', page));
      if (!response.ok) throw new Error('Deck unavailable');
      envelope = await response.json();
    }
    deck = prepareDeck(await openDeck(envelope, code));
    $('invite-code').value = '';
    cacheSet('sessionStorage', inviteKey, normalizeInvite(code));
    showHome(!remembered);
  } catch (error) {
    if (error.name === 'OperationError') {
      cacheSet('sessionStorage', inviteKey, null);
      if (!remembered) showMessage('access-error', 'Kode salah.');
    } else {
      showMessage('access-error', 'Kuis gagal dimuat. Coba lagi.');
    }
  } finally {
    button.disabled = false;
    button.removeAttribute('aria-busy');
  }
}

$('access-form').addEventListener('submit', event => {
  event.preventDefault();
  unlock($('invite-code').value);
});
$('lock-game')?.addEventListener('click', () => {
  deck = undefined;
  edition = undefined;
  run = undefined;
  inMemory.clear();
  cacheSet('sessionStorage', inviteKey, null);
  $('round-feedback').replaceChildren();
  $('round-prompt').textContent = '';
  $('round-category').textContent = '';
  $('round-clue').textContent = '';
  $('round-reveal').replaceChildren();
  $('result-review').replaceChildren();
  $('answer-input').value = '';
  $('invite-code').value = '';
  setView('access');
});
$('start-game').addEventListener('click', () => enterEdition(todayEdition().date));
$('open-archive').addEventListener('click', showArchive);
document.addEventListener('click', event => {
  const link = event.target.closest('[data-view], #nav-home, #nav-archive, #archive-back, #result-home, #result-archive, #round-exit');
  if (!link) return;
  const route = link.dataset.view || (['nav-archive', 'result-archive'].includes(link.id) ? 'archive' : 'home');
  event.preventDefault();
  if (!deck) return;
  if (route === 'archive') showArchive();
  else if (route === 'home') showHome();
});
$('answer-form').addEventListener('submit', event => {
  event.preventDefault();
  const round = run.rounds[run.index];
  const outcome = submitGuess(edition.questions[run.index], round, $('answer-input').value);
  if (outcome === 'unavailable') return syncTimer();
  if (outcome === 'blank' || outcome === 'repeat') {
    return renderRound(outcome === 'repeat' ? 'Sudah ditebak.' : 'Isi jawaban.');
  }
  $('answer-input').value = '';
  saveRun();
  renderRound();
  if (round.end) $('round-next').focus({ preventScroll: true });
  else $('answer-input').focus({ preventScroll: true });
});
$('round-skip').addEventListener('click', () => {
  run.rounds[run.index].end = 'skipped';
  saveRun();
  renderRound();
  $('round-next').focus({ preventScroll: true });
});
$('round-next').addEventListener('click', () => {
  if (!run.rounds[run.index].end) return;
  run.index += 1;
  if (run.index === ROUNDS) {
    saveRun();
    showResult();
    return;
  }
  beginRound(run.rounds[run.index]);
  saveRun();
  showRound();
});
$('share-result').addEventListener('click', async () => {
  const text = shareText(edition, scoresFor(edition, run), shareUrl);
  if (navigator.share) {
    try { await navigator.share({ text }); return; }
    catch (error) { if (error.name === 'AbortError') return; }
  }
  try {
    await navigator.clipboard.writeText(text);
    showMessage('share-feedback', 'Hasil disalin.');
  } catch {
    const copy = make('textarea', 'share-copy');
    copy.value = text;
    copy.readOnly = true;
    $('share-feedback').hidden = false;
    $('share-feedback').replaceChildren(copy);
    copy.select();
  }
});

setView('access', false);
const remembered = cacheGet('sessionStorage', inviteKey);
if (remembered) unlock(remembered, true);
setInterval(syncTimer, 150);
setInterval(() => {
  if (view === 'home' && latestDate !== today()) showHome(false);
}, 15_000);
