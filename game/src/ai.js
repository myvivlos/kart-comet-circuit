/**
 * AI racing-line navigation, corner drifting, Comet Shortcut decisions,
 * oil-slick dodging, tactical item usage, and deterministic autopilot modes.
 */
import { DRIFT, ITEMS } from './constants.js';
import { ITEM_BOLT, ITEM_NONE, ITEM_OIL, ITEM_TURBO } from './items.js';
import { sampleMainSpline, sampleShortcutSpline } from './track.js';

function normalizeAngle(a) {
  let v = a;
  while (v > Math.PI) v -= Math.PI * 2;
  while (v < -Math.PI) v += Math.PI * 2;
  return v;
}

export function createAiProfiles() {
  return {
    1: {
      baseSpeedScale: 0.98,
      apexBias: 0.85,
      shortcutChance: 0.55,
      driftThreshold: 0.4,
    },
    2: {
      baseSpeedScale: 0.96,
      apexBias: 0.55,
      shortcutChance: 0.35,
      driftThreshold: 0.44,
    },
    3: {
      baseSpeedScale: 0.94,
      apexBias: 0.3,
      shortcutChance: 0.2,
      driftThreshold: 0.48,
    },
  };
}

function chooseShortcutTarget(track, kart, aheadS, onShortcutWindow) {
  if (!onShortcutWindow) return null;
  const entryS = track.shortcutEntryS;
  const exitS = track.shortcutExitS;
  const span = exitS - entryS || 1;
  const tNow = Math.max(0, Math.min(1, (kart.trackInfo.effectiveS - entryS) / span));
  const tLook = Math.min(1, tNow + 165 / track.shortcutLength);
  if (tLook >= 0.98) {
    return sampleMainSpline(track, exitS + 110);
  }
  const p = sampleShortcutSpline(track, tLook);
  return { x: p.x, y: p.y, tx: p.tx, ty: p.ty, nx: p.nx, ny: p.ny };
}

function computeDesiredLateral(track, items, kart, aheadPose, apexBias, avoidOil) {
  const L = track.totalLength;
  const nextPose = sampleMainSpline(track, (aheadPose.s + 140) % L);
  const turnCurvature = normalizeAngle(nextPose.angle - aheadPose.angle);
  let targetLat = Math.max(-48, Math.min(48, turnCurvature * 58 * apexBias));

  const aheadFrac = aheadPose.s / L;
  if (aheadFrac > 0.71 && aheadFrac < 0.8 && kart.boostTimer <= 0) {
    targetLat = Math.max(-20, targetLat);
  }

  // Seek nearest active item box ahead when empty-handed
  if (kart.heldItem === ITEM_NONE && kart.rouletteTimer <= 0) {
    let bestBox = null;
    let bestScore = Infinity;
    for (let i = 0; i < items.boxes.length; i += 1) {
      const box = items.boxes[i];
      if (!box.active) continue;
      const fwd = ((box.s - kart.trackInfo.mainS) % L + L) % L;
      if (fwd > 30 && fwd < 360) {
        const latDiff = Math.abs(box.lateral - kart.trackInfo.mainSigned);
        const score = fwd + latDiff * 1.6;
        if (score < bestScore) {
          bestScore = score;
          bestBox = box;
        }
      }
    }
    if (bestBox) {
      targetLat = bestBox.lateral;
    }
  }

  // Dodge oil slicks ahead
  if (avoidOil) {
    for (let i = 0; i < items.oils.length; i += 1) {
      const oil = items.oils[i];
      if (!oil.active) continue;
      const dx = oil.x - kart.x;
      const dy = oil.y - kart.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 210) continue;
      const fx = Math.cos(kart.angle);
      const fy = Math.sin(kart.angle);
      const fwdProj = dx * fx + dy * fy;
      if (fwdProj > 15 && fwdProj < 200) {
        const latProj = dx * -fy + dy * fx;
        if (Math.abs(latProj) < 42) {
          targetLat = latProj >= 0 ? -54 : 54;
          break;
        }
      }
    }
  }

  return targetLat;
}

