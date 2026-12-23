/**
 * Pure deterministic race state machine (TITLE, GRID, RACE, FINISH, PAUSED),
 * sequential checkpoint & lap validation, live 1st-4th standings,
 * and particle/skid ring buffers.
 */
import {
  COUNTDOWN_SECONDS,
  DRIFT,
  KART_ROSTER,
  SIM_STEP,
  TOTAL_LAPS,
} from './constants.js';
import { createSeededRng } from './rng.js';
import {
  buildCometTrack,
  getGridPose,
  queryTrackSurface,
  SURFACE_OFFROAD,
} from './track.js';
import { resolveKartCollisions, stepKartPhysics } from './physics.js';
import {
  createItemSystem,
  ITEM_NONE,
  stepItems,
  useKartItem,
} from './items.js';
import {
  computeAiControls,
  computeAutopilotControls,
  createAiProfiles,
} from './ai.js';

export const PHASE_TITLE = 'title';
export const PHASE_GRID = 'grid';
export const PHASE_RACE = 'race';
export const PHASE_FINISH = 'finish';
export const PHASE_PAUSED = 'paused';

const MAX_SKIDS = 420;
const MAX_PARTICLES = 240;

function createKart(spec, track) {
  const pose = getGridPose(track, spec.gridSlot);
  return {
    id: spec.id,
    name: spec.name,
    isPlayer: spec.isPlayer,
    color: spec.color,
    stripe: spec.stripe,
    accent: spec.accent,
    gridSlot: spec.gridSlot,
    x: pose.x,
    y: pose.y,
    vx: 0,
    vy: 0,
    angle: pose.angle,
    speed: 0,
    surface: 'asphalt',
    trackInfo: queryTrackSurface(track, pose.x, pose.y),
    driftDir: 0,
    driftCharge: 0,
    hopTimer: 0,
    visualSlipAngle: 0,
    boostTimer: 0,
    boostPower: 0,
    spinTimer: 0,
    spinDuration: 0.8,
    spinDir: 1,
    spinVisualAngle: 0,
    invulnTimer: 0,
    heldItem: ITEM_NONE,
    rouletteTimer: 0,
    lap: 1,
    nextCheckpoint: 0,
    startedLap1: false,
    prevS: pose.s,
    raceDistance: pose.s - track.totalLength,
    rank: spec.gridSlot + 1,
    finished: false,
    finishRank: 0,
    finishTime: 0,
    lapStartTime: 0,
    bestLapTime: Infinity,
    wantShortcut: false,
    shortcutDecidedLap: 0,
  };
}

function createRingBuffer(size, factory) {
  const items = [];
  for (let i = 0; i < size; i += 1) items.push(factory());
  return { items, head: 0, size };
}

function pushRing(buf, assignFn) {
  const slot = buf.items[buf.head];
  buf.head = (buf.head + 1) % buf.size;
  assignFn(slot);
}

function spawnParticle(state, x, y, vx, vy, color, size, life) {
  pushRing(state.particles, (p) => {
    p.active = true;
    p.x = x;
    p.y = y;
    p.vx = vx;
    p.vy = vy;
    p.color = color;
    p.size = size;
    p.life = life;
    p.maxLife = life;
    p.ring = false;
  });
}

function spawnRingWave(state, x, y, color, size, life) {
  pushRing(state.particles, (p) => {
    p.active = true;
    p.x = x;
    p.y = y;
    p.vx = 0;
    p.vy = 0;
    p.color = color;
    p.size = size;
    p.life = life;
    p.maxLife = life;
    p.ring = true;
  });
}

function spawnSkid(state, x1, y1, x2, y2, alpha) {
  pushRing(state.skids, (s) => {
    s.active = true;
    s.x1 = x1;
    s.y1 = y1;
    s.x2 = x2;
    s.y2 = y2;
    s.alpha = alpha;
  });
}

