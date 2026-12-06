import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HUD_LAYOUT_SPECS,
  computeHudLayout,
  validateHudLayout,
} from '../src/hud-layout.js';

const VIEWPORTS = [
  { name: '568x320', width: 568, height: 320 },
  { name: '844x390', width: 844, height: 390 },
  { name: '667x375', width: 667, height: 375 },
  { name: '915x412', width: 915, height: 412 },
  { name: '932x430', width: 932, height: 430 },
  { name: '740x360', width: 740, height: 360 },
];

const INSETS = [
  { name: 'no-inset', safeLeft: 0, safeRight: 0 },
  { name: '44px-insets', safeLeft: 44, safeRight: 44 },
];

test('HUD layout keeps all buttons >=44px, inside safe area, and non-overlapping across viewports, insets, modes, and mirror', () => {
  const configs = [
    { mode: 'ON_FOOT', controlScheme: 'steer_only', showContext: true, showUnstuck: false },
    { mode: 'DRIVING', controlScheme: 'steer_only', showContext: true, showUnstuck: true },
    { mode: 'DRIVING', controlScheme: 'steer_gas', showContext: true, showUnstuck: true },
    { mode: 'DRIVING', controlScheme: 'buttons', showContext: true, showUnstuck: true },
  ];

  for (const vp of VIEWPORTS) {
    for (const inset of INSETS) {
      for (const leftHanded of [false, true]) {
        for (const cfg of configs) {
          const layout = computeHudLayout({
            width: vp.width,
            height: vp.height,
            safeLeft: inset.safeLeft,
            safeRight: inset.safeRight,
            safeTop: 0,
            safeBottom: 0,
            mode: cfg.mode,
            controlScheme: cfg.controlScheme,
            leftHanded,
            showContext: cfg.showContext,
            showUnstuck: cfg.showUnstuck,
          });
          const errors = validateHudLayout(layout);
          assert.deepEqual(
            errors,
            [],
            `Layout failed for ${vp.name} ${inset.name} lh=${leftHanded} ${cfg.mode}/${cfg.controlScheme}: ${errors.join('; ')}`
          );
        }
      }
    }
  }
});

test('on-foot Aim button sits above & slightly right of move stick (>=56px, outside drag radius) and mirrors cleanly', () => {
  const rh = computeHudLayout({ width: 844, height: 390, mode: 'ON_FOOT', leftHanded: false });
  assert.ok(rh.named.btnAim.width >= 56 && rh.named.btnAim.height >= 56);
  assert.ok(rh.named.btnAim.bottom < rh.named.moveStick.top, 'Aim must sit above move stick');
  assert.ok(rh.named.btnAim.cx > rh.named.moveStick.cx, 'Aim must sit slightly right of move stick center');
  const distRh = Math.hypot(rh.named.btnAim.cx - rh.named.moveStick.cx, rh.named.btnAim.cy - rh.named.moveStick.cy);
  assert.ok(distRh > HUD_LAYOUT_SPECS.stickDragRadiusPx + rh.named.btnAim.width * 0.5);

  // Right cluster retains Fire (largest), Reload, Weapon, Sprint
  assert.ok(rh.named.btnFire.width > rh.named.btnSprint.width);
  assert.ok(rh.named.btnFire.width > rh.named.btnReload.width);
  assert.ok(rh.named.btnFire.width > rh.named.btnWeapon.width);

  // Left-handed mirror swaps clusters cleanly
  const lh = computeHudLayout({ width: 844, height: 390, mode: 'ON_FOOT', leftHanded: true });
  assert.ok(lh.named.moveStick.cx > lh.named.btnFire.cx);
  assert.ok(lh.named.btnAim.bottom < lh.named.moveStick.top);
  assert.ok(lh.named.btnAim.cx < lh.named.moveStick.cx, 'Mirrored Aim sits slightly left of mirrored stick center');

  // Story / cutscene elements meet touch targets and avoid controls
  assert.ok(rh.btnCutsceneSkip.width >= 44 && rh.btnCutsceneSkip.height >= 44);
  assert.ok(rh.btnMissionAccept.height >= 44 && rh.btnMissionDecline.height >= 44);
  assert.ok(rh.btnMissionRetry.height >= 44 && rh.btnMissionAbandon.height >= 44);
  assert.ok(rh.subtitleBox.bottom <= rh.combatVitals.top);
});
