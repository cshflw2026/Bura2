/**
 * Procedural closed-body low GT coupe model for the "Sportski Bolide" (sports) vehicle.
 * Features roof, tinted windows, covered wheel arches, spoiler, and 3-color paint support.
 * Kept strictly <= 5,000 triangles; Three.js module passed in for headless Node testability.
 */

function countObjectTriangles(root) {
  let tris = 0;
  root.traverse((obj) => {
    if (!obj.isMesh || !obj.geometry) return;
    const g = obj.geometry;
    if (g.index) tris += Math.floor(g.index.count / 3);
    else if (g.attributes?.position) tris += Math.floor(g.attributes.position.count / 3);
  });
  return tris;
}

function makeWheelGroup(THREE, name, x, y, z, tireMat, rimMat, hubMat) {
  const g = new THREE.Group();
  g.name = name;
  g.position.set(x, y, z);

  const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.37, 0.37, 0.24, 14), tireMat);
  tire.rotation.z = Math.PI * 0.5;
  tire.userData.keepMaterial = true;
  g.add(tire);

  const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.25, 12), rimMat);
  rim.rotation.z = Math.PI * 0.5;
  rim.userData.keepMaterial = true;
  g.add(rim);

  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.262, 8), hubMat);
  hub.rotation.z = Math.PI * 0.5;
  hub.userData.keepMaterial = true;
  g.add(hub);

  return g;
}

