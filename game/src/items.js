/**
 * Respawning item box rows, rank-weighted comeback roulette, and 3 readable
 * items (TURBO, OIL, BOLT) with hazards, spline-guided projectiles, and telegraphs.
 */
import { ITEMS, KART_DIMS } from './constants.js';
import { applyKartBoost, triggerKartSpin } from './physics.js';
import { sampleMainSpline } from './track.js';

export const ITEM_NONE = 'none';
export const ITEM_TURBO = 'turbo';
export const ITEM_OIL = 'oil';
export const ITEM_BOLT = 'bolt';

function rollItemForRank(rank, rng) {
  const odds = ITEMS.oddsByRank[rank] ?? ITEMS.oddsByRank[2];
  const r = rng.next();
  if (r < odds.oil) return ITEM_OIL;
  if (r < odds.oil + odds.turbo) return ITEM_TURBO;
  return ITEM_BOLT;
}

export function createItemSystem(track) {
  const boxes = track.itemSpawns.map((spawn) => ({
    id: spawn.id,
    row: spawn.row,
    s: spawn.s,
    lateral: spawn.lateral,
    x: spawn.x,
    y: spawn.y,
    active: true,
    respawnTimer: 0,
  }));

  const oils = [];
  for (let i = 0; i < ITEMS.oilPoolMax; i += 1) {
    oils.push({
      active: false,
      x: 0,
      y: 0,
      radius: ITEMS.oilRadius,
      ownerId: -1,
      graceTimer: 0,
      ttl: 0,
    });
  }

  const bolts = [];
  for (let i = 0; i < ITEMS.boltPoolMax; i += 1) {
    bolts.push({
      active: false,
      x: 0,
      y: 0,
      s: 0,
      lateral: 0,
      angle: 0,
      ownerId: -1,
      ttl: 0,
      targetId: -1,
      telegraphDist: Infinity,
    });
  }

  return { boxes, oils, bolts };
}

function allocSlot(pool) {
  let oldest = pool[0];
  for (let i = 0; i < pool.length; i += 1) {
    if (!pool[i].active) return pool[i];
    if (pool[i].ttl < oldest.ttl) oldest = pool[i];
  }
  return oldest;
}

export function useKartItem(itemSys, kart, track, emitEvent) {
  if (kart.heldItem === ITEM_NONE || kart.rouletteTimer > 0 || kart.spinTimer > 0) {
    return false;
  }
  const item = kart.heldItem;
  kart.heldItem = ITEM_NONE;

  if (item === ITEM_TURBO) {
    applyKartBoost(kart, ITEMS.turboTime, ITEMS.turboPower);
    if (emitEvent) emitEvent('boost', kart);
    return true;
  }

  if (item === ITEM_OIL) {
    const slot = allocSlot(itemSys.oils);
    slot.active = true;
    slot.x = kart.x - Math.cos(kart.angle) * ITEMS.oilDropOffset;
    slot.y = kart.y - Math.sin(kart.angle) * ITEMS.oilDropOffset;
    slot.radius = ITEMS.oilRadius;
    slot.ownerId = kart.id;
    slot.graceTimer = ITEMS.oilOwnerGrace;
    slot.ttl = ITEMS.oilLifetime;
    if (emitEvent) emitEvent('oilDrop', kart);
    return true;
  }

  if (item === ITEM_BOLT) {
    const slot = allocSlot(itemSys.bolts);
    const L = track.totalLength;
    const startS = (kart.trackInfo.mainS + ITEMS.boltSpawnAhead) % L;
    const pose = sampleMainSpline(track, startS);
    const lat = Math.max(-72, Math.min(72, kart.trackInfo.mainSigned));
    slot.active = true;
    slot.s = startS;
    slot.lateral = lat;
    slot.x = pose.x + pose.nx * lat;
    slot.y = pose.y + pose.ny * lat;
    slot.angle = pose.angle;
    slot.ownerId = kart.id;
    slot.ttl = ITEMS.boltLifetime;
    slot.targetId = -1;
    slot.telegraphDist = Infinity;
    if (emitEvent) emitEvent('boltFire', kart);
    return true;
  }

  return false;
}

