import { startPair, pairStep, pairStatus, restorePair } from './pair.mjs';
import { createGameAudio } from './audio.mjs';
import {
  attemptsFor, beginRound, challengeFor, dailyChatFor, sharedDailyChat, chatEdition, chatSetCount, clock, dateOffset, editionFor, guessesFor, mixFor, newRun,
  prepareDeck, RARITY, restoreMix, restoreRun, scoreFor, scoresFor, shareText, submitGuess, today,
} from './game.mjs';
import { bandFor, ROUND_MS } from './openkrillion-rules.mjs';
import { formatInvite, normalizeInvite, openDeck, validInvite } from './private-deck.mjs';

const $ = id => document.getElementById(id);
const dateFormat = new Intl.DateTimeFormat('id-ID', { dateStyle: 'long', timeZone: 'Asia/Jakarta' });
const babi = new URLSearchParams(location.search).get('group') === 'babi';
const group = babi ? 'babi' : 'abhi';
const groupName = babi ? 'Grup Babi' : 'Grup Abhi';
const namespace = 'grup-' + group + '-quiz:v1:';
document.body.dataset.group = group;
$('group-' + group).setAttribute('aria-current', 'page');
if (babi) {
  document.title = groupName + ' · Kuis Anak Grup';
  $('brand').setAttribute('aria-label', groupName + ', lobi');
  $('brand').querySelector('strong').textContent = 'BABI';
  $('group-name').textContent = 'BABI';
  document.querySelector('.site-footer span').textContent = 'Kuis ' + groupName;
  document.querySelector('#view-access .hero-lede').textContent = 'Seberapa hafal lo sama dunia anak Ilkom?';
  document.querySelector('#access-guide small').textContent = 'Pilih satu dari empat jawaban.';
  document.querySelectorAll('.guide-rules > div:not(#chat-rule)').forEach(el => el.hidden = true);
  $('chat-rule').querySelector('dd').textContent = 'Pilih set, lalu jawab tujuh soal tanpa timer. Ketuk jawaban atau tekan 1–4. Benar dapat 100 poin. Tantang teman setelah selesai.';
}
const inviteKey = namespace + 'invite';
const chatKey = namespace + 'chat';
const mixKey = namespace + 'mix';
const prefsKey = namespace + 'preferences';
const dailyKey = item => namespace + (item.kind === 'daily-chat' ? 'chat-day:' : 'run:') + item.date;
const canonical = document.querySelector('link[rel="canonical"]').href;
const shareUrl = babi ? new URL('?group=babi', canonical).href : canonical;
const desktopInput = matchMedia('(pointer: fine)');
const views = ['access', 'home', 'round', 'result', 'archive', 'pair'];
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

if (babi) {
  demo.questions = [
    ['Git', 'Mau nyimpen perubahan lokal jadi satu catatan di riwayat Git. Perintah apa?', 'commit', 'git commit', 'Git commit merekam perubahan yang sudah masuk staging area.'],
    ['Kampus', 'Di UI, apa julukan bus kuning yang keliling kampus?', 'Bikun', 'Bus kuning', 'Bikun singkatan dari bus kuning.'],
    ['Debug', 'Salah ketik nama variabel satu huruf. Apa istilah empat huruf untuk salah ketik?', 'Typo', 'Salah ketik', 'Typo sekecil ini bisa bikin satu kelompok begadang.'],
  ].map(([category, prompt, label, alias, reveal]) => ({
    category, prompt, reveal, type: 'single', answers: [{ label, aliases: [alias], points: 100 }],
  }));
}

let deck;
let deckRequest;
let invite;
let edition;
let run;
let mixRecord;
let chatRecord;
let duel;
let duelRun;
let pair;
const pairKey = namespace + 'pair';
const duelKey = namespace + 'duel';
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
  $('groups').hidden = !['access', 'home'].includes(next);
  for (const name of views) $('view-' + name).hidden = name !== next;
  for (const id of ['nav-home', 'nav-archive', 'lock-game', 'untimed-setting']) $(id).hidden = !deck;
  if (deck?.setsOnly) {
    $('nav-archive').hidden = true;
    $('untimed-setting').hidden = true;
  }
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
  return restoreRun(item, memory.get(dailyKey(item)) ?? readJson(dailyKey(item)));
}

