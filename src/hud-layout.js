/**
 * Pure HUD touch-control layout solver (viewport + safe-area insets + left-handed mirror).
 * Zero DOM, zero WebGL, zero Math.random(), zero allocations when scratch rect objects are reused.
 */

export const HUD_LAYOUT_SPECS = Object.freeze({
  minTouchPx: 44,
  aimSizePx: 56,
  stickSizePx: 104,
  stickDragRadiusPx: 36,
  fireSizePx: 74,
  sprintSizePx: 56,
  combatSmSizePx: 48,
  steerBtnW: 66,
  steerBtnH: 58,
  brakeBtnW: 66,
  brakeBtnH: 62,
  gasBtnW: 66,
  gasBtnH: 76,
  contextBtnW: 104,
  contextBtnH: 46,
  unstuckBtnW: 132,
  unstuckBtnH: 46,
  pauseSizePx: 48,
  minimapSizePx: 96,
  speedReadoutW: 104,
  speedReadoutH: 44,
  vitalsW: 136,
  vitalsH: 30,
  minPadTop: 12,
  minPadBottom: 14,
  minPadSide: 16,
  clusterGap: 12,
  aimOffsetX: 90,
  aimOffsetBottom: 112,
});

function makeRect(x, y, width, height) {
  return {
    x,
    y,
    width,
    height,
    left: x,
    top: y,
    right: x + width,
    bottom: y + height,
    cx: x + width * 0.5,
    cy: y + height * 0.5,
  };
}

function mirrorRectX(rect, safeL, rightEdge) {
  const mx = safeL + (rightEdge - rect.right);
  return makeRect(mx, rect.y, rect.width, rect.height);
}

