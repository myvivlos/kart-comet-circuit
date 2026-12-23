/**
 * Procedural WebAudio synthesizer (engine hum, countdown tones, drift screech,
 * boost whoosh, pickup chime, spin-out warble, lap and finish fanfares).
 * Lazy-initialized strictly on user gesture so headless runs never warn or fail.
 */

export function createAudioSynth() {
  let ctx = null;
  let master = null;
  let engineOsc = null;
  let engineGain = null;
  let driftGain = null;
  let muted = false;

  function createNoiseBuffer(audioCtx) {
    const len = audioCtx.sampleRate;
    const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
    const data = buf.getChannelData(0);
    let seed = 1337;
    for (let i = 0; i < len; i += 1) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      data[i] = (seed / 4294967296) * 2 - 1;
    }
    return buf;
  }

  function unlock() {
    if (ctx) {
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      return;
    }
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return;
    try {
      ctx = new AudioCtor();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 0.35;
      master.connect(ctx.destination);

      // Engine oscillator
      engineOsc = ctx.createOscillator();
      engineOsc.type = 'sawtooth';
      engineOsc.frequency.value = 72;
      const engineFilter = ctx.createBiquadFilter();
      engineFilter.type = 'lowpass';
      engineFilter.frequency.value = 280;
      engineGain = ctx.createGain();
      engineGain.gain.value = 0;
      engineOsc.connect(engineFilter);
      engineFilter.connect(engineGain);
      engineGain.connect(master);
      engineOsc.start();

      // Drift tire noise
      const noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = createNoiseBuffer(ctx);
      noiseSrc.loop = true;
      const band = ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.value = 1350;
      band.Q.value = 2.4;
      driftGain = ctx.createGain();
      driftGain.gain.value = 0;
      noiseSrc.connect(band);
      band.connect(driftGain);
      driftGain.connect(master);
      noiseSrc.start();
    } catch {
      ctx = null;
    }
  }

  function tone(freq, dur, type = 'triangle', vol = 0.25, delay = 0, endFreq = null) {
    if (!ctx || !master || muted) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(30, endFreq), now + dur);
    }
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(vol, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(g);
    g.connect(master);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  function setMuted(val) {
    muted = Boolean(val);
    if (master && ctx) {
      master.gain.setTargetAtTime(muted ? 0 : 0.35, ctx.currentTime, 0.02);
    }
  }

  function toggleMute() {
    setMuted(!muted);
    return muted;
  }

  function isMuted() {
    return muted;
  }

  function updateEngine(speed, isBoosting, isDrifting, active) {
    if (!ctx || !engineOsc || !engineGain || !driftGain) return;
    const now = ctx.currentTime;
    if (!active || muted) {
      engineGain.gain.setTargetAtTime(0, now, 0.04);
      driftGain.gain.setTargetAtTime(0, now, 0.04);
      return;
    }
    const norm = Math.min(1.4, Math.abs(speed) / 345);
    const targetFreq = 65 + norm * 92 + (isBoosting ? 42 : 0);
    engineOsc.frequency.setTargetAtTime(targetFreq, now, 0.05);
    engineGain.gain.setTargetAtTime(0.08 + norm * 0.05, now, 0.05);
    driftGain.gain.setTargetAtTime(isDrifting ? 0.09 : 0, now, 0.04);
  }

  function playEvent(ev) {
    if (!ctx || muted) return;
    if (ev.type === 'countdown') {
      tone(440, 0.14, 'triangle', 0.24);
    } else if (ev.type === 'go') {
      tone(880, 0.3, 'triangle', 0.25);
      tone(1108.7, 0.3, 'sine', 0.18, 0.02);
    } else if (ev.type === 'pickup' && ev.kart?.isPlayer) {
      tone(523.25, 0.08, 'sine', 0.2, 0);
      tone(659.25, 0.08, 'sine', 0.2, 0.06);
      tone(783.99, 0.14, 'sine', 0.22, 0.12);
    } else if (ev.type === 'boost' && ev.kart?.isPlayer) {
      tone(293.66, 0.25, 'sawtooth', 0.18, 0, 440);
      tone(440, 0.28, 'triangle', 0.18, 0.02, 587.33);
    } else if (ev.type === 'oilDrop' && ev.kart?.isPlayer) {
      tone(240, 0.14, 'sine', 0.18, 0, 130);
    } else if (ev.type === 'boltFire' && ev.kart?.isPlayer) {
      tone(920, 0.18, 'sawtooth', 0.16, 0, 340);
    } else if (ev.type === 'hit' && ev.kart?.isPlayer) {
      tone(440, 0.34, 'sawtooth', 0.22, 0, 120);
    } else if (ev.type === 'lap') {
      tone(587.33, 0.1, 'triangle', 0.22, 0);
      tone(783.99, 0.18, 'triangle', 0.24, 0.09);
    } else if (ev.type === 'finalLap') {
      tone(659.25, 0.09, 'triangle', 0.24, 0);
      tone(783.99, 0.09, 'triangle', 0.24, 0.08);
      tone(987.77, 0.24, 'triangle', 0.28, 0.16);
    } else if (ev.type === 'finish') {
      if (ev.kart?.finishRank === 1) {
        tone(523.25, 0.11, 'triangle', 0.24, 0);
        tone(659.25, 0.11, 'triangle', 0.24, 0.1);
        tone(783.99, 0.11, 'triangle', 0.24, 0.2);
        tone(1046.5, 0.36, 'triangle', 0.28, 0.3);
      } else {
        tone(392, 0.14, 'triangle', 0.22, 0);
        tone(349.23, 0.14, 'triangle', 0.2, 0.13);
        tone(311.13, 0.3, 'triangle', 0.22, 0.26);
      }
    }
  }

  return { unlock, setMuted, toggleMute, isMuted, updateEngine, playEvent };
}