export function createSportsCoupeModel(THREE) {
  const root = new THREE.Group();
  root.name = 'sports-coupe-root';

  const defaultBodyMat = new THREE.MeshStandardMaterial({
    color: 0xd43430,
    roughness: 0.27,
    metalness: 0.33,
    envMapIntensity: 1.08,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x182532,
    roughness: 0.1,
    metalness: 0.72,
    envMapIntensity: 1.25,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x1e2329,
    roughness: 0.65,
    metalness: 0.2,
  });
  const wellMat = new THREE.MeshStandardMaterial({
    color: 0x101317,
    roughness: 0.9,
    metalness: 0.05,
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x181b20,
    roughness: 0.85,
    metalness: 0.08,
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xd4dce6,
    roughness: 0.26,
    metalness: 0.82,
  });
  const hubMat = new THREE.MeshStandardMaterial({
    color: 0x2b333d,
    roughness: 0.35,
    metalness: 0.65,
  });

  // 1. Main sculpted closed-body chassis silhouette (side view in Z-Y, extruded along X)
  const bodyShape = new THREE.Shape();
  bodyShape.moveTo(-1.88, 0.22);
  bodyShape.lineTo(-1.93, 0.45);
  bodyShape.lineTo(-1.86, 0.79);
  bodyShape.lineTo(-1.46, 0.83);
  bodyShape.lineTo(-0.88, 1.15);
  bodyShape.lineTo(0.08, 1.17);
  bodyShape.lineTo(0.42, 1.12);
  bodyShape.lineTo(0.92, 0.76);
  bodyShape.lineTo(1.80, 0.56);
  bodyShape.lineTo(1.93, 0.34);
  bodyShape.lineTo(1.88, 0.20);
  bodyShape.closePath();

  const bodyGeo = new THREE.ExtrudeGeometry(bodyShape, {
    depth: 1.68,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.03,
    bevelSegments: 1,
    curveSegments: 1,
  });
  bodyGeo.translate(0, 0, -0.84);
  bodyGeo.rotateY(-Math.PI * 0.5);

  const bodyMesh = new THREE.Mesh(bodyGeo, defaultBodyMat);
  bodyMesh.name = 'body';
  root.add(bodyMesh);

  // 2. Covered wheel-arch fender flares & dark wheel-well liners
  const bodyGroup = new THREE.Group();
  bodyGroup.name = 'body-detail';

  const flarePositions = [
    [0.79, 0.42, 1.18],
    [-0.79, 0.42, 1.18],
    [0.79, 0.42, -1.16],
    [-0.79, 0.42, -1.16],
  ];
  const archTopGeo = new THREE.BoxGeometry(0.24, 0.16, 0.90);
  const archSideGeo = new THREE.BoxGeometry(0.24, 0.34, 0.16);
  const wellGeo = new THREE.BoxGeometry(0.30, 0.54, 0.82);

  for (let i = 0; i < flarePositions.length; i++) {
    const [fx, fy, fz] = flarePositions[i];
    const topCap = new THREE.Mesh(archTopGeo, defaultBodyMat);
    topCap.name = 'body';
    topCap.position.set(fx, fy + 0.34, fz);
    root.add(topCap);

    const frontLip = new THREE.Mesh(archSideGeo, defaultBodyMat);
    frontLip.name = 'body';
    frontLip.position.set(fx, fy + 0.12, fz + 0.39);
    root.add(frontLip);

    const backLip = new THREE.Mesh(archSideGeo, defaultBodyMat);
    backLip.name = 'body';
    backLip.position.set(fx, fy + 0.12, fz - 0.39);
    root.add(backLip);

    const well = new THREE.Mesh(wellGeo, wellMat);
    well.name = 'wheel-well';
    well.userData.keepMaterial = true;
    well.position.set(fx * 0.88, fy + 0.04, fz);
    root.add(well);
  }

  // 3. Tinted glass cabin canopy (windshield, side windows, fastback rear glass)
  const glassShape = new THREE.Shape();
  glassShape.moveTo(-1.32, 0.81);
  glassShape.lineTo(-0.84, 1.11);
  glassShape.lineTo(0.06, 1.13);
  glassShape.lineTo(0.38, 1.09);
  glassShape.lineTo(0.86, 0.77);
  glassShape.lineTo(-1.32, 0.81);
  glassShape.closePath();

  const glassGeo = new THREE.ExtrudeGeometry(glassShape, {
    depth: 1.48,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.015,
    bevelSegments: 1,
    curveSegments: 1,
  });
  glassGeo.translate(0, 0, -0.74);
  glassGeo.rotateY(-Math.PI * 0.5);

  const cabinGlass = new THREE.Mesh(glassGeo, glassMat);
  cabinGlass.name = 'cabin-glass';
  cabinGlass.userData.keepMaterial = true;
  root.add(cabinGlass);

  // Body-colored roof cap & A/C-pillar frame over glass
  const roofCap = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.06, 0.94), defaultBodyMat);
  roofCap.name = 'body';
  roofCap.position.set(0, 1.16, -0.22);
  root.add(roofCap);

  // Side mirrors
  const mirrorGeo = new THREE.BoxGeometry(0.16, 0.08, 0.11);
  for (const sx of [0.91, -0.91]) {
    const mirror = new THREE.Mesh(mirrorGeo, defaultBodyMat);
    mirror.name = 'body';
    mirror.position.set(sx, 0.82, 0.56);
    root.add(mirror);
  }

  // 4. Aero trim: front splitter, grille, side skirts, rear diffuser
  const splitter = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.07, 0.24), trimMat);
  splitter.name = 'trim-splitter';
  splitter.userData.keepMaterial = true;
  splitter.position.set(0, 0.20, 1.85);
  root.add(splitter);

  const grille = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.18, 0.08), trimMat);
  grille.name = 'trim-grille';
  grille.userData.keepMaterial = true;
  grille.position.set(0, 0.34, 1.92);
  root.add(grille);

  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.14, 0.14), trimMat);
  diffuser.name = 'trim-diffuser';
  diffuser.userData.keepMaterial = true;
  diffuser.position.set(0, 0.25, -1.89);
  root.add(diffuser);

  const skirtGeo = new THREE.BoxGeometry(0.10, 0.10, 1.48);
  for (const sx of [0.88, -0.88]) {
    const skirt = new THREE.Mesh(skirtGeo, trimMat);
    skirt.name = 'trim-skirt';
    skirt.userData.keepMaterial = true;
    skirt.position.set(sx, 0.21, 0.01);
    root.add(skirt);
  }

  // 5. Rear GT wing spoiler (painted with body color)
  const spoilerGroup = new THREE.Group();
  spoilerGroup.name = 'spoiler';
  const wingBlade = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.05, 0.24), defaultBodyMat);
  wingBlade.name = 'spoiler';
  wingBlade.position.set(0, 0.96, -1.78);
  spoilerGroup.add(wingBlade);

  const strutGeo = new THREE.BoxGeometry(0.06, 0.17, 0.14);
  for (const sx of [0.46, -0.46]) {
    const strut = new THREE.Mesh(strutGeo, trimMat);
    strut.userData.keepMaterial = true;
    strut.position.set(sx, 0.87, -1.76);
    spoilerGroup.add(strut);
  }
  root.add(spoilerGroup);

  // 6. Four covered wheels
  root.add(makeWheelGroup(THREE, 'wheel-front-left', 0.76, 0.37, 1.18, tireMat, rimMat, hubMat));
  root.add(makeWheelGroup(THREE, 'wheel-front-right', -0.76, 0.37, 1.18, tireMat, rimMat, hubMat));
  root.add(makeWheelGroup(THREE, 'wheel-back-left', 0.76, 0.37, -1.16, tireMat, rimMat, hubMat));
  root.add(makeWheelGroup(THREE, 'wheel-back-right', -0.76, 0.37, -1.16, tireMat, rimMat, hubMat));

  root.userData.triangleCount = countObjectTriangles(root);
  return { scene: root, triangleCount: root.userData.triangleCount };
}
