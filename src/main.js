import { detectInitialLang, t } from './i18n.js';
import {
  createCarState,
  resetCarState,
  stepCarPhysics,
  speedToKmh,
} from './physics.js';
import { createCameraState, updateChaseCamera } from './camera.js';
import { createHarborScene } from './scene.js';

const params = new URLSearchParams(window.location.search);
const isDebug = params.has('debug');

let currentLang = detectInitialLang();
let paused = false;
let deferredInstallPrompt = null;

const el = {
  canvas: document.getElementById('game-canvas'),
  loadingOverlay: document.getElementById('loading-overlay'),
  loadingTitle: document.getElementById('loading-title'),
  loadingSub: document.getElementById('loading-sub'),
  rotateTitle: document.getElementById('rotate-title'),
  rotateHint: document.getElementById('rotate-hint'),
  hud: document.getElementById('hud'),
  speedValue: document.getElementById('speed-value'),
  speedUnit: document.getElementById('speed-unit'),
  btnPause: document.getElementById('btn-pause'),
  btnLeft: document.getElementById('btn-left'),
  btnRight: document.getElementById('btn-right'),
  btnGas: document.getElementById('btn-gas'),
  btnBrake: document.getElementById('btn-brake'),
  labelGas: document.getElementById('label-gas'),
  labelBrake: document.getElementById('label-brake'),
  pauseModal: document.getElementById('pause-modal'),
  pauseTitle: document.getElementById('pause-title'),
  btnResume: document.getElementById('btn-resume'),
  btnRestart: document.getElementById('btn-restart'),
  btnLighting: document.getElementById('btn-lighting'),
  btnLang: document.getElementById('btn-lang'),
  btnInstall: document.getElementById('btn-install'),
  iosHint: document.getElementById('ios-install-hint'),
  debugOverlay: document.getElementById('debug-overlay'),
};

// Pre-allocated input state (zero per-frame allocations)
const pointerState = {
  left: new Set(),
  right: new Set(),
  gas: new Set(),
  brake: new Set(),
};

const keyState = {
  left: false,
  right: false,
  gas: false,
  brake: false,
};

const inputFrame = {
  steer: 0,
  throttle: 0,
  brake: 0,
};

function bindTouchButton(button, bucketName) {
  const bucket = pointerState[bucketName];

  const activate = (e) => {
    e.preventDefault();
    bucket.add(e.pointerId);
    button.classList.add('is-active');
    if (button.setPointerCapture) {
      try {
        button.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if synthetic pointer event cannot be captured.
      }
    }
  };

  const deactivate = (e) => {
    bucket.delete(e.pointerId);
    if (bucket.size === 0) {
      button.classList.remove('is-active');
    }
  };

  button.addEventListener('pointerdown', activate);
  button.addEventListener('pointerup', deactivate);
  button.addEventListener('pointercancel', deactivate);
  button.addEventListener('lostpointercapture', deactivate);
}

bindTouchButton(el.btnLeft, 'left');
bindTouchButton(el.btnRight, 'right');
bindTouchButton(el.btnGas, 'gas');
bindTouchButton(el.btnBrake, 'brake');

function clearActiveInputs() {
  pointerState.left.clear();
  pointerState.right.clear();
  pointerState.gas.clear();
  pointerState.brake.clear();
  keyState.left = false;
  keyState.right = false;
  keyState.gas = false;
  keyState.brake = false;
  el.btnLeft.classList.remove('is-active');
  el.btnRight.classList.remove('is-active');
  el.btnGas.classList.remove('is-active');
  el.btnBrake.classList.remove('is-active');
}

function isStandaloneMode() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches ||
    window.navigator.standalone === true
  );
}

function isIOS() {
  return /iphone|ipad|ipod/i.test(window.navigator.userAgent);
}

function updateInstallUI() {
  if (isStandaloneMode()) {
    el.btnInstall.hidden = true;
    el.iosHint.hidden = true;
    return;
  }
  if (deferredInstallPrompt || isIOS()) {
    el.btnInstall.hidden = false;
  } else {
    el.btnInstall.hidden = true;
  }
}

