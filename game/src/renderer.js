/**
 * DPR-scaled letterboxed 1280x720 Canvas 2D renderer: overview & follow cameras,
 * comet-canyon circuit, shortcut causeway, lantern gate, detailed karts,
 * pre-hit item telegraphs, particles/skids, bold HUD, minimap, and screen cards.
 */
import {
  DRIFT,
  DUST_APRONS,
  KART_DIMS,
  PALETTE,
  TOTAL_LAPS,
  TRACK_DIMS,
  VIEWPORT,
  WORLD,
} from './constants.js';
import { ITEM_BOLT, ITEM_NONE, ITEM_OIL, ITEM_TURBO } from './items.js';
import {
  PHASE_FINISH,
  PHASE_GRID,
  PHASE_PAUSED,
  PHASE_RACE,
  PHASE_TITLE,
} from './race.js';
import { getGridPose } from './track.js';

const FONT_FAMILY = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const MONO_FAMILY = '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace';

const RANK_LABELS = ['1st', '2nd', '3rd', '4th'];
const RANK_COLORS = ['#FFD000', '#E2E8F0', '#F59E0B', '#FF6B6B'];
const ROULETTE_CYCLE = [ITEM_TURBO, ITEM_OIL, ITEM_BOLT];

const STARS = (() => {
  const list = [];
  let s = 424242;
  for (let i = 0; i < 64; i += 1) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const x = (s % WORLD.width);
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const y = (s % WORLD.height);
    const r = 1 + (i % 3) * 0.6;
    list.push({ x, y, r, a: 0.25 + (i % 4) * 0.14 });
  }
  return list;
})();

