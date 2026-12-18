import { createGameAudio } from './audio.mjs';
import {
  attemptsFor, beginRound, clock, dateOffset, editionFor, guessesFor, mixFor, newRun,
  prepareDeck, RARITY, restoreMix, restoreRun, scoreFor, scoresFor, shareText, submitGuess, today,
} from './game.mjs';
import { bandFor, ROUND_MS } from './openkrillion-rules.mjs';
import { formatInvite, normalizeInvite, openDeck, validInvite } from './private-deck.mjs';

const $ = id => document.getElementById(id);
const dateFormat = new Intl.DateTimeFormat('id-ID', { dateStyle: 'long', timeZone: 'Asia/Jakarta' });
const namespace = 'grup-abhi-quiz:v1:';
const inviteKey = namespace + 'invite';
const mixKey = namespace + 'mix';
const prefsKey = namespace + 'preferences';
const dailyKey = date => namespace + 'run:' + date;
const shareUrl = document.querySelector('link[rel="canonical"]').href;
const desktopInput = matchMedia('(pointer: fine)');
const views = ['access', 'home', 'round', 'result', 'archive'];
const demo = {
  kind: 'demo', signature: 'demo',
  questions: [
    {
      type: 'single', category: 'Chat', prompt: 'Apa warna utama ikon aplikasi LINE?',
      clue: 'Warnanya sama seperti daun.', reveal: 'Ikon LINE menampilkan balon chat putih di atas latar hijau.',
      answers: [{ label: 'Hijau', aliases: ['Green'], points: 100 }],
    },
    {
      type: 'single', category: 'Film', prompt: 'Apa judul film Pixar tentang robot pemadat sampah yang ditinggal di Bumi?',
      clue: 'Namanya juga nama si robot.', reveal: 'WALL·E menghabiskan hari-harinya memadatkan sampah sebelum bertemu EVE.',
      answers: [{ label: 'WALL-E', aliases: [], points: 100 }],
    },
    {
      type: 'single', category: 'Bahasa grup', prompt: 'Apa istilah buat orang yang rajin baca chat tapi hampir nggak pernah nimbrung?',
      clue: 'Versi Inggrisnya bisa dua kata. Kebalikan dari yang paling berisik di grup.',
      reveal: 'Silent reader atau lurker sering menyimak tanpa ikut ngobrol.',
      answers: [{ label: 'Silent reader', aliases: ['Lurker', 'Pembaca pasif'], points: 100 }],
    },
  ],
};

let deck;
let deckRequest;
let invite;
let edition;
let run;
let mixRecord;
let view;
let latestDate;
let ticker;
let lastSecond;
let phase;
const memory = new Map();

function read(storage, key) {
  try { return window[storage].getItem(key); } catch { return null; }
}

function write(storage, key, value) {
  try {
    if (value === null) window[storage].removeItem(key);
    else window[storage].setItem(key, value);
  } catch {
    // The active game keeps working in memory when storage is unavailable.
  }
}

function readJson(key) {
  try { return JSON.parse(read('localStorage', key)); } catch { return null; }
}

const savedPrefs = readJson(prefsKey);
const prefs = {
  music: savedPrefs?.music !== false,
  effects: savedPrefs?.effects !== false,
  untimed: savedPrefs?.untimed === true,
  muted: savedPrefs?.muted === true,
};
const audio = createGameAudio(prefs);

