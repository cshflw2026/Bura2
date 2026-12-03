/**
 * Pure multi-touch + keyboard input mapper for ON_FOOT and DRIVING modes.
 * Tracks every pointerId independently across sticks, buttons, and look drag.
 * Zero DOM, zero WebGL, zero Math.random(), zero per-frame heap allocations.
 */

export const DRIVE_CONTROL_SCHEMES = Object.freeze(['steer_only', 'steer_gas', 'buttons']);
export const DEFAULT_DRIVE_CONTROL = 'steer_only';
export const STICK_DEADZONE = 0.08;

const MAX_POINTERS = 16;

export function normalizeDriveControl(scheme) {
  return DRIVE_CONTROL_SCHEMES.includes(scheme) ? scheme : DEFAULT_DRIVE_CONTROL;
}

export function cycleDriveControl(scheme) {
  const cur = normalizeDriveControl(scheme);
  const idx = DRIVE_CONTROL_SCHEMES.indexOf(cur);
  return DRIVE_CONTROL_SCHEMES[(idx + 1) % DRIVE_CONTROL_SCHEMES.length];
}

export function applyStickDeadzone(v, deadZone = STICK_DEADZONE) {
  if (!Number.isFinite(v)) return 0;
  const absV = Math.abs(v);
  if (absV <= deadZone) return 0;
  const scaled = (absV - deadZone) / Math.max(0.05, 1 - deadZone);
  return Math.sign(v) * (scaled > 1 ? 1 : scaled);
}

function createStickState() {
  return {
    active: false,
    pointerId: null,
    centerX: 0,
    centerY: 0,
    baseCenterX: 0,
    baseCenterY: 0,
    maxR: 34,
    x: 0,
    y: 0,
    knobPx: 0,
    knobPy: 0,
  };
}

export function createInputMapperState({
  aimToggleMode = true,
  driveControl = DEFAULT_DRIVE_CONTROL,
  steerSensitivity = 100,
} = {}) {
  const pointers = [];
  for (let i = 0; i < MAX_POINTERS; i++) {
    pointers.push({ active: false, pointerId: -1, target: '' });
  }

  return {
    pointers,
    counts: {
      left: 0,
      right: 0,
      gas: 0,
      brake: 0,
      sprint: 0,
      fire: 0,
      aim: 0,
    },
    keys: {
      left: false,
      right: false,
      up: false,
      down: false,
      sprint: false,
      fire: false,
      aim: false,
    },
    moveStick: createStickState(),
    driveStick: createStickState(),
    look: {
      active: false,
      pointerId: null,
      lastX: 0,
      lastY: 0,
      deltaYaw: 0,
      deltaPitch: 0,
    },
    aimToggleMode: Boolean(aimToggleMode),
    aimToggled: false,
    driveControl: normalizeDriveControl(driveControl),
    steerSensitivity: Number.isFinite(steerSensitivity) ? steerSensitivity : 100,
    pendingReload: false,
    pendingSwitch: false,
    frameInput: {
      steer: 0,
      throttle: 0,
      brake: 0,
      steerSensitivity: 100,
      moveX: 0,
      moveY: 0,
      sprint: false,
      aim: false,
      fire: false,
      reloadPressed: false,
      switchPressed: false,
      lookDeltaYaw: 0,
      lookDeltaPitch: 0,
    },
  };
}

function findPointerSlot(state, pointerId) {
  for (let i = 0; i < MAX_POINTERS; i++) {
    const p = state.pointers[i];
    if (p.active && p.pointerId === pointerId) return p;
  }
  return null;
}

function allocPointerSlot(state, pointerId, target) {
  for (let i = 0; i < MAX_POINTERS; i++) {
    const p = state.pointers[i];
    if (!p.active) {
      p.active = true;
      p.pointerId = pointerId;
      p.target = target;
      return p;
    }
  }
  return null;
}

function updateStickAxes(stick, clientX, clientY) {
  const dx = clientX - stick.centerX;
  const dy = clientY - stick.centerY;
  const dist = Math.hypot(dx, dy);
  const clamped = dist > stick.maxR ? stick.maxR : dist;
  const nx = dist > 0.5 ? (dx / dist) * (clamped / stick.maxR) : 0;
  const ny = dist > 0.5 ? -(dy / dist) * (clamped / stick.maxR) : 0;
  stick.x = nx;
  stick.y = ny;
  stick.knobPx = nx * stick.maxR;
  stick.knobPy = -ny * stick.maxR;
}