function saveRun() {
  if (edition.kind === 'demo') return;
  if (edition.target !== undefined) {
    duelRun = run;
    write('sessionStorage', duelKey, JSON.stringify(run));
    return;
  }
  if (edition.kind === 'chat') {
    const slot = (edition.number - 1) % chatSetCount(deck);
    const sets = chatRecord?.sets ?? {};
    chatRecord = { number: edition.number, sets: { ...sets, [slot]: { number: edition.number, run } } };
    write('localStorage', chatKey, JSON.stringify(chatRecord));
    return;
  }
  if (edition.kind === 'mix') {
    mixRecord.run = run;
    write('localStorage', mixKey, JSON.stringify(mixRecord));
    return;
  }
  memory.set(dailyKey(edition), run);
  write('localStorage', dailyKey(edition), JSON.stringify(run));
}

function todayEdition() {
  latestDate = today();
  return editionFor(deck, latestDate < deck.startDate ? deck.startDate : latestDate);
}

function dateLabel(date) {
  return dateFormat.format(new Date(date + 'T12:00:00+07:00'));
}

function editionLabel(item) {
  if (item.target !== undefined) return 'DUEL · TARGET ' + item.target;
  if (item.kind === 'daily-chat') return 'LINE × DISCORD #' + item.number;
  if (item.kind === 'chat') return (babi ? 'GRUP BABI #' : 'TEBAK CHAT #') + item.number;
  if (item.kind === 'demo') return 'RONDE COBA';
  if (item.kind === 'mix') return 'ACAK #' + item.number;
  return 'EDISI #' + String(item.number).padStart(2, '0');
}

function activeMix() {
  const item = restoreMix(deck, mixRecord);
  const saved = item && restoreRun(item, mixRecord.run);
  return saved && saved.index < item.questions.length ? { item, saved } : null;
}

function savedSet(number) {
  const slot = (number - 1) % chatSetCount(deck);
  const record = chatRecord?.sets?.[slot] ?? chatRecord;
  const item = chatEdition(deck, number);
  return { item, saved: restoreRun(item, record?.run) };
}

function latestSet(count) {
  const number = chatRecord?.number;
  return Number.isSafeInteger(number) && number > 0 && number <= Number.MAX_SAFE_INTEGER - count ? number : 1;
}

function nextChat() {
  const count = chatSetCount(deck);
  if (!count) return null;
  const latest = latestSet(count);
  const start = (latest - 1) % count;
  const cycle = latest - start;
  for (let i = 0; i < count; i++) {
    const entry = savedSet(cycle + (start + i) % count);
    if (entry.saved?.index !== entry.item.questions.length) return entry;
  }
  return savedSet(cycle + count);
}

function renderSets(chat) {
  const picker = $('set-picker');
  picker.hidden = !chat;
  if (!chat) return;
  const count = chatSetCount(deck);
  const latest = latestSet(count);
  const first = latest - (latest - 1) % count;
  let completed = 0;
  $('set-list').replaceChildren(...Array.from({ length: count }, (_, i) => {
    const { item, saved } = savedSet(first + i);
    const done = saved?.index === item.questions.length;
    if (done) completed++;
    const button = make('button', 'set-row');
    button.type = 'button';
    const score = done && scoresFor(item, saved).reduce((a, b) => a + b, 0);
    const status = done ? score + '/700' : saved ? 'Lanjut R' + (saved.index + 1) : 'Main';
    button.append(make('span', '', '#' + item.number), make('strong', '', item.title ?? 'Tebak Chat'), make('span', '', status));
    button.addEventListener('click', () => enter(item, saved));
    return button;
  }));
  $('set-label').textContent = `Pilih set · ${completed}/${count} selesai`;
}

function startChat() {
  const { item, saved } = nextChat();
  enter(item, saved);
}