function shouldUseAiItem(state, kart, steerError) {
  if (kart.heldItem === ITEM_NONE || kart.rouletteTimer > 0 || kart.spinTimer > 0) {
    return false;
  }
  const L = state.track.totalLength;
  if (kart.heldItem === ITEM_TURBO) {
    return Math.abs(steerError) < 0.22 || kart.wantShortcut;
  }
  if (kart.heldItem === ITEM_OIL) {
    for (let i = 0; i < state.karts.length; i += 1) {
      const other = state.karts[i];
      if (other.id === kart.id) continue;
      const behind = ((kart.trackInfo.mainS - other.trackInfo.mainS) % L + L) % L;
      if (behind > 24 && behind < 240) return true;
    }
    return false;
  }
  if (kart.heldItem === ITEM_BOLT) {
    for (let i = 0; i < state.karts.length; i += 1) {
      const other = state.karts[i];
      if (other.id === kart.id || other.invulnTimer > 0) continue;
      const ahead = ((other.trackInfo.mainS - kart.trackInfo.mainS) % L + L) % L;
      if (ahead > 80 && ahead < 520) return true;
    }
  }
  return false;
}

export function computeAiControls(state, kart, profile, rng) {
  const track = state.track;
  const L = track.totalLength;
  const sFrac = kart.trackInfo.effectiveS / L;

  // Decide shortcut per lap near CP1 (before entry at 0.364)
  if (sFrac > 0.24 && sFrac < 0.33 && kart.shortcutDecidedLap !== kart.lap) {
    kart.shortcutDecidedLap = kart.lap;
    kart.wantShortcut =
      kart.heldItem === ITEM_TURBO || rng.next() < profile.shortcutChance;
  }
  if (sFrac > 0.68 || sFrac < 0.15) {
    kart.wantShortcut = false;
  }

  const inShortcutSpan =
    kart.wantShortcut &&
    sFrac >= track.shortcutEntryS / L - 0.03 &&
    sFrac <= track.shortcutExitS / L + 0.01;

  const lookDist = 175;
  const aheadS = (kart.trackInfo.effectiveS + lookDist) % L;
  const shortTarget = chooseShortcutTarget(track, kart, aheadS, inShortcutSpan);

  let tx;
  let ty;
  if (shortTarget) {
    tx = shortTarget.x;
    ty = shortTarget.y;
  } else {
    const aheadPose = sampleMainSpline(track, aheadS);
    const lat = computeDesiredLateral(
      track,
      state.items,
      kart,
      aheadPose,
      profile.apexBias,
      true,
    );
    tx = aheadPose.x + aheadPose.nx * lat;
    ty = aheadPose.y + aheadPose.ny * lat;
  }

  const desiredAngle = Math.atan2(ty - kart.y, tx - kart.x);
  const angleErr = normalizeAngle(desiredAngle - kart.angle);
  const steer = Math.max(-1, Math.min(1, angleErr / 0.55));

  // Fair comeback pacing relative to player
  const player = state.karts[0];
  const distGap = player.raceDistance - kart.raceDistance;
  const comeback = Math.max(-0.05, Math.min(0.035, distGap / 1800));
  const throttle = Math.max(0.75, Math.min(1, profile.baseSpeedScale + comeback));

  const offCenterDanger =
    !inShortcutSpan && kart.trackInfo.mainDist > 68;
  const farAhead = sampleMainSpline(track, (kart.trackInfo.effectiveS + 230) % L);
  const curPose = sampleMainSpline(track, kart.trackInfo.effectiveS);
  const cornerSharpness = Math.abs(normalizeAngle(farAhead.angle - curPose.angle));
  const enterDrift =
    !offCenterDanger &&
    cornerSharpness > profile.driftThreshold &&
    Math.abs(angleErr) > 0.1 &&
    kart.speed > 215;
  const nearTier1 =
    kart.driftCharge >= 0.42 && kart.driftCharge < DRIFT.tier1Charge + 0.03;
  const keepDrift =
    !offCenterDanger &&
    kart.driftDir !== 0 &&
    (cornerSharpness > 0.24 || (nearTier1 && cornerSharpness > 0.14)) &&
    kart.speed > 180 &&
    kart.driftDir * angleErr > -0.25 &&
    !(kart.driftCharge >= DRIFT.tier1Charge && cornerSharpness < 0.32);
  const drift = !inShortcutSpan && (enterDrift || keepDrift);

  return {
    throttle,
    brake: 0,
    steer,
    drift,
    useItem: shouldUseAiItem(state, kart, angleErr),
  };
}

