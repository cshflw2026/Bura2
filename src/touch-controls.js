/**
 * Touch + keyboard input controller delegating multi-touch state to pure input-mapper.js.
 * Supports ON_FOOT (left moveStick + left Aim + look drag + combat cluster) and
 * DRIVING (floating analog driveStick in steer_only/steer_gas or buttons, plus gas/brake).
 * Zero per-frame allocations.
 */
import { PLAYER_MODES } from './player.js';
import { normalizeSteerSensitivity } from './steering.js';
import {
  clearInputMapper,
  createInputMapperState,
  normalizeDriveControl,
  pointerDown,
  pointerMove,
  pointerUpOrCancel,
  sampleInputMapper,
} from './input-mapper.js';

export function createInputController(elements, onContextAction, onPauseToggle) {
  const mapper = createInputMapperState({ aimToggleMode: true });
  let cachedDriveControl = mapper.driveControl;

  function syncButtonClass(btn, active) {
    if (btn) btn.classList.toggle('is-active', Boolean(active));
  }

  function syncStickVisual(stickEl, visualEl, knobEl, stickState) {
    if (!stickEl || !knobEl) return;
    stickEl.classList.toggle('is-active', stickState.active);
    if (visualEl) {
      const dx = stickState.active ? stickState.centerX - stickState.baseCenterX : 0;
      const dy = stickState.active ? stickState.centerY - stickState.baseCenterY : 0;
      visualEl.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;
    }
    knobEl.style.transform = `translate3d(${stickState.knobPx.toFixed(1)}px, ${stickState.knobPy.toFixed(1)}px, 0)`;
  }

  function bindHoldButton(button, bucketName) {
    if (!button) return;
    const activate = (e) => {
      e.preventDefault();
      if (!pointerDown(mapper, e.pointerId, bucketName, e.clientX, e.clientY)) return;
      if (bucketName === 'aim') {
        syncButtonClass(button, mapper.aimToggleMode ? mapper.aimToggled : mapper.counts.aim > 0);
      } else {
        syncButtonClass(button, mapper.counts[bucketName] > 0);
      }
      if (button.setPointerCapture) {
        try { button.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      }
    };
    const deactivate = (e) => {
      if (!pointerUpOrCancel(mapper, e.pointerId)) return;
      if (bucketName === 'aim') {
        if (!mapper.aimToggleMode) syncButtonClass(button, mapper.counts.aim > 0);
      } else {
        syncButtonClass(button, mapper.counts[bucketName] > 0);
      }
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
  bindHoldButton(elements.btnFire, 'fire');
  bindHoldButton(elements.btnAim, 'aim');

  function bindTapButton(button, targetName) {
    if (!button) return;
    button.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      pointerDown(mapper, e.pointerId, targetName, e.clientX, e.clientY);
      if (button.setPointerCapture) {
        try { button.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      }
    });
    const endTap = (e) => pointerUpOrCancel(mapper, e.pointerId);
    button.addEventListener('pointerup', endTap);
    button.addEventListener('pointercancel', endTap);
    button.addEventListener('lostpointercapture', endTap);
  }

  bindTapButton(elements.btnReload, 'reload');
  bindTapButton(elements.btnWeapon, 'weapon');

  function bindStick(stickEl, visualEl, knobEl, targetName, stickState) {
    if (!stickEl) return;
    stickEl.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const rect = stickEl.getBoundingClientRect();
      if (!pointerDown(mapper, e.pointerId, targetName, e.clientX, e.clientY, rect)) return;
      syncStickVisual(stickEl, visualEl, knobEl, stickState);
      if (stickEl.setPointerCapture) {
        try { stickEl.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      }
    });
    stickEl.addEventListener('pointermove', (e) => {
      if (e.pointerId !== stickState.pointerId) return;
      e.preventDefault();
      pointerMove(mapper, e.pointerId, e.clientX, e.clientY);
      syncStickVisual(stickEl, visualEl, knobEl, stickState);
    });
    const endStick = (e) => {
      if (pointerUpOrCancel(mapper, e.pointerId)) {
        syncStickVisual(stickEl, visualEl, knobEl, stickState);
      }
    };
    stickEl.addEventListener('pointerup', endStick);
    stickEl.addEventListener('pointercancel', endStick);
    stickEl.addEventListener('lostpointercapture', endStick);
  }

  bindStick(elements.moveStick, null, elements.moveKnob, 'moveStick', mapper.moveStick);
  bindStick(elements.driveStick, elements.driveStickVisual, elements.driveKnob, 'driveStick', mapper.driveStick);

  const lookEl = elements.lookZone;
  if (lookEl) {
    lookEl.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (!pointerDown(mapper, e.pointerId, 'lookZone', e.clientX, e.clientY)) return;
      if (lookEl.setPointerCapture) {
        try { lookEl.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      }
    });
    lookEl.addEventListener('pointermove', (e) => {
      if (e.pointerId !== mapper.look.pointerId) return;
      e.preventDefault();
      pointerMove(mapper, e.pointerId, e.clientX, e.clientY);
    });
    const endLook = (e) => pointerUpOrCancel(mapper, e.pointerId);
    lookEl.addEventListener('pointerup', endLook);
    lookEl.addEventListener('pointercancel', endLook);
    lookEl.addEventListener('lostpointercapture', endLook);
  }

  elements.btnContext.addEventListener('click', (e) => {
    e.preventDefault();
    onContextAction();
  });

  window.addEventListener('keydown', (e) => {
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') mapper.keys.left = true;
    if (e.code === 'ArrowRight' || e.code === 'KeyD') mapper.keys.right = true;
    if (e.code === 'ArrowUp' || e.code === 'KeyW') mapper.keys.up = true;
    if (e.code === 'ArrowDown' || e.code === 'KeyS') mapper.keys.down = true;
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') mapper.keys.sprint = true;
    if (e.code === 'Space' || e.code === 'KeyJ') mapper.keys.fire = true;
    if (e.code === 'KeyC' || e.code === 'KeyV') {
      if (mapper.aimToggleMode) {
        if (!e.repeat) {
          mapper.aimToggled = !mapper.aimToggled;
          syncButtonClass(elements.btnAim, mapper.aimToggled);
        }
      } else {
        mapper.keys.aim = true;
      }
    }
    if (e.code === 'KeyR' && !e.repeat) mapper.pendingReload = true;
    if (e.code === 'KeyQ' && !e.repeat) mapper.pendingSwitch = true;
    if ((e.code === 'KeyE' || e.code === 'KeyF') && !e.repeat) onContextAction();
    if ((e.code === 'Escape' || e.code === 'KeyP') && !e.repeat) onPauseToggle();
  });

  window.addEventListener('keyup', (e) => {
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') mapper.keys.left = false;
    if (e.code === 'ArrowRight' || e.code === 'KeyD') mapper.keys.right = false;
    if (e.code === 'ArrowUp' || e.code === 'KeyW') mapper.keys.up = false;
    if (e.code === 'ArrowDown' || e.code === 'KeyS') mapper.keys.down = false;
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') mapper.keys.sprint = false;
    if (e.code === 'Space' || e.code === 'KeyJ') mapper.keys.fire = false;
    if (e.code === 'KeyC' || e.code === 'KeyV') mapper.keys.aim = false;
  });

  function clear() {
    clearInputMapper(mapper);
    syncButtonClass(elements.btnLeft, false);
    syncButtonClass(elements.btnRight, false);
    syncButtonClass(elements.btnGas, false);
    syncButtonClass(elements.btnBrake, false);
    syncButtonClass(elements.btnSprint, false);
    syncButtonClass(elements.btnFire, false);
    syncButtonClass(elements.btnAim, false);
    syncStickVisual(elements.moveStick, null, elements.moveKnob, mapper.moveStick);
    syncStickVisual(elements.driveStick, elements.driveStickVisual, elements.driveKnob, mapper.driveStick);
  }

  function setAimToggleMode(enabled) {
    mapper.aimToggleMode = Boolean(enabled);
    if (!mapper.aimToggleMode) {
      mapper.aimToggled = false;
      syncButtonClass(elements.btnAim, false);
    }
  }

  function syncDriveSchemeDom() {
    const useButtons = cachedDriveControl === 'buttons';
    if (elements.driveStick) elements.driveStick.hidden = useButtons;
    if (elements.driveBtnGroup) elements.driveBtnGroup.hidden = !useButtons;
  }

  function setDriveControl(scheme) {
    cachedDriveControl = normalizeDriveControl(scheme);
    mapper.driveControl = cachedDriveControl;
    syncDriveSchemeDom();
  }

  function setSteerSensitivity(pct) {
    mapper.steerSensitivity = normalizeSteerSensitivity(pct);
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
    syncDriveSchemeDom();
    if (!isOnFoot) {
      mapper.aimToggled = false;
      syncButtonClass(elements.btnAim, false);
      if (elements.crosshair) elements.crosshair.hidden = true;
    }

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

  return {
    clear,
    sample: () => sampleInputMapper(mapper),
    syncModeUI,
    setAimToggleMode,
    setDriveControl,
    setSteerSensitivity,
  };
}
