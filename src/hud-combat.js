/**
 * Combat HUD coordinator: crosshair, weapon/ammo badge, left-handed layout,
 * health & armor bars, capped red hit flash, and pooled directional hit arcs.
 * Zero per-frame heap allocations.
 */

import { t } from './i18n.js';
import { getWeaponSpec, PLAYER_COMBAT_CONFIG } from './combat.js';
import { PLAYER_MODES } from './player.js';

const HIT_ARC_POOL_SIZE = 6;

export function createCombatHudController(el) {
  let lastBadgeKey = '';
  let lastVitalsKey = '';
  let lastCrosshair = false;
  let lastFlashOpacity = '';

  const hitPool = [];
  for (let i = 0; i < HIT_ARC_POOL_SIZE; i++) {
    hitPool.push({ active: false, timer: 0, dirX: 0, dirZ: 1 });
  }

  function applyArcClear() {
    if (!el.hitArcs) return;
    for (let i = 0; i < el.hitArcs.length; i++) {
      el.hitArcs[i].style.opacity = '0';
    }
  }

  return {
    reset() {
      lastBadgeKey = '';
      lastVitalsKey = '';
      lastCrosshair = false;
      lastFlashOpacity = '';
      for (let i = 0; i < hitPool.length; i++) {
        hitPool[i].active = false;
        hitPool[i].timer = 0;
      }
      if (el.crosshair) el.crosshair.hidden = true;
      if (el.hitFlash) el.hitFlash.style.opacity = '0';
      applyArcClear();
    },

    pushHitIndicator(dx, dz) {
      const len = Math.hypot(dx, dz);
      if (len < 1e-4) return;
      let target = null;
      let minTimer = Infinity;
      for (let i = 0; i < hitPool.length; i++) {
        if (!hitPool[i].active) {
          target = hitPool[i];
          break;
        }
        if (hitPool[i].timer < minTimer) {
          minTimer = hitPool[i].timer;
          target = hitPool[i];
        }
      }
      if (!target) return;
      target.active = true;
      target.timer = PLAYER_COMBAT_CONFIG.hitIndicatorFadeSec;
      target.dirX = dx / len;
      target.dirZ = dz / len;
    },

    sync({ combat, player, lang, modalOpen, leftHanded, dt = 0, force = false }) {
      if (el.hud) {
        el.hud.classList.toggle('is-left-handed', Boolean(leftHanded));
      }
      const showCrosshair = Boolean(
        !modalOpen && player.mode === PLAYER_MODES.ON_FOOT && combat.aiming && !combat.wasted
      );
      if (el.crosshair && (force || showCrosshair !== lastCrosshair)) {
        lastCrosshair = showCrosshair;
        el.crosshair.hidden = !showCrosshair;
      }

      const spec = getWeaponSpec(combat.equippedId);
      const slot = combat.weapons[spec.id];
      const badgeKey = `${spec.id}|${slot.mag}|${slot.reserve}|${combat.reloading ? 1 : 0}|${lang}`;
      if (force || badgeKey !== lastBadgeKey) {
        lastBadgeKey = badgeKey;
        if (el.weaponName) el.weaponName.textContent = t(lang, spec.nameKey);
        if (el.weaponAmmo) {
          el.weaponAmmo.textContent = combat.reloading
            ? t(lang, 'reloadingLabel')
            : `${slot.mag} / ${slot.reserve}`;
        }
      }

      const hp = Math.max(0, Math.min(PLAYER_COMBAT_CONFIG.maxHealth, Math.round(combat.health)));
      const armor = Math.max(0, Math.min(PLAYER_COMBAT_CONFIG.maxArmor, Math.round(combat.armor)));
      const vitalsKey = `${hp}|${armor}|${lang}`;
      if (force || vitalsKey !== lastVitalsKey) {
        lastVitalsKey = vitalsKey;
        if (el.combatVitals) el.combatVitals.setAttribute('aria-label', t(lang, 'healthLabel'));
        if (el.healthFill) {
          el.healthFill.style.width = `${hp}%`;
          el.healthFill.classList.toggle('is-low', hp <= 30);
        }
        if (el.healthValue) el.healthValue.textContent = String(hp);
        if (el.armorFill) {
          el.armorFill.style.width = `${Math.round((armor / PLAYER_COMBAT_CONFIG.maxArmor) * 100)}%`;
        }
      }

      const flashStr = combat.flashAlpha > 0.005 ? combat.flashAlpha.toFixed(2) : '0';
      if (force || flashStr !== lastFlashOpacity) {
        lastFlashOpacity = flashStr;
        if (el.hitFlash) el.hitFlash.style.opacity = flashStr;
      }

      if (el.hitArcs && el.hitArcs.length > 0) {
        const yaw = Number.isFinite(player?.camYaw) ? player.camYaw : 0;
        const sinY = Math.sin(yaw);
        const cosY = Math.cos(yaw);
        const rightX = -cosY;
        const rightZ = sinY;

        for (let i = 0; i < hitPool.length && i < el.hitArcs.length; i++) {
          const h = hitPool[i];
          const node = el.hitArcs[i];
          if (!h.active) {
            if (node.style.opacity !== '0') node.style.opacity = '0';
            continue;
          }
          h.timer = Math.max(0, h.timer - dt);
          if (h.timer <= 0) {
            h.active = false;
            node.style.opacity = '0';
            continue;
          }
          const fwdProj = h.dirX * sinY + h.dirZ * cosY;
          const rightProj = h.dirX * rightX + h.dirZ * rightZ;
          const relDeg = Math.round((Math.atan2(rightProj, fwdProj) * 180) / Math.PI);
          node.style.transform = `rotate(${relDeg}deg)`;
          node.style.opacity = (h.timer / PLAYER_COMBAT_CONFIG.hitIndicatorFadeSec).toFixed(2);
        }
      }
    },
  };
}