export function createRaceState(seed = 7) {
  const track = buildCometTrack();
  const state = {
    seed: seed >>> 0,
    rng: createSeededRng(seed),
    track,
    aiProfiles: createAiProfiles(),
    phase: PHASE_TITLE,
    prevPhase: PHASE_TITLE,
    countdownTimer: 0,
    goBannerTimer: 0,
    raceTime: 0,
    attractTime: 0,
    finishedCount: 0,
    playerWon: false,
    karts: [],
    items: createItemSystem(track),
    camera: {
      x: 1125,
      y: 715,
      zoom: 0.54,
      lookX: 0,
      lookY: 0,
    },
    skids: createRingBuffer(MAX_SKIDS, () => ({
      active: false,
      x1: 0,
      y1: 0,
      x2: 0,
      y2: 0,
      alpha: 0,
    })),
    particles: createRingBuffer(MAX_PARTICLES, () => ({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      color: '#FFFFFF',
      size: 4,
      life: 0,
      maxLife: 1,
      ring: false,
    })),
    events: [],
    lastCountdownStep: 4,
  };

  resetRace(state, seed, PHASE_TITLE);
  return state;
}

export function resetRace(state, seed = state.seed, startPhase = PHASE_GRID) {
  state.seed = seed >>> 0;
  state.rng = createSeededRng(state.seed);
  state.phase = startPhase;
  state.prevPhase = startPhase;
  state.countdownTimer = startPhase === PHASE_GRID ? COUNTDOWN_SECONDS : 0;
  state.goBannerTimer = 0;
  state.raceTime = 0;
  state.attractTime = 0;
  state.finishedCount = 0;
  state.playerWon = false;
  state.lastCountdownStep = 4;
  state.events.length = 0;

  state.karts = KART_ROSTER.map((spec) => createKart(spec, state.track));
  state.items = createItemSystem(state.track);

  for (let i = 0; i < state.skids.items.length; i += 1) {
    state.skids.items[i].active = false;
  }
  for (let i = 0; i < state.particles.items.length; i += 1) {
    state.particles.items[i].active = false;
  }

  if (startPhase === PHASE_TITLE) {
    // Space karts around the loop for live attract mode
    const L = state.track.totalLength;
    for (let i = 0; i < state.karts.length; i += 1) {
      const k = state.karts[i];
      const s = ((0.88 + i * 0.03) % 1) * L;
      const pose = queryTrackSurface(state.track, 0, 0);
      void pose;
      const idx = Math.floor((s / L) * state.track.samples.length) % state.track.samples.length;
      const sample = state.track.samples[idx];
      const lat = i % 2 === 0 ? -24 : 24;
      k.x = sample.x + sample.nx * lat;
      k.y = sample.y + sample.ny * lat;
      k.angle = sample.angle;
      k.vx = sample.tx * 290;
      k.vy = sample.ty * 290;
      k.speed = 290;
      k.startedLap1 = true;
      k.trackInfo = queryTrackSurface(state.track, k.x, k.y);
      k.prevS = k.trackInfo.effectiveS;
    }
    state.camera.x = 1125;
    state.camera.y = 715;
    state.camera.zoom = 0.54;
    state.camera.lookX = 0;
    state.camera.lookY = 0;
  } else {
    const p = state.karts[0];
    state.camera.x = p.x + 85;
    state.camera.y = p.y - 10;
    state.camera.zoom = 1.06;
    state.camera.lookX = 0;
    state.camera.lookY = 0;
  }
}