export function computeAutopilotControls(state, kart, mode, holdItemUntilTime = -1) {
  const track = state.track;
  const L = track.totalLength;
  const sFrac = kart.trackInfo.effectiveS / L;

  if (mode === 'lose') {
    const aheadPose = sampleMainSpline(track, (kart.trackInfo.effectiveS + 170) % L);
    const angleErr = normalizeAngle(
      Math.atan2(aheadPose.y - kart.y, aheadPose.x - kart.x) - kart.angle,
    );
    return {
      throttle: 0.76,
      brake: 0,
      steer: Math.max(-1, Math.min(1, angleErr / 0.65)),
      drift: false,
      useItem: false,
    };
  }

  // Skilled 'win' or brisk 'attract' autopilot
  if (sFrac > 0.24 && sFrac < 0.34) {
    kart.wantShortcut = true;
  } else if (sFrac > 0.68 || sFrac < 0.15) {
    kart.wantShortcut = false;
  }

  const inShortcutSpan =
    kart.wantShortcut &&
    sFrac >= track.shortcutEntryS / L - 0.03 &&
    sFrac <= track.shortcutExitS / L + 0.01;

  const aheadS = (kart.trackInfo.effectiveS + 175) % L;
  const shortTarget = chooseShortcutTarget(track, kart, aheadS, inShortcutSpan);

  let tx;
  let ty;
  if (shortTarget) {
    tx = shortTarget.x;
    ty = shortTarget.y;
  } else {
    const aheadPose = sampleMainSpline(track, aheadS);
    const lat = computeDesiredLateral(track, state.items, kart, aheadPose, 0.9, true);
    tx = aheadPose.x + aheadPose.nx * lat;
    ty = aheadPose.y + aheadPose.ny * lat;
  }

  const angleErr = normalizeAngle(Math.atan2(ty - kart.y, tx - kart.x) - kart.angle);
  const steer = Math.max(-1, Math.min(1, angleErr / 0.5));

  const offCenterDanger =
    !inShortcutSpan && kart.trackInfo.mainDist > 68;
  const farAhead = sampleMainSpline(track, (kart.trackInfo.effectiveS + 225) % L);
  const curPose = sampleMainSpline(track, kart.trackInfo.effectiveS);
  const cornerSharpness = Math.abs(normalizeAngle(farAhead.angle - curPose.angle));
  const enterDrift =
    !offCenterDanger &&
    cornerSharpness > 0.34 &&
    Math.abs(angleErr) > 0.08 &&
    kart.speed > 205;
  const nearTier1 =
    kart.driftCharge >= 0.42 && kart.driftCharge < DRIFT.tier1Charge + 0.03;
  const keepDrift =
    !offCenterDanger &&
    kart.driftDir !== 0 &&
    (cornerSharpness > 0.24 || (nearTier1 && cornerSharpness > 0.14)) &&
    kart.speed > 180 &&
    kart.driftDir * angleErr > -0.25 &&
    !(kart.driftCharge >= DRIFT.tier1Charge && cornerSharpness < 0.34);
  const drift = !inShortcutSpan && (enterDrift || keepDrift);

  const holdForShot =
    holdItemUntilTime > 0 && state.raceTime <= holdItemUntilTime + 0.1;

  const allowItem =
    !holdForShot &&
    shouldUseAiItem(state, kart, angleErr) &&
    (mode === 'win' || kart.heldItem !== ITEM_NONE);

  return {
    throttle: mode === 'win' ? 1.005 : 1.0,
    brake: 0,
    steer,
    drift,
    useItem: allowItem,
  };
}
