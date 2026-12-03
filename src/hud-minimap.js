/**
 * Compact 2D canvas minimap (~96px rounded, top-left below speed readout).
 * Prerenders static sea, promenade, blocks & road layout once onto an offscreen canvas,
 * then dynamically composites player arrow, delivery route polyline & active target pip.
 * Zero per-frame heap allocations.
 */

import { DEFAULT_ROAD_GRAPH } from './road-graph.js';
import { DELIVERY_STATES, getActiveDeliveryTarget } from './delivery.js';
import { WORLD_LOCATIONS } from './locations.js';
import { WANTED_STATES, getSearchRadiusForLevel } from './wanted.js';
import { t } from './i18n.js';

import { MISSION_GIVER } from './mission-definitions.js';

const MAP_MIN_X = -65;
const MAP_MAX_X = 445;
const MAP_MIN_Z = -365;
const MAP_MAX_Z = 365;
const STATIC_W = MAP_MAX_X - MAP_MIN_X; // 510 px (1 px = 1 m)
const STATIC_H = MAP_MAX_Z - MAP_MIN_Z; // 730 px (1 px = 1 m)

function bakeStaticMapCanvas(graph) {
  const off = document.createElement('canvas');
  off.width = STATIC_W;
  off.height = STATIC_H;
  const ctx = off.getContext('2d');
  if (!ctx) return off;

  const ox = -MAP_MIN_X;
  const oz = -MAP_MIN_Z;

  // Background terrain / sea fill
  ctx.fillStyle = '#1b4a69';
  ctx.fillRect(0, 0, STATIC_W, STATIC_H);

  // District land mass east of seawall
  ctx.fillStyle = '#2c3d4f';
  ctx.fillRect(ox + graph.bounds.promenadeMaxX, oz + graph.bounds.minZ, graph.bounds.maxX - graph.bounds.promenadeMaxX + 40, graph.bounds.maxZ - graph.bounds.minZ);

  // Waterfront promenade
  ctx.fillStyle = '#8b8373';
  ctx.fillRect(
    ox + graph.bounds.promenadeMinX,
    oz + graph.bounds.minZ,
    graph.bounds.promenadeMaxX - graph.bounds.promenadeMinX,
    graph.bounds.maxZ - graph.bounds.minZ
  );

  // Building block cores (recessed inside sidewalks for clean street framing)
  ctx.fillStyle = '#475769';
  for (let i = 0; i < graph.blocks.length; i++) {
    const b = graph.blocks[i];
    ctx.fillRect(
      ox + b.buildMinX,
      oz + b.buildMinZ,
      b.buildMaxX - b.buildMinX,
      b.buildMaxZ - b.buildMinZ
    );
  }

  // Drivable asphalt roads
  ctx.fillStyle = '#141e29';
  for (let i = 0; i < graph.drivablePolys.length; i++) {
    const r = graph.drivablePolys[i];
    ctx.fillRect(ox + r.minX, oz + r.minZ, r.maxX - r.minX, r.maxZ - r.minZ);
  }

  // Subtle road center lines along graph segments
  ctx.strokeStyle = 'rgba(235, 198, 140, 0.32)';
  ctx.lineWidth = 1;
  ctx.setLineDash([5, 5]);
  ctx.beginPath();
  for (let i = 0; i < graph.undirectedSegments.length; i++) {
    const seg = graph.undirectedSegments[i];
    const a = graph.nodeById.get(seg.a);
    const b = graph.nodeById.get(seg.b);
    if (!a || !b) continue;
    ctx.moveTo(ox + a.x, oz + a.z);
    ctx.lineTo(ox + b.x, oz + b.z);
  }
  ctx.stroke();
  ctx.setLineDash([]);

  return off;
}

