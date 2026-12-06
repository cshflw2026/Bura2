import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { bakeBox } from './district-mesh-builders.js';
import { createCulledInstancedBatch } from './culled-batch.js';
import { pushPergolaFoliageParts } from './vegetation-atlas.js';
import { applyFoliageWindShader } from './district-facade-meshes.js';

export function applyCameraDitherShader(
  material,
  { nearStart = 1.2, nearEnd = 0.55, opacityUniform = null, tag = 'dither' } = {}
) {
  if (!material) return material;
  material.userData = material.userData || {};
  const uCamOp = opacityUniform || { value: 1.0 };
  material.userData.camFadeOpacity = uCamOp;

  const prevCompile = material.onBeforeCompile;
  const prevKey = typeof material.customProgramCacheKey === 'function' ? material.customProgramCacheKey() : '';

  material.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) prevCompile(shader, renderer);
    shader.uniforms.uCamFadeOpacity = uCamOp;
    shader.fragmentShader =
      `uniform float uCamFadeOpacity;\n` +
      shader.fragmentShader.replace(
        '#include <alphatest_fragment>',
        `#include <alphatest_fragment>
        float proxCamDist = length(vViewPosition);
        float proxFade = smoothstep(${nearEnd.toFixed(3)}, ${nearStart.toFixed(3)}, proxCamDist);
        float ditherAlpha = proxFade * uCamFadeOpacity;
        if (ditherAlpha < 0.999) {
          vec2 bxy = floor(mod(gl_FragCoord.xy, 4.0));
          float bayer = 0.0;
          if (bxy.y < 0.5) {
            bayer = bxy.x < 0.5 ? 0.0 : bxy.x < 1.5 ? 8.0 : bxy.x < 2.5 ? 2.0 : 10.0;
          } else if (bxy.y < 1.5) {
            bayer = bxy.x < 0.5 ? 12.0 : bxy.x < 1.5 ? 4.0 : bxy.x < 2.5 ? 14.0 : 6.0;
          } else if (bxy.y < 2.5) {
            bayer = bxy.x < 0.5 ? 3.0 : bxy.x < 1.5 ? 11.0 : bxy.x < 2.5 ? 1.0 : 9.0;
          } else {
            bayer = bxy.x < 0.5 ? 15.0 : bxy.x < 1.5 ? 7.0 : bxy.x < 2.5 ? 13.0 : 5.0;
          }
          if (ditherAlpha * 16.0 < bayer + 0.5) discard;
        }`
      );
  };
  material.customProgramCacheKey = () => `${prevKey}|cam-dither-${tag}-${nearStart.toFixed(2)}-${nearEnd.toFixed(2)}`;
  material.needsUpdate = true;
  return material;
}

function buildUnitPergolaRoofGeometry() {
  const parts = [];
  const h = 2.65;
  const hd = 0.5 - 0.0625;
  parts.push(bakeBox(1.0, 0.14, 0.05, 0, h, -hd, 0x6b4931));
  parts.push(bakeBox(1.0, 0.14, 0.05, 0, h, hd, 0x6b4931));
  for (let i = -1; i <= 1; i++) {
    parts.push(bakeBox(0.026, 0.10, 1.11, i * 0.30, h + 0.11, 0, 0x875c3c));
  }
  const merged = mergeGeometries(parts, false);
  for (let i = 0; i < parts.length; i++) parts[i].dispose();
  return merged;
}

function buildUnitPergolaVineGeometry() {
  const parts = [];
  pushPergolaFoliageParts(parts, { x: 0, y: 0, z: 0, w: 4.2, d: 3.2 });
  const merged = mergeGeometries(parts, false);
  for (let i = 0; i < parts.length; i++) parts[i].dispose();
  return merged;
}

function buildUnitAwningGeometry() {
  const parts = [];
  const raw = new THREE.BoxGeometry(1.0, 0.10, 1.0);
  const g = raw.index ? raw.toNonIndexed() : raw;
  if (g !== raw) raw.dispose();
  g.rotateX(0.32);
  const count = g.attributes.position.count;
  const cols = new Float32Array(count * 3);
  cols.fill(1.0);
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  g.deleteAttribute('uv');
  parts.push(g);

  parts.push(bakeBox(1.0, 0.18, 0.08, 0, -0.30, 0.46, 0xeae2d4));
  const merged = mergeGeometries(parts, false);
  for (let i = 0; i < parts.length; i++) parts[i].dispose();
  return merged;
}