export function stepItems(itemSys, karts, track, rng, dt, emitEvent) {
  const L = track.totalLength;

  // Respawn & pickup item boxes
  for (let i = 0; i < itemSys.boxes.length; i += 1) {
    const box = itemSys.boxes[i];
    if (!box.active) {
      box.respawnTimer -= dt;
      if (box.respawnTimer <= 0) {
        box.active = true;
        box.respawnTimer = 0;
      }
      continue;
    }
    for (let k = 0; k < karts.length; k += 1) {
      const kart = karts[k];
      if (kart.finished) continue;
      const dist = Math.hypot(kart.x - box.x, kart.y - box.y);
      if (dist <= ITEMS.boxPickupRadius) {
        box.active = false;
        box.respawnTimer = ITEMS.boxRespawnTime;
        if (kart.heldItem === ITEM_NONE && kart.rouletteTimer <= 0) {
          kart.heldItem = rollItemForRank(kart.rank, rng);
          kart.rouletteTimer = ITEMS.rouletteDuration;
        }
        if (emitEvent) emitEvent('pickup', kart, box);
        break;
      }
    }
  }

  // Roulette timers
  for (let k = 0; k < karts.length; k += 1) {
    if (karts[k].rouletteTimer > 0) {
      karts[k].rouletteTimer = Math.max(0, karts[k].rouletteTimer - dt);
    }
  }

  // Oil slicks
  for (let i = 0; i < itemSys.oils.length; i += 1) {
    const oil = itemSys.oils[i];
    if (!oil.active) continue;
    if (oil.graceTimer > 0) oil.graceTimer = Math.max(0, oil.graceTimer - dt);
    oil.ttl -= dt;
    if (oil.ttl <= 0) {
      oil.active = false;
      continue;
    }
    for (let k = 0; k < karts.length; k += 1) {
      const kart = karts[k];
      if (kart.id === oil.ownerId && oil.graceTimer > 0) continue;
      if (kart.invulnTimer > 0 || kart.spinTimer > 0) continue;
      const dist = Math.hypot(kart.x - oil.x, kart.y - oil.y);
      if (dist <= oil.radius + KART_DIMS.collisionRadius * 0.45) {
        oil.active = false;
        if (triggerKartSpin(kart) && emitEvent) {
          emitEvent('hit', kart, oil);
        }
        break;
      }
    }
  }

  // Comet Bolt projectiles
  for (let i = 0; i < itemSys.bolts.length; i += 1) {
    const bolt = itemSys.bolts[i];
    if (!bolt.active) continue;
    bolt.ttl -= dt;
    if (bolt.ttl <= 0) {
      bolt.active = false;
      continue;
    }

    bolt.s = (bolt.s + ITEMS.boltSpeed * dt) % L;

    let target = null;
    let bestFwd = Infinity;
    for (let k = 0; k < karts.length; k += 1) {
      const kart = karts[k];
      if (kart.id === bolt.ownerId || kart.finished || kart.invulnTimer > 0) continue;
      const fwd = ((kart.trackInfo.mainS - bolt.s) % L + L) % L;
      if (fwd <= ITEMS.boltHomeRange && fwd < bestFwd) {
        bestFwd = fwd;
        target = kart;
      }
    }

    bolt.targetId = target ? target.id : -1;
    bolt.telegraphDist = target ? bestFwd : Infinity;

    const desiredLat = target ? Math.max(-74, Math.min(74, target.trackInfo.mainSigned)) : 0;
    const latStep = 180 * dt;
    if (Math.abs(desiredLat - bolt.lateral) <= latStep) {
      bolt.lateral = desiredLat;
    } else {
      bolt.lateral += Math.sign(desiredLat - bolt.lateral) * latStep;
    }

    const pose = sampleMainSpline(track, bolt.s);
    bolt.x = pose.x + pose.nx * bolt.lateral;
    bolt.y = pose.y + pose.ny * bolt.lateral;
    bolt.angle = pose.angle;

    for (let k = 0; k < karts.length; k += 1) {
      const kart = karts[k];
      if (kart.id === bolt.ownerId || kart.invulnTimer > 0 || kart.spinTimer > 0) continue;
      const dist = Math.hypot(kart.x - bolt.x, kart.y - bolt.y);
      if (dist <= ITEMS.boltHitRadius + KART_DIMS.collisionRadius * 0.45) {
        bolt.active = false;
        if (triggerKartSpin(kart) && emitEvent) {
          emitEvent('hit', kart, bolt);
        }
        break;
      }
    }
  }
}
