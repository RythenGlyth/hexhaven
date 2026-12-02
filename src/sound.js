// Brick click audio + synthesized physics dice impacts using Web Audio API

let audioCtx = null;
let soundEnabled = true;
const shortBuffers = [];
let longBuffer = null;
let preloadStarted = false;
let lastShortIdx = -1;

export function setSoundEnabled(enabled) {
  soundEnabled = Boolean(enabled);
}

export function isSoundEnabled() {
  return soundEnabled;
}

function getPlayCtx() {
  return soundEnabled ? getCtx() : null;
}

function getCtx() {
  if (!audioCtx && typeof window !== 'undefined') {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (AudioContextClass) {
      audioCtx = new AudioContextClass();
    }
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

async function fetchDecode(ctx, url) {
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`HTTP ${resp.status} for ${url}`);
  const buf = await resp.arrayBuffer();
  return ctx.decodeAudioData(buf);
}

export function preloadBrickSounds() {
  if (preloadStarted || typeof window === 'undefined') return;
  preloadStarted = true;
  const ctx = getCtx();
  if (!ctx) return;

  for (let i = 1; i <= 9; i++) {
    fetchDecode(ctx, `./assets/sounds/short_${i}.wav`)
      .then((decoded) => shortBuffers.push(decoded))
      .catch(() => {});
  }

  fetchDecode(ctx, './assets/sounds/long_version.wav')
    .then((decoded) => {
      longBuffer = decoded;
    })
    .catch(() => {});
}

function playSynthFallback(pitchMult = 1.0) {
  const ctx = getPlayCtx();
  if (!ctx) return;
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(680 * pitchMult, now);
  osc.frequency.exponentialRampToValueAtTime(190 * pitchMult, now + 0.045);
  gain.gain.setValueAtTime(0.24, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 0.06);
}

// Spielt einen zufälligen echten Einzel-Bausound (Straße, Siedlung, Stadt, Ritter)
export function playBrickSnap(pitchMult = 1.0) {
  preloadBrickSounds();
  const ctx = getPlayCtx();
  if (!ctx) return;

  if (shortBuffers.length > 0) {
    let idx = Math.floor(Math.random() * shortBuffers.length);
    if (shortBuffers.length > 1 && idx === lastShortIdx) {
      idx = (idx + 1 + Math.floor(Math.random() * (shortBuffers.length - 1))) % shortBuffers.length;
    }
    lastShortIdx = idx;
    const src = ctx.createBufferSource();
    src.buffer = shortBuffers[idx];
    const gain = ctx.createGain();
    gain.gain.value = 0.85;
    src.connect(gain);
    gain.connect(ctx.destination);
    src.start(ctx.currentTime);
    return;
  }

  playSynthFallback(pitchMult);
}

export function playRobberThud() {
  playBrickSnap(0.85);
}

// Spielt die lange Kaskaden-Aufnahme für einfliegende Felder & Plättchen
export function playLongBrickCascade(delaySec = 0) {
  preloadBrickSounds();
  const ctx = getPlayCtx();
  if (!ctx) return;

  if (longBuffer) {
    const src = ctx.createBufferSource();
    src.buffer = longBuffer;
    const gain = ctx.createGain();
    gain.gain.value = 0.85;
    src.connect(gain);
    gain.connect(ctx.destination);
    src.start(ctx.currentTime + Math.max(0, delaySec));
    return;
  }

  // Fallback falls Audio-Buffer beim allerersten Aufruf noch lädt
  for (let i = 0; i < 6; i++) {
    setTimeout(() => playSynthFallback(0.82 + i * 0.07), (delaySec + i * 0.11) * 1000);
  }
}

/**
 * Spielt die lange Kaskaden-Aufnahme kontinuierlich ab: erreicht sie das Ende,
 * während die Animation noch läuft, springt sie an eine zufällige Stelle im Sound
 * und setzt fort, bis stop() aufgerufen wird.
 */
export function startLongBrickCascadeLoop(delaySec = 0) {
  preloadBrickSounds();
  const ctx = getPlayCtx();
  if (!ctx) return { stop() {} };

  let stopped = false;
  let activeSrc = null;
  let activeGain = null;
  let startTimer = null;
  let fallbackInterval = null;

  const scheduleSegment = (offsetSec, startAtSec) => {
    if (stopped || !longBuffer) return;
    const dur = longBuffer.duration;
    const clampedOffset = Math.max(0, Math.min(Math.max(0, dur - 0.25), offsetSec));
    const segLen = Math.max(0.15, dur - clampedOffset - 0.04);

    const src = ctx.createBufferSource();
    src.buffer = longBuffer;
    const gain = ctx.createGain();
    const fadeIn = clampedOffset > 0.02 ? 0.015 : 0.002;
    gain.gain.setValueAtTime(0.0001, startAtSec);
    gain.gain.linearRampToValueAtTime(0.85, startAtSec + fadeIn);

    src.connect(gain);
    gain.connect(ctx.destination);
    activeSrc = src;
    activeGain = gain;

    src.onended = () => {
      if (stopped || activeSrc !== src) return;
      const maxOff = Math.max(0.05, longBuffer.duration - 0.45);
      const nextOffset = 0.04 + Math.random() * maxOff;
      scheduleSegment(nextOffset, ctx.currentTime);
    };

    src.start(startAtSec, clampedOffset, segLen);
  };

  const launch = () => {
    startTimer = null;
    if (stopped) return;
    if (longBuffer) {
      scheduleSegment(0, ctx.currentTime);
      return;
    }
    playSynthFallback(0.9);
    fallbackInterval = setInterval(() => {
      if (stopped) return;
      playSynthFallback(0.8 + Math.random() * 0.35);
    }, 115);
  };

  if (delaySec > 0.01) {
    startTimer = setTimeout(launch, delaySec * 1000);
  } else {
    launch();
  }

  return {
    stop() {
      if (stopped) return;
      stopped = true;
      if (startTimer !== null) {
        clearTimeout(startTimer);
        startTimer = null;
      }
      if (fallbackInterval !== null) {
        clearInterval(fallbackInterval);
        fallbackInterval = null;
      }
      if (activeSrc && activeGain) {
        try {
          const now = ctx.currentTime;
          activeSrc.onended = null;
          activeGain.gain.cancelScheduledValues(now);
          activeGain.gain.setValueAtTime(Math.max(0.0001, activeGain.gain.value), now);
          activeGain.gain.linearRampToValueAtTime(0.0001, now + 0.035);
          activeSrc.stop(now + 0.04);
        } catch {
          // Source already ended cleanly
        }
      }
      activeSrc = null;
      activeGain = null;
    },
  };
}

export function playShuffleCascade() {
  playLongBrickCascade(0);
}

// Synthesized Kniffel-style physics dice impacts (die-die, wooden rim, leather cup rattle, felt thud)
export function playDiceImpact(kind = 'die', intensity = 0.5, delay = 0) {
  const ctx = getPlayCtx();
  if (!ctx) return;
  const now = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  const v = Math.max(0.014, Math.min(0.14, intensity * 0.11));

  if (kind === 'die') {
    osc.type = 'triangle';
    const f = 760 + Math.random() * 440;
    osc.frequency.setValueAtTime(f, now);
    osc.frequency.exponentialRampToValueAtTime(f * 0.42, now + 0.032);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(v, now + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.042);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.05);
  } else if (kind === 'rim') {
    osc.type = 'triangle';
    const f = 360 + Math.random() * 190;
    osc.frequency.setValueAtTime(f, now);
    osc.frequency.exponentialRampToValueAtTime(f * 0.52, now + 0.055);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(v * 0.9, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.068);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.08);
  } else if (kind === 'cup') {
    osc.type = 'triangle';
    const f = 310 + Math.random() * 240;
    osc.frequency.setValueAtTime(f, now);
    osc.frequency.exponentialRampToValueAtTime(f * 0.58, now + 0.036);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(v * 0.72, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.046);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.055);
  } else {
    osc.type = 'sine';
    const f = 135 + Math.random() * 65;
    osc.frequency.setValueAtTime(f, now);
    osc.frequency.exponentialRampToValueAtTime(68, now + 0.048);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(v * 0.6, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.065);
  }
}

export function playToneChime(freqs = [523, 659], dur = 0.14, vol = 0.08) {
  const ctx = getPlayCtx();
  if (!ctx) return;
  freqs.forEach((f, idx) => {
    const t = ctx.currentTime + idx * 0.055;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(f, t);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  });
}

export function playCardSound(kind = 'draw') {
  const ctx = getPlayCtx();
  if (!ctx) return;
  const now = ctx.currentTime;
  const dur = kind === 'place' ? 0.045 : 0.065;
  const bufferSize = Math.max(256, Math.floor(ctx.sampleRate * dur));
  const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
  const data = noiseBuffer.getChannelData(0);
  for (let i = 0; i < bufferSize; i++) {
    data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
  }
  const noise = ctx.createBufferSource();
  noise.buffer = noiseBuffer;

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = kind === 'place' ? 920 : kind === 'arrive' ? 1450 : 1850;
  filter.Q.value = 1.8;

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(kind === 'draw' ? 0.08 : 0.065, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

  noise.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  noise.start(now);
}