function createPooledFadeMeshes(scene, geo, matFactory, count = 3) {
  const pool = [];
  for (let i = 0; i < count; i++) {
    const mesh = new THREE.Mesh(geo, matFactory());
    mesh.visible = false;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    scene.add(mesh);
    pool.push(mesh);
  }
  return pool;
}

export function createCanopyFadeController(scene, details, vegTex, foliageUniforms, culledBatches) {
  const pergolas = details?.pergolaSheds || [];
  const awnings = details?.awnings || [];

  const roofGeo = buildUnitPergolaRoofGeometry();
  const roofMat = applyCameraDitherShader(
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0.02 }),
    { nearStart: 1.2, nearEnd: 0.55, tag: 'roof' }
  );
  const roofBatch = createCulledInstancedBatch(scene, roofGeo, roofMat, pergolas, (it, d) => {
    d.position.set(it.x, it.y || 0.12, it.z);
    d.rotation.set(0, it.rotY || 0, 0);
    d.scale.set(it.w, 1, it.d);
  }, { castShadow: true, receiveShadow: true, radius: 3.4, centerY: 2.6, maxDistOverride: 115 });
  if (roofBatch) culledBatches.push(roofBatch);

  const postItems = [];
  for (let i = 0; i < pergolas.length; i++) {
    const p = pergolas[i];
    const py = p.y || 0.12;
    const hw = p.w * 0.5 - 0.2;
    const hd = p.d * 0.5 - 0.2;
    const cos = Math.cos(p.rotY || 0);
    const sin = Math.sin(p.rotY || 0);
    for (const dx of [-hw, hw]) {
      for (const dz of [-hd, hd]) {
        postItems.push({
          x: p.x + dx * cos + dz * sin,
          y: py,
          z: p.z - dx * sin + dz * cos,
          rotY: p.rotY || 0,
          tier: p.tier ?? 0,
        });
      }
    }
  }
  const postGeo = bakeBox(0.16, 2.65, 0.16, 0, 1.325, 0, 0x6b4931);
  const postMat = applyCameraDitherShader(
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0.02 }),
    { nearStart: 1.2, nearEnd: 0.55, tag: 'post' }
  );
  const postBatch = createCulledInstancedBatch(scene, postGeo, postMat, postItems, (it, d) => {
    d.position.set(it.x, it.y, it.z);
    d.rotation.set(0, it.rotY || 0, 0);
    d.scale.set(1, 1, 1);
  }, { castShadow: true, receiveShadow: true, radius: 1.6, centerY: 1.32, maxDistOverride: 115 });
  if (postBatch) culledBatches.push(postBatch);

  const vineGeo = buildUnitPergolaVineGeometry();
  const vineMat = applyFoliageWindShader(
    new THREE.MeshStandardMaterial({
      map: vegTex, vertexColors: true, alphaTest: 0.45, roughness: 0.84, metalness: 0.0, side: THREE.DoubleSide,
    }),
    { minY: 1.85, amp: 0.025, freq: 1.9, uniformsRef: foliageUniforms, tag: 'vine' }
  );
  applyCameraDitherShader(vineMat, { nearStart: 1.5, nearEnd: 0.75, tag: 'vine' });
  const vineBatch = createCulledInstancedBatch(scene, vineGeo, vineMat, pergolas, (it, d) => {
    d.position.set(it.x, it.y || 0.12, it.z);
    d.rotation.set(0, it.rotY || 0, 0);
    d.scale.set(it.w / 4.2, 1, it.d / 3.2);
  }, { castShadow: false, receiveShadow: true, radius: 3.4, centerY: 2.6, maxDistOverride: 110 });
  if (vineBatch) {
    vineBatch.counts.low = 0;
    culledBatches.push(vineBatch);
  }

  const awningGeo = buildUnitAwningGeometry();
  const awningMat = applyCameraDitherShader(
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.02 }),
    { nearStart: 1.2, nearEnd: 0.55, tag: 'awning' }
  );
  const awningBatch = createCulledInstancedBatch(scene, awningGeo, awningMat, awnings, (it, d) => {
    d.position.set(it.x, it.y, it.z);
    d.rotation.set(0, it.rotY || 0, 0);
    d.scale.set(it.width, 1, it.depth);
  }, { castShadow: true, receiveShadow: true, hasColor: true, radius: 3.0, maxDistOverride: 115 });
  if (awningBatch) culledBatches.push(awningBatch);

  // Fade pools use opaque screen-door Bayer dither (never transparent translucent veils)
  const pergolaFadePool = createPooledFadeMeshes(
    scene,
    roofGeo,
    () => applyCameraDitherShader(
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86 }),
      { nearStart: 1.2, nearEnd: 0.55, opacityUniform: { value: 1.0 }, tag: 'roof-fade' }
    ),
    3
  );
  const vineFadePool = createPooledFadeMeshes(
    scene,
    vineGeo,
    () => applyCameraDitherShader(
      new THREE.MeshStandardMaterial({ map: vegTex, vertexColors: true, alphaTest: 0.45, roughness: 0.84, side: THREE.DoubleSide }),
      { nearStart: 1.5, nearEnd: 0.75, opacityUniform: { value: 1.0 }, tag: 'vine-fade' }
    ),
    3
  );
  const awningFadePool = createPooledFadeMeshes(
    scene,
    awningGeo,
    () => applyCameraDitherShader(
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }),
      { nearStart: 1.2, nearEnd: 0.55, opacityUniform: { value: 1.0 }, tag: 'awning-fade' }
    ),
    3
  );

  const _zeroScaleMat = new THREE.Matrix4().makeScale(0, 0, 0);
  const _tmpCol = new THREE.Color();

  const hideMatchingBatchInstance = (batch, idx) => {
    if (!batch || idx < 0 || idx >= batch.itemCount || !batch.inst.visible) return;
    const active = batch.inst.count;
    const matArr = batch.matrices[idx].elements;
    const tx = matArr[12];
    const tz = matArr[14];
    const m = batch.inst.instanceMatrix.array;
    for (let k = 0; k < active; k++) {
      const off = k * 16;
      if (Math.abs(m[off + 12] - tx) < 0.05 && Math.abs(m[off + 14] - tz) < 0.05) {
        batch.inst.setMatrixAt(k, _zeroScaleMat);
        batch.inst.instanceMatrix.needsUpdate = true;
        break;
      }
    }
  };

  return {
    update(camPropBoxes, tierId) {
      for (let i = 0; i < pergolaFadePool.length; i++) pergolaFadePool[i].visible = false;
      for (let i = 0; i < vineFadePool.length; i++) vineFadePool[i].visible = false;
      for (let i = 0; i < awningFadePool.length; i++) awningFadePool[i].visible = false;
      if (!camPropBoxes || camPropBoxes.length === 0) return;

      let pUsed = 0;
      let aUsed = 0;
      const showVines = tierId !== 'low';

      for (let i = 0; i < camPropBoxes.length; i++) {
        const b = camPropBoxes[i];
        const op = typeof b.camOpacity === 'number' ? b.camOpacity : 1.0;
        if (op >= 0.99) continue;

        if (b.kind === 'pergola' && pUsed < pergolaFadePool.length) {
          const it = pergolas[b.propIdx];
          if (!it) continue;
          hideMatchingBatchInstance(roofBatch, b.propIdx);
          const pm = pergolaFadePool[pUsed];
          pm.position.set(it.x, it.y || 0.12, it.z);
          pm.rotation.set(0, it.rotY || 0, 0);
          pm.scale.set(it.w, 1, it.d);
          pm.material.userData.camFadeOpacity.value = op;
          pm.visible = true;

          if (showVines) {
            hideMatchingBatchInstance(vineBatch, b.propIdx);
            const vm = vineFadePool[pUsed];
            vm.position.set(it.x, it.y || 0.12, it.z);
            vm.rotation.set(0, it.rotY || 0, 0);
            vm.scale.set(it.w / 4.2, 1, it.d / 3.2);
            vm.material.userData.camFadeOpacity.value = op;
            vm.visible = true;
          }
          pUsed += 1;
        } else if (b.kind === 'awning' && aUsed < awningFadePool.length) {
          const it = awnings[b.propIdx];
          if (!it) continue;
          hideMatchingBatchInstance(awningBatch, b.propIdx);
          const am = awningFadePool[aUsed];
          am.position.set(it.x, it.y, it.z);
          am.rotation.set(0, it.rotY || 0, 0);
          am.scale.set(it.width, 1, it.depth);
          _tmpCol.setHex(it.color || 0xffffff);
          am.material.color.copy(_tmpCol);
          am.material.userData.camFadeOpacity.value = op;
          am.visible = true;
          aUsed += 1;
        }
      }
    },
  };
}
