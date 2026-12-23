/**
 * Keyboard (WASD/Arrows, Shift/Space drift, E/X/F item, Enter/R/P/M)
 * and mouse/pointer click handling mapped to logical 1280x720 coordinates.
 */

export const ACTION_CONFIRM = 1;
export const ACTION_RESTART = 2;
export const ACTION_PAUSE = 4;
export const ACTION_MUTE = 8;
export const ACTION_USE_ITEM = 16;

const ACCEL_KEYS = new Set(['ArrowUp', 'KeyW']);
const BRAKE_KEYS = new Set(['ArrowDown', 'KeyS']);
const LEFT_KEYS = new Set(['ArrowLeft', 'KeyA']);
const RIGHT_KEYS = new Set(['ArrowRight', 'KeyD']);
const DRIFT_KEYS = new Set(['ShiftLeft', 'ShiftRight', 'Space']);
const ITEM_KEYS = new Set(['KeyE', 'KeyX', 'KeyF']);
const CONFIRM_KEYS = new Set(['Enter']);
const RESTART_KEYS = new Set(['KeyR']);
const PAUSE_KEYS = new Set(['KeyP', 'Escape']);
const MUTE_KEYS = new Set(['KeyM']);

export function createInputController(canvas, renderer, onUserGesture) {
  const held = {
    accel: false,
    brake: false,
    left: false,
    right: false,
    drift: false,
  };
  let actions = 0;

  function triggerGesture() {
    if (onUserGesture) onUserGesture();
  }

  window.addEventListener('keydown', (event) => {
    triggerGesture();
    const code = event.code;
    if (ACCEL_KEYS.has(code)) held.accel = true;
    else if (BRAKE_KEYS.has(code)) held.brake = true;
    else if (LEFT_KEYS.has(code)) held.left = true;
    else if (RIGHT_KEYS.has(code)) held.right = true;
    else if (DRIFT_KEYS.has(code)) held.drift = true;
    else if (ITEM_KEYS.has(code)) {
      if (!event.repeat) actions |= ACTION_USE_ITEM;
    } else if (CONFIRM_KEYS.has(code)) {
      if (!event.repeat) actions |= ACTION_CONFIRM;
    } else if (RESTART_KEYS.has(code)) {
      if (!event.repeat) actions |= ACTION_RESTART;
    } else if (PAUSE_KEYS.has(code)) {
      if (!event.repeat) actions |= ACTION_PAUSE;
    } else if (MUTE_KEYS.has(code)) {
      if (!event.repeat) actions |= ACTION_MUTE;
    } else {
      return;
    }
    event.preventDefault();
  });

  window.addEventListener('keyup', (event) => {
    const code = event.code;
    if (ACCEL_KEYS.has(code)) held.accel = false;
    else if (BRAKE_KEYS.has(code)) held.brake = false;
    else if (LEFT_KEYS.has(code)) held.left = false;
    else if (RIGHT_KEYS.has(code)) held.right = false;
    else if (DRIFT_KEYS.has(code)) held.drift = false;
  });

  window.addEventListener('blur', () => {
    held.accel = false;
    held.brake = false;
    held.left = false;
    held.right = false;
    held.drift = false;
  });

  canvas.addEventListener('pointerdown', (event) => {
    triggerGesture();
    const pt = renderer.clientToLogical(event.clientX, event.clientY);
    const hit = renderer.hitTestButton(pt.x, pt.y);
    if (hit === 'start' || hit === 'resume') {
      actions |= ACTION_CONFIRM;
    } else if (hit === 'restart') {
      actions |= ACTION_RESTART;
    } else if (hit === 'pause') {
      actions |= ACTION_PAUSE;
    } else if (hit === 'mute') {
      actions |= ACTION_MUTE;
    } else {
      actions |= ACTION_USE_ITEM;
    }
  });

  function readDrivingControls() {
    return {
      throttle: held.accel ? 1 : 0,
      brake: held.brake ? 1 : 0,
      steer: (held.right ? 1 : 0) - (held.left ? 1 : 0),
      drift: held.drift,
      useItem: false,
    };
  }

  function takeActions() {
    const taken = actions;
    actions = 0;
    return taken;
  }

  return { readDrivingControls, takeActions };
}