function applyTranslations(isNight) {
  document.documentElement.lang = currentLang;
  document.title = t(currentLang, 'appTitle');
  el.loadingTitle.textContent = t(currentLang, 'appTitle');
  el.loadingSub.textContent = t(currentLang, 'loading');
  el.rotateTitle.textContent = t(currentLang, 'rotateTitle');
  el.rotateHint.textContent = t(currentLang, 'rotateHint');
  el.speedUnit.textContent = t(currentLang, 'speedUnit');
  el.btnPause.setAttribute('aria-label', t(currentLang, 'pause'));
  el.btnLeft.setAttribute('aria-label', t(currentLang, 'steerLeft'));
  el.btnRight.setAttribute('aria-label', t(currentLang, 'steerRight'));
  el.btnGas.setAttribute('aria-label', t(currentLang, 'gas'));
  el.btnBrake.setAttribute('aria-label', t(currentLang, 'brake'));
  el.labelGas.textContent = t(currentLang, 'gas');
  el.labelBrake.textContent = t(currentLang, 'brake');
  el.pauseTitle.textContent = t(currentLang, 'pausedTitle');
  el.btnResume.textContent = t(currentLang, 'resume');
  el.btnRestart.textContent = t(currentLang, 'restart');
  el.btnLighting.textContent = t(
    currentLang,
    isNight ? 'lightingToGolden' : 'lightingToNight'
  );
  el.btnLang.textContent = t(currentLang, 'languageToggle');
  el.btnInstall.textContent = t(currentLang, 'installApp');
  el.iosHint.textContent = t(currentLang, 'iosInstallSteps');
}

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  updateInstallUI();
});

window.addEventListener('appinstalled', () => {
  deferredInstallPrompt = null;
  updateInstallUI();
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {
      // Service worker registration failure should not block gameplay.
    });
  });
}