function showHome(moveFocus = true) {
  if (!deck) return setView('access', moveFocus);

  $('play-duel').hidden = !duel;
  if (duel?.kind === 'daily-chat') {
    $('duel-title').textContent = 'LINE × Discord · ' + dateLabel(duel.date);
    $('duel-subtitle').textContent = 'Buka edisi yang dibagikan teman lo';
  } else if (duel) {
    $('duel-title').textContent = `Duel Tebak Chat #${duel.number} · ${duel.target}/700`;
    $('duel-subtitle').textContent = duelRun?.index === duel.questions.length ? 'Lihat hasil duel'
      : duelRun ? 'Lanjut duel' : 'Tujuh chat yang sama. Bisa kalahin skor temen lo?';
  }
  const chat = nextChat();
  renderSets(chat);
  $('play-pair').hidden = babi || !chat;
  $('pair-info').textContent = pair && pair.phase !== 'done'
    ? `Lanjut ronde ${pairStatus(chatEdition(deck, pair.number), pair).index + 1}/7`
    : 'Dua pemain · Tebak bergantian';
  $('play-chat').hidden = !chat || deck.setsOnly === true;
  if (deck.setsOnly) {
    latestDate = today();
    $('play-mix').hidden = $('open-archive').hidden = true;
    $('set-picker').open = true;
    document.querySelector('#view-home .hero-copy .eyebrow').replaceChildren('GRUP BABI · SET #' + chat.item.number);
    document.querySelector('#view-home .hero-lede').textContent = chat.item.title;
    $('start-label').textContent = chat.saved ? 'Lanjut ronde ' + (chat.saved.index + 1) : 'Mulai set ini';
    $('home-date').textContent = '7 ronde · Tanpa timer';
    message('invite-feedback', '');
    return setView('home', moveFocus);
  }
  if (chat) $('chat-description').textContent = chat.saved
    ? `Lanjut set #${chat.item.number} · Ronde ${chat.saved.index + 1}/7`
    : `Set #${chat.item.number} · ${chat.item.title ?? 'Tebak pengirim & sambung chat'} · Tanpa timer`;
  const item = todayEdition();
  const saved = savedDaily(item);
  const dailyChat = dailyChatFor(deck, item.date);
  $('play-chat-daily').hidden = !dailyChat;
  if (dailyChat) {
    const progress = savedDaily(dailyChat);
    $('chat-day-status').textContent = progress?.index === dailyChat.questions.length
      ? scoresFor(dailyChat, progress).reduce((a, b) => a + b, 0) + '/700 · Lihat hasil hari ini'
      : progress ? `Lanjut ronde ${progress.index + 1}/7 · Tanpa timer` : '7 soal hari ini · Tanpa timer';
  }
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

function showArchive(chat = false) {
  const current = todayEdition();
  $('archive-switch').hidden = current.number < 2 || !dailyChatFor(deck, current.date);
  $('archive-switch').textContent = chat ? 'Lihat kuis klasik' : 'Lihat LINE × Discord';
  $('archive-switch').onclick = () => showArchive(!chat);
  const entries = [];
  for (let age = 1; age <= Math.min(30, current.number - 1); age++) {
    const item = (chat ? dailyChatFor : editionFor)(deck, dateOffset(current.date, -age));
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
  const chat = !!question.choices;
  $('round-panel').classList.toggle('chat-panel', chat);
  $('answer-form').hidden = chat;
  $('chat-choices').hidden = !chat;
  $('chat-choices').replaceChildren(...(question.choices ?? []).map((label, index) => {
    const button = make('button', 'button button-secondary');
    button.type = 'button';
    button.append(make('kbd', '', index + 1), make('span', '', label));
    button.addEventListener('click', () => sendAnswer(label));
    return button;
  }));
  beginRound(round, Date.now(), {
    previewMs: chat || edition.kind === 'demo' ? 0 : 550,
    untimed: chat || edition.kind === 'demo' || (edition.kind === 'mix' && prefs.untimed),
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
    if (ready && !edition.questions[run.index].choices && desktopInput.matches && document.activeElement === $('round-prompt')) focus($('answer-input'));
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

function sourceNote(question) {
  const note = make('p', 'source-note');
  if (!question.sourceUrl) note.textContent = question.source;
  else {
    const link = make('a', '', question.source + ' ↗');
    link.href = question.sourceUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    note.append(link);
  }
  return note;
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
  if (question.source) info.push(sourceNote(question));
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
  $('keyboard-hint').textContent = question.choices ? '1 – 4 pilih · Enter lanjut' : 'Enter kirim / lanjut';
  if (question.choices) {
    $('round-type').textContent = babi ? 'PILIH SATU' : 'TEBAK CHAT';
    $('round-side-title').textContent = edition.title ?? 'Ingat chat ini?';
    $('round-side-detail').textContent = babi ? 'Pilih satu jawaban. Setelah ronde selesai, cek sumbernya bareng teman.' : 'Pilih satu jawaban. Benar dapat 100 poin. Setelah itu, buka cerita di balik chatnya.';
  }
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
  if (edition.kind === 'chat' || edition.kind === 'daily-chat') {
    const hits = scores.filter(Boolean).length;
    $('result-band').textContent = `${hits}/7 benar · ${hits === 7 ? 'Admin arsip grup' : hits >= 4 ? 'Saksi mata' : 'Tim baca sekilas'}`;
  }
  const target = edition.target;
  const verdict = total === target ? 'Seri!' : total > target ? 'Lo menang!' : 'Temen lo menang!';
  message('duel-result', target === undefined ? '' : `${verdict} · Lo ${total} vs teman ${target}`);
  $('share-result').textContent = edition.kind === 'chat' ? 'Tantang teman' : 'Bagikan skor';
  $('share-result').hidden = isDemo;
  $('replay-result').hidden = target !== undefined;
  $('replay-label').textContent = edition.kind === 'daily-chat' ? 'Main Tebak Chat' : edition.kind === 'chat' ? 'Set chat berikutnya' : isDemo && !deck ? 'Masuk pakai undangan'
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
    if (question.source) body.append(sourceNote(question));
    detail.append(summary, body);
    return detail;
  }));
  message('share-feedback', '');
  setView('result');
}

function loadEnvelope() {
  if (!deckRequest) {
    deckRequest = fetch(new URL(babi ? './babi.encrypted.json' : './deck.encrypted.json', import.meta.url), { cache: 'no-cache' })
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
    chatRecord = readJson(chatKey);
    try { pair = restorePair(deck, JSON.parse(read('sessionStorage', pairKey))); } catch { pair = null; }
    loadDuel();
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
  try {
    const link = new URL(value);
    code = new URLSearchParams(link.hash.slice(1)).get('undangan') || value;
    if (code !== value && (link.searchParams.get('group') === 'babi') !== babi && validInvite(code)) {
      const destination = new URL(location.pathname, location.origin);
      if (!babi) destination.searchParams.set('group', 'babi');
      destination.hash = new URLSearchParams({ undangan: code });
      location.assign(destination);
      return;
    }
  } catch {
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
  if (deck.setsOnly) return startChat();
  const item = todayEdition();
  enter(item, savedDaily(item));
});
$('play-mix').addEventListener('click', startMix);
$('play-duel').addEventListener('click', () => enter(duel, duel.kind === 'daily-chat' ? savedDaily(duel) : duelRun));
$('play-chat-daily').addEventListener('click', () => {
  const item = dailyChatFor(deck, todayEdition().date);
  enter(item, savedDaily(item));
});
const pairBody = $('pair-content');
function pairButton(text, click, style = 'button-primary') {
  const button = make('button', 'button ' + style, text);
  button.type = 'button';
  button.addEventListener('click', click);
  return button;
}

function pairScreen(label, title) {
  $('pair-stage-label').textContent = label;
  $('pair-title').textContent = title;
  pairBody.replaceChildren();
  $('pair-board').replaceChildren();
  setView('pair');
}

function setupPair() {
  pairScreen('DUEL SATU HP', 'Siapa yang paling hafal?');
  const form = make('form', 'pair-form');
  const players = [0, 1].map(i => {
    const label = make('label', '', 'Pemain ' + (i + 1));
    const input = make('input');
    input.maxLength = 20;
    input.placeholder = i ? 'Nama teman' : 'Nama lo';
    input.value = pair?.names[i] ?? '';
    input.autocomplete = 'off';
    label.append(input);
    form.append(label);
    return input;
  });
  const label = make('label', '', 'Pilih set');
  const sets = make('select');
  const count = chatSetCount(deck);
  for (let n = count; n > 0; n--) {
    const item = chatEdition(deck, n);
    sets.add(new Option('#' + n + ' · ' + (item.title ?? 'Tebak Chat'), n));
  }
  if (pair) sets.value = String(pair.number);
  label.append(sets);
  const error = make('p', 'error');
  error.setAttribute('role', 'alert');
  const submit = make('button', 'button button-primary', 'Mulai duel');
  submit.type = 'submit';
  form.append(label, make('p', 'pair-caption', 'Pilih jawaban, lalu oper HP. Setelah berdua jawab, baru lihat skornya. Tujuh ronde tanpa timer.'), error, submit);
  form.addEventListener('submit', event => {
    event.preventDefault();
    try {
      pair = startPair(chatEdition(deck, Number(sets.value)), players.map(el => el.value));
    } catch (e) { error.textContent = e.message; return; }
    audio.unlock();
    audio.play('start');
    renderPair();
  });
  pairBody.append(form);
}

function renderPair() {
  const item = chatEdition(deck, pair.number);
  const { index, scores, player, history } = pairStatus(item, pair);
  const { names, phase } = pair;
  const q = item.questions[index];
  const done = phase === 'done';
  const label = done ? 'HASIL DUEL' : 'RONDE ' + (index + 1) + '/7';
  const winner = scores[0] === scores[1] ? 'Seri! Mau tanding lagi?' : names[Number(scores[1] > scores[0])] + ' menang!';
  pairScreen(label + ' · ' + item.title, done ? winner : phase === 'pass' ? 'Oper HP ke ' + names[player]
    : phase === 'reveal' ? q.answer.label : q.prompt);
  write('sessionStorage', pairKey, JSON.stringify(pair));
  $('view-pair').dataset.phase = phase;
  const advance = action => {
    pair = pairStep(item, pair, action);
    audio.unlock();
    audio.play(pair.phase === 'reveal' ? 'reveal' : pair.phase === 'done' ? 'finish' : 'tap');
    renderPair();
  };
  names.forEach((name, p) => {
    const card = make('div', 'pair-player');
    if ((phase === 'pick' || phase === 'pass') && p === player) card.classList.add('active');
    card.append(make('span', '', name), make('strong', '', scores[p]));
    const track = make('div', 'steps');
    for (let i = 0; i < item.questions.length; i++) {
      track.append(make('span', 'step' + (history[i] ? history[i].hits[p] ? ' solved' : ' passed' : '')));
    }
    card.append(track);
    $('pair-board').append(card);
  });
  if (phase === 'pass') {
    pairBody.append(make('p', 'pair-caption', 'Jawaban pertama udah dikunci. Jangan kasih bocoran!'),
      pairButton('Gue siap', () => advance('ready')));
  } else if (phase === 'pick') {
    $('pair-stage-label').textContent = label + ' · GILIRAN ' + names[player];
    const choices = make('div', 'pair-options');
    q.choices.forEach((choice, i) => choices.append(pairButton(choice, () => advance(i), 'button-secondary')));
    pairBody.append(choices);
  } else if (phase === 'reveal') {
    $('pair-stage-label').textContent = label + ' · JAWABAN';
    names.forEach((name, p) => {
      const hit = history[index].hits[p];
      const row = make('div', 'feedback-item ' + (hit ? 'is-hit' : 'is-miss'));
      row.append(make('span', '', name + ' · ' + history[index].answers[p]), make('strong', '', hit ? '+100' : '0'));
      pairBody.append(row);
    });
    pairBody.append(make('p', 'reveal-detail', q.reveal));
    if (q.source) pairBody.append(sourceNote(q));
    pairBody.append(pairButton(index === item.questions.length - 1 ? 'Lihat hasil' : 'Ronde berikutnya', () => advance('next')));
  } else {
    const both = history.filter(r => r.hits.every(Boolean)).length;
    const neither = history.filter(r => !r.hits.some(Boolean)).length;
    pairBody.append(make('p', 'pair-caption', `Kompak benar di ${both} ronde. Sama-sama meleset di ${neither} ronde.`),
      pairButton('Main lagi', setupPair),
      pairButton('Bagikan skor', () => share(`Grup Abhi · Duel satu HP #${pair.number}\n${scores[0]} vs ${scores[1]}\n${shareUrl}`, 'pair-status', 'Skor disalin.'), 'button-secondary'));
    const status = make('p', 'pair-caption');
    status.id = 'pair-status';
    status.setAttribute('role', 'status');
    pairBody.append(status);
  }
}

$('play-pair').addEventListener('click', () => pair && pair.phase !== 'done' ? renderPair() : setupPair());
$('pair-home').addEventListener('click', () => showHome());

$('play-chat').addEventListener('click', startChat);
$('replay-result').addEventListener('click', () => {
  if (edition.target !== undefined) return showHome();
  if (edition.kind === 'chat' || edition.kind === 'daily-chat') return startChat();
  startMix();
});
for (const id of ['brand', 'nav-home', 'result-home', 'archive-back']) $(id).addEventListener('click', () => showHome());
for (const id of ['nav-archive', 'open-archive']) $(id).addEventListener('click', () => showArchive());
for (const id of ['access-guide', 'home-guide']) $(id).addEventListener('click', () => $('guide-dialog').showModal());
$('open-settings').addEventListener('click', () => {
  const state = view === 'round' ? clock(currentRound()) : null;
  $('settings-clock-note').hidden = !state || state.phase === 'idle' || state.time === null;
  $('settings-dialog').showModal();
});
$('lock-game').addEventListener('click', () => {
  $('settings-dialog').close();
  deck = invite = edition = run = mixRecord = chatRecord = undefined;
  memory.clear();
  pair = null;
  write('sessionStorage', pairKey, null);
  duel = duelRun = undefined;
  write('sessionStorage', duelKey, null);
  write('sessionStorage', inviteKey, null);
  for (const id of ['pair-board', 'pair-content', 'pair-stage-label', 'pair-title', 'pair-info', 'set-list', 'chat-choices', 'round-prompt', 'round-clue', 'round-feedback', 'round-reveal', 'candidate-options', 'result-review', 'archive-list']) {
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
  sendAnswer($('answer-input').value);
});

function sendAnswer(value) {
  if (view !== 'round') return;
  const round = currentRound();
  const question = edition.questions[run.index];
  const outcome = submitGuess(question, round, value);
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
}
$('round-skip').addEventListener('click', () => {
  if (view !== 'round') return;
  if (clock(currentRound()).phase === 'answer') endRound('skipped');
  else syncTimer();
});
$('round-next').addEventListener('click', nextRound);
document.addEventListener('keydown', event => {
  if (view === 'round' && edition.questions[run.index].choices && !currentRound().end
    && /^[1-4]$/.test(event.key) && !event.repeat && !event.isComposing && !event.metaKey && !event.ctrlKey
    && !event.altKey && !document.querySelector('dialog[open]')) {
    event.preventDefault();
    return sendAnswer(edition.questions[run.index].choices[Number(event.key) - 1]);
  }
  if (event.key !== 'Enter' || event.repeat || event.isComposing || event.altKey || event.ctrlKey || event.metaKey
    || event.shiftKey || view !== 'round' || !currentRound().end || document.querySelector('dialog[open]')
    || event.target.closest('button, input, summary, a, textarea')) return;
  event.preventDefault();
  nextRound();
});
$('share-result').addEventListener('click', () => share(
  shareText(edition, scoresFor(edition, run), shareUrl, groupName), 'share-feedback', 'Skor disalin.',
));
$('invite-link').addEventListener('click', () => {
  const link = new URL(shareUrl);
  link.hash = new URLSearchParams({ undangan: formatInvite(invite) });
  share('Ayo main Kuis ' + groupName + '!\nKode undangan ' + formatInvite(invite) + '\n' + link,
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
function loadDuel() {
  duel = challengeFor(deck, location.hash) ?? sharedDailyChat(deck, location.hash);
  duelRun = null;
  if (!duel || duel.kind === 'daily-chat') return;
  try { duelRun = restoreRun(duel, JSON.parse(read('sessionStorage', duelKey))); } catch {}
}

function consumeInvitation() {
  const params = new URLSearchParams(location.hash.slice(1));
  const sharedInvite = params.get('undangan');
  if (sharedInvite === null) return false;
  history.replaceState(history.state, '', location.pathname + location.search);
  unlock(sharedInvite);
  return true;
}
window.addEventListener('hashchange', () => {
  if (consumeInvitation() || !deck) return;
  loadDuel();
  if (view === 'home') showHome();
});
if (!consumeInvitation()) {
  const remembered = read('sessionStorage', inviteKey);
  if (remembered) unlock(remembered, true);
}
