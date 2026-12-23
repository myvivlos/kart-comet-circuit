/**
 * Arcade kart physics: velocity decomposition, surface grip/drag,
 * intentional drift with 2-tier boost charge, readable boost surge,
 * exact single-rotation (2*PI) spin-out, wall bounce, and kart-to-kart bumps.
 */
import { DRIFT, KART_DIMS, PHYSICS } from './constants.js';
import {
  SURFACE_ASPHALT,
  SURFACE_OFFROAD,
  SURFACE_SHORTCUT,
  queryTrackSurface,
} from './track.js';

export function applyKartBoost(kart, duration, power) {
  kart.boostTimer = Math.max(kart.boostTimer, duration);
  kart.boostPower = Math.max(kart.boostPower, power);
  const fx = Math.cos(kart.angle);
  const fy = Math.sin(kart.angle);
  const minKick = PHYSICS.baseMaxSpeed + power * 0.45;
  const fwd = kart.vx * fx + kart.vy * fy;
  if (fwd < minKick) {
    const add = minKick - fwd;
    kart.vx += fx * add;
    kart.vy += fy * add;
  }
}

export function triggerKartSpin(kart) {
  if (kart.spinTimer > 0 || kart.invulnTimer > 0) return false;
  kart.spinDuration = PHYSICS.spinDuration;
  kart.spinTimer = PHYSICS.spinDuration;
  kart.invulnTimer = PHYSICS.invulnDuration;
  kart.spinDir = kart.id % 2 === 0 ? 1 : -1;
  kart.spinVisualAngle = 0;
  kart.driftDir = 0;
  kart.driftCharge = 0;
  kart.visualSlipAngle = 0;
  kart.boostTimer = 0;
  kart.boostPower = 0;
  kart.vx *= PHYSICS.spinSpeedKeep;
  kart.vy *= PHYSICS.spinSpeedKeep;
  return true;
}

function surfaceParams(surface, isBoosting) {
  if (surface === SURFACE_SHORTCUT) {
    return {
      maxMul: PHYSICS.shortcutMaxMul,
      latGrip: PHYSICS.shortcutLatGrip,
      drag: PHYSICS.shortcutDrag,
    };
  }
  if (surface === SURFACE_OFFROAD) {
    return {
      maxMul: isBoosting ? PHYSICS.asphaltMaxMul : PHYSICS.offroadMaxMul,
      latGrip: PHYSICS.offroadLatGrip,
      drag: isBoosting ? PHYSICS.asphaltDrag : PHYSICS.offroadDrag,
    };
  }
  return {
    maxMul: PHYSICS.asphaltMaxMul,
    latGrip: PHYSICS.asphaltLatGrip,
    drag: PHYSICS.asphaltDrag,
  };
}