async function boot() {
  applyTranslations(false);
  updateInstallUI();

  const world = await createHarborScene(el.canvas);
  const car = createCarState();
  const camState = createCameraState(car);

  if (params.get('mode') === 'night') {
    world.setNightMode(true);
    applyTranslations(true);
  }

  function setPaused(nextPaused) {
    paused = nextPaused;
    el.pauseModal.hidden = !paused;
    if (paused) {
      clearActiveInputs();
      updateInstallUI();
    }
  }

  el.btnPause.addEventListener('click', () => setPaused(true));
  el.btnResume.addEventListener('click', () => setPaused(false));
  el.btnRestart.addEventListener('click', () => {
    resetCarState(car);
    const freshCam = createCameraState(car);
    camState.posX = freshCam.posX;
    camState.posY = freshCam.posY;
    camState.posZ = freshCam.posZ;
    camState.lookX = freshCam.lookX;
    camState.lookY = freshCam.lookY;
    camState.lookZ = freshCam.lookZ;
    setPaused(false);
  });

  el.btnLighting.addEventListener('click', () => {
    const nextNight = !world.getNightMode();
    world.setNightMode(nextNight);
    applyTranslations(nextNight);
  });

  el.btnLang.addEventListener('click', () => {
    currentLang = currentLang === 'hr' ? 'en' : 'hr';
    try {
      localStorage.setItem('lukavala_lang', currentLang);
    } catch {
      // Ignore storage errors.
    }
    applyTranslations(world.getNightMode());
  });

  el.btnInstall.addEventListener('click', async () => {
    if (deferredInstallPrompt) {
      await deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      if (choice && choice.outcome === 'accepted') {
        deferredInstallPrompt = null;
      }
      updateInstallUI();
    } else if (isIOS()) {
      el.iosHint.hidden = !el.iosHint.hidden;
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') keyState.left = true;
    if (e.code === 'ArrowRight' || e.code === 'KeyD') keyState.right = true;
    if (e.code === 'ArrowUp' || e.code === 'KeyW') keyState.gas = true;
    if (e.code === 'ArrowDown' || e.code === 'KeyS') keyState.brake = true;
    if (e.code === 'Escape' || e.code === 'KeyP') setPaused(!paused);
  });

  window.addEventListener('keyup', (e) => {
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') keyState.left = false;
    if (e.code === 'ArrowRight' || e.code === 'KeyD') keyState.right = false;
    if (e.code === 'ArrowUp' || e.code === 'KeyW') keyState.gas = false;
    if (e.code === 'ArrowDown' || e.code === 'KeyS') keyState.brake = false;
  });

  window.addEventListener('resize', () => world.resize());
  window.addEventListener('blur', () => clearActiveInputs());

  if (isDebug) {
    el.debugOverlay.hidden = false;
  }

  let renderCount = 0;

  // Expose read-only inspection state for CI Playwright tests
  window.__LUKA_VALA__ = {
    getCar: () => car,
    getCamera: () => camState,
    getBuildingBoxes: () => world.buildingBoxes,
    getNightMode: () => world.getNightMode(),
    getRenderCount: () => renderCount,
    setNightMode: (night) => {
      world.setNightMode(night);
      applyTranslations(night);
    },
    setPaused,
  };

  let lastTime = performance.now();
  let startTime = lastTime;
  let emaFrameMs = 16.6;
  let lastSpeedDisplayed = -1;
  let debugAccum = 0;

  // Initial sync before revealing scene
  world.syncFrame(car, camState, 0);
  world.render();
  el.loadingOverlay.hidden = true;
  el.hud.hidden = false;

  function tick() {
    const now = performance.now();
    const rawDtMs = now - lastTime;
    lastTime = now;
    const dt = Math.min(0.05, Math.max(0.001, rawDtMs * 0.001));
    const elapsed = (now - startTime) * 0.001;

    if (!paused) {
      const steerLeft = pointerState.left.size > 0 || keyState.left;
      const steerRight = pointerState.right.size > 0 || keyState.right;
      const gasPressed = pointerState.gas.size > 0 || keyState.gas;
      const brakePressed = pointerState.brake.size > 0 || keyState.brake;

      inputFrame.steer = (steerLeft ? 1 : 0) - (steerRight ? 1 : 0);
      inputFrame.throttle = gasPressed ? 1 : 0;
      inputFrame.brake = brakePressed ? 1 : 0;

      stepCarPhysics(car, inputFrame, dt, world.obstacles);
      updateChaseCamera(camState, car, dt, world.buildingBoxes);

      const kmh = speedToKmh(car.speed);
      if (kmh !== lastSpeedDisplayed) {
        lastSpeedDisplayed = kmh;
        el.speedValue.textContent = String(kmh);
      }
    }

    world.syncFrame(car, camState, elapsed);
    world.render();
    renderCount += 1;

    emaFrameMs = emaFrameMs * 0.9 + rawDtMs * 0.1;
    world.updateDynamicResolution(emaFrameMs, isDebug);

    if (isDebug) {
      debugAccum += rawDtMs;
      if (debugAccum > 200) {
        debugAccum = 0;
        const fps = Math.round(1000 / Math.max(1, emaFrameMs));
        const calls = world.renderer.info.render.calls;
        const dpr = world.getPixelRatio().toFixed(2);
        el.debugOverlay.textContent = `${emaFrameMs.toFixed(1)} ms | ${fps} fps | DPR ${dpr} | ${calls} draws`;
      }
    }

    if (world.isSoftwareGl) {
      world.afterDraw(tick);
    } else {
      requestAnimationFrame(tick);
    }
  }

  if (world.isSoftwareGl) {
    world.afterDraw(tick);
  } else {
    requestAnimationFrame(tick);
  }
}

boot().catch((err) => {
  console.error('Failed to start Luka Vala:', err);
  el.loadingSub.textContent = err.message || 'Load error';
});
