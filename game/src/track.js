/**
 * Closed-loop Catmull-Rom circuit geometry, narrow Comet Shortcut causeway,
 * off-road dust aprons, starting grid poses, and tube-union SDF queries.
 */
import {
  CHECKPOINTS,
  DUST_APRONS,
  ITEM_LATERAL_OFFSETS,
  ITEM_ROW_FRACTIONS,
  MAIN_CONTROL_POINTS,
  SHORTCUT_CONTROL_POINTS,
  TRACK_DIMS,
} from './constants.js';

export const SURFACE_ASPHALT = 'asphalt';
export const SURFACE_SHORTCUT = 'shortcut';
export const SURFACE_OFFROAD = 'offroad';

function catmullRomPoint(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  const x =
    0.5 *
    (2 * p1[0] +
      (-p0[0] + p2[0]) * t +
      (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
      (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
  const y =
    0.5 *
    (2 * p1[1] +
      (-p0[1] + p2[1]) * t +
      (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
      (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
  return [x, y];
}

function resamplePolyline(raw, targetCount, closed) {
  const segCount = closed ? raw.length : raw.length - 1;
  const cum = new Float64Array(segCount + 1);
  for (let i = 0; i < segCount; i += 1) {
    const a = raw[i];
    const b = raw[(i + 1) % raw.length];
    cum[i + 1] = cum[i] + Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  const totalLength = cum[segCount];
  const samples = [];
  let idx = 0;
  for (let k = 0; k < targetCount; k += 1) {
    const dist = closed ? (k / targetCount) * totalLength : (k / (targetCount - 1)) * totalLength;
    while (idx < segCount - 1 && cum[idx + 1] < dist) idx += 1;
    const span = cum[idx + 1] - cum[idx] || 1;
    const frac = (dist - cum[idx]) / span;
    const a = raw[idx];
    const b = raw[(idx + 1) % raw.length];
    samples.push({
      x: a[0] + (b[0] - a[0]) * frac,
      y: a[1] + (b[1] - a[1]) * frac,
      s: dist,
      tx: 1,
      ty: 0,
      nx: 0,
      ny: 1,
      angle: 0,
    });
  }
  for (let k = 0; k < targetCount; k += 1) {
    const prev = closed ? samples[(k - 1 + targetCount) % targetCount] : samples[Math.max(0, k - 1)];
    const next = closed ? samples[(k + 1) % targetCount] : samples[Math.min(targetCount - 1, k + 1)];
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    const tx = dx / len;
    const ty = dy / len;
    samples[k].tx = tx;
    samples[k].ty = ty;
    samples[k].nx = -ty;
    samples[k].ny = tx;
    samples[k].angle = Math.atan2(ty, tx);
  }
  return { samples, totalLength };
}

function buildClosedSpline(controlPoints, sampleCount) {
  const raw = [];
  const n = controlPoints.length;
  const sub = 40;
  for (let i = 0; i < n; i += 1) {
    const p0 = controlPoints[(i - 1 + n) % n];
    const p1 = controlPoints[i];
    const p2 = controlPoints[(i + 1) % n];
    const p3 = controlPoints[(i + 2) % n];
    for (let j = 0; j < sub; j += 1) {
      raw.push(catmullRomPoint(p0, p1, p2, p3, j / sub));
    }
  }
  return resamplePolyline(raw, sampleCount, true);
}

function buildOpenSpline(controlPoints, sampleCount) {
  const n = controlPoints.length;
  const first = controlPoints[0];
  const second = controlPoints[1];
  const penult = controlPoints[n - 2];
  const last = controlPoints[n - 1];
  const padded = [
    [2 * first[0] - second[0], 2 * first[1] - second[1]],
    ...controlPoints,
    [2 * last[0] - penult[0], 2 * last[1] - penult[1]],
  ];
  const raw = [];
  const sub = 24;
  for (let i = 1; i < padded.length - 2; i += 1) {
    for (let j = 0; j < sub; j += 1) {
      raw.push(catmullRomPoint(padded[i - 1], padded[i], padded[i + 1], padded[i + 2], j / sub));
    }
  }
  raw.push(last);
  return resamplePolyline(raw, sampleCount, false);
}

export function sampleMainSpline(track, s) {
  const L = track.totalLength;
  const wrapped = ((s % L) + L) % L;
  const samples = track.samples;
  const n = samples.length;
  const exactIdx = (wrapped / L) * n;
  const i0 = Math.floor(exactIdx) % n;
  const i1 = (i0 + 1) % n;
  const frac = exactIdx - Math.floor(exactIdx);
  const a = samples[i0];
  const b = samples[i1];
  const x = a.x + (b.x - a.x) * frac;
  const y = a.y + (b.y - a.y) * frac;
  const tx = a.tx + (b.tx - a.tx) * frac;
  const ty = a.ty + (b.ty - a.ty) * frac;
  const tLen = Math.hypot(tx, ty) || 1;
  const ux = tx / tLen;
  const uy = ty / tLen;
  return {
    s: wrapped,
    x,
    y,
    tx: ux,
    ty: uy,
    nx: -uy,
    ny: ux,
    angle: Math.atan2(uy, ux),
  };
}

export function sampleShortcutSpline(track, tFrac) {
  const clamped = Math.max(0, Math.min(1, tFrac));
  const samples = track.shortcutSamples;
  const n = samples.length;
  const exact = clamped * (n - 1);
  const i0 = Math.min(n - 2, Math.floor(exact));
  const i1 = i0 + 1;
  const frac = exact - i0;
  const a = samples[i0];
  const b = samples[i1];
  const x = a.x + (b.x - a.x) * frac;
  const y = a.y + (b.y - a.y) * frac;
  const tx = a.tx + (b.tx - a.tx) * frac;
  const ty = a.ty + (b.ty - a.ty) * frac;
  const tLen = Math.hypot(tx, ty) || 1;
  const ux = tx / tLen;
  const uy = ty / tLen;
  return {
    t: clamped,
    s: track.shortcutEntryS + clamped * (track.shortcutExitS - track.shortcutEntryS),
    x,
    y,
    tx: ux,
    ty: uy,
    nx: -uy,
    ny: ux,
    angle: Math.atan2(uy, ux),
  };
}

function projectToSpline(samples, totalLength, x, y, closed) {
  const n = samples.length;
  let bestIdx = 0;
  let bestDistSq = Infinity;
  for (let i = 0; i < n; i += 1) {
    const dx = x - samples[i].x;
    const dy = y - samples[i].y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestDistSq) {
      bestDistSq = d2;
      bestIdx = i;
    }
  }

  let bestProj = null;
  const maxSeg = closed ? n : n - 1;
  for (let offset = -1; offset <= 0; offset += 1) {
    const i0 = closed ? (bestIdx + offset + n) % n : bestIdx + offset;
    if (!closed && (i0 < 0 || i0 >= maxSeg)) continue;
    const i1 = closed ? (i0 + 1) % n : i0 + 1;
    const a = samples[i0];
    const b = samples[i1];
    const sx = b.x - a.x;
    const sy = b.y - a.y;
    const segLenSq = sx * sx + sy * sy || 1;
    const u = Math.max(0, Math.min(1, ((x - a.x) * sx + (y - a.y) * sy) / segLenSq));
    const px = a.x + sx * u;
    const py = a.y + sy * u;
    const dx = x - px;
    const dy = y - py;
    const distSq = dx * dx + dy * dy;
    if (bestProj === null || distSq < bestProj.distSq) {
      const segLen = Math.sqrt(segLenSq);
      const tx = sx / segLen;
      const ty = sy / segLen;
      const nx = -ty;
      const ny = tx;
      const sVal = closed
        ? ((a.s + u * (totalLength / n)) % totalLength + totalLength) % totalLength
        : (i0 + u) / (n - 1);
      bestProj = {
        distSq,
        dist: Math.sqrt(distSq),
        px,
        py,
        tx,
        ty,
        nx,
        ny,
        signed: dx * nx + dy * ny,
        param: sVal,
      };
    }
  }
  return bestProj;
}

export function buildCometTrack() {
  const main = buildClosedSpline(MAIN_CONTROL_POINTS, TRACK_DIMS.mainSamples);
  const shortcut = buildOpenSpline(SHORTCUT_CONTROL_POINTS, TRACK_DIMS.shortcutSamples);

  const entryProj = projectToSpline(
    main.samples,
    main.totalLength,
    SHORTCUT_CONTROL_POINTS[0][0],
    SHORTCUT_CONTROL_POINTS[0][1],
    true,
  );
  const exitProj = projectToSpline(
    main.samples,
    main.totalLength,
    SHORTCUT_CONTROL_POINTS[SHORTCUT_CONTROL_POINTS.length - 1][0],
    SHORTCUT_CONTROL_POINTS[SHORTCUT_CONTROL_POINTS.length - 1][1],
    true,
  );

  const track = {
    samples: main.samples,
    totalLength: main.totalLength,
    shortcutSamples: shortcut.samples,
    shortcutLength: shortcut.totalLength,
    shortcutEntryS: entryProj.param,
    shortcutExitS: exitProj.param,
    checkpoints: CHECKPOINTS.map((frac) => frac * main.totalLength),
    itemSpawns: [],
  };

  for (let rowIdx = 0; rowIdx < ITEM_ROW_FRACTIONS.length; rowIdx += 1) {
    const pose = sampleMainSpline(track, ITEM_ROW_FRACTIONS[rowIdx] * main.totalLength);
    for (let colIdx = 0; colIdx < ITEM_LATERAL_OFFSETS.length; colIdx += 1) {
      const lat = ITEM_LATERAL_OFFSETS[colIdx];
      track.itemSpawns.push({
        id: rowIdx * ITEM_LATERAL_OFFSETS.length + colIdx,
        row: rowIdx,
        s: pose.s,
        lateral: lat,
        x: pose.x + pose.nx * lat,
        y: pose.y + pose.ny * lat,
      });
    }
  }

  return track;
}

export function getGridPose(track, slot) {
  const L = track.totalLength;
  const row = Math.floor(slot / 2);
  const col = slot % 2;
  const sOffset = 72 + row * 72 + col * 14;
  const lat = col === 0 ? -34 : 34;
  const pose = sampleMainSpline(track, L - sOffset);
  return {
    s: pose.s,
    lateral: lat,
    x: pose.x + pose.nx * lat,
    y: pose.y + pose.ny * lat,
    angle: pose.angle,
  };
}

export function queryTrackSurface(track, x, y) {
  const main = projectToSpline(track.samples, track.totalLength, x, y, true);
  const shortProj = projectToSpline(track.shortcutSamples, track.shortcutLength, x, y, false);

  const penMain = main.dist - TRACK_DIMS.wallHalfWidth;
  const penShort = shortProj.dist - TRACK_DIMS.shortcutWallHalfWidth;

  let hitWall = false;
  let clampX = x;
  let clampY = y;
  let wallNx = -main.nx;
  let wallNy = -main.ny;

  if (penMain > 0 && penShort > 0) {
    hitWall = true;
    const useMain = penMain <= penShort;
    const ref = useMain ? main : shortProj;
    const limit = useMain ? TRACK_DIMS.wallHalfWidth : TRACK_DIMS.shortcutWallHalfWidth;
    const dx = x - ref.px;
    const dy = y - ref.py;
    const d = ref.dist || 1;
    const ux = dx / d;
    const uy = dy / d;
    clampX = ref.px + ux * limit;
    clampY = ref.py + uy * limit;
    wallNx = -ux;
    wallNy = -uy;
  }

  const westBowlDist = Math.hypot(x - DUST_APRONS.westBowl.x, y - DUST_APRONS.westBowl.y);
  const inWestDust = westBowlDist <= DUST_APRONS.westBowl.radius && main.dist > TRACK_DIMS.roadHalfWidth - 12;

  let surface = SURFACE_OFFROAD;
  if (!inWestDust) {
    if (main.dist <= TRACK_DIMS.roadHalfWidth) {
      surface = SURFACE_ASPHALT;
    } else if (shortProj.dist <= TRACK_DIMS.shortcutHalfWidth) {
      surface = SURFACE_SHORTCUT;
    }
  }

  const onShortcut = shortProj.dist < main.dist && shortProj.dist <= TRACK_DIMS.shortcutWallHalfWidth;
  const effectiveS = onShortcut
    ? track.shortcutEntryS + shortProj.param * (track.shortcutExitS - track.shortcutEntryS)
    : main.param;

  return {
    surface,
    hitWall,
    clampX,
    clampY,
    wallNx,
    wallNy,
    effectiveS,
    mainS: main.param,
    mainDist: main.dist,
    mainSigned: main.signed,
    onShortcut,
    shortcutT: shortProj.param,
    inWestDust,
  };
}