export function createMinimapController(canvasEl, graph = DEFAULT_ROAD_GRAPH) {
  if (!canvasEl) {
    return { setLang() {}, sync() {} };
  }
  const ctx = canvasEl.getContext('2d');
  const staticCanvas = bakeStaticMapCanvas(graph);
  const size = canvasEl.width || 192;
  const half = size * 0.5;
  const scale = size / 184; // ~184m diameter visible in radar

  const _pt = { x: 0, y: 0 };
  function project(wx, wz, px, pz, fx, fz) {
    const dx = wx - px;
    const dz = wz - pz;
    _pt.x = half + scale * (dx * -fz + dz * fx);
    _pt.y = half - scale * (dx * fx + dz * fz);
  }

  return {
    setLang(lang) {
      canvasEl.setAttribute('aria-label', t(lang, 'minimapLabel'));
    },

    sync(player, car, camState, delivery, police, locationAvail = null, mission = null, missionTarget = null, wanted = null) {
      if (!ctx || !camState) return;
      const inCar = Boolean(player && (player.mode === 'DRIVING' || player.mode === 'ENTERING'));
      const px = inCar && car ? car.x : (player ? player.x : 0);
      const pz = inCar && car ? car.z : (player ? player.z : 0);
      const ldx = camState.lookX - camState.posX;
      const ldz = camState.lookZ - camState.posZ;
      const lLen = Math.hypot(ldx, ldz) || 1;
      const fx = ldx / lLen;
      const fz = ldz / lLen;

      ctx.clearRect(0, 0, size, size);

      // 1. Prerendered static district canvas blitted rotated around player
      ctx.save();
      ctx.translate(half, half);
      ctx.transform(-fz * scale, -fx * scale, fx * scale, -fz * scale, 0, 0);
      ctx.drawImage(staticCanvas, MAP_MIN_X - px, MAP_MIN_Z - pz);
      ctx.restore();

      // 1b. Dynamic pulsing police search circle while in SEARCHING state
      if (wanted && wanted.status === WANTED_STATES.SEARCHING && wanted.level > 0) {
        const lkx = Number.isFinite(wanted.lastKnownX) ? wanted.lastKnownX : px;
        const lkz = Number.isFinite(wanted.lastKnownZ) ? wanted.lastKnownZ : pz;
        project(lkx, lkz, px, pz, fx, fz);
        const searchPxR = getSearchRadiusForLevel(wanted.level) * scale;
        const pulse = 0.5 + 0.5 * Math.sin((wanted.blinkPhase || 0) * Math.PI * 2);
        ctx.save();
        ctx.fillStyle = `rgba(255, 76, 68, ${(0.12 + pulse * 0.08).toFixed(3)})`;
        ctx.strokeStyle = `rgba(255, 96, 84, ${(0.55 + pulse * 0.35).toFixed(3)})`;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(_pt.x, _pt.y, searchPxR, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      // 2. Active delivery route polyline
      if (delivery && (delivery.status === DELIVERY_STATES.GOTO_PICKUP || delivery.status === DELIVERY_STATES.GOTO_DROPOFF)) {
        if (delivery.status === DELIVERY_STATES.GOTO_PICKUP && !delivery.needsCar) {
          project(delivery.pickupX, delivery.pickupZ, px, pz, fx, fz);
          ctx.strokeStyle = '#f5c542';
          ctx.lineWidth = 4;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(half, half);
          ctx.lineTo(_pt.x, _pt.y);
          ctx.stroke();
        } else if (delivery.status === DELIVERY_STATES.GOTO_DROPOFF && !delivery.needsCar && delivery.stops.length > 0) {
          ctx.strokeStyle = '#27d980';
          ctx.lineWidth = 4.5;
          ctx.lineJoin = 'round';
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(half, half);
          for (let i = delivery.stopIndex; i < delivery.stops.length; i++) {
            const st = delivery.stops[i];
            project(st.x, st.z, px, pz, fx, fz);
            ctx.lineTo(_pt.x, _pt.y);
          }
          ctx.stroke();
        }
      }

      // 3. Dealership (A), Garage (G) & Story Giver (M) icons (clamped at rim when off-radar)
      const dimmed = Boolean(locationAvail && !locationAvail.available);
      const showStoryGiver = !mission || mission.status === 'IDLE';
      ctx.save();
      ctx.font = 'bold 11px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.globalAlpha = dimmed ? 0.45 : 1.0;
      for (let i = 0; i < WORLD_LOCATIONS.length; i++) {
        const loc = WORLD_LOCATIONS[i];
        project(loc.x, loc.z, px, pz, fx, fz);
        const pad = 13;
        const cx = Math.max(pad, Math.min(size - pad, _pt.x));
        const cy = Math.max(pad, Math.min(size - pad, _pt.y));
        ctx.fillStyle = '#0f1720';
        ctx.beginPath();
        ctx.arc(cx, cy, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = loc.mapColor;
        ctx.beginPath();
        ctx.arc(cx, cy, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#0b141e';
        ctx.fillText(loc.letter, cx, cy + 0.5);
      }
      if (showStoryGiver) {
        ctx.globalAlpha = 1.0;
        project(MISSION_GIVER.x, MISSION_GIVER.z, px, pz, fx, fz);
        const pad = 13;
        const cx = Math.max(pad, Math.min(size - pad, _pt.x));
        const cy = Math.max(pad, Math.min(size - pad, _pt.y));
        ctx.fillStyle = '#0f1720';
        ctx.beginPath();
        ctx.arc(cx, cy, 9.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = MISSION_GIVER.mapColor;
        ctx.beginPath();
        ctx.arc(cx, cy, 7.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#0b141e';
        ctx.fillText(MISSION_GIVER.letter, cx, cy + 0.5);
      }
      ctx.restore();

      // 4. Police cruiser blips (small red/blue dots during active chase)
      if (police && police.cruisers) {
        for (let i = 0; i < police.cruisers.length; i++) {
          const u = police.cruisers[i];
          if (!u.active) continue;
          project(u.x, u.z, px, pz, fx, fz);
          if (_pt.x < -8 || _pt.x > size + 8 || _pt.y < -8 || _pt.y > size + 8) continue;
          ctx.fillStyle = u.sirenPhase < 0.5 ? '#ff4a40' : '#409cff';
          ctx.beginPath();
          ctx.arc(_pt.x, _pt.y, 4.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 5. Active mission or delivery target dot (clamped cleanly inside border when off-radar)
      const target = missionTarget || getActiveDeliveryTarget(delivery, car);
      if (target) {
        project(target.x, target.z, px, pz, fx, fz);
        const pad = 12;
        const clampedX = Math.max(pad, Math.min(size - pad, _pt.x));
        const clampedY = Math.max(pad, Math.min(size - pad, _pt.y));
        const fill =
          target.kind === 'enemy' ? '#ff5b52'
            : target.kind === 'dropoff' ? '#27d980'
            : target.kind === 'car' ? '#4fd6ff'
            : '#f5c542';
        ctx.fillStyle = '#0f1720';
        ctx.beginPath();
        ctx.arc(clampedX, clampedY, 8.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.arc(clampedX, clampedY, 6, 0, Math.PI * 2);
        ctx.fill();
      }

      // 5. Player heading-up arrow at center
      ctx.fillStyle = '#101a24';
      ctx.beginPath();
      ctx.moveTo(half, half - 13);
      ctx.lineTo(half + 10, half + 10);
      ctx.lineTo(half, half + 5);
      ctx.lineTo(half - 10, half + 10);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#faf5eb';
      ctx.beginPath();
      ctx.moveTo(half, half - 10);
      ctx.lineTo(half + 7.5, half + 7.5);
      ctx.lineTo(half, half + 3.5);
      ctx.lineTo(half - 7.5, half + 7.5);
      ctx.closePath();
      ctx.fill();
    },
  };
}
