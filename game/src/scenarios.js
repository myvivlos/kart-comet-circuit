/**
 * Deterministic dev-hook scene stager (?scene=title|grid|race|win|lose, &seed=N, &t=S).
 * Advances the real stepRace simulation with zero faked visuals.
 */
import { COUNTDOWN_SECONDS, SIM_STEP } from './constants.js';
import { computeAutopilotControls } from './ai.js';
import {
  PHASE_FINISH,
  PHASE_GRID,
  PHASE_RACE,
  PHASE_TITLE,
  resetRace,
  stepRace,
} from './race.js';

const SHOT_ALIAS = {
  start: 'title',
  play: 'race',
  end: 'win',
};

export function parseSceneParams(search) {
  const params = new URLSearchParams(search);
  const rawScene = params.get('scene') ?? params.get('shot');
  const scene = rawScene ? (SHOT_ALIAS[rawScene] ?? rawScene).toLowerCase() : null;
  const seedRaw = Number.parseInt(params.get('seed') ?? '', 10);
  const tRaw = Number.parseFloat(params.get('t') ?? '');
  return {
    scene,
    seed: Number.isInteger(seedRaw) ? seedRaw : scene ? 7 : null,
    t: Number.isFinite(tRaw) && tRaw >= 0 ? tRaw : null,
  };
}

function advanceCountdown(state) {
  const ticks = Math.ceil(COUNTDOWN_SECONDS / SIM_STEP) + 2;
  const idle = { throttle: 0, brake: 0, steer: 0, drift: false, useItem: false };
  for (let i = 0; i < ticks && state.phase === PHASE_GRID; i += 1) {
    stepRace(state, idle, SIM_STEP);
  }
}

export function stageDeterministicScene(state, { scene, seed = 7, t = null }) {
  if (scene === 'title') {
    resetRace(state, seed, PHASE_TITLE);
    const dur = t ?? 6.0;
    const ticks = Math.round(dur / SIM_STEP);
    const idle = { throttle: 0, brake: 0, steer: 0, drift: false, useItem: false };
    for (let i = 0; i < ticks; i += 1) {
      stepRace(state, idle, SIM_STEP);
    }
    return state;
  }

  if (scene === 'grid') {
    resetRace(state, seed, PHASE_GRID);
    const dur = t ?? 1.25;
    const ticks = Math.round(dur / SIM_STEP);
    const idle = { throttle: 0, brake: 0, steer: 0, drift: false, useItem: false };
    for (let i = 0; i < ticks; i += 1) {
      stepRace(state, idle, SIM_STEP);
    }
    return state;
  }

  if (scene === 'race') {
    resetRace(state, seed, PHASE_GRID);
    advanceCountdown(state);
    const dur = t ?? 12.0;
    const ticks = Math.round(dur / SIM_STEP);
    for (let i = 0; i < ticks; i += 1) {
      const playerCtrl = computeAutopilotControls(state, state.karts[0], 'win', dur);
      stepRace(state, playerCtrl, SIM_STEP);
    }
    return state;
  }

  if (scene === 'win' || scene === 'lose') {
    const mode = scene === 'win' ? 'win' : 'lose';
    const maxSec = mode === 'win' ? 90 : 110;
    const maxTicks = Math.round(maxSec / SIM_STEP);
    resetRace(state, seed, PHASE_GRID);
    advanceCountdown(state);
    for (let i = 0; i < maxTicks && state.phase === PHASE_RACE; i += 1) {
      const playerCtrl = computeAutopilotControls(state, state.karts[0], mode);
      stepRace(state, playerCtrl, SIM_STEP);
    }
    const postTicks = mode === 'win' ? 22 : 15;
    const idle = { throttle: 0, brake: 0, steer: 0, drift: false, useItem: false };
    for (let i = 0; i < postTicks; i += 1) {
      stepRace(state, idle, SIM_STEP);
    }
    if (state.phase !== PHASE_FINISH) {
      state.phase = PHASE_FINISH;
    }
    return state;
  }

  resetRace(state, seed, PHASE_TITLE);
  return state;
}
