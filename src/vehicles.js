/**
 * Pure vehicle catalog, color palettes, integer-cent prices, and handling specs.
 * Zero DOM, zero WebGL, zero allocations.
 */

export const STARTER_VEHICLE_ID = 'starter';
export const PURCHASABLE_VEHICLE_IDS = Object.freeze(['hatchback', 'sedan', 'van', 'sports']);
export const TRAFFIC_VEHICLE_IDS = Object.freeze(['hatchback', 'sedan', 'van']);
export const VEHICLE_IDS = Object.freeze(['starter', 'hatchback', 'sedan', 'van', 'sports']);

export const VEHICLE_CATALOG = Object.freeze({
  starter: Object.freeze({
    id: 'starter',
    glb: 'sedan-sports.glb',
    sourcePaint: 'orange',
    scale: 1.48,
    purchasable: false,
    priceCents: 0,
    name: Object.freeze({ hr: 'Obalni Kupe (Početni)', en: 'Coastal Coupe (Starter)' }),
    stats: Object.freeze({ speed: 2, handling: 3, size: 3 }),
    colors: Object.freeze([
      Object.freeze({ id: 'coral', hex: '#eb6346', rgb: Object.freeze([235, 99, 70]), name: Object.freeze({ hr: 'Koraljna', en: 'Coral' }) }),
      Object.freeze({ id: 'ivory', hex: '#ece4d2', rgb: Object.freeze([236, 228, 210]), name: Object.freeze({ hr: 'Bjelokost', en: 'Ivory' }) }),
      Object.freeze({ id: 'teal', hex: '#269498', rgb: Object.freeze([38, 148, 152]), name: Object.freeze({ hr: 'Tirkizna', en: 'Teal' }) }),
    ]),
    handling: Object.freeze({
      maxForwardSpeed: 26.8,
      maxReverseSpeed: -7.5,
      accel: 15.5,
      reverseAccel: 11.0,
      brakeDecel: 26.0,
      rollingDrag: 3.2,
      aeroDrag: 0.018,
      maxSteer: 0.46,
      steerSpeed: 5.5,
      grip: 1.0,
      wheelbase: 2.45,
      wheelRadius: 0.43,
      halfW: 0.96,
      halfL: 1.88,
      carRadius: 1.05,
      capsuleOffset: 1.15,
      doorLocalX: 1.28,
      massFactor: 1.0,
    }),
    rig: Object.freeze({
      hlX: 0.42, hlY: 0.44, hlZ: 1.27,
      tlX: 0.42, tlY: 0.50, tlZ: -1.32,
      shadowW: 2.3, shadowL: 4.4,
    }),
  }),

  hatchback: Object.freeze({
    id: 'hatchback',
    glb: 'hatchback-sports.glb',
    sourcePaint: 'green',
    scale: 1.38,
    purchasable: true,
    priceCents: 90000,
    name: Object.freeze({ hr: 'Primorski Kompakt', en: 'Coastal Compact' }),
    stats: Object.freeze({ speed: 3, handling: 4, size: 2 }),
    colors: Object.freeze([
      Object.freeze({ id: 'mint', hex: '#38ae80', rgb: Object.freeze([56, 174, 128]), name: Object.freeze({ hr: 'Morska menta', en: 'Sea Mint' }) }),
      Object.freeze({ id: 'ochre', hex: '#e6b03c', rgb: Object.freeze([230, 176, 60]), name: Object.freeze({ hr: 'Zlatni oker', en: 'Sunlit Ochre' }) }),
      Object.freeze({ id: 'navy', hex: '#2c4c84', rgb: Object.freeze([44, 76, 132]), name: Object.freeze({ hr: 'Modra', en: 'Deep Navy' }) }),
    ]),
    handling: Object.freeze({
      maxForwardSpeed: 130 / 3.6,
      maxReverseSpeed: -8.5,
      accel: 17.2,
      reverseAccel: 12.0,
      brakeDecel: 28.5,
      rollingDrag: 3.3,
      aeroDrag: 0.010,
      maxSteer: 0.50,
      steerSpeed: 6.4,
      grip: 1.12,
      wheelbase: 2.28,
      wheelRadius: 0.41,
      halfW: 0.90,
      halfL: 1.92,
      carRadius: 0.98,
      capsuleOffset: 1.08,
      doorLocalX: 1.22,
      massFactor: 0.82,
    }),
    rig: Object.freeze({
      hlX: 0.42, hlY: 0.44, hlZ: 1.43,
      tlX: 0.42, tlY: 0.50, tlZ: -1.43,
      shadowW: 2.15, shadowL: 4.3,
    }),
  }),

  sedan: Object.freeze({
    id: 'sedan',
    glb: 'sedan.glb',
    sourcePaint: 'orange',
    scale: 1.48,
    purchasable: true,
    priceCents: 180000,
    name: Object.freeze({ hr: 'Obalna Limuzina', en: 'Harbor Sedan' }),
    stats: Object.freeze({ speed: 4, handling: 3, size: 3 }),
    colors: Object.freeze([
      Object.freeze({ id: 'ivory', hex: '#ece4d2', rgb: Object.freeze([236, 228, 210]), name: Object.freeze({ hr: 'Bjelokost', en: 'Warm Ivory' }) }),
      Object.freeze({ id: 'burgundy', hex: '#a43434', rgb: Object.freeze([164, 52, 52]), name: Object.freeze({ hr: 'Bordo crvena', en: 'Burgundy' }) }),
      Object.freeze({ id: 'slate', hex: '#4e6072', rgb: Object.freeze([78, 96, 114]), name: Object.freeze({ hr: 'Kamenita siva', en: 'Limestone Slate' }) }),
    ]),
    handling: Object.freeze({
      maxForwardSpeed: 150 / 3.6,
      maxReverseSpeed: -8.0,
      accel: 18.8,
      reverseAccel: 11.5,
      brakeDecel: 27.5,
      rollingDrag: 3.1,
      aeroDrag: 0.0085,
      maxSteer: 0.45,
      steerSpeed: 5.6,
      grip: 1.04,
      wheelbase: 2.50,
      wheelRadius: 0.44,
      halfW: 1.11,
      halfL: 1.92,
      carRadius: 1.15,
      capsuleOffset: 1.18,
      doorLocalX: 1.42,
      massFactor: 1.08,
    }),
    rig: Object.freeze({
      hlX: 0.46, hlY: 0.44, hlZ: 1.27,
      tlX: 0.46, tlY: 0.50, tlZ: -1.28,
      shadowW: 2.5, shadowL: 4.4,
    }),
  }),

  van: Object.freeze({
    id: 'van',
    glb: 'van.glb',
    sourcePaint: 'blue',
    scale: 1.60,
    purchasable: true,
    priceCents: 260000,
    name: Object.freeze({ hr: 'Teretni Kombi', en: 'Harbor Van' }),
    stats: Object.freeze({ speed: 2, handling: 2, size: 5 }),
    colors: Object.freeze([
      Object.freeze({ id: 'adriatic', hex: '#3e70ba', rgb: Object.freeze([62, 112, 186]), name: Object.freeze({ hr: 'Plava vala', en: 'Adriatic Blue' }) }),
      Object.freeze({ id: 'sand', hex: '#e4d6b6', rgb: Object.freeze([228, 214, 182]), name: Object.freeze({ hr: 'Pješčana', en: 'Warm Sand' }) }),
      Object.freeze({ id: 'olive', hex: '#5c7c56', rgb: Object.freeze([92, 124, 86]), name: Object.freeze({ hr: 'Maslinasta', en: 'Olive Sage' }) }),
    ]),
    handling: Object.freeze({
      maxForwardSpeed: 110 / 3.6,
      maxReverseSpeed: -6.8,
      accel: 12.8,
      reverseAccel: 9.5,
      brakeDecel: 21.5,
      rollingDrag: 3.6,
      aeroDrag: 0.0105,
      maxSteer: 0.39,
      steerSpeed: 4.4,
      grip: 0.84,
      wheelbase: 2.74,
      wheelRadius: 0.48,
      halfW: 1.20,
      halfL: 2.20,
      carRadius: 1.24,
      capsuleOffset: 1.34,
      doorLocalX: 1.52,
      massFactor: 1.55,
    }),
    rig: Object.freeze({
      hlX: 0.48, hlY: 0.44, hlZ: 1.25,
      tlX: 0.50, tlY: 0.50, tlZ: -1.50,
      shadowW: 2.7, shadowL: 5.0,
    }),
  }),

  sports: Object.freeze({
    id: 'sports',
    glb: 'sports-coupe',
    sourcePaint: 'procedural',
    scale: 1.0,
    purchasable: true,
    priceCents: 450000,
    name: Object.freeze({ hr: 'Sportski Bolide', en: 'Apex Sport' }),
    stats: Object.freeze({ speed: 5, handling: 5, size: 2 }),
    colors: Object.freeze([
      Object.freeze({ id: 'crimson', hex: '#d43430', rgb: Object.freeze([212, 52, 48]), name: Object.freeze({ hr: 'Vatreno crvena', en: 'Flame Red' }) }),
      Object.freeze({ id: 'cobalt', hex: '#2a6cd2', rgb: Object.freeze([42, 108, 210]), name: Object.freeze({ hr: 'Kobalt plava', en: 'Cobalt Blue' }) }),
      Object.freeze({ id: 'gold', hex: '#e8b630', rgb: Object.freeze([232, 182, 48]), name: Object.freeze({ hr: 'Zlatna bura', en: 'Golden Amber' }) }),
    ]),
    handling: Object.freeze({
      maxForwardSpeed: 190 / 3.6,
      maxReverseSpeed: -9.5,
      accel: 24.5,
      reverseAccel: 13.5,
      brakeDecel: 35.0,
      rollingDrag: 2.9,
      aeroDrag: 0.0068,
      maxSteer: 0.48,
      steerSpeed: 6.8,
      grip: 1.26,
      wheelbase: 2.38,
      wheelRadius: 0.45,
      halfW: 0.92,
      halfL: 1.95,
      carRadius: 1.02,
      capsuleOffset: 1.15,
      doorLocalX: 1.24,
      massFactor: 0.94,
    }),
    rig: Object.freeze({
      hlX: 0.62, hlY: 0.46, hlZ: 1.88,
      tlX: 0.60, tlY: 0.56, tlZ: -1.89,
      shadowW: 2.25, shadowL: 4.5,
    }),
  }),
});

export function isValidVehicleId(vehicleId) {
  return typeof vehicleId === 'string' && Object.prototype.hasOwnProperty.call(VEHICLE_CATALOG, vehicleId);
}

export function getVehicleSpec(vehicleId) {
  return isValidVehicleId(vehicleId) ? VEHICLE_CATALOG[vehicleId] : VEHICLE_CATALOG.starter;
}

export function isValidVehicleColor(vehicleId, colorId) {
  if (!isValidVehicleId(vehicleId) || typeof colorId !== 'string') return false;
  const colors = VEHICLE_CATALOG[vehicleId].colors;
  for (let i = 0; i < colors.length; i++) {
    if (colors[i].id === colorId) return true;
  }
  return false;
}

export function getVehicleColorSpec(vehicleId, colorId) {
  const spec = getVehicleSpec(vehicleId);
  for (let i = 0; i < spec.colors.length; i++) {
    if (spec.colors[i].id === colorId) return spec.colors[i];
  }
  return spec.colors[0];
}

export function getDefaultSelectedVehicle() {
  return { vehicleId: STARTER_VEHICLE_ID, colorId: VEHICLE_CATALOG.starter.colors[0].id };
}
