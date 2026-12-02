/**
 * Touch + keyboard controls for ON_FOOT (virtual stick, right-half look drag, sprint, context)
 * and DRIVING (steer left/right, gas, brake, exit context). Zero per-frame allocations.
 */
import { PLAYER_MODES } from './player.js';

export function createInputController(elements, onContextAction, onPauseToggle) {
  const drivePointers = {
    left: new Set(),
    right: new Set(),
    gas: new Set(),
    brake: new Set(),
    sprint: new Set(),
  };

  const keys = {
    left: false,
    right: false,
    up: false,
    down: false,
    sprint: false,
  };

  const stick = {
    pointerId: null,
    centerX: 0,
    centerY: 0,
    maxR: 34,
    x: 0,
    y: 0,
  };

  const look = {
    pointerId: null,
    lastX: 0,
    lastY: 0,
    deltaYaw: 0,
    deltaPitch: 0,
  };

  const frameInput = {
    steer: 0,
    throttle: 0,
    brake: 0,
    moveX: 0,
    moveY: 0,
    sprint: false,
    lookDeltaYaw: 0,
    lookDeltaPitch: 0,
  };

  function bindHoldButton(button, bucketName) {
    const bucket = drivePointers[bucketName];
    const activate = (e) => {
      e.preventDefault();
      bucket.add(e.pointerId);
      button.classList.add('is-active');
      if (button.setPointerCapture) {
        try {
          button.setPointerCapture(e.pointerId);
        } catch {
          // Ignore synthetic pointer capture rejection
        }
      }
    };
    const deactivate = (e) => {
      bucket.delete(e.pointerId);
      if (bucket.size === 0) button.classList.remove('is-active');
    };
    button.addEventListener('pointerdown', activate);
    button.addEventListener('pointerup', deactivate);
    button.addEventListener('pointercancel', deactivate);
    button.addEventListener('lostpointercapture', deactivate);
  }

  bindHoldButton(elements.btnLeft, 'left');
  bindHoldButton(elements.btnRight, 'right');
  bindHoldButton(elements.btnGas, 'gas');
  bindHoldButton(elements.btnBrake, 'brake');
  bindHoldButton(elements.btnSprint, 'sprint');

  // Left virtual stick
  const stickEl = elements.moveStick;
  const knobEl = elements.moveKnob;

  function updateStickFromEvent(clientX, clientY) {
    const dx = clientX - stick.centerX;
    const dy = clientY - stick.centerY;
    const dist = Math.hypot(dx, dy);
    const clamped = dist > stick.maxR ? stick.maxR : dist;
    const nx = dist > 0.5 ? (dx / dist) * (clamped / stick.maxR) : 0;
    const ny = dist > 0.5 ? -(dy / dist) * (clamped / stick.maxR) : 0;
    stick.x = nx;
    stick.y = ny;
    const px = nx * stick.maxR;
    const py = -ny * stick.maxR;
    knobEl.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0)`;
  }

  function resetStick() {
    stick.pointerId = null;
    stick.x = 0;
    stick.y = 0;
    stickEl.classList.remove('is-active');
    knobEl.style.transform = 'translate3d(0px, 0px, 0)';
  }

  stickEl.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (stick.pointerId !== null) return;
    const rect = stickEl.getBoundingClientRect();
    stick.pointerId = e.pointerId;
    stick.centerX = rect.left + rect.width * 0.5;
    stick.centerY = rect.top + rect.height * 0.5;
    stick.maxR = Math.max(24, rect.width * 0.34);
    stickEl.classList.add('is-active');
    updateStickFromEvent(e.clientX, e.clientY);
    if (stickEl.setPointerCapture) {
      try {
        stickEl.setPointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    }
  });

  stickEl.addEventListener('pointermove', (e) => {
    if (e.pointerId !== stick.pointerId) return;
    e.preventDefault();
    updateStickFromEvent(e.clientX, e.clientY);
  });

  const endStick = (e) => {
    if (e.pointerId === stick.pointerId) resetStick();
  };
  stickEl.addEventListener('pointerup', endStick);
  stickEl.addEventListener('pointercancel', endStick);
  stickEl.addEventListener('lostpointercapture', endStick);

  // Right-half screen drag to rotate on-foot camera
  const lookEl = elements.lookZone;
  lookEl.addEventListener('pointerdown', (e) => {
    if (look.pointerId !== null) return;
    e.preventDefault();
    look.pointerId = e.pointerId;
    look.lastX = e.clientX;
    look.lastY = e.clientY;
    if (lookEl.setPointerCapture) {
      try {
        lookEl.setPointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    }
  });

  lookEl.addEventListener('pointermove', (e) => {
    if (e.pointerId !== look.pointerId) return;
    e.preventDefault();
    const dx = e.clientX - look.lastX;
    const dy = e.clientY - look.lastY;
    look.lastX = e.clientX;
    look.lastY = e.clientY;
    look.deltaYaw -= dx * 0.0055;
    look.deltaPitch += dy * 0.0036;
  });

  const endLook = (e) => {
    if (e.pointerId === look.pointerId) look.pointerId = null;
  };
  lookEl.addEventListener('pointerup', endLook);
  lookEl.addEventListener('pointercancel', endLook);
  lookEl.addEventListener('lostpointercapture', endLook);

  // Context button ("Uđi" / "Izađi")
  elements.btnContext.addEventListener('click', (e) => {
    e.preventDefault();
    onContextAction();
  });

  // Keyboard support
  window.addEventListener('keydown', (e) => {
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') keys.left = true;
    if (e.code === 'ArrowRight' || e.code === 'KeyD') keys.right = true;
    if (e.code === 'ArrowUp' || e.code === 'KeyW') keys.up = true;
    if (e.code === 'ArrowDown' || e.code === 'KeyS') keys.down = true;
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') keys.sprint = true;
    if ((e.code === 'KeyE' || e.code === 'KeyF') && !e.repeat) onContextAction();
    if ((e.code === 'Escape' || e.code === 'KeyP') && !e.repeat) onPauseToggle();
  });

  window.addEventListener('keyup', (e) => {
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') keys.left = false;
    if (e.code === 'ArrowRight' || e.code === 'KeyD') keys.right = false;
    if (e.code === 'ArrowUp' || e.code === 'KeyW') keys.up = false;
    if (e.code === 'ArrowDown' || e.code === 'KeyS') keys.down = false;
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') keys.sprint = false;
  });

  function clear() {
    drivePointers.left.clear();
    drivePointers.right.clear();
    drivePointers.gas.clear();
    drivePointers.brake.clear();
    drivePointers.sprint.clear();
    keys.left = false;
    keys.right = false;
    keys.up = false;
    keys.down = false;
    keys.sprint = false;
    elements.btnLeft.classList.remove('is-active');
    elements.btnRight.classList.remove('is-active');
    elements.btnGas.classList.remove('is-active');
    elements.btnBrake.classList.remove('is-active');
    elements.btnSprint.classList.remove('is-active');
    resetStick();
    look.pointerId = null;
    look.deltaYaw = 0;
    look.deltaPitch = 0;
  }

  function sample() {
    const kMoveX = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
    const kMoveY = (keys.up ? 1 : 0) - (keys.down ? 1 : 0);
    frameInput.moveX = Math.abs(stick.x) > 0.01 ? stick.x : kMoveX;
    frameInput.moveY = Math.abs(stick.y) > 0.01 ? stick.y : kMoveY;
    frameInput.sprint = drivePointers.sprint.size > 0 || keys.sprint;
    frameInput.lookDeltaYaw = look.deltaYaw;
    frameInput.lookDeltaPitch = look.deltaPitch;
    look.deltaYaw = 0;
    look.deltaPitch = 0;

    const steerLeft = drivePointers.left.size > 0 || keys.left;
    const steerRight = drivePointers.right.size > 0 || keys.right;
    frameInput.steer = (steerLeft ? 1 : 0) - (steerRight ? 1 : 0);
    frameInput.throttle = drivePointers.gas.size > 0 || keys.up ? 1 : 0;
    frameInput.brake = drivePointers.brake.size > 0 || keys.down ? 1 : 0;
    return frameInput;
  }

  function syncModeUI(mode, contextActionLabel, contextInactive = false) {
    const isOnFoot = mode === PLAYER_MODES.ON_FOOT;
    const isDriving = mode === PLAYER_MODES.DRIVING;

    elements.lookZone.hidden = !isOnFoot;
    elements.footLeftControls.hidden = !isOnFoot;
    elements.footRightControls.hidden = !isOnFoot;
    elements.driveLeftControls.hidden = !isDriving;
    elements.driveRightControls.hidden = !isDriving;
    elements.speedReadout.hidden = !isDriving;

    if (contextActionLabel) {
      elements.btnContext.hidden = false;
      elements.btnContext.classList.toggle('is-inactive', Boolean(contextInactive));
      elements.btnContext.setAttribute('aria-disabled', contextInactive ? 'true' : 'false');
      elements.labelContext.textContent = contextActionLabel;
      elements.btnContext.setAttribute('aria-label', contextActionLabel);
    } else {
      elements.btnContext.hidden = true;
      elements.btnContext.classList.remove('is-inactive');
      elements.btnContext.removeAttribute('aria-disabled');
    }
  }

  return { clear, sample, syncModeUI };
}
