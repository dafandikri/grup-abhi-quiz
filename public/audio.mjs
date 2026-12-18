const STEP_SECONDS = 60 / 112 / 4;
const STEPS_PER_BAR = 16;
const SCHEDULE_AHEAD = 0.13;
const SILENCE = 0.0001;

// Eight bars of a syncopated bass, offbeat chord stabs and an answering melody.
const BARS = [
  { bass: 45, chord: [57, 60, 64, 67], lead: [[3, 76, 2], [6, 79, 2], [10, 81, 3], [14, 79, 1]] },
  { bass: 41, chord: [57, 60, 64, 65], lead: [[2, 76, 3], [8, 72, 2], [11, 74, 2], [15, 76, 1]] },
  { bass: 48, chord: [55, 59, 60, 64], lead: [[3, 79, 2], [6, 76, 2], [10, 74, 3], [14, 72, 1]] },
  { bass: 43, chord: [55, 59, 62, 64], lead: [[2, 74, 3], [8, 71, 2], [12, 76, 3]] },
  { bass: 45, chord: [57, 60, 64, 67], lead: [[3, 81, 2], [6, 84, 2], [10, 83, 3], [14, 79, 1]] },
  { bass: 41, chord: [57, 60, 64, 65], lead: [[2, 81, 3], [8, 76, 2], [11, 72, 2], [15, 74, 1]] },
  { bass: 48, chord: [55, 59, 60, 64], lead: [[3, 76, 2], [6, 79, 2], [10, 84, 3], [14, 83, 1]] },
  { bass: 43, chord: [55, 59, 62, 64], lead: [[2, 79, 3], [8, 74, 2], [11, 76, 2], [14, 71, 1]] },
];

const CUES = {
  tap: { gain: 0.09, type: 'triangle', notes: [[0, 64, 0.06]] },
  next: { gain: 0.11, type: 'triangle', notes: [[0, 60, 0.08], [0.075, 67, 0.12]] },
  start: { gain: 0.14, type: 'triangle', notes: [[0, 60, 0.12], [0.10, 64, 0.12], [0.19, 67, 0.12], [0.30, 72, 0.24]] },
  tick: { gain: 0.095, type: 'sine', notes: [[0, 88, 0.065]] },
  correct: { gain: 0.17, type: 'triangle', notes: [[0, 76, 0.11], [0.075, 79, 0.14], [0.16, 84, 0.28], [0.16, 72, 0.20]] },
  miss: { gain: 0.11, type: 'triangle', notes: [[0, 57, 0.105], [0.075, 53, 0.18]] },
  reveal: { gain: 0.12, type: 'sine', notes: [[0, 71, 0.16], [0.12, 76, 0.27]] },
  finish: { gain: 0.13, type: 'triangle', notes: [[0, 69, 0.17], [0.115, 72, 0.17], [0.23, 76, 0.20], [0.35, 72, 0.48], [0.35, 76, 0.48], [0.35, 81, 0.56]] },
};

const hz = note => 440 * 2 ** ((note - 69) / 12);

function voice(context, destination, time, duration, level, source) {
  const envelope = context.createGain();
  envelope.gain.setValueAtTime(SILENCE, time);
  envelope.gain.exponentialRampToValueAtTime(level, time + 0.012);
  envelope.gain.exponentialRampToValueAtTime(SILENCE, time + duration);
  source.connect(envelope);
  envelope.connect(destination);
  source.start(time);
  source.stop(time + duration + 0.01);
  source.onended = () => {
    source.disconnect();
    envelope.disconnect();
  };
}

function tone(context, destination, time, duration, level, type, frequency, endFrequency = frequency) {
  const oscillator = context.createOscillator();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(frequency, time);
  if (endFrequency !== frequency) {
    oscillator.frequency.exponentialRampToValueAtTime(endFrequency, time + duration / 3);
  }
  voice(context, destination, time, duration, level, oscillator);
}

function makeNoise(context) {
  const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * 0.14), context.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let index = 0; index < samples.length; index++) samples[index] = Math.random() * 2 - 1;
  return buffer;
}

function percussion(context, destination, buffer, time, duration, frequency, level) {
  const source = context.createBufferSource();
  source.buffer = buffer;
  const filter = context.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = frequency;
  filter.Q.value = 0.7;
  filter.connect(destination);
  voice(context, filter, time, duration, level, source);
  const disconnectVoice = source.onended;
  source.onended = () => {
    disconnectVoice();
    filter.disconnect();
  };
}

