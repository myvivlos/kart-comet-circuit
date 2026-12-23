/**
 * Entry point for Comet Circuit: wires ?scene= dev-hooks (window.__shotReady = true),
 * fixed-timestep 1/60s simulation loop, screen transitions, audio events, and auto-pause.
 */
import { MAX_FRAME_DT, SIM_STEP } from './constants.js';
import {
  ACTION_CONFIRM,
  ACTION_MUTE,
  ACTION_PAUSE,
  ACTION_RESTART,
  ACTION_USE_ITEM,
  createInputController,
} from './input.js';
import { createAudioSynth } from './audio.js';
import {
  createRaceState,
  PHASE_FINISH,
  PHASE_GRID,
  PHASE_PAUSED,
  PHASE_RACE,
  PHASE_TITLE,
  resetRace,
  stepRace,
} from './race.js';
import { createGameRenderer } from './renderer.js';
import { parseSceneParams, stageDeterministicScene } from './scenarios.js';

export function bootCometCircuit() {
  const canvas = document.getElementById('game');
  const statusEl = document.getElementById('status');
  const renderer = createGameRenderer(canvas);
  const sceneParams = parseSceneParams(window.location.search);

  if (sceneParams.scene) {
    const state = createRaceState(sceneParams.seed);
    stageDeterministicScene(state, sceneParams);
    let painted = 0;
    const paintScene = () => {
      renderer.draw(state, { muted: true });
      painted += 1;
      if (painted < 2) {
        requestAnimationFrame(paintScene);
      } else {
        window.__shotReady = true;
      }
    };
    requestAnimationFrame(paintScene);
    return;
  }

  const initialSeed =
    sceneParams.seed ?? Math.floor(Math.random() * 4294967296);
  const state = createRaceState(initialSeed);
  const audio = createAudioSynth();
  const input = createInputController(canvas, renderer, () => audio.unlock());

  const announce = (msg) => {
    if (statusEl) statusEl.textContent = msg;
  };

  let accumulator = 0;
  let lastNow = performance.now();
  let lastControls = { throttle: 0, brake: 0, steer: 0, drift: false, useItem: false };

  function handleActions(controls) {
    const acts = input.takeActions();
    if (acts & ACTION_MUTE) {
      const muted = audio.toggleMute();
      announce(muted ? 'Audio muted.' : 'Audio enabled.');
    }

    if (state.phase === PHASE_TITLE) {
      if (acts & ACTION_CONFIRM) {
        resetRace(state, initialSeed, PHASE_GRID);
        accumulator = 0;
        announce('Countdown started.');
      }
      return;
    }

    if (state.phase === PHASE_GRID || state.phase === PHASE_RACE) {
      if (acts & ACTION_PAUSE) {
        state.prevPhase = state.phase;
        state.phase = PHASE_PAUSED;
        announce('Paused.');
        return;
      }
      if (acts & ACTION_RESTART) {
        resetRace(state, initialSeed, PHASE_GRID);
        accumulator = 0;
        announce('Restarted race.');
        return;
      }
      if (state.phase === PHASE_RACE && (acts & ACTION_USE_ITEM)) {
        controls.useItem = true;
      }
      return;
    }

    if (state.phase === PHASE_PAUSED) {
      if (acts & (ACTION_PAUSE | ACTION_CONFIRM)) {
        state.phase = state.prevPhase || PHASE_RACE;
        lastNow = performance.now();
        announce('Resumed.');
      } else if (acts & ACTION_RESTART) {
        resetRace(state, initialSeed, PHASE_GRID);
        accumulator = 0;
        announce('Restarted race.');
      }
      return;
    }

    if (state.phase === PHASE_FINISH) {
      if (acts & (ACTION_CONFIRM | ACTION_RESTART)) {
        resetRace(state, initialSeed, PHASE_GRID);
        accumulator = 0;
        announce('Starting new race.');
      }
    }
  }

  function frame(now) {
    requestAnimationFrame(frame);
    const frameDt = Math.min(MAX_FRAME_DT, Math.max(0, (now - lastNow) / 1000));
    lastNow = now;
    accumulator += frameDt;

    const controls = input.readDrivingControls();
    handleActions(controls);
    lastControls = controls;

    if (state.phase !== PHASE_PAUSED) {
      while (accumulator >= SIM_STEP) {
        const events = stepRace(state, controls, SIM_STEP);
        controls.useItem = false;
        for (let i = 0; i < events.length; i += 1) {
          const ev = events[i];
          audio.playEvent(ev);
          if (ev.type === 'lap') {
            announce(`Lap ${ev.kart.lap} of 3.`);
          } else if (ev.type === 'finalLap') {
            announce('Final lap!');
          } else if (ev.type === 'finish' && ev.kart.isPlayer) {
            announce(
              ev.kart.finishRank === 1
                ? 'Finished 1st place! Victory!'
                : `Finished position ${ev.kart.finishRank}.`,
            );
          }
        }
        accumulator -= SIM_STEP;
      }
    } else {
      accumulator = 0;
    }

    const p = state.karts[0];
    audio.updateEngine(
      p.speed,
      p.boostTimer > 0,
      p.driftDir !== 0,
      state.phase === PHASE_RACE,
    );
    renderer.draw(state, {
      muted: audio.isMuted(),
      playerSteer: lastControls.steer,
    });
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && state.phase === PHASE_RACE) {
      state.prevPhase = PHASE_RACE;
      state.phase = PHASE_PAUSED;
      announce('Paused.');
    }
  });

  announce('Comet Circuit. Press Enter to race.');
  requestAnimationFrame(frame);
}

bootCometCircuit();