function formatTime(sec) {
  const clamped = Math.max(0, sec);
  const mins = Math.floor(clamped / 60);
  const rem = clamped - mins * 60;
  const whole = Math.floor(rem);
  const cs = Math.floor((rem - whole) * 100);
  return `${mins}:${String(whole).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function roundRectPath(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

export function createGameRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  const view = { scale: 1, x: 0, y: 0, dpr: 1 };
  const buttons = [];

  function resize() {
    const dpr = window.devicePixelRatio || 1;
    const width = Math.max(1, Math.round(window.innerWidth * dpr));
    const height = Math.max(1, Math.round(window.innerHeight * dpr));
    canvas.width = width;
    canvas.height = height;
    view.dpr = dpr;
    view.scale = Math.min(width / VIEWPORT.width, height / VIEWPORT.height);
    view.x = (width - VIEWPORT.width * view.scale) * 0.5;
    view.y = (height - VIEWPORT.height * view.scale) * 0.5;
  }

  function clientToLogical(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const px = (clientX - rect.left) * view.dpr;
    const py = (clientY - rect.top) * view.dpr;
    return {
      x: (px - view.x) / view.scale,
      y: (py - view.y) / view.scale,
    };
  }

  function hitTestButton(lx, ly) {
    for (let i = buttons.length - 1; i >= 0; i -= 1) {
      const b = buttons[i];
      if (lx >= b.x && lx <= b.x + b.w && ly >= b.y && ly <= b.y + b.h) {
        return b.id;
      }
    }
    return null;
  }

  function registerButton(id, x, y, w, h) {
    buttons.push({ id, x, y, w, h });
  }

  function traceSpline(samples, closed) {
    ctx.beginPath();
    ctx.moveTo(samples[0].x, samples[0].y);
    for (let i = 1; i < samples.length; i += 1) {
      ctx.lineTo(samples[i].x, samples[i].y);
    }
    if (closed) ctx.closePath();
  }

  function drawTrackWorld(state) {
    const track = state.track;

    // Terrain backdrop
    ctx.fillStyle = PALETTE.backdrop;
    ctx.fillRect(-400, -400, WORLD.width + 800, WORLD.height + 800);

    // Distant twilight stars & ambient craters
    for (let i = 0; i < STARS.length; i += 1) {
      const st = STARS[i];
      ctx.fillStyle = `rgba(226, 232, 240, ${st.a})`;
      ctx.beginPath();
      ctx.arc(st.x, st.y, st.r, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.strokeStyle = PALETTE.craterRing;
    ctx.lineWidth = 5;
    for (const [cx, cy, cr] of [
      [560, 740, 175],
      [1610, 820, 210],
      [1120, 910, 140],
      [280, 210, 95],
      [1980, 1240, 130],
    ]) {
      ctx.beginPath();
      ctx.arc(cx, cy, cr, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Crater Ridge Dust Basin (between Shortcut & Crater Bay)
    const cb = DUST_APRONS.craterBasin;
    ctx.fillStyle = PALETTE.dustRim;
    ctx.beginPath();
    ctx.ellipse(cb.x, cb.y, cb.rx + 8, cb.ry + 8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = PALETTE.dust;
    ctx.beginPath();
    ctx.ellipse(cb.x, cb.y, cb.rx, cb.ry, 0, 0, Math.PI * 2);
    ctx.fill();

    // West Bowl Inner Dust Apron base
    const wb = DUST_APRONS.westBowl;
    ctx.fillStyle = PALETTE.dust;
    ctx.beginPath();
    ctx.arc(wb.x, wb.y, wb.radius, 0, Math.PI * 2);
    ctx.fill();

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Outer barrier glow + ochre off-road shoulders (tube union)
    traceSpline(track.samples, true);
    ctx.strokeStyle = '#1D2942';
    ctx.lineWidth = TRACK_DIMS.wallHalfWidth * 2 + 12;
    ctx.stroke();

    traceSpline(track.shortcutSamples, false);
    ctx.lineWidth = TRACK_DIMS.shortcutWallHalfWidth * 2 + 12;
    ctx.stroke();

    traceSpline(track.samples, true);
    ctx.strokeStyle = PALETTE.dust;
    ctx.lineWidth = TRACK_DIMS.wallHalfWidth * 2;
    ctx.stroke();

    traceSpline(track.shortcutSamples, false);
    ctx.lineWidth = TRACK_DIMS.shortcutWallHalfWidth * 2;
    ctx.stroke();

    // Alternating red/white curbs around main circuit
    traceSpline(track.samples, true);
    ctx.strokeStyle = PALETTE.curbWhite;
    ctx.lineWidth = (TRACK_DIMS.roadHalfWidth + TRACK_DIMS.curbWidth) * 2;
    ctx.stroke();

    ctx.setLineDash([28, 28]);
    traceSpline(track.samples, true);
    ctx.strokeStyle = PALETTE.curbRed;
    ctx.lineWidth = (TRACK_DIMS.roadHalfWidth + TRACK_DIMS.curbWidth) * 2;
    ctx.stroke();
    ctx.setLineDash([]);

    // Main asphalt + crisp road edge lines + subtle center dashes
    traceSpline(track.samples, true);
    ctx.strokeStyle = PALETTE.roadEdge;
    ctx.lineWidth = TRACK_DIMS.roadHalfWidth * 2 + 4;
    ctx.stroke();

    traceSpline(track.samples, true);
    ctx.strokeStyle = PALETTE.asphalt;
    ctx.lineWidth = TRACK_DIMS.roadHalfWidth * 2 - 4;
    ctx.stroke();

    ctx.setLineDash([24, 32]);
    traceSpline(track.samples, true);
    ctx.strokeStyle = PALETTE.asphaltDash;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.setLineDash([]);

    // West Bowl inner apex dust overlap (visually cuts inside shoulder)
    ctx.save();
    ctx.beginPath();
    ctx.arc(wb.x, wb.y, wb.radius, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = PALETTE.dust;
    ctx.fillRect(wb.x - 62, wb.y - wb.radius, wb.radius * 2, wb.radius * 2);
    ctx.fillStyle = PALETTE.dustSpeck;
    for (const [dx, dy, r] of [
      [-18, -32, 6],
      [20, -14, 5],
      [8, 26, 7],
      [-24, 42, 4],
      [34, 48, 5],
    ]) {
      ctx.beginPath();
      ctx.arc(wb.x + dx, wb.y + dy, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Comet Shortcut luminous causeway
    traceSpline(track.shortcutSamples, false);
    ctx.strokeStyle = PALETTE.shortcutGlow;
    ctx.lineWidth = TRACK_DIMS.shortcutHalfWidth * 2 + 6;
    ctx.stroke();

    traceSpline(track.shortcutSamples, false);
    ctx.strokeStyle = PALETTE.shortcutRoad;
    ctx.lineWidth = TRACK_DIMS.shortcutHalfWidth * 2 - 4;
    ctx.stroke();

    // Shortcut forward chevrons & entry beacon markers
    for (let i = 6; i < track.shortcutSamples.length - 4; i += 8) {
      const p = track.shortcutSamples[i];
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);
      ctx.strokeStyle = i < 14 ? PALETTE.shortcutBeacon : 'rgba(56, 189, 248, 0.72)';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(-8, -11);
      ctx.lineTo(5, 0);
      ctx.lineTo(-8, 11);
      ctx.stroke();
      ctx.restore();
    }

    // 2x2 Starting grid slot markings
    for (let slot = 0; slot < 4; slot += 1) {
      const pose = getGridPose(track, slot);
      ctx.save();
      ctx.translate(pose.x, pose.y);
      ctx.rotate(pose.angle);
      ctx.strokeStyle = 'rgba(248, 250, 252, 0.68)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(14, -18);
      ctx.lineTo(28, -18);
      ctx.lineTo(28, 18);
      ctx.lineTo(14, 18);
      ctx.stroke();
      ctx.restore();
    }

    // Checkered Start/Finish Line at s = 0
    const sf = track.samples[0];
    ctx.save();
    ctx.translate(sf.x, sf.y);
    ctx.rotate(sf.angle);
    const cols = 2;
    const rows = 12;
    const cellW = 14;
    const cellH = (TRACK_DIMS.roadHalfWidth * 2 - 4) / rows;
    const startY = -TRACK_DIMS.roadHalfWidth + 2;
    for (let c = 0; c < cols; c += 1) {
      for (let r = 0; r < rows; r += 1) {
        ctx.fillStyle = (c + r) % 2 === 0 ? '#F8FAFC' : '#0F172A';
        ctx.fillRect(-cellW + c * cellW, startY + r * cellH, cellW, cellH + 0.5);
      }
    }
    ctx.restore();

    // Tire skid marks
    ctx.lineWidth = 3.5;
    for (let i = 0; i < state.skids.items.length; i += 1) {
      const sk = state.skids.items[i];
      if (!sk.active) continue;
      ctx.strokeStyle = `rgba(12, 16, 26, ${sk.alpha})`;
      ctx.beginPath();
      ctx.moveTo(sk.x1, sk.y1);
      ctx.lineTo(sk.x2, sk.y2);
      ctx.stroke();
    }
  }

  function drawLanternGate(state) {
    const sf = state.track.samples[0];
    ctx.save();
    ctx.translate(sf.x, sf.y);
    ctx.rotate(sf.angle);

    const span = TRACK_DIMS.roadHalfWidth + 16;
    // Overhead translucent arch bar
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.strokeStyle = '#38BDF8';
    ctx.lineWidth = 2.5;
    roundRectPath(ctx, -10, -span, 20, span * 2, 6);
    ctx.fill();
    ctx.stroke();

    // Twin observatory pillars
    for (const py of [-span - 6, span + 6]) {
      ctx.fillStyle = '#1E293B';
      ctx.strokeStyle = '#F8FAFC';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, py, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#38BDF8';
      ctx.beginPath();
      ctx.arc(0, py, 6, 0, Math.PI * 2);
      ctx.fill();
    }

    // 3 countdown signal lanterns
    const ct = state.countdownTimer;
    let litCount = 3;
    let lanternColor = '#2EE57D';
    if (state.phase === PHASE_GRID) {
      if (ct > 2.2) {
        litCount = 1;
        lanternColor = '#FF4D5A';
      } else if (ct > 1.2) {
        litCount = 2;
        lanternColor = '#FF4D5A';
      } else if (ct > 0.2) {
        litCount = 3;
        lanternColor = '#FFB703';
      } else {
        litCount = 3;
        lanternColor = '#2EE57D';
      }
    }

    for (let i = 0; i < 3; i += 1) {
      const ly = -32 + i * 32;
      const lit = i < litCount;
      ctx.fillStyle = lit ? lanternColor : '#334155';
      ctx.beginPath();
      ctx.arc(0, ly, 7.5, 0, Math.PI * 2);
      ctx.fill();
      if (lit) {
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function drawItemBoxesAndHazards(state) {
    const pulse = 0.5 + 0.5 * Math.sin((state.raceTime + state.attractTime) * 6);

    // Oil slicks (deep violet + pulsing neon-lime caution ring)
    for (let i = 0; i < state.items.oils.length; i += 1) {
      const oil = state.items.oils[i];
      if (!oil.active) continue;
      ctx.save();
      ctx.translate(oil.x, oil.y);
      ctx.strokeStyle = PALETTE.oilRing;
      ctx.lineWidth = 2.5 + pulse * 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, oil.radius + 3, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = PALETTE.oilDark;
      ctx.beginPath();
      ctx.ellipse(0, 0, oil.radius, oil.radius * 0.78, 0.35, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = 'rgba(217, 249, 157, 0.45)';
      ctx.beginPath();
      ctx.ellipse(-7, -6, 7, 3.5, -0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Item Boxes
    const rot = (state.raceTime + state.attractTime) * 2.2;
    for (let i = 0; i < state.items.boxes.length; i += 1) {
      const box = state.items.boxes[i];
      ctx.save();
      ctx.translate(box.x, box.y);
      if (!box.active) {
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
        ctx.setLineDash([4, 4]);
        ctx.lineWidth = 2;
        ctx.strokeRect(-13, -13, 26, 26);
        ctx.setLineDash([]);
        ctx.restore();
        continue;
      }
      ctx.save();
      ctx.rotate(rot + box.id * 0.4);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.25)';
      ctx.strokeStyle = '#FFD000';
      ctx.lineWidth = 3;
      roundRectPath(ctx, -17, -17, 34, 34, 6);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = '#FFFFFF';
      ctx.font = `900 22px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('?', 0, 1);
      ctx.restore();
    }

    // Comet Bolts & pre-hit lock-on telegraphs
    for (let i = 0; i < state.items.bolts.length; i += 1) {
      const bolt = state.items.bolts[i];
      if (!bolt.active) continue;

      ctx.save();
      ctx.translate(bolt.x, bolt.y);
      ctx.rotate(bolt.angle);

      // Glowing comet tail
      const grad = ctx.createLinearGradient(-85, 0, 12, 0);
      grad.addColorStop(0, 'rgba(56, 189, 248, 0)');
      grad.addColorStop(0.5, 'rgba(255, 59, 154, 0.65)');
      grad.addColorStop(1, '#FFFFFF');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(-88, 0);
      ctx.lineTo(0, -11);
      ctx.lineTo(14, 0);
      ctx.lineTo(0, 11);
      ctx.closePath();
      ctx.fill();

      // 4-point comet core
      ctx.fillStyle = PALETTE.boltMagenta;
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let p = 0; p < 8; p += 1) {
        const rad = p % 2 === 0 ? 15 : 6;
        const a = (p * Math.PI) / 4 + rot * 2;
        const px = Math.cos(a) * rad;
        const py = Math.sin(a) * rad;
        if (p === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // Target lock-on telegraph ring around targeted kart
      if (bolt.targetId >= 0 && bolt.telegraphDist <= 240) {
        const target = state.karts[bolt.targetId];
        if (target) {
          ctx.save();
          ctx.translate(target.x, target.y);
          ctx.strokeStyle = PALETTE.boltMagenta;
          ctx.lineWidth = 3;
          ctx.setLineDash([7, 5]);
          ctx.beginPath();
          ctx.arc(0, 0, 34 + pulse * 4, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillStyle = '#FFFFFF';
          ctx.font = `900 16px ${FONT_FAMILY}`;
          ctx.textAlign = 'center';
          ctx.fillText('!', 0, -40);
          ctx.restore();
        }
      }
    }
  }

  function drawKart(state, kart, steerVis) {
    const blinkHide =
      kart.invulnTimer > 0 &&
      kart.spinTimer <= 0 &&
      Math.floor(kart.invulnTimer * 14) % 2 === 0;

    ctx.save();
    ctx.translate(kart.x, kart.y);
    if (blinkHide) ctx.globalAlpha = 0.45;

    const totalAngle = kart.angle + kart.visualSlipAngle + kart.spinVisualAngle;
    ctx.save();
    ctx.rotate(totalAngle);

    const halfL = KART_DIMS.length * 0.5;
    const halfW = KART_DIMS.width * 0.5;

    // Ground drop shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.38)';
    roundRectPath(ctx, -halfL + 2, -halfW + 3, KART_DIMS.length, KART_DIMS.width, 9);
    ctx.fill();

    // Boost flame cones
    if (kart.boostTimer > 0) {
      const flicker = 0.85 + 0.3 * Math.sin((state.raceTime + kart.id) * 45);
      for (const py of [-9, 9]) {
        ctx.fillStyle = '#FFB703';
        ctx.beginPath();
        ctx.moveTo(-halfL, py - 5);
        ctx.lineTo(-halfL - 28 * flicker, py);
        ctx.lineTo(-halfL, py + 5);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.moveTo(-halfL, py - 2.5);
        ctx.lineTo(-halfL - 15 * flicker, py);
        ctx.lineTo(-halfL, py + 2.5);
        ctx.closePath();
        ctx.fill();
      }
    }

    // 4 wheels
    ctx.fillStyle = '#0F172A';
    for (const [wx, wy, front] of [
      [13, -halfW - 1, true],
      [13, halfW + 1, true],
      [-15, -halfW - 2, false],
      [-15, halfW + 2, false],
    ]) {
      ctx.save();
      ctx.translate(wx, wy);
      if (front) ctx.rotate(steerVis * 0.35);
      roundRectPath(ctx, -7, -4, 14, 8, 2.5);
      ctx.fill();
      ctx.restore();
    }

    // Main chassis body
    ctx.fillStyle = kart.color;
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-halfL + 3, -halfW + 4);
    ctx.lineTo(halfL - 8, -halfW + 7);
    ctx.lineTo(halfL, 0);
    ctx.lineTo(halfL - 8, halfW - 7);
    ctx.lineTo(-halfL + 3, halfW - 4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Center racing stripe
    ctx.fillStyle = kart.stripe;
    ctx.fillRect(-halfL + 9, -4, KART_DIMS.length - 16, 8);

    // Rear spoiler wing
    ctx.fillStyle = '#0F172A';
    roundRectPath(ctx, -halfL + 1, -halfW + 2, 8, KART_DIMS.width - 4, 2);
    ctx.fill();
    ctx.fillStyle = kart.accent;
    ctx.fillRect(-halfL + 3, -halfW + 4, 4, KART_DIMS.width - 8);

    // Driver helmet + visor
    ctx.fillStyle = '#F8FAFC';
    ctx.beginPath();
    ctx.arc(-2, 0, 8.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0F172A';
    ctx.beginPath();
    ctx.arc(1.5, 0, 6.2, -0.75, 0.75);
    ctx.fill();

    // Drift tier indicator glow behind rear wheels
    if (kart.driftDir !== 0 && kart.driftCharge >= DRIFT.tier1Charge) {
      ctx.fillStyle =
        kart.driftCharge >= DRIFT.tier2Charge ? PALETTE.tier2Gold : PALETTE.tier1Cyan;
      ctx.beginPath();
      ctx.arc(-halfL, kart.driftDir * 11, 6, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();

    // Floating name badge in grid & race phases for instant thumbnail legibility
    if (state.phase === PHASE_GRID || state.phase === PHASE_RACE) {
      ctx.globalAlpha = 1;
      const badgeY = -36;
      ctx.fillStyle = 'rgba(11, 15, 26, 0.82)';
      roundRectPath(ctx, -26, badgeY - 10, 52, 18, 4);
      ctx.fill();
      ctx.strokeStyle = kart.color;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = '#F8FAFC';
      ctx.font = `800 11px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(kart.name, 0, badgeY - 1);
    }

    ctx.restore();
  }

  function drawParticles(state) {
    for (let i = 0; i < state.particles.items.length; i += 1) {
      const p = state.particles.items[i];
      if (!p.active) continue;
      const alpha = Math.max(0, p.life / p.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      if (p.ring) {
        const radius = p.size * (1.2 - alpha * 0.8);
        ctx.strokeStyle = p.color;
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (0.4 + 0.6 * alpha), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  function drawItemIcon(item, cx, cy, scale = 1) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);
    if (item === ITEM_TURBO) {
      ctx.strokeStyle = PALETTE.turboGold;
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const ox of [-9, 5]) {
        ctx.beginPath();
        ctx.moveTo(ox - 6, -13);
        ctx.lineTo(ox + 7, 0);
        ctx.lineTo(ox - 6, 13);
        ctx.stroke();
      }
    } else if (item === ITEM_OIL) {
      ctx.fillStyle = PALETTE.oilDark;
      ctx.strokeStyle = PALETTE.oilRing;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(0, -17);
      ctx.quadraticCurveTo(15, 0, 13, 9);
      ctx.arc(0, 8, 13, 0, Math.PI, false);
      ctx.quadraticCurveTo(-15, 0, 0, -17);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (item === ITEM_BOLT) {
      ctx.fillStyle = PALETTE.boltMagenta;
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      for (let i = 0; i < 8; i += 1) {
        const r = i % 2 === 0 ? 18 : 7;
        const a = (i * Math.PI) / 4;
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawMinimap(state) {
    const mx = VIEWPORT.width - 240;
    const my = VIEWPORT.height - 164;
    const mw = 216;
    const mh = 140;

    ctx.fillStyle = PALETTE.hudPanel;
    ctx.strokeStyle = PALETTE.hudBorder;
    ctx.lineWidth = 2;
    roundRectPath(ctx, mx, my, mw, mh, 10);
    ctx.fill();
    ctx.stroke();

    const scale = 0.086;
    const ox = mx + 12;
    const oy = my + 10;

    // Main loop silhouette
    ctx.beginPath();
    for (let i = 0; i < state.track.samples.length; i += 3) {
      const p = state.track.samples[i];
      const px = ox + p.x * scale;
      const py = oy + p.y * scale;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 5;
    ctx.stroke();

    // Shortcut dashed cyan line
    ctx.beginPath();
    for (let i = 0; i < state.track.shortcutSamples.length; i += 4) {
      const p = state.track.shortcutSamples[i];
      const px = ox + p.x * scale;
      const py = oy + p.y * scale;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.strokeStyle = PALETTE.shortcutGlow;
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Start tick
    const sf = state.track.samples[0];
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(ox + sf.x * scale - 2, oy + sf.y * scale - 5, 4, 10);

    // 4 racer dots
    for (let i = state.karts.length - 1; i >= 0; i -= 1) {
      const k = state.karts[i];
      const kx = ox + k.x * scale;
      const ky = oy + k.y * scale;
      ctx.fillStyle = k.color;
      ctx.beginPath();
      ctx.arc(kx, ky, k.isPlayer ? 5.5 : 4.2, 0, Math.PI * 2);
      ctx.fill();
      if (k.isPlayer) {
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }
  }

  function drawHud(state, muted) {
    const player = state.karts[0];

    // Top-Left: Rank & Lap pill
    ctx.fillStyle = PALETTE.hudPanel;
    ctx.strokeStyle = PALETTE.hudBorder;
    ctx.lineWidth = 2;
    roundRectPath(ctx, 24, 20, 276, 84, 12);
    ctx.fill();
    ctx.stroke();

    const rIdx = Math.max(0, Math.min(3, player.rank - 1));
    ctx.fillStyle = RANK_COLORS[rIdx];
    ctx.font = `900 48px ${FONT_FAMILY}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(RANK_LABELS[rIdx], 42, 62);

    ctx.fillStyle = player.lap === TOTAL_LAPS ? '#FFB703' : PALETTE.textPrimary;
    ctx.font = `800 28px ${FONT_FAMILY}`;
    ctx.fillText(`LAP ${player.lap}/${TOTAL_LAPS}`, 144, 56);
    if (player.lap === TOTAL_LAPS) {
      ctx.fillStyle = '#FF4D5A';
      ctx.font = `800 12px ${FONT_FAMILY}`;
      ctx.fillText('FINAL LAP!', 146, 84);
    }

    // Top-Center: Item Slot
    const slotX = VIEWPORT.width * 0.5 - 46;
    const slotY = 16;
    ctx.fillStyle = PALETTE.hudPanel;
    ctx.strokeStyle = player.heldItem !== ITEM_NONE ? '#FFD000' : PALETTE.hudBorder;
    ctx.lineWidth = 2.5;
    roundRectPath(ctx, slotX, slotY, 92, 92, 12);
    ctx.fill();
    ctx.stroke();

    if (player.heldItem !== ITEM_NONE) {
      let shown = player.heldItem;
      if (player.rouletteTimer > 0) {
        shown = ROULETTE_CYCLE[Math.floor(player.rouletteTimer * 18) % ROULETTE_CYCLE.length];
      }
      drawItemIcon(shown, slotX + 46, slotY + 38, 1.05);
      ctx.fillStyle = '#F8FAFC';
      ctx.font = `800 13px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        player.rouletteTimer > 0 ? '...' : `${shown.toUpperCase()} [E]`,
        slotX + 46,
        slotY + 76,
      );
    } else {
      ctx.fillStyle = PALETTE.textMuted;
      ctx.font = `700 13px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('ITEM', slotX + 46, slotY + 46);
    }

    // Top-Right: Timer & Quick Controls
    ctx.fillStyle = PALETTE.hudPanel;
    ctx.strokeStyle = PALETTE.hudBorder;
    ctx.lineWidth = 2;
    roundRectPath(ctx, VIEWPORT.width - 270, 20, 246, 56, 10);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = PALETTE.textPrimary;
    ctx.font = `800 28px ${MONO_FAMILY}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(formatTime(state.raceTime), VIEWPORT.width - 252, 48);

    // Mute button
    const muteBtn = { x: VIEWPORT.width - 114, y: 28, w: 40, h: 40 };
    registerButton('mute', muteBtn.x, muteBtn.y, muteBtn.w, muteBtn.h);
    ctx.fillStyle = muted ? '#334155' : '#1E3A5F';
    roundRectPath(ctx, muteBtn.x, muteBtn.y, muteBtn.w, muteBtn.h, 7);
    ctx.fill();
    ctx.fillStyle = '#F8FAFC';
    ctx.font = `800 13px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.fillText(muted ? 'OFF' : 'M', muteBtn.x + 20, muteBtn.y + 20);

    // Pause button
    const pauseBtn = { x: VIEWPORT.width - 68, y: 28, w: 40, h: 40 };
    registerButton('pause', pauseBtn.x, pauseBtn.y, pauseBtn.w, pauseBtn.h);
    ctx.fillStyle = '#1E3A5F';
    roundRectPath(ctx, pauseBtn.x, pauseBtn.y, pauseBtn.w, pauseBtn.h, 7);
    ctx.fill();
    ctx.fillStyle = '#F8FAFC';
    ctx.fillText('II', pauseBtn.x + 20, pauseBtn.y + 20);

    // Bottom-Left: Speedometer & Drift/Boost Bar
    ctx.fillStyle = PALETTE.hudPanel;
    ctx.strokeStyle = PALETTE.hudBorder;
    ctx.lineWidth = 2;
    roundRectPath(ctx, 24, VIEWPORT.height - 96, 250, 72, 10);
    ctx.fill();
    ctx.stroke();

    const kmh = Math.max(0, Math.round(Math.abs(player.speed) * 0.42));
    ctx.fillStyle = player.boostTimer > 0 ? PALETTE.turboGold : PALETTE.textPrimary;
    ctx.font = `900 26px ${MONO_FAMILY}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${kmh} KM/H`, 40, VIEWPORT.height - 70);

    ctx.fillStyle = player.boostTimer > 0 ? PALETTE.turboGold : PALETTE.textMuted;
    ctx.font = `800 13px ${FONT_FAMILY}`;
    ctx.textAlign = 'right';
    ctx.fillText(
      player.boostTimer > 0 ? 'BOOST!' : player.driftDir !== 0 ? 'DRIFT' : 'SHIFT DRIFT',
      258,
      VIEWPORT.height - 70,
    );

    const barX = 40;
    const barY = VIEWPORT.height - 44;
    const barW = 218;
    const barH = 12;
    ctx.fillStyle = '#1E293B';
    roundRectPath(ctx, barX, barY, barW, barH, 6);
    ctx.fill();

    let fillFrac = 0;
    let fillColor = PALETTE.tier1Cyan;
    if (player.boostTimer > 0) {
      fillFrac = Math.min(1, player.boostTimer / 1.45);
      fillColor = PALETTE.turboGold;
    } else if (player.driftDir !== 0) {
      fillFrac = Math.min(1, player.driftCharge / DRIFT.tier2Charge);
      fillColor =
        player.driftCharge >= DRIFT.tier2Charge
          ? PALETTE.tier2Gold
          : player.driftCharge >= DRIFT.tier1Charge
            ? PALETTE.tier1Cyan
            : '#94A3B8';
    }
    if (fillFrac > 0) {
      ctx.fillStyle = fillColor;
      roundRectPath(ctx, barX, barY, Math.max(10, barW * fillFrac), barH, 6);
      ctx.fill();
    }

    drawMinimap(state);

    // Countdown / GO! center banner
    if (state.phase === PHASE_GRID || state.goBannerTimer > 0) {
      let label = 'GO!';
      let col = '#2EE57D';
      if (state.phase === PHASE_GRID) {
        const ct = state.countdownTimer;
        if (ct > 2.2) {
          label = '3';
          col = '#FF4D5A';
        } else if (ct > 1.2) {
          label = '2';
          col = '#FF4D5A';
        } else if (ct > 0.2) {
          label = '1';
          col = '#FFB703';
        }
      }
      ctx.save();
      ctx.fillStyle = 'rgba(11, 15, 26, 0.55)';
      ctx.beginPath();
      ctx.arc(VIEWPORT.width * 0.5, 230, 68, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = col;
      ctx.lineWidth = 5;
      ctx.stroke();

      ctx.fillStyle = col;
      ctx.font = `900 84px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, VIEWPORT.width * 0.5, 234);
      ctx.restore();
    }
  }

  function drawTitlePanel(state) {
    const pw = 620;
    const ph = 390;
    const px = (VIEWPORT.width - pw) * 0.5;
    const py = (VIEWPORT.height - ph) * 0.5;

    ctx.fillStyle = 'rgba(11, 15, 26, 0.88)';
    ctx.strokeStyle = PALETTE.hudBorder;
    ctx.lineWidth = 3;
    roundRectPath(ctx, px, py, pw, ph, 18);
    ctx.fill();
    ctx.stroke();

    // Accent comet slash
    ctx.strokeStyle = PALETTE.turboGold;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(px + 90, py + 94);
    ctx.lineTo(px + pw - 90, py + 94);
    ctx.stroke();

    ctx.fillStyle = '#F8FAFC';
    ctx.font = `900 54px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('COMET CIRCUIT', VIEWPORT.width * 0.5, py + 62);

    // 4 racer chips
    const chipW = 118;
    const gap = 14;
    const startX = VIEWPORT.width * 0.5 - (chipW * 4 + gap * 3) * 0.5;
    for (let i = 0; i < state.karts.length; i += 1) {
      const k = state.karts[i];
      const cx = startX + i * (chipW + gap);
      const cy = py + 124;
      ctx.fillStyle = '#1E293B';
      ctx.strokeStyle = k.color;
      ctx.lineWidth = 2;
      roundRectPath(ctx, cx, cy, chipW, 38, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = k.color;
      ctx.beginPath();
      ctx.arc(cx + 18, cy + 19, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#F8FAFC';
      ctx.font = `800 15px ${FONT_FAMILY}`;
      ctx.textAlign = 'left';
      ctx.fillText(k.isPlayer ? `${k.name} ★` : k.name, cx + 32, cy + 20);
    }

    // Controls legend
    ctx.fillStyle = '#CBD5E1';
    ctx.font = `700 17px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.fillText(
      'WASD / Arrows: Drive   •   Shift / Space: Drift Boost',
      VIEWPORT.width * 0.5,
      py + 202,
    );
    ctx.fillText(
      'E / X / Click: Use Item   •   P: Pause   •   M: Audio',
      VIEWPORT.width * 0.5,
      py + 232,
    );

    // Start button
    const bx = VIEWPORT.width * 0.5 - 140;
    const by = py + 272;
    const bw = 280;
    const bh = 56;
    registerButton('start', bx, by, bw, bh);
    ctx.fillStyle = '#FF4D2E';
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2.5;
    roundRectPath(ctx, bx, by, bw, bh, 12);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `900 24px ${FONT_FAMILY}`;
    ctx.fillText('START RACE', VIEWPORT.width * 0.5, by + 29);

    ctx.fillStyle = PALETTE.turboGold;
    ctx.font = `800 16px ${FONT_FAMILY}`;
    ctx.fillText('Press ENTER to race', VIEWPORT.width * 0.5, py + 356);
  }

  function drawFinishPanel(state) {
    const player = state.karts[0];
    const won = player.finishRank === 1;

    ctx.fillStyle = 'rgba(11, 15, 26, 0.45)';
    ctx.fillRect(0, 0, VIEWPORT.width, VIEWPORT.height);

    const pw = 560;
    const ph = 420;
    const px = (VIEWPORT.width - pw) * 0.5;
    const py = (VIEWPORT.height - ph) * 0.5;

    ctx.fillStyle = 'rgba(11, 15, 26, 0.92)';
    ctx.strokeStyle = won ? '#FFD000' : '#FF6B6B';
    ctx.lineWidth = 3;
    roundRectPath(ctx, px, py, pw, ph, 18);
    ctx.fill();
    ctx.stroke();

    const rIdx = Math.max(0, Math.min(3, player.finishRank - 1));
    const headline = won
      ? '1ST PLACE — VICTORY!'
      : `${RANK_LABELS[rIdx].toUpperCase()} PLACE — FINISH`;
    ctx.fillStyle = won ? '#FFD000' : RANK_COLORS[rIdx];
    ctx.font = `900 36px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(headline, VIEWPORT.width * 0.5, py + 48);

    const bestLapText = Number.isFinite(player.bestLapTime)
      ? formatTime(player.bestLapTime)
      : '--:--.--';
    ctx.fillStyle = '#CBD5E1';
    ctx.font = `700 18px ${MONO_FAMILY}`;
    ctx.fillText(
      `TOTAL ${formatTime(player.finishTime)}   |   BEST LAP ${bestLapText}`,
      VIEWPORT.width * 0.5,
      py + 90,
    );

    // 4-row standings table
    const standings = state.karts
      .slice()
      .sort((a, b) => a.finishRank - b.finishRank);
    for (let i = 0; i < standings.length; i += 1) {
      const k = standings[i];
      const ry = py + 124 + i * 48;
      ctx.fillStyle = k.isPlayer ? 'rgba(255, 77, 46, 0.22)' : 'rgba(30, 41, 59, 0.72)';
      ctx.strokeStyle = k.isPlayer ? k.color : 'rgba(148, 163, 184, 0.35)';
      ctx.lineWidth = k.isPlayer ? 2 : 1;
      roundRectPath(ctx, px + 36, ry, pw - 72, 40, 8);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = RANK_COLORS[i];
      ctx.font = `900 20px ${FONT_FAMILY}`;
      ctx.textAlign = 'left';
      ctx.fillText(RANK_LABELS[i], px + 54, ry + 21);

      ctx.fillStyle = k.color;
      ctx.beginPath();
      ctx.arc(px + 124, ry + 20, 8, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#F8FAFC';
      ctx.font = `800 19px ${FONT_FAMILY}`;
      ctx.fillText(k.isPlayer ? `${k.name} (YOU)` : k.name, px + 146, ry + 21);

      ctx.font = `700 18px ${MONO_FAMILY}`;
      ctx.textAlign = 'right';
      ctx.fillText(formatTime(k.finishTime), px + pw - 54, ry + 21);
    }

    const bx = VIEWPORT.width * 0.5 - 135;
    const by = py + 332;
    registerButton('restart', bx, by, 270, 50);
    ctx.fillStyle = won ? '#FFB703' : '#FF4D2E';
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2;
    roundRectPath(ctx, bx, by, 270, 50, 10);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = won ? '#0B0F1A' : '#FFFFFF';
    ctx.font = `900 22px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.fillText('RACE AGAIN', VIEWPORT.width * 0.5, by + 26);

    ctx.fillStyle = '#CBD5E1';
    ctx.font = `700 15px ${FONT_FAMILY}`;
    ctx.fillText('Press R or ENTER to race again', VIEWPORT.width * 0.5, py + 400);
  }

  function drawPausePanel() {
    ctx.fillStyle = 'rgba(11, 15, 26, 0.65)';
    ctx.fillRect(0, 0, VIEWPORT.width, VIEWPORT.height);

    const pw = 420;
    const ph = 260;
    const px = (VIEWPORT.width - pw) * 0.5;
    const py = (VIEWPORT.height - ph) * 0.5;

    ctx.fillStyle = 'rgba(11, 15, 26, 0.92)';
    ctx.strokeStyle = PALETTE.hudBorder;
    ctx.lineWidth = 3;
    roundRectPath(ctx, px, py, pw, ph, 16);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#F8FAFC';
    ctx.font = `900 40px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('PAUSED', VIEWPORT.width * 0.5, py + 56);

    const rx = VIEWPORT.width * 0.5 - 120;
    registerButton('resume', rx, py + 104, 240, 48);
    ctx.fillStyle = '#2EE57D';
    roundRectPath(ctx, rx, py + 104, 240, 48, 10);
    ctx.fill();
    ctx.fillStyle = '#0B0F1A';
    ctx.font = `900 20px ${FONT_FAMILY}`;
    ctx.fillText('RESUME [P]', VIEWPORT.width * 0.5, py + 129);

    registerButton('restart', rx, py + 168, 240, 48);
    ctx.fillStyle = '#FF4D2E';
    roundRectPath(ctx, rx, py + 168, 240, 48, 10);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText('RESTART [R]', VIEWPORT.width * 0.5, py + 193);
  }

  function draw(state, options = {}) {
    const muted = Boolean(options.muted);
    const playerSteer = options.playerSteer ?? 0;
    buttons.length = 0;

    // Clear full backing canvas with letterbox color
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = PALETTE.letterbox;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Clip and transform to logical 1280x720 viewport
    ctx.save();
    ctx.beginPath();
    ctx.rect(view.x, view.y, VIEWPORT.width * view.scale, VIEWPORT.height * view.scale);
    ctx.clip();
    ctx.setTransform(view.scale, 0, 0, view.scale, view.x, view.y);

    // World camera transform
    ctx.save();
    ctx.translate(VIEWPORT.width * 0.5, VIEWPORT.height * 0.5);
    ctx.scale(state.camera.zoom, state.camera.zoom);
    ctx.translate(-state.camera.x, -state.camera.y);

    drawTrackWorld(state);
    drawItemBoxesAndHazards(state);

    const sortedKarts = state.karts.slice().sort((a, b) => a.y - b.y);
    for (let i = 0; i < sortedKarts.length; i += 1) {
      const k = sortedKarts[i];
      const steerVis = k.isPlayer ? playerSteer : Math.sign(k.driftDir);
      drawKart(state, k, steerVis);
    }

    drawLanternGate(state);
    drawParticles(state);
    ctx.restore();

    if (state.phase === PHASE_TITLE) {
      drawTitlePanel(state);
    } else if (state.phase === PHASE_GRID || state.phase === PHASE_RACE) {
      drawHud(state, muted);
    } else if (state.phase === PHASE_PAUSED) {
      drawHud(state, muted);
      drawPausePanel();
    } else if (state.phase === PHASE_FINISH) {
      drawHud(state, muted);
      drawFinishPanel(state);
    }

    ctx.restore();
  }

  resize();
  window.addEventListener('resize', resize);

  return { draw, clientToLogical, hitTestButton };
}