function resetStickState(stick) {
  stick.active = false;
  stick.pointerId = null;
  stick.x = 0;
  stick.y = 0;
  stick.knobPx = 0;
  stick.knobPy = 0;
}

export function pointerDown(state, pointerId, target, clientX = 0, clientY = 0, bounds = null) {
  if (!state || pointerId === undefined || pointerId === null) return false;
  // Never rebind an already-active pointerId to another target
  if (findPointerSlot(state, pointerId)) return false;

  if (target === 'moveStick' || target === 'driveStick') {
    const stick = target === 'moveStick' ? state.moveStick : state.driveStick;
    if (stick.active) return false;
    const slot = allocPointerSlot(state, pointerId, target);
    if (!slot) return false;
    const bw = bounds && Number.isFinite(bounds.width) ? bounds.width : 104;
    const bh = bounds && Number.isFinite(bounds.height) ? bounds.height : 104;
    const bl = bounds && Number.isFinite(bounds.left) ? bounds.left : clientX - bw * 0.5;
    const bt = bounds && Number.isFinite(bounds.top) ? bounds.top : clientY - bh * 0.5;
    stick.active = true;
    stick.pointerId = pointerId;
    stick.baseCenterX = bl + bw * 0.5;
    stick.baseCenterY = bt + bh * 0.5;
    stick.maxR = Math.max(24, bw * 0.34);
    // Floating joystick centers on initial touch point
    stick.centerX = Number.isFinite(clientX) ? clientX : stick.baseCenterX;
    stick.centerY = Number.isFinite(clientY) ? clientY : stick.baseCenterY;
    updateStickAxes(stick, stick.centerX, stick.centerY);
    return true;
  }

  if (target === 'lookZone') {
    if (state.look.active) return false;
    const slot = allocPointerSlot(state, pointerId, 'lookZone');
    if (!slot) return false;
    state.look.active = true;
    state.look.pointerId = pointerId;
    state.look.lastX = clientX;
    state.look.lastY = clientY;
    return true;
  }

  if (target === 'aim') {
    const slot = allocPointerSlot(state, pointerId, state.aimToggleMode ? 'aimTap' : 'aim');
    if (!slot) return false;
    if (state.aimToggleMode) {
      state.aimToggled = !state.aimToggled;
    } else {
      state.counts.aim += 1;
    }
    return true;
  }

  if (target === 'reload') {
    const slot = allocPointerSlot(state, pointerId, 'reload');
    if (!slot) return false;
    state.pendingReload = true;
    return true;
  }

  if (target === 'weapon') {
    const slot = allocPointerSlot(state, pointerId, 'weapon');
    if (!slot) return false;
    state.pendingSwitch = true;
    return true;
  }

  if (target in state.counts) {
    const slot = allocPointerSlot(state, pointerId, target);
    if (!slot) return false;
    state.counts[target] += 1;
    return true;
  }

  return false;
}

export function pointerMove(state, pointerId, clientX, clientY) {
  if (!state) return false;
  const slot = findPointerSlot(state, pointerId);
  if (!slot) return false;

  if (slot.target === 'moveStick') {
    updateStickAxes(state.moveStick, clientX, clientY);
    return true;
  }
  if (slot.target === 'driveStick') {
    updateStickAxes(state.driveStick, clientX, clientY);
    return true;
  }
  if (slot.target === 'lookZone' && state.look.pointerId === pointerId) {
    const dx = clientX - state.look.lastX;
    const dy = clientY - state.look.lastY;
    state.look.lastX = clientX;
    state.look.lastY = clientY;
    state.look.deltaYaw -= dx * 0.0055;
    state.look.deltaPitch += dy * 0.0036;
    return true;
  }
  return false;
}