export function createGameAudio({ music = false, effects = true } = {}) {
  const page = globalThis.document;
  const browser = globalThis.window;
  let context;
  let effectBus;
  let noise;
  let mixer;
  let loop;
  let stepIndex = 0;
  let nextStepAt = 0;
  let phase = 'idle';
  let focused = true;
  let onPage = true;
  let destroyed = false;
  let requestedRunning;

  function canPlay() {
    return !destroyed && focused && onPage && !page?.hidden;
  }

  function schedule() {
    if (!loop || context.state !== 'running') return;
    const { bus } = loop;
    // A delayed main thread should never replay a backlog of missed notes.
    if (nextStepAt < context.currentTime) nextStepAt = context.currentTime + 0.02;
    while (nextStepAt < context.currentTime + SCHEDULE_AHEAD) {
      const step = stepIndex % STEPS_PER_BAR;
      const bar = BARS[Math.floor(stepIndex / STEPS_PER_BAR) % BARS.length];
      const at = nextStepAt;
      if (step === 0 || step === 7 || step === 10) tone(context, bus, at, 0.16, 0.25, 'sine', 132, 47);
      if (step === 4 || step === 12) percussion(context, bus, noise, at, 0.11, 1900, 0.14);
      if (step % 2 === 0) percussion(context, bus, noise, at, 0.043, 6500, step % 4 === 2 ? 0.065 : 0.032);
      if (step === 0 || step === 6 || step === 10 || step === 14) {
        const note = bar.bass + (step === 6 ? 12 : step === 14 ? 7 : 0);
        tone(context, bus, at, step === 0 ? 0.36 : 0.17, 0.23, 'triangle', hz(note));
      }
      if (step === 2 || step === 8 || step === 13) {
        for (const note of bar.chord) tone(context, bus, at, 0.24, 0.044, 'triangle', hz(note));
      }
      const lead = bar.lead.find(([hit]) => hit === step);
      if (lead) {
        const [, note, length] = lead;
        tone(context, bus, at, length * STEP_SECONDS, 0.105, 'triangle', hz(note));
        tone(context, bus, at + STEP_SECONDS * 1.5, 0.14, 0.035, 'sine', hz(note));
      }
      stepIndex = (stepIndex + 1) % (BARS.length * STEPS_PER_BAR);
      nextStepAt += STEP_SECONDS;
    }
  }

  function syncMusic() {
    const playing = canPlay() && music && phase === 'playing' && context?.state === 'running';
    if (playing && !loop) {
      const bus = context.createGain();
      bus.gain.value = 0;
      bus.connect(mixer);
      bus.gain.setTargetAtTime(0.42, context.currentTime, 0.04);
      nextStepAt = context.currentTime + 0.04;
      loop = { bus, timer: setInterval(schedule, 45) };
      schedule();
    } else if (!playing && loop) {
      const { bus, timer } = loop;
      clearInterval(timer);
      loop = undefined;
      bus.gain.setTargetAtTime(0, context.currentTime, 0.022);
      setTimeout(() => bus.disconnect(), 120);
    }
  }

  function disconnectEffects() {
    if (!effectBus) return;
    const bus = effectBus;
    effectBus = undefined;
    bus.gain.setTargetAtTime(0, context.currentTime, 0.018);
    setTimeout(() => bus.disconnect(), 100);
  }

  function syncOutput(fromGesture = false) {
    syncMusic();
    if (!context || context.state === 'closed') return Promise.resolve(false);
    const available = canPlay();
    if (!available || !effects) disconnectEffects();
    const shouldRun = available && (effects || (music && phase === 'playing'));
    if (shouldRun === requestedRunning && !fromGesture) return Promise.resolve(shouldRun);
    requestedRunning = shouldRun;
    const operation = shouldRun ? context.resume() : context.suspend();
    return operation.then(() => {
      // A rapid mute or focus change can arrive before the previous request settles.
      if (!destroyed && requestedRunning !== shouldRun) return syncOutput(true);
      syncMusic();
      return shouldRun;
    }).catch(() => false);
  }

  function unlock() {
    if (destroyed) return Promise.resolve(false);
    if (!context) {
      const Context = browser?.AudioContext ?? browser?.webkitAudioContext;
      if (!Context) return Promise.resolve(false);
      try {
        context = new Context();
        mixer = context.createDynamicsCompressor();
        mixer.threshold.value = -14;
        mixer.ratio.value = 4;
        mixer.connect(context.destination);
        noise = makeNoise(context);
        context.addEventListener('statechange', syncMusic);
      } catch {
        context?.close().catch(() => {});
        context = undefined;
        return Promise.resolve(false);
      }
    }
    return syncOutput(true);
  }

  const onBlur = () => { focused = false; syncOutput(); };
  const onFocus = () => { focused = true; syncOutput(); };
  const onHide = () => { onPage = false; syncOutput(); };
  const onShow = () => { onPage = true; syncOutput(); };
  const onVisibility = () => { syncOutput(); };
  browser?.addEventListener('blur', onBlur);
  browser?.addEventListener('focus', onFocus);
  browser?.addEventListener('pagehide', onHide);
  browser?.addEventListener('pageshow', onShow);
  page?.addEventListener('visibilitychange', onVisibility);

  return {
    unlock,
    setPreferences(next) {
      if (typeof next.music === 'boolean') music = next.music;
      if (typeof next.effects === 'boolean') effects = next.effects;
      syncOutput();
    },
    setPhase(next) {
      if (phase === next) return;
      phase = next;
      if (phase === 'idle') stepIndex = Math.ceil(stepIndex / STEPS_PER_BAR) * STEPS_PER_BAR;
      syncOutput();
    },
    play(name) {
      if (!context || !effects || !canPlay() || !requestedRunning || !Object.hasOwn(CUES, name)) return;
      if (!effectBus) {
        effectBus = context.createGain();
        effectBus.gain.value = 0.7;
        effectBus.connect(mixer);
      }
      const { notes, type, gain } = CUES[name];
      const start = context.currentTime + 0.012;
      for (const [offset, note, duration] of notes) {
        tone(context, effectBus, start + offset, duration, gain, type, hz(note));
      }
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      syncMusic();
      disconnectEffects();
      browser?.removeEventListener('blur', onBlur);
      browser?.removeEventListener('focus', onFocus);
      browser?.removeEventListener('pagehide', onHide);
      browser?.removeEventListener('pageshow', onShow);
      page?.removeEventListener('visibilitychange', onVisibility);
      context?.removeEventListener('statechange', syncMusic);
      context?.close().catch(() => {});
    },
  };
}