function updateLapAndDistance(state, kart) {
  const L = state.track.totalLength;
  const s = kart.trackInfo.effectiveS;
  const prevS = kart.prevS;

  if (!kart.startedLap1) {
    if (s < 0.25 * L && prevS > 0.75 * L) {
      kart.startedLap1 = true;
      kart.lapStartTime = state.raceTime;
    } else {
      kart.raceDistance = s > 0.75 * L ? s - L : s;
      kart.prevS = s;
      return;
    }
  }

  if (!kart.finished) {
    if (kart.nextCheckpoint < state.track.checkpoints.length) {
      const cpS = state.track.checkpoints[kart.nextCheckpoint];
      if (s >= cpS && s <= cpS + 0.22 * L) {
        kart.nextCheckpoint += 1;
      }
    }

    if (
      prevS > 0.8 * L &&
      s < 0.2 * L &&
      kart.nextCheckpoint === state.track.checkpoints.length
    ) {
      const lapSplit = state.raceTime - kart.lapStartTime;
      if (lapSplit < kart.bestLapTime) kart.bestLapTime = lapSplit;
      kart.lapStartTime = state.raceTime;
      kart.nextCheckpoint = 0;

      if (kart.lap < TOTAL_LAPS) {
        kart.lap += 1;
        if (kart.isPlayer) {
          state.events.push({
            type: kart.lap === TOTAL_LAPS ? 'finalLap' : 'lap',
            kart,
          });
        }
      } else {
        kart.finished = true;
        kart.finishTime = state.raceTime;
        state.finishedCount += 1;
        kart.finishRank = state.finishedCount;
        state.events.push({ type: 'finish', kart });

        if (kart.isPlayer && state.phase === PHASE_RACE) {
          state.phase = PHASE_FINISH;
          state.playerWon = kart.finishRank === 1;
          // Estimate finish times for AI karts still on track
          const totalRaceDist = TOTAL_LAPS * L;
          const remaining = state.karts
            .filter((k) => !k.finished)
            .sort((a, b) => b.raceDistance - a.raceDistance);
          for (let i = 0; i < remaining.length; i += 1) {
            const k = remaining[i];
            const remDist = Math.max(40, totalRaceDist - k.raceDistance);
            k.finishRank = state.finishedCount + i + 1;
            k.finishTime = state.raceTime + remDist / 320;
          }
          // Celebration confetti burst
          for (let c = 0; c < 48; c += 1) {
            const ang = state.rng.range(0, Math.PI * 2);
            const spd = state.rng.range(80, 290);
            const colors = ['#FF4D2E', '#00D4FF', '#FFD000', '#2EE57D', '#F8FAFC'];
            spawnParticle(
              state,
              kart.x,
              kart.y,
              Math.cos(ang) * spd,
              Math.sin(ang) * spd,
              colors[c % colors.length],
              state.rng.range(4, 7),
              state.rng.range(0.8, 1.5),
            );
          }
        }
      }
    }
  }

  if (kart.finished) {
    kart.raceDistance = TOTAL_LAPS * L + (s < 0.5 * L ? s : 0);
    kart.prevS = s;
    return;
  }

  if (kart.nextCheckpoint === 0 && s > 0.8 * L) {
    kart.raceDistance = (kart.lap - 1) * L + (s - L);
  } else {
    kart.raceDistance = (kart.lap - 1) * L + s;
  }
  kart.prevS = s;
}

function updateStandings(state) {
  const ordered = state.karts.slice().sort((a, b) => {
    if (a.finished && b.finished) return a.finishRank - b.finishRank;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.raceDistance - a.raceDistance;
  });
  for (let i = 0; i < ordered.length; i += 1) {
    ordered[i].rank = i + 1;
  }
}