export function rectsOverlap(a, b) {
  if (!a || !b) return false;
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

export function isRectInsideBounds(rect, minX, minY, maxX, maxY) {
  return rect.left >= minX - 0.01 && rect.top >= minY - 0.01 && rect.right <= maxX + 0.01 && rect.bottom <= maxY + 0.01;
}

export function computeHudLayout({
  width = 844,
  height = 390,
  safeTop = 0,
  safeBottom = 0,
  safeLeft = 0,
  safeRight = 0,
  mode = 'ON_FOOT',
  controlScheme = 'steer_only',
  leftHanded = false,
  showContext = false,
  showUnstuck = false,
} = {}) {
  const safeL = Math.max(HUD_LAYOUT_SPECS.minPadSide, Number.isFinite(safeLeft) ? safeLeft : 0);
  const safeR = Math.max(HUD_LAYOUT_SPECS.minPadSide, Number.isFinite(safeRight) ? safeRight : 0);
  const safeT = Math.max(HUD_LAYOUT_SPECS.minPadTop, Number.isFinite(safeTop) ? safeTop : 0);
  const safeB = Math.max(HUD_LAYOUT_SPECS.minPadBottom, Number.isFinite(safeBottom) ? safeBottom : 0);

  const rightEdge = width - safeR;
  const bottomEdge = height - safeB;

  const isDriving = mode === 'DRIVING';
  const speedReadout = isDriving
    ? makeRect(safeL, safeT, HUD_LAYOUT_SPECS.speedReadoutW, HUD_LAYOUT_SPECS.speedReadoutH)
    : null;
  const minimapY = isDriving ? safeT + HUD_LAYOUT_SPECS.speedReadoutH + 6 : safeT;
  const mapSize = height <= 350 ? 60 : HUD_LAYOUT_SPECS.minimapSizePx;
  const minimap = makeRect(safeL, minimapY, mapSize, mapSize);

  const btnPause = makeRect(
    rightEdge - HUD_LAYOUT_SPECS.pauseSizePx,
    safeT,
    HUD_LAYOUT_SPECS.pauseSizePx,
    HUD_LAYOUT_SPECS.pauseSizePx
  );

  const vitalsBottom = height - Math.max(38, safeB + 34);
  const combatVitals = makeRect(
    width * 0.5 - HUD_LAYOUT_SPECS.vitalsW * 0.5,
    vitalsBottom - HUD_LAYOUT_SPECS.vitalsH,
    HUD_LAYOUT_SPECS.vitalsW,
    HUD_LAYOUT_SPECS.vitalsH
  );

  const buttons = [];
  const named = {};

  const pushBtn = (id, rect) => {
    const out = leftHanded ? mirrorRectX(rect, safeL, rightEdge) : rect;
    named[id] = out;
    buttons.push({ id, ...out });
    return out;
  };

  let stickCenter = null;
  let aimCenter = null;

  if (!isDriving) {
    const stickRect = makeRect(
      safeL,
      bottomEdge - HUD_LAYOUT_SPECS.stickSizePx,
      HUD_LAYOUT_SPECS.stickSizePx,
      HUD_LAYOUT_SPECS.stickSizePx
    );
    const placedStick = pushBtn('moveStick', stickRect);
    stickCenter = { x: placedStick.cx, y: placedStick.cy, dragRadius: HUD_LAYOUT_SPECS.stickDragRadiusPx };

    const aimRect = makeRect(
      safeL + HUD_LAYOUT_SPECS.aimOffsetX,
      bottomEdge - HUD_LAYOUT_SPECS.aimOffsetBottom - HUD_LAYOUT_SPECS.aimSizePx,
      HUD_LAYOUT_SPECS.aimSizePx,
      HUD_LAYOUT_SPECS.aimSizePx
    );
    const placedAim = pushBtn('btnAim', aimRect);
    aimCenter = { x: placedAim.cx, y: placedAim.cy };

    const fireRect = makeRect(
      rightEdge - HUD_LAYOUT_SPECS.fireSizePx,
      bottomEdge - HUD_LAYOUT_SPECS.fireSizePx,
      HUD_LAYOUT_SPECS.fireSizePx,
      HUD_LAYOUT_SPECS.fireSizePx
    );
    pushBtn('btnFire', fireRect);

    const sprintRect = makeRect(
      fireRect.left - HUD_LAYOUT_SPECS.clusterGap - HUD_LAYOUT_SPECS.sprintSizePx,
      bottomEdge - HUD_LAYOUT_SPECS.sprintSizePx,
      HUD_LAYOUT_SPECS.sprintSizePx,
      HUD_LAYOUT_SPECS.sprintSizePx
    );
    pushBtn('btnSprint', sprintRect);

    const topRowY = fireRect.top - HUD_LAYOUT_SPECS.clusterGap - HUD_LAYOUT_SPECS.combatSmSizePx;
    const weaponRect = makeRect(
      rightEdge - HUD_LAYOUT_SPECS.combatSmSizePx,
      topRowY,
      HUD_LAYOUT_SPECS.combatSmSizePx,
      HUD_LAYOUT_SPECS.combatSmSizePx
    );
    pushBtn('btnWeapon', weaponRect);

    const reloadRect = makeRect(
      weaponRect.left - HUD_LAYOUT_SPECS.clusterGap - HUD_LAYOUT_SPECS.combatSmSizePx,
      topRowY,
      HUD_LAYOUT_SPECS.combatSmSizePx,
      HUD_LAYOUT_SPECS.combatSmSizePx
    );
    pushBtn('btnReload', reloadRect);

    if (showContext) {
      const ctxRect = makeRect(
        rightEdge - HUD_LAYOUT_SPECS.contextBtnW,
        topRowY - 10 - HUD_LAYOUT_SPECS.contextBtnH,
        HUD_LAYOUT_SPECS.contextBtnW,
        HUD_LAYOUT_SPECS.contextBtnH
      );
      pushBtn('btnContext', ctxRect);
    }
  } else {
    if (controlScheme === 'buttons') {
      const btnLeftRect = makeRect(
        safeL,
        bottomEdge - HUD_LAYOUT_SPECS.steerBtnH,
        HUD_LAYOUT_SPECS.steerBtnW,
        HUD_LAYOUT_SPECS.steerBtnH
      );
      const btnRightRect = makeRect(
        btnLeftRect.right + HUD_LAYOUT_SPECS.clusterGap,
        bottomEdge - HUD_LAYOUT_SPECS.steerBtnH,
        HUD_LAYOUT_SPECS.steerBtnW,
        HUD_LAYOUT_SPECS.steerBtnH
      );
      pushBtn('btnLeft', btnLeftRect);
      pushBtn('btnRight', btnRightRect);
    } else {
      const stickRect = makeRect(
        safeL,
        bottomEdge - HUD_LAYOUT_SPECS.stickSizePx,
        HUD_LAYOUT_SPECS.stickSizePx,
        HUD_LAYOUT_SPECS.stickSizePx
      );
      const placedDriveStick = pushBtn('driveStick', stickRect);
      stickCenter = { x: placedDriveStick.cx, y: placedDriveStick.cy, dragRadius: HUD_LAYOUT_SPECS.stickDragRadiusPx };
    }

    const gasRect = makeRect(
      rightEdge - HUD_LAYOUT_SPECS.gasBtnW,
      bottomEdge - HUD_LAYOUT_SPECS.gasBtnH,
      HUD_LAYOUT_SPECS.gasBtnW,
      HUD_LAYOUT_SPECS.gasBtnH
    );
    const brakeRect = makeRect(
      gasRect.left - HUD_LAYOUT_SPECS.clusterGap - HUD_LAYOUT_SPECS.brakeBtnW,
      bottomEdge - HUD_LAYOUT_SPECS.brakeBtnH,
      HUD_LAYOUT_SPECS.brakeBtnW,
      HUD_LAYOUT_SPECS.brakeBtnH
    );
    pushBtn('btnBrake', brakeRect);
    pushBtn('btnGas', gasRect);

    let stackTop = gasRect.top;
    if (showContext) {
      const ctxRect = makeRect(
        rightEdge - HUD_LAYOUT_SPECS.contextBtnW,
        stackTop - 6 - HUD_LAYOUT_SPECS.contextBtnH,
        HUD_LAYOUT_SPECS.contextBtnW,
        HUD_LAYOUT_SPECS.contextBtnH
      );
      pushBtn('btnContext', ctxRect);
      stackTop = ctxRect.top;
    }
    if (showUnstuck) {
      const unstuckRect = makeRect(
        rightEdge - HUD_LAYOUT_SPECS.unstuckBtnW,
        stackTop - 6 - HUD_LAYOUT_SPECS.unstuckBtnH,
        HUD_LAYOUT_SPECS.unstuckBtnW,
        HUD_LAYOUT_SPECS.unstuckBtnH
      );
      pushBtn('btnUnstuck', unstuckRect);
    }
  }

  let leftEdgeMax = safeL;
  let rightEdgeMin = rightEdge;
  for (let i = 0; i < buttons.length; i++) {
    const b = buttons[i];
    if (b.cx < width * 0.5) leftEdgeMax = Math.max(leftEdgeMax, b.right);
    else rightEdgeMin = Math.min(rightEdgeMin, b.left);
  }
  const subPad = 8;
  const subAvailW = Math.max(180, rightEdgeMin - leftEdgeMax - subPad * 2);
  const subtitleW = Math.min(440, subAvailW);
  const subtitleH = 48;
  const subtitleX = (leftEdgeMax + rightEdgeMin - subtitleW) * 0.5;
  const subtitleBox = makeRect(subtitleX, combatVitals.top - 6 - subtitleH, subtitleW, subtitleH);

  const btnCutsceneSkip = makeRect(rightEdge - 108, bottomEdge - 46, 108, 46);

  const cardW = Math.min(380, rightEdge - safeL - 16);
  const cardBtnW = Math.floor((cardW - 36) * 0.5);
  const offerCard = makeRect((safeL + rightEdge - cardW) * 0.5, (safeT + bottomEdge - 176) * 0.5, cardW, 176);
  const btnMissionDecline = makeRect(offerCard.left + 12, offerCard.bottom - 58, cardBtnW, 46);
  const btnMissionAccept = makeRect(offerCard.right - 12 - cardBtnW, offerCard.bottom - 58, cardBtnW, 46);

  const failCard = makeRect((safeL + rightEdge - cardW) * 0.5, (safeT + bottomEdge - 152) * 0.5, cardW, 152);
  const btnMissionAbandon = makeRect(failCard.left + 12, failCard.bottom - 58, cardBtnW, 46);
  const btnMissionRetry = makeRect(failCard.right - 12 - cardBtnW, failCard.bottom - 58, cardBtnW, 46);

  return {
    safeArea: makeRect(safeL, safeT, rightEdge - safeL, bottomEdge - safeT),
    minimap,
    speedReadout,
    combatVitals,
    btnPause,
    subtitleBox,
    btnCutsceneSkip,
    offerCard,
    btnMissionAccept,
    btnMissionDecline,
    failCard,
    btnMissionRetry,
    btnMissionAbandon,
    buttons,
    named,
    stickCenter,
    aimCenter,
    leftHanded: Boolean(leftHanded),
  };
}

export function validateHudLayout(layout) {
  const errors = [];
  const sa = layout.safeArea;
  const allControls = [...layout.buttons, { id: 'btnPause', ...layout.btnPause }];
  const obstacles = [
    { id: 'minimap', rect: layout.minimap },
    { id: 'combatVitals', rect: layout.combatVitals },
  ];
  if (layout.speedReadout) obstacles.push({ id: 'speedReadout', rect: layout.speedReadout });

  for (let i = 0; i < allControls.length; i++) {
    const b = allControls[i];
    if (b.width < HUD_LAYOUT_SPECS.minTouchPx || b.height < HUD_LAYOUT_SPECS.minTouchPx) {
      errors.push(`${b.id} below 44px: ${b.width}x${b.height}`);
    }
    if (!isRectInsideBounds(b, sa.left, sa.top, sa.right, sa.bottom)) {
      errors.push(`${b.id} outside safe area`);
    }
    for (let j = i + 1; j < allControls.length; j++) {
      if (rectsOverlap(b, allControls[j])) {
        errors.push(`Overlap ${b.id} <-> ${allControls[j].id}`);
      }
    }
    for (let k = 0; k < obstacles.length; k++) {
      if (rectsOverlap(b, obstacles[k].rect)) {
        errors.push(`Overlap ${b.id} <-> ${obstacles[k].id}`);
      }
    }
  }

  // Validate subtitle box vs gameplay HUD controls & vitals
  if (layout.subtitleBox) {
    if (!isRectInsideBounds(layout.subtitleBox, sa.left, sa.top, sa.right, sa.bottom)) {
      errors.push('subtitleBox outside safe area');
    }
    for (let i = 0; i < allControls.length; i++) {
      if (rectsOverlap(layout.subtitleBox, allControls[i])) {
        errors.push(`Overlap subtitleBox <-> ${allControls[i].id}`);
      }
    }
    for (let k = 0; k < obstacles.length; k++) {
      if (rectsOverlap(layout.subtitleBox, obstacles[k].rect)) {
        errors.push(`Overlap subtitleBox <-> ${obstacles[k].rect ? obstacles[k].id : 'obstacle'}`);
      }
    }
  }

  // Validate cutscene skip button (active when gameplay stick/fire controls hidden)
  if (layout.btnCutsceneSkip) {
    const sk = layout.btnCutsceneSkip;
    if (sk.width < HUD_LAYOUT_SPECS.minTouchPx || sk.height < HUD_LAYOUT_SPECS.minTouchPx) {
      errors.push(`btnCutsceneSkip below 44px: ${sk.width}x${sk.height}`);
    }
    if (!isRectInsideBounds(sk, sa.left, sa.top, sa.right, sa.bottom)) {
      errors.push('btnCutsceneSkip outside safe area');
    }
    if (layout.subtitleBox && rectsOverlap(sk, layout.subtitleBox)) {
      errors.push('Overlap btnCutsceneSkip <-> subtitleBox');
    }
  }

  // Validate offer & fail card action buttons
  const modalPairs = [
    ['btnMissionAccept', layout.btnMissionAccept, 'btnMissionDecline', layout.btnMissionDecline, layout.offerCard],
    ['btnMissionRetry', layout.btnMissionRetry, 'btnMissionAbandon', layout.btnMissionAbandon, layout.failCard],
  ];
  for (const [idA, rectA, idB, rectB, card] of modalPairs) {
    if (!rectA || !rectB || !card) continue;
    for (const [id, r] of [[idA, rectA], [idB, rectB]]) {
      if (r.width < HUD_LAYOUT_SPECS.minTouchPx || r.height < HUD_LAYOUT_SPECS.minTouchPx) {
        errors.push(`${id} below 44px`);
      }
      if (!isRectInsideBounds(r, sa.left, sa.top, sa.right, sa.bottom)) {
        errors.push(`${id} outside safe area`);
      }
    }
    if (rectsOverlap(rectA, rectB)) {
      errors.push(`Overlap ${idA} <-> ${idB}`);
    }
  }

  if (layout.stickCenter && layout.aimCenter) {
    const dist = Math.hypot(layout.aimCenter.x - layout.stickCenter.x, layout.aimCenter.y - layout.stickCenter.y);
    const minClear = layout.stickCenter.dragRadius + HUD_LAYOUT_SPECS.aimSizePx * 0.5;
    if (dist < minClear) {
      errors.push(`btnAim enters moveStick drag radius: ${dist.toFixed(1)} < ${minClear.toFixed(1)}`);
    }
  }

  return errors;
}
