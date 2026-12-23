/**
 * Single source of truth for Comet Circuit dimensions, kart roster,
 * physics, drift/boost tuning, item odds, track layout, and palette.
 */

export const VIEWPORT = {
  width: 1280,
  height: 720,
};

export const WORLD = {
  width: 2240,
  height: 1440,
};

export const SIM_STEP = 1 / 60;
export const MAX_FRAME_DT = 0.25;
export const TOTAL_LAPS = 3;
export const COUNTDOWN_SECONDS = 3.2;

export const TRACK_DIMS = {
  roadHalfWidth: 84,
  curbWidth: 12,
  wallHalfWidth: 140,
  shortcutHalfWidth: 38,
  shortcutWallHalfWidth: 66,
  mainSamples: 360,
  shortcutSamples: 60,
};

export const KART_DIMS = {
  length: 54,
  width: 34,
  collisionRadius: 19,
};

export const KART_ROSTER = [
  {
    id: 0,
    name: 'SOLA',
    isPlayer: true,
    color: '#FF4D2E',
    stripe: '#FFFFFF',
    accent: '#FFD166',
    gridSlot: 3,
  },
  {
    id: 1,
    name: 'VEX',
    isPlayer: false,
    color: '#00D4FF',
    stripe: '#0A2540',
    accent: '#90F1FF',
    gridSlot: 0,
  },
  {
    id: 2,
    name: 'KORA',
    isPlayer: false,
    color: '#FFD000',
    stripe: '#231F20',
    accent: '#FFF3B0',
    gridSlot: 1,
  },
  {
    id: 3,
    name: 'ORIN',
    isPlayer: false,
    color: '#2EE57D',
    stripe: '#0D3B2E',
    accent: '#B7F7D2',
    gridSlot: 2,
  },
];

export const PHYSICS = {
  baseMaxSpeed: 345,
  accel: 430,
  brakeDecel: 540,
  maxReverse: -110,
  turnRate: 2.65,
  minTurnFactor: 0.25,
  turnRefSpeed: 110,
  asphaltMaxMul: 1.0,
  asphaltLatGrip: 9.5,
  asphaltDrag: 1.1,
  shortcutMaxMul: 1.03,
  shortcutLatGrip: 8.6,
  shortcutDrag: 1.05,
  offroadMaxMul: 0.58,
  offroadLatGrip: 5.4,
  offroadDrag: 3.1,
  boostAccel: 920,
  wallBounce: 0.3,
  wallTangentKeep: 0.84,
  kartRestitution: 0.35,
  kartMaxImpulse: 135,
  spinDuration: 0.8,
  invulnDuration: 1.65,
  spinSpeedKeep: 0.42,
};

export const DRIFT = {
  minEntrySpeed: 165,
  minKeepSpeed: 120,
  minEntrySteer: 0.1,
  hopDuration: 0.14,
  latGrip: 2.5,
  visualSlip: 0.28,
  tier1Charge: 0.7,
  tier2Charge: 1.55,
  miniBoostTime: 0.75,
  miniBoostPower: 115,
  superBoostTime: 1.35,
  superBoostPower: 155,
};

export const ITEMS = {
  boxPickupRadius: 34,
  boxRespawnTime: 4.5,
  rouletteDuration: 0.45,
  turboTime: 1.45,
  turboPower: 165,
  oilPoolMax: 12,
  oilRadius: 28,
  oilDropOffset: 44,
  oilOwnerGrace: 0.5,
  oilLifetime: 18.0,
  boltPoolMax: 8,
  boltSpeed: 540,
  boltLifetime: 3.2,
  boltHitRadius: 28,
  boltSpawnAhead: 36,
  boltHomeRange: 360,
  boltTelegraphRange: 240,
  oddsByRank: {
    1: { oil: 0.65, turbo: 0.25, bolt: 0.1 },
    2: { oil: 0.3, turbo: 0.4, bolt: 0.3 },
    3: { oil: 0.1, turbo: 0.5, bolt: 0.4 },
    4: { oil: 0.0, turbo: 0.55, bolt: 0.45 },
  },
};

export const MAIN_CONTROL_POINTS = [
  [1140, 1215],
  [1560, 1205],
  [1920, 1055],
  [2025, 690],
  [1940, 325],
  [1670, 215],
  [1430, 355],
  [1290, 575],
  [990, 575],
  [850, 355],
  [610, 215],
  [330, 345],
  [225, 710],
  [370, 1075],
  [760, 1215],
];

export const SHORTCUT_CONTROL_POINTS = [
  [1670, 215],
  [1360, 198],
  [1140, 194],
  [920, 198],
  [610, 215],
];

export const CHECKPOINTS = [0.18, 0.34, 0.67, 0.86];
export const ITEM_ROW_FRACTIONS = [0.068, 0.5, 0.82];
export const ITEM_LATERAL_OFFSETS = [-52, -18, 18, 52];

export const DUST_APRONS = {
  westBowl: { x: 355, y: 710, radius: 112 },
  craterBasin: { x: 1140, y: 375, rx: 215, ry: 88 },
};

export const PALETTE = {
  letterbox: '#0B0F1A',
  backdrop: '#111625',
  craterRing: '#192136',
  dust: '#8C6239',
  dustRim: '#B07D4F',
  dustSpeck: '#6B4828',
  asphalt: '#252B3B',
  asphaltDash: '#3D465E',
  roadEdge: '#EBF4FF',
  curbRed: '#FF4D5A',
  curbWhite: '#F8FAFC',
  shortcutRoad: '#1E3A5F',
  shortcutGlow: '#38BDF8',
  shortcutBeacon: '#FBBF24',
  hudPanel: 'rgba(12, 16, 28, 0.86)',
  hudBorder: '#38BDF8',
  textPrimary: '#F8FAFC',
  textMuted: '#94A3B8',
  turboGold: '#FFB703',
  oilDark: '#2B193D',
  oilRing: '#D9F99D',
  boltMagenta: '#FF3B9A',
  tier1Cyan: '#38BDF8',
  tier2Gold: '#F59E0B',
};