function emitKartEffects(state, kart, prevX, prevY) {
  const fx = Math.cos(kart.angle + kart.visualSlipAngle);
  const fy = Math.sin(kart.angle + kart.visualSlipAngle);
  const rx = -fy;
  const ry = fx;
  const backX = kart.x - fx * 22;
  const backY = kart.y - fy * 22;

  if (kart.driftDir !== 0) {
    const prevFx = Math.cos(kart.angle);
    const prevFy = Math.sin(kart.angle);
    const prevRx = -prevFy;
    const prevRy = prevFx;
    const pBackX = prevX - prevFx * 22;
    const pBackY = prevY - prevFy * 22;
    spawnSkid(state, pBackX + prevRx * 11, pBackY + prevRy * 11, backX + rx * 11, backY + ry * 11, 0.45);
    spawnSkid(state, pBackX - prevRx * 11, pBackY - prevRy * 11, backX - rx * 11, backY - ry * 11, 0.45);

    if (kart.driftCharge >= DRIFT.tier1Charge) {
      const sparkColor =
        kart.driftCharge >= DRIFT.tier2Charge ? '#FFB703' : '#38BDF8';
      const ang = kart.angle + Math.PI + state.rng.range(-0.6, 0.6);
      const spd = state.rng.range(70, 150);
      spawnParticle(
        state,
        backX + rx * kart.driftDir * 12,
        backY + ry * kart.driftDir * 12,
        Math.cos(ang) * spd,
        Math.sin(ang) * spd,
        sparkColor,
        kart.driftCharge >= DRIFT.tier2Charge ? 4.5 : 3.5,
        0.24,
      );
    }
  }

  if (kart.boostTimer > 0) {
    const ang = kart.angle + Math.PI + state.rng.range(-0.25, 0.25);
    const spd = state.rng.range(90, 180);
    spawnParticle(
      state,
      backX,
      backY,
      Math.cos(ang) * spd,
      Math.sin(ang) * spd,
      state.rng.next() < 0.5 ? '#FFB703' : '#F8FAFC',
      state.rng.range(4, 7),
      0.22,
    );
  } else if (kart.surface === SURFACE_OFFROAD && Math.abs(kart.speed) > 90 && state.rng.next() < 0.45) {
    spawnParticle(
      state,
      backX + state.rng.range(-10, 10),
      backY + state.rng.range(-10, 10),
      state.rng.range(-30, 30),
      state.rng.range(-30, 30),
      '#C29568',
      state.rng.range(4, 7),
      0.32,
    );
  }
}