export function pointerUpOrCancel(state, pointerId) {
  if (!state) return false;
  const slot = findPointerSlot(state, pointerId);
  if (!slot) return false;
  const target = slot.target;
  slot.active = false;
  slot.pointerId = -1;
  slot.target = '';

  if (target === 'moveStick') {
    resetStickState(state.moveStick);
    return true;
  }
  if (target === 'driveStick') {
    resetStickState(state.driveStick);
    return true;
  }
  if (target === 'lookZone') {
    state.look.active = false;
    state.look.pointerId = null;
    return true;
  }
  if (target in state.counts && state.counts[target] > 0) {
    state.counts[target] -= 1;
    return true;
  }
  return true;
}

export function clearInputMapper(state) {
  if (!state) return;
  for (let i = 0; i < MAX_POINTERS; i++) {
    state.pointers[i].active = false;
    state.pointers[i].pointerId = -1;
    state.pointers[i].target = '';
  }
  state.counts.left = 0;
  state.counts.right = 0;
  state.counts.gas = 0;
  state.counts.brake = 0;
  state.counts.sprint = 0;
  state.counts.fire = 0;
  state.counts.aim = 0;
  state.keys.left = false;
  state.keys.right = false;
  state.keys.up = false;
  state.keys.down = false;
  state.keys.sprint = false;
  state.keys.fire = false;
  state.keys.aim = false;
  state.aimToggled = false;
  state.pendingReload = false;
  state.pendingSwitch = false;
  resetStickState(state.moveStick);
  resetStickState(state.driveStick);
  state.look.active = false;
  state.look.pointerId = null;
  state.look.deltaYaw = 0;
  state.look.deltaPitch = 0;
}

export function sampleInputMapper(state) {
  const out = state.frameInput;
  const kMoveX = (state.keys.right ? 1 : 0) - (state.keys.left ? 1 : 0);
  const kMoveY = (state.keys.up ? 1 : 0) - (state.keys.down ? 1 : 0);
  const stickMoveX = applyStickDeadzone(state.moveStick.x, STICK_DEADZONE);
  const stickMoveY = applyStickDeadzone(state.moveStick.y, STICK_DEADZONE);
  out.moveX = Math.abs(stickMoveX) > 0 ? stickMoveX : kMoveX;
  out.moveY = Math.abs(stickMoveY) > 0 ? stickMoveY : kMoveY;

  out.sprint = state.counts.sprint > 0 || state.keys.sprint;
  out.aim = state.aimToggleMode ? state.aimToggled : (state.counts.aim > 0 || state.keys.aim);
  out.fire = state.counts.fire > 0 || state.keys.fire;
  out.reloadPressed = state.pendingReload;
  out.switchPressed = state.pendingSwitch;
  state.pendingReload = false;
  state.pendingSwitch = false;

  out.lookDeltaYaw = state.look.deltaYaw;
  out.lookDeltaPitch = state.look.deltaPitch;
  state.look.deltaYaw = 0;
  state.look.deltaPitch = 0;

  const btnLeft = state.counts.left > 0 || state.keys.left;
  const btnRight = state.counts.right > 0 || state.keys.right;
  const btnSteer = (btnLeft ? 1 : 0) - (btnRight ? 1 : 0);
  const btnGas = state.counts.gas > 0 || state.keys.up ? 1 : 0;
  const btnBrake = state.counts.brake > 0 || state.keys.down ? 1 : 0;

  if (state.driveControl === 'buttons') {
    out.steer = btnSteer;
    out.throttle = btnGas;
    out.brake = btnBrake;
  } else {
    // Negate stick horizontal axis so stick left (-x) produces positive steer (+heading)
    const stickSteer = -applyStickDeadzone(state.driveStick.x, STICK_DEADZONE);
    out.steer = Math.abs(stickSteer) > 0 ? stickSteer : btnSteer;

    if (state.driveControl === 'steer_gas') {
      const stickY = applyStickDeadzone(state.driveStick.y, STICK_DEADZONE);
      const stickGas = stickY > 0 ? stickY : 0;
      const stickBrake = stickY < 0 ? -stickY : 0;
      out.throttle = Math.max(btnGas, stickGas);
      out.brake = Math.max(btnBrake, stickBrake);
    } else {
      out.throttle = btnGas;
      out.brake = btnBrake;
    }
  }
  out.steerSensitivity = state.steerSensitivity;
  return out;
}