function make(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function message(id, text) {
  const element = $(id);
  element.textContent = text;
  element.hidden = !text;
}

function updateAudio() {
  const audible = !prefs.muted && (prefs.music || prefs.effects);
  $('toggle-audio').setAttribute('aria-pressed', String(audible));
  $('audio-icon').setAttribute('href', audible ? '#i-volume' : '#i-mute');
  $('pref-music').checked = prefs.music;
  $('pref-effects').checked = prefs.effects;
  $('pref-untimed').checked = prefs.untimed;
  audio.setPreferences({ music: !prefs.muted && prefs.music, effects: !prefs.muted && prefs.effects });
}

function focus(element) {
  element?.focus({ preventScroll: true });
}

function setView(next, moveFocus = true) {
  clearTimeout(ticker);
  view = next;
  document.body.dataset.screen = next;
  for (const name of views) $('view-' + name).hidden = name !== next;
  for (const id of ['nav-home', 'nav-archive', 'lock-game', 'untimed-setting']) $(id).hidden = !deck;
  for (const name of ['home', 'archive']) {
    if (next === name) $('nav-' + name).setAttribute('aria-current', 'page');
    else $('nav-' + name).removeAttribute('aria-current');
  }
  audio.setPhase('idle');
  window.scrollTo(0, 0);
  if (moveFocus) {
    const heading = $('view-' + next).querySelector('h1');
    heading.tabIndex = -1;
    focus(heading);
  }
}

function savedDaily(item) {
  return restoreRun(item, memory.get(item.date) ?? readJson(dailyKey(item.date)));
}

function saveRun() {
  if (edition.kind === 'demo') return;
  if (edition.kind === 'mix') {
    mixRecord.run = run;
    write('localStorage', mixKey, JSON.stringify(mixRecord));
    return;
  }
  memory.set(edition.date, run);
  write('localStorage', dailyKey(edition.date), JSON.stringify(run));
}

function todayEdition() {
  latestDate = today();
  return editionFor(deck, latestDate < deck.startDate ? deck.startDate : latestDate);
}

function dateLabel(date) {
  return dateFormat.format(new Date(date + 'T12:00:00+07:00'));
}

function editionLabel(item) {
  if (item.kind === 'demo') return 'RONDE COBA';
  if (item.kind === 'mix') return 'ACAK #' + item.number;
  return 'EDISI #' + String(item.number).padStart(2, '0');
}

function activeMix() {
  const item = restoreMix(deck, mixRecord);
  const saved = item && restoreRun(item, mixRecord.run);
  return saved && saved.index < item.questions.length ? { item, saved } : null;
}

function showHome(moveFocus = true) {
  if (!deck) return setView('access', moveFocus);
  const item = todayEdition();
  const saved = savedDaily(item);
  const complete = saved?.index === item.questions.length;
  const resume = Boolean(activeMix());
  $('home-edition').textContent = editionLabel(item);
  $('home-date').textContent = dateLabel(item.date);
  $('start-label').textContent = complete ? 'Lihat skorku' : saved ? 'Lanjut edisi hari ini' : 'Mulai edisi hari ini';
  $('mix-label').textContent = resume ? 'Lanjut mode acak' : 'Main acak';
  $('mix-description').textContent = resume ? 'Lanjut dari ronde terakhir.' : 'Set soal baru setiap main.';
  message('home-status', complete ? 'Selesai' : '');
  message('invite-feedback', '');
  setView('home', moveFocus);
}

function showArchive() {
  const current = todayEdition();
  const entries = [];
  for (let age = 1; age <= Math.min(30, current.number - 1); age++) {
    const item = editionFor(deck, dateOffset(current.date, -age));
    const saved = savedDaily(item);
    const row = make('button', 'archive-row');
    row.type = 'button';
    const label = make('span', 'archive-date');
    label.append(make('strong', '', editionLabel(item)), make('small', '', dateLabel(item.date)));
    const state = saved?.index === item.questions.length
      ? scoresFor(item, saved).reduce((sum, score) => sum + score, 0) + ' poin'
      : saved ? 'Lanjut' : 'Main';
    row.append(label, make('span', '', state + ' →'));
    row.addEventListener('click', () => enter(item, savedDaily(item)));
    entries.push(row);
  }
  $('archive-list').replaceChildren(...(entries.length ? entries : [
    make('p', 'panel archive-empty', 'Edisi pertama masih berlangsung. Arsip mulai besok.'),
  ]));
  setView('archive');
}

function enter(item, saved = null) {
  audio.unlock();
  edition = item;
  run = saved ?? newRun(edition);
  if (run.index === edition.questions.length) return showResult();
  if (!saved) audio.play('start');
  showRound();
}

function startMix() {
  if (!deck) return accessForm();
  const active = activeMix();
  if (active) return enter(active.item, active.saved);
  const lastNumber = mixRecord?.number;
  const number = Number.isSafeInteger(lastNumber) && lastNumber > 0 && lastNumber < Number.MAX_SAFE_INTEGER
    ? lastNumber + 1 : 1;
  const recentIds = Array.isArray(mixRecord?.recentIds)
    ? mixRecord.recentIds.filter(id => typeof id === 'string').slice(-512) : [];
  const daily = edition?.date ? edition : todayEdition();
  const dailyRun = savedDaily(daily);
  const seenToday = daily.questions.filter((_, index) => dailyRun?.rounds[index].roundStart != null)
    .map(question => question.id);
  const seen = [...recentIds.filter(id => !seenToday.includes(id)), ...seenToday];
  const seed = Array.from(crypto.getRandomValues(new Uint32Array(2))).join('-');
  const item = mixFor(deck, { seed, number, recentIds: seen });
  const questionIds = item.questions.map(question => question.id);
  mixRecord = {
    number, seed, questionIds,
    recentIds: [...new Set([...seen.filter(id => !questionIds.includes(id)), ...questionIds])].slice(-512),
  };
  enter(item);
}

function currentRound() {
  return run.rounds[run.index];
}

function showRound() {
  const round = currentRound();
  const question = edition.questions[run.index];
  beginRound(round, Date.now(), {
    previewMs: edition.kind === 'demo' ? 0 : 550,
    untimed: edition.kind === 'demo' || (edition.kind === 'mix' && prefs.untimed),
  });
  saveRun();
  phase = null;
  lastSecond = null;
  $('answer-input').value = '';
  $('round-hint').setAttribute('aria-expanded', 'false');
  $('round-clue').hidden = true;
  const candidates = $('round-candidates');
  candidates.open = false;
  candidates.hidden = question.type !== 'rank';
  $('candidate-options').replaceChildren(...(question.type !== 'rank' ? [] : [...question.answers]
    .sort((a, b) => a.label.localeCompare(b.label, 'id'))
    .map(({ label }) => {
      const option = make('button', 'button button-secondary', label);
      option.type = 'button';
      option.addEventListener('click', () => {
        if (currentRound().end) return;
        $('answer-input').value = label;
        candidates.open = false;
        message('answer-error', '');
        announce(label + ' dipilih. Tekan Tebak untuk kirim.');
        $('answer-input').blur();
        focus($('answer-submit').disabled ? candidates.querySelector('summary') : $('answer-submit'));
      });
      return option;
    })));
  message('answer-error', '');
  $('round-announcement').textContent = '';
  renderRound();
  setView('round');
  syncTimer();
  if (round.end) focus($('round-next'));
}

function announce(text) {
  $('round-announcement').textContent = text;
}

function syncTimer() {
  clearTimeout(ticker);
  if (view !== 'round') return;
  const round = currentRound();
  const { phase: next, time } = clock(round);
  if (next === 'expired') return endRound('expired');

  const seconds = time === null ? null : Math.ceil(time / 1000);
  const ready = next === 'answer';
  const urgent = ready && seconds !== null && seconds <= 5;
  const clockWrap = $('round-clock');
  clockWrap.hidden = next === 'idle';
  clockWrap.classList.toggle('is-urgent', urgent);
  $('round-timer').textContent = ready && seconds !== null ? seconds + ' dtk' : '∞';
  $('round-timer').hidden = next === 'preview';
  $('round-clock-caption').textContent = next === 'preview' ? 'Siap-siap…' : time === null ? 'Tanpa timer' : 'Sisa waktu';
  $('round-timer-track').hidden = time === null;
  $('round-timer-track').value = next === 'preview' ? ROUND_MS / 1000 : (time ?? 0) / 1000;

  if (next !== phase) {
    phase = next;
    $('answer-input').disabled = next === 'idle';
    $('answer-submit').disabled = !ready;
    $('round-skip').disabled = !ready;
    audio.setPhase(next === 'idle' ? 'idle' : 'playing');
    if (ready && desktopInput.matches && document.activeElement === $('round-prompt')) focus($('answer-input'));
  }
  if (seconds !== lastSecond) {
    if (urgent && lastSecond !== null) audio.play('tick');
    lastSecond = seconds;
  }
  if (next === 'preview' || (ready && time !== null)) {
    ticker = setTimeout(syncTimer, next === 'preview' ? time : Math.max(45, time % 1000));
  }
}

function answerRows(question, round) {
  const correct = new Set(guessesFor(question, round).map(guess => guess.answer));
  return [...question.answers].sort((a, b) => b.points - a.points || a.label.localeCompare(b.label, 'id')).map(answer => {
    const row = make('div', 'answer-row' + (correct.has(answer) ? ' guessed' : ''));
    const label = make('span', '', answer.label);
    if (answer.count !== undefined) label.append(make('small', '', answer.count + ' pesan'));
    row.append(label, make('strong', '', answer.points + ' poin'));
    return row;
  });
}

function revealFor(question, round, points) {
  const rank = question.type === 'rank';
  const title = round.end === 'expired' ? 'Waktu habis'
    : round.end === 'skipped' ? 'Ronde diakhiri'
      : points ? 'Masuk!' : 'Belum kena';
  const head = make('div', 'reveal-heading');
  head.append(make('strong', '', title), make('b', '', '+' + points + ' poin'));
  const answer = rank ? [...question.answers].sort((a, b) => b.points - a.points)[0] : question.answers[0];
  const key = make('p', 'reveal-answer', rank ? 'Salah satu yang terlangka' : 'Jawaban');
  key.append(make('strong', '', answer.label + (rank ? ' · ' + answer.points + ' poin' : '')));
  const info = [head, key, make('p', 'reveal-detail', question.reveal)];
  if (question.source) info.push(make('p', 'source-note', question.source));
  if (rank) {
    const all = make('details', 'answer-options');
    all.append(make('summary', '', 'Lihat semua jawaban yang dinilai'), ...answerRows(question, round));
    info.push(all);
  }
  return info;
}

function renderRound() {
  const question = edition.questions[run.index];
  const round = currentRound();
  const rank = question.type === 'rank';
  const attempts = attemptsFor(question);
  const scores = scoresFor(edition, run);
  const points = scores[run.index];
  const total = scores.reduce((sum, score) => sum + score, 0);
  $('round-edition').textContent = editionLabel(edition);
  $('round-progress').textContent = `Ronde ${run.index + 1} / ${scores.length}`;
  $('round-score').textContent = total;
  $('round-steps').style.setProperty('--steps', scores.length);
  $('round-steps').replaceChildren(...scores.map((score, index) => make('span',
    'step' + (index === run.index ? ' current' : index < run.index ? score ? ' solved' : ' passed' : ''))));
  $('round-category').textContent = question.category;
  $('round-type').textContent = rank ? 'CARI YANG LANGKA' : 'TEBAK TEPAT';
  $('round-prompt').textContent = question.prompt;
  $('round-side-title').textContent = rank ? 'Cari yang langka' : 'Tebak tepat';
  $('round-side-detail').textContent = rank
    ? 'Tebak sampai tiga kali. Poin dari jawaban tertinggi yang masuk ke skor.'
    : 'Satu tebakan. Jawaban benar bernilai 100 poin.';
  $('round-hint').hidden = !question.clue || !!round.end;
  $('round-clue').textContent = question.clue ?? '';
  if (round.end) $('round-clue').hidden = true;
  $('round-attempts').textContent = (attempts - round.guesses.length) + ' tebakan tersisa';
  $('round-skip').firstChild.textContent = round.guesses.length ? 'Ambil poin ini ' : 'Lewati ronde ';
  $('play-controls').hidden = !!round.end;
  $('round-reveal').hidden = !round.end;
  $('round-next').hidden = !round.end;
  $('round-next-label').textContent = run.index === scores.length - 1 ? 'Lihat hasil' : 'Ronde berikutnya';

  const entries = guessesFor(question, round).map(({ raw, answer, correction }) => {
    const row = make('div', 'feedback-item ' + (answer ? 'is-hit' : 'is-miss'));
    const label = answer
      ? answer.label + (correction ? ' · ejaan diterima' : '')
      : '“' + raw + '” belum masuk';
    row.append(make('span', '', label), make('strong', '', answer ? '+' + answer.points + ' poin' : '0 poin'));
    if (answer?.tier !== undefined) row.title = RARITY[answer.tier];
    return row;
  });
  $('round-feedback').replaceChildren(...entries);
  $('round-reveal').dataset.outcome = points ? 'hit' : 'miss';
  $('round-reveal').replaceChildren(...(round.end ? revealFor(question, round, points) : []));
}

function endRound(reason) {
  const round = currentRound();
  if (round.end) return;
  round.end = reason;
  $('answer-input').blur();
  message('answer-error', '');
  audio.play('reveal');
  saveRun();
  renderRound();
  syncTimer();
  announce(reason === 'expired' ? 'Waktu habis. Jawaban ditampilkan.' : 'Ronde selesai. Jawaban ditampilkan.');
  focus($('round-next'));
}

function nextRound() {
  if (view !== 'round' || !currentRound().end) return;
  audio.unlock();
  run.index += 1;
  saveRun();
  if (run.index === edition.questions.length) {
    audio.play('finish');
    return showResult();
  }
  audio.play('next');
  showRound();
}

function showResult() {
  const scores = scoresFor(edition, run);
  const total = scores.reduce((sum, score) => sum + score, 0);
  const max = scores.length * 100;
  const isDemo = edition.kind === 'demo';
  $('result-edition').textContent = editionLabel(edition);
  $('result-score').textContent = total;
  $('result-max').textContent = '/ ' + max;
  $('result-band').textContent = isDemo ? 'Ronde coba selesai' : bandFor(total);
  $('share-result').hidden = isDemo;
  $('replay-label').textContent = isDemo && !deck ? 'Masuk pakai undangan'
    : activeMix() ? 'Lanjut mode acak' : 'Main soal baru';
  $('result-rounds').replaceChildren(...scores.map((score, index) => {
    const row = make('div', 'score-tile');
    row.style.setProperty('--ratio', score + '%');
    row.append(make('span', '', 'R' + (index + 1)), make('strong', '', score));
    row.setAttribute('aria-label', 'Ronde ' + (index + 1) + ', ' + score + ' poin');
    return row;
  }));
  $('result-review').replaceChildren(...edition.questions.map((question, index) => {
    const detail = make('details', 'review-item panel');
    const summary = make('summary', '', `${index + 1}. ${question.prompt}`);
    const body = make('div', 'review-body');
    body.append(make('p', '', question.reveal), ...answerRows(question, run.rounds[index]));
    if (question.source) body.append(make('p', 'source-note', question.source));
    detail.append(summary, body);
    return detail;
  }));
  message('share-feedback', '');
  setView('result');
}

function loadEnvelope() {
  if (!deckRequest) {
    deckRequest = fetch(new URL('./deck.encrypted.json', import.meta.url), { cache: 'no-cache' })
      .then(response => {
        if (!response.ok) throw new Error('Deck unavailable');
        return response.json();
      })
      .catch(error => {
        deckRequest = undefined;
        throw error;
      });
  }
  return deckRequest;
}

async function unlock(code, remembered = false) {
  const button = $('unlock-button');
  if (button.disabled) return;
  if (!validInvite(code)) {
    if (!remembered) {
      $('invite-code').setAttribute('aria-invalid', 'true');
      message('access-error', 'Cek lagi kode undangan dari grup.');
    }
    return;
  }
  button.disabled = true;
  $('invite-code').removeAttribute('aria-invalid');
  button.setAttribute('aria-busy', 'true');
  button.textContent = 'Membuka…';
  message('access-error', '');
  try {
    const opened = prepareDeck(await openDeck(await loadEnvelope(), code));
    deck = opened;
    invite = normalizeInvite(code);
    mixRecord = readJson(mixKey);
    $('invite-code').value = '';
    write('sessionStorage', inviteKey, invite);
    if (view === 'access') showHome(!remembered);
  } catch (error) {
    if (error.name === 'OperationError') {
      if (!deck) write('sessionStorage', inviteKey, null);
      if (!remembered) {
        $('invite-code').setAttribute('aria-invalid', 'true');
        message('access-error', 'Kode belum cocok. Cek lagi kode yang dibagikan di grup.');
      }
    } else if (!remembered) {
      message('access-error', 'Kuis belum bisa dimuat. Cek koneksi dan coba lagi.');
    }
  } finally {
    button.disabled = false;
    button.removeAttribute('aria-busy');
    button.textContent = 'Masuk';
  }
}

function accessForm() {
  if (view !== 'access') setView('access', false);
  $('invite-code').focus();
}

async function share(text, status, confirmation) {
  if (typeof navigator.share === 'function') {
    try { await navigator.share({ text }); return; }
    catch (error) { if (error.name === 'AbortError') return; }
  }
  try {
    await navigator.clipboard.writeText(text);
    message(status, confirmation);
  } catch {
    $('copy-text').value = text;
    $('copy-dialog').showModal();
    $('copy-text').select();
  }
}

$('access-form').addEventListener('submit', event => {
  event.preventDefault();
  audio.unlock();
  const value = $('invite-code').value.trim();
  let code = value;
  try { code = new URLSearchParams(new URL(value).hash.slice(1)).get('undangan') || value; } catch {
    // A typed code has no URL fragment.
  }
  unlock(code);
});
$('invite-code').addEventListener('input', () => {
  $('invite-code').removeAttribute('aria-invalid');
  message('access-error', '');
});
$('jump-invite').addEventListener('click', accessForm);
$('play-demo').addEventListener('click', () => enter(demo));
$('start-game').addEventListener('click', () => {
  const item = todayEdition();
  enter(item, savedDaily(item));
});
$('play-mix').addEventListener('click', startMix);
$('replay-result').addEventListener('click', startMix);
for (const id of ['brand', 'nav-home', 'result-home', 'archive-back']) $(id).addEventListener('click', () => showHome());
for (const id of ['nav-archive', 'open-archive']) $(id).addEventListener('click', showArchive);
for (const id of ['access-guide', 'home-guide']) $(id).addEventListener('click', () => $('guide-dialog').showModal());
$('open-settings').addEventListener('click', () => {
  const state = view === 'round' ? clock(currentRound()) : null;
  $('settings-clock-note').hidden = !state || state.phase === 'idle' || state.time === null;
  $('settings-dialog').showModal();
});
$('lock-game').addEventListener('click', () => {
  $('settings-dialog').close();
  deck = invite = edition = run = mixRecord = undefined;
  memory.clear();
  write('sessionStorage', inviteKey, null);
  for (const id of ['round-prompt', 'round-clue', 'round-feedback', 'round-reveal', 'candidate-options', 'result-review', 'archive-list']) {
    $(id).replaceChildren();
  }
  $('copy-text').value = '';
  $('answer-input').value = '';
  $('invite-code').value = '';
  setView('access');
});

$('toggle-audio').addEventListener('click', () => {
  if (!prefs.music && !prefs.effects) {
    prefs.effects = true;
    prefs.muted = false;
  } else {
    prefs.muted = !prefs.muted;
  }
  updateAudio();
  audio.unlock();
  if (!prefs.muted) audio.play('tap');
  write('localStorage', prefsKey, JSON.stringify(prefs));
});
for (const key of ['music', 'effects', 'untimed']) {
  $('pref-' + key).addEventListener('change', event => {
    prefs[key] = event.currentTarget.checked;
    if (key !== 'untimed' && prefs[key]) prefs.muted = false;
    updateAudio();
    audio.unlock();
    if (key === 'effects' && prefs.effects) audio.play('tap');
    write('localStorage', prefsKey, JSON.stringify(prefs));
  });
}

$('round-hint').addEventListener('click', () => {
  const clue = $('round-clue');
  clue.hidden = !clue.hidden;
  $('round-hint').setAttribute('aria-expanded', String(!clue.hidden));
});
$('answer-input').addEventListener('input', () => message('answer-error', ''));
$('answer-form').addEventListener('submit', event => {
  event.preventDefault();
  if (view !== 'round') return;
  const round = currentRound();
  const question = edition.questions[run.index];
  const outcome = submitGuess(question, round, $('answer-input').value);
  if (outcome === 'unavailable') return syncTimer();
  if (outcome === 'blank' || outcome === 'repeat') {
    message('answer-error', outcome === 'blank' ? 'Ketik jawaban dulu.' : 'Jawaban itu sudah ditebak.');
    focus($('answer-input'));
    return;
  }
  $('answer-input').value = '';
  message('answer-error', '');
  audio.unlock();
  audio.play(outcome === 'hit' ? 'correct' : 'miss');
  saveRun();
  renderRound();
  syncTimer();
  const guess = guessesFor(question, round).at(-1);
  const feedback = guess.answer ? `${guess.answer.label}, tambah ${guess.answer.points} poin.` : 'Jawaban belum masuk.';
  announce(feedback + (round.end ? ' Jawaban ditampilkan.' : ' Tebak lagi atau akhiri ronde.'));
  if (round.end) $('answer-input').blur();
  focus($(round.end ? 'round-next' : 'answer-input'));
});
$('round-skip').addEventListener('click', () => {
  if (view !== 'round') return;
  if (clock(currentRound()).phase === 'answer') endRound('skipped');
  else syncTimer();
});
$('round-next').addEventListener('click', nextRound);
document.addEventListener('keydown', event => {
  if (event.key !== 'Enter' || event.repeat || event.isComposing || event.altKey || event.ctrlKey || event.metaKey
    || event.shiftKey || view !== 'round' || !currentRound().end || document.querySelector('dialog[open]')
    || event.target.closest('button, input, summary, a, textarea')) return;
  event.preventDefault();
  nextRound();
});
$('share-result').addEventListener('click', () => share(
  shareText(edition, scoresFor(edition, run), shareUrl), 'share-feedback', 'Skor disalin.',
));
$('invite-link').addEventListener('click', () => {
  const link = new URL(shareUrl);
  link.hash = new URLSearchParams({ undangan: formatInvite(invite) });
  share('Ayo main Kuis Grup Abhi!\nKode undangan ' + formatInvite(invite) + '\n' + link,
    'invite-feedback', 'Undangan disalin.');
});

document.addEventListener('visibilitychange', () => {
  if (!document.hidden && view === 'round') syncTimer();
});
setInterval(() => {
  if (view === 'home' && latestDate !== today()) showHome(false);
}, 15_000);

updateAudio();
setView('access', false);
function consumeInvitation() {
  const params = new URLSearchParams(location.hash.slice(1));
  const sharedInvite = params.get('undangan');
  if (sharedInvite === null) return false;
  history.replaceState(history.state, '', location.pathname + location.search);
  unlock(sharedInvite);
  return true;
}
window.addEventListener('hashchange', consumeInvitation);
if (!consumeInvitation()) {
  const remembered = read('sessionStorage', inviteKey);
  if (remembered) unlock(remembered, true);
}