function stepParticles(state, dt) {
  for (let i = 0; i < state.particles.items.length; i += 1) {
    const p = state.particles.items[i];
    if (!p.active) continue;
    p.life -= dt;
    if (p.life <= 0) {
      p.active = false;
      continue;
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= Math.exp(-3 * dt);
    p.vy *= Math.exp(-3 * dt);
  }
}

function updateCamera(state, dt) {
  if (state.phase === PHASE_TITLE) {
    state.camera.x = 1125;
    state.camera.y = 715;
    state.camera.zoom = 0.54;
    return;
  }
  const p = state.karts[0];
  if (state.phase === PHASE_GRID) {
    let sumX = 0;
    let sumY = 0;
    for (let i = 0; i < state.karts.length; i += 1) {
      sumX += state.karts[i].x;
      sumY += state.karts[i].y;
    }
    const count = state.karts.length || 1;
    const targetX = sumX / count + Math.cos(p.angle) * 60;
    const targetY = sumY / count + Math.sin(p.angle) * 60;
    state.camera.x += (targetX - state.camera.x) * Math.min(1, 8 * dt);
    state.camera.y += (targetY - state.camera.y) * Math.min(1, 8 * dt);
    state.camera.zoom += (1.3 - state.camera.zoom) * Math.min(1, 6 * dt);
    return;
  }

  const speedNorm = Math.min(1, Math.abs(p.speed) / 360);
  const desiredLookX = Math.cos(p.angle) * 65 * speedNorm;
  const desiredLookY = Math.sin(p.angle) * 65 * speedNorm;
  state.camera.lookX += (desiredLookX - state.camera.lookX) * Math.min(1, 6 * dt);
  state.camera.lookY += (desiredLookY - state.camera.lookY) * Math.min(1, 6 * dt);

  const targetZoom = p.boostTimer > 0 ? 0.94 : 1.0;
  state.camera.zoom += (targetZoom - state.camera.zoom) * Math.min(1, 6 * dt);

  const targetX = p.x + state.camera.lookX;
  const targetY = p.y + state.camera.lookY;
  state.camera.x += (targetX - state.camera.x) * Math.min(1, 10 * dt);
  state.camera.y += (targetY - state.camera.y) * Math.min(1, 10 * dt);
}

export function stepRace(state, playerControls, dt = SIM_STEP, aiOverrides = null) {
  state.events.length = 0;
  if (state.phase === PHASE_PAUSED) return state.events;

  stepParticles(state, dt);

  if (state.phase === PHASE_GRID) {
    state.countdownTimer = Math.max(0, state.countdownTimer - dt);
    const stepIdx =
      state.countdownTimer > 2.2
        ? 3
        : state.countdownTimer > 1.2
          ? 2
          : state.countdownTimer > 0.2
            ? 1
            : 0;
    if (stepIdx !== state.lastCountdownStep) {
      state.lastCountdownStep = stepIdx;
      state.events.push({ type: stepIdx === 0 ? 'go' : 'countdown', value: stepIdx });
    }
    if (state.countdownTimer <= 0) {
      state.phase = PHASE_RACE;
      state.goBannerTimer = 0.6;
    }
    updateCamera(state, dt);
    return state.events;
  }

  if (state.phase === PHASE_TITLE) {
    state.attractTime += dt;
  } else if (state.phase === PHASE_RACE) {
    state.raceTime += dt;
    if (state.goBannerTimer > 0) {
      state.goBannerTimer = Math.max(0, state.goBannerTimer - dt);
    }
  } else if (state.phase === PHASE_FINISH) {
    state.raceTime += dt;
  }

  const emitItemEvent = (type, kart, target) => {
    state.events.push({ type, kart, target });
    if (type === 'boost') {
      spawnRingWave(state, kart.x, kart.y, '#FFB703', 42, 0.35);
    } else if (type === 'hit') {
      spawnRingWave(state, kart.x, kart.y, '#FF3B9A', 46, 0.4);
    }
  };

  for (let i = 0; i < state.karts.length; i += 1) {
    const kart = state.karts[i];
    let controls;
    if (state.phase === PHASE_TITLE) {
      controls = computeAutopilotControls(state, kart, 'attract');
    } else if (kart.isPlayer && state.phase === PHASE_RACE) {
      controls = playerControls;
    } else if (kart.isPlayer && state.phase === PHASE_FINISH) {
      controls = computeAutopilotControls(state, kart, 'attract');
    } else {
      const override = aiOverrides && aiOverrides[kart.id];
      controls =
        override ??
        computeAiControls(state, kart, state.aiProfiles[kart.id], state.rng);
    }

    if (controls.useItem && state.phase === PHASE_RACE) {
      useKartItem(state.items, kart, state.track, emitItemEvent);
    }

    const prevX = kart.x;
    const prevY = kart.y;
    const physRes = stepKartPhysics(kart, controls, state.track, dt);
    if (physRes.driftReleaseTier > 0) {
      spawnRingWave(
        state,
        kart.x,
        kart.y,
        physRes.driftReleaseTier === 2 ? '#FFB703' : '#38BDF8',
        physRes.driftReleaseTier === 2 ? 40 : 30,
        0.3,
      );
      state.events.push({ type: 'boost', kart, tier: physRes.driftReleaseTier });
    }
    emitKartEffects(state, kart, prevX, prevY);
  }

  resolveKartCollisions(state.karts);

  if (state.phase === PHASE_RACE || state.phase === PHASE_FINISH) {
    stepItems(state.items, state.karts, state.track, state.rng, dt, emitItemEvent);
    for (let i = 0; i < state.karts.length; i += 1) {
      updateLapAndDistance(state, state.karts[i]);
    }
    updateStandings(state);
  }

  updateCamera(state, dt);
  return state.events;
}