export function stepKartPhysics(kart, controls, track, dt) {
  if (kart.invulnTimer > 0) kart.invulnTimer = Math.max(0, kart.invulnTimer - dt);
  if (kart.hopTimer > 0) kart.hopTimer = Math.max(0, kart.hopTimer - dt);
  if (kart.boostTimer > 0) {
    kart.boostTimer = Math.max(0, kart.boostTimer - dt);
    if (kart.boostTimer === 0) kart.boostPower = 0;
  }

  if (kart.spinTimer > 0) {
    kart.spinTimer = Math.max(0, kart.spinTimer - dt);
    const u = 1 - kart.spinTimer / kart.spinDuration;
    kart.spinVisualAngle = kart.spinDir * Math.PI * 2 * (1 - (1 - u) * (1 - u));
    if (kart.spinTimer === 0) kart.spinVisualAngle = 0;
  }

  const spinning = kart.spinTimer > 0;
  const eff = spinning
    ? { throttle: 0, brake: 0, steer: 0, drift: false }
    : controls;

  const before = queryTrackSurface(track, kart.x, kart.y);
  const surf = surfaceParams(before.surface, kart.boostTimer > 0);

  const fx0 = Math.cos(kart.angle);
  const fy0 = Math.sin(kart.angle);
  const fwd0 = kart.vx * fx0 + kart.vy * fy0;

  let driftReleaseTier = 0;
  let latGrip = surf.latGrip;

  if (
    eff.drift &&
    kart.driftDir === 0 &&
    fwd0 > DRIFT.minEntrySpeed &&
    Math.abs(eff.steer) > DRIFT.minEntrySteer &&
    !spinning
  ) {
    kart.driftDir = Math.sign(eff.steer);
    kart.hopTimer = DRIFT.hopDuration;
    kart.driftCharge = 0;
  }

  if (kart.driftDir !== 0) {
    if (eff.drift && fwd0 > DRIFT.minKeepSpeed && !spinning) {
      const align = eff.steer * kart.driftDir;
      const angVel = kart.driftDir * PHYSICS.turnRate * (0.74 + 0.66 * align);
      kart.angle += angVel * dt;
      kart.driftCharge += dt * (0.85 + 0.35 * Math.max(0, align));
      const targetSlip = kart.driftDir * DRIFT.visualSlip;
      kart.visualSlipAngle += (targetSlip - kart.visualSlipAngle) * Math.min(1, 12 * dt);
      latGrip = DRIFT.latGrip;
    } else {
      if (!spinning) {
        if (kart.driftCharge >= DRIFT.tier2Charge) {
          applyKartBoost(kart, DRIFT.superBoostTime, DRIFT.superBoostPower);
          driftReleaseTier = 2;
        } else if (kart.driftCharge >= DRIFT.tier1Charge) {
          applyKartBoost(kart, DRIFT.miniBoostTime, DRIFT.miniBoostPower);
          driftReleaseTier = 1;
        }
      }
      kart.driftDir = 0;
      kart.driftCharge = 0;
    }
  } else {
    kart.visualSlipAngle += (0 - kart.visualSlipAngle) * Math.min(1, 12 * dt);
    if (!spinning && Math.abs(eff.steer) > 0.01) {
      const speedFactor = Math.max(
        PHYSICS.minTurnFactor,
        Math.min(1, Math.abs(fwd0) / PHYSICS.turnRefSpeed),
      );
      const dirSign = fwd0 >= -10 ? 1 : -1;
      kart.angle += eff.steer * PHYSICS.turnRate * speedFactor * dirSign * dt;
    }
  }

  const fx = Math.cos(kart.angle);
  const fy = Math.sin(kart.angle);
  const rx = -fy;
  const ry = fx;

  let vFwd = kart.vx * fx + kart.vy * fy;
  let vLat = kart.vx * rx + kart.vy * ry;

  const maxSpeed =
    PHYSICS.baseMaxSpeed * surf.maxMul + (kart.boostTimer > 0 ? kart.boostPower : 0);

  if (kart.boostTimer > 0) {
    vFwd += PHYSICS.boostAccel * dt;
  } else if (eff.throttle > 0) {
    vFwd += eff.throttle * PHYSICS.accel * dt;
  }

  if (eff.brake > 0) {
    if (vFwd > 15) {
      vFwd -= eff.brake * PHYSICS.brakeDecel * dt;
    } else {
      vFwd -= eff.brake * PHYSICS.accel * 0.65 * dt;
    }
  }

  if (eff.throttle <= 0 && kart.boostTimer <= 0) {
    vFwd *= Math.exp(-surf.drag * dt);
  } else if (vFwd > maxSpeed) {
    vFwd = Math.max(maxSpeed, vFwd - surf.drag * 120 * dt);
  }

  if (vFwd > maxSpeed) vFwd = maxSpeed;
  if (vFwd < PHYSICS.maxReverse) vFwd = PHYSICS.maxReverse;

  vLat *= Math.exp(-latGrip * dt);

  kart.vx = fx * vFwd + rx * vLat;
  kart.vy = fy * vFwd + ry * vLat;
  kart.x += kart.vx * dt;
  kart.y += kart.vy * dt;
  kart.speed = vFwd;

  const after = queryTrackSurface(track, kart.x, kart.y);
  if (after.hitWall) {
    kart.x = after.clampX;
    kart.y = after.clampY;
    const vn = kart.vx * after.wallNx + kart.vy * after.wallNy;
    if (vn < 0) {
      const tx = -after.wallNy;
      const ty = after.wallNx;
      const vt = kart.vx * tx + kart.vy * ty;
      const vnNew = -vn * PHYSICS.wallBounce;
      const vtNew = vt * PHYSICS.wallTangentKeep;
      kart.vx = tx * vtNew + after.wallNx * vnNew;
      kart.vy = ty * vtNew + after.wallNy * vnNew;
    }
  }

  kart.surface = after.surface;
  kart.trackInfo = after;

  return {
    driftReleaseTier,
    hitWall: after.hitWall,
  };
}

export function resolveKartCollisions(karts) {
  const minDist = KART_DIMS.collisionRadius * 2;
  const count = karts.length;
  for (let i = 0; i < count; i += 1) {
    for (let j = i + 1; j < count; j += 1) {
      const a = karts[i];
      const b = karts[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      if (dist >= minDist) continue;
      const nx = dist > 0.0001 ? dx / dist : 1;
      const ny = dist > 0.0001 ? dy / dist : 0;
      const overlap = (minDist - dist) * 0.5;
      a.x -= nx * overlap;
      a.y -= ny * overlap;
      b.x += nx * overlap;
      b.y += ny * overlap;

      const rvx = b.vx - a.vx;
      const rvy = b.vy - a.vy;
      const vn = rvx * nx + rvy * ny;
      if (vn < 0) {
        const impulse = Math.min(
          PHYSICS.kartMaxImpulse,
          -(1 + PHYSICS.kartRestitution) * vn * 0.5,
        );
        a.vx -= impulse * nx;
        a.vy -= impulse * ny;
        b.vx += impulse * nx;
        b.vy += impulse * ny;
      }
    }
  }
}
