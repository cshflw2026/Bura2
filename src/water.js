import * as THREE from 'three';

/**
 * Custom GLSL turquoise Adriatic sea plane with:
 * - Dual-octave scrolling analytical wave normals
 * - Schlick Fresnel sky/water blend
 * - Crisp directional sun glitter
 * - Seawall shallow turquoise gradient & gentle shoreline foam
 * - Horizon fog integration
 */
export function createAdriaticWater(seawallX = -10.2) {
  const width = 760;
  const length = 980;
  const geometry = new THREE.PlaneGeometry(width, length, 1, 1);
  geometry.rotateX(-Math.PI / 2);

  const uniforms = {
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(-0.82, 0.2588, -0.51).normalize() },
    uSunColor: { value: new THREE.Color('#ffd392') },
    uDeepColor: { value: new THREE.Color('#064e63') },
    uShallowColor: { value: new THREE.Color('#19bfb2') },
    uSkyHorizonColor: { value: new THREE.Color('#f2b47c') },
    uSkyZenithColor: { value: new THREE.Color('#3b73a8') },
    uFogColor: { value: new THREE.Color('#e8b282') },
    uFogDensity: { value: 0.0042 },
    uSeawallX: { value: seawallX },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uDeepColor;
      uniform vec3 uShallowColor;
      uniform vec3 uSkyHorizonColor;
      uniform vec3 uSkyZenithColor;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform float uSeawallX;

      varying vec3 vWorldPos;

      // Analytical wave height derivatives for scrolling normal ripples
      vec2 waveSlope(vec2 p, float t) {
        vec2 slope = vec2(0.0);

        // Primary Adriatic swell
        vec2 d1 = normalize(vec2(0.86, 0.51));
        float ph1 = dot(p, d1) * 0.42 + t * 1.15;
        slope += d1 * cos(ph1) * 0.055;

        // Secondary cross-chop
        vec2 d2 = normalize(vec2(-0.48, 0.88));
        float ph2 = dot(p, d2) * 0.95 - t * 1.55;
        slope += d2 * cos(ph2) * 0.042;

        // Fine sparkling capillary ripples
        vec2 d3 = normalize(vec2(0.32, -0.95));
        float ph3 = dot(p, d3) * 2.35 + t * 2.4;
        slope += d3 * cos(ph3) * 0.032;

        vec2 d4 = normalize(vec2(-0.91, -0.41));
        float ph4 = dot(p, d4) * 3.8 - t * 2.9;
        slope += d4 * cos(ph4) * 0.022;

        return slope;
      }

      void main() {
        vec2 wp = vWorldPos.xz;
        float distFromCamera = length(cameraPosition - vWorldPos);

        // Attenuate high-frequency ripples in the distance to prevent shimmering aliasing
        float detailFade = 1.0 / (1.0 + distFromCamera * 0.015);
        vec2 slope = waveSlope(wp, uTime) * mix(0.25, 1.0, detailFade);
        vec3 N = normalize(vec3(-slope.x, 1.0, -slope.y));

        vec3 V = normalize(cameraPosition - vWorldPos);
        float NdotV = max(dot(N, V), 0.0);

        // Shallow turquoise glow near the harbor seawall
        float shoreDist = max(0.0, uSeawallX - vWorldPos.x);
        float shallowMask = exp(-shoreDist * 0.075);
        vec3 baseWater = mix(uDeepColor, uShallowColor, shallowMask);

        // Sky reflection gradient along reflected ray
        vec3 R = reflect(-V, N);
        float reflElev = clamp(R.y, 0.0, 1.0);
        vec3 skyRefl = mix(uSkyHorizonColor, uSkyZenithColor, pow(reflElev, 0.55));

        // Schlick Fresnel
        float fresnel = 0.04 + 0.96 * pow(1.0 - NdotV, 4.2);
        vec3 waterCol = mix(baseWater, skyRefl, clamp(fresnel * 0.82, 0.0, 0.92));

        // Sun glitter path & broad golden sheen
        vec3 L = normalize(uSunDir);
        vec3 H = normalize(L + V);
        float specSharp = pow(max(dot(N, H), 0.0), 220.0);
        float specBroad = pow(max(dot(N, H), 0.0), 22.0);
        waterCol += uSunColor * (specSharp * 2.6 + specBroad * 0.22);

        // Subtle shoreline foam ripple right against the limestone seawall
        float foamWave = sin(vWorldPos.z * 0.7 + uTime * 2.1) * 0.35 + 0.5;
        float foamMask = smoothstep(1.35, 0.0, shoreDist) * (0.45 + 0.55 * foamWave);
        waterCol = mix(waterCol, vec3(0.92, 0.96, 0.95), foamMask * 0.42);

        // Exponential squared fog matching scene.fog
        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * distFromCamera * distFromCamera);
        vec3 finalCol = mix(waterCol, uFogColor, clamp(fogFactor, 0.0, 1.0));

        gl_FragColor = vec4(finalCol, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(seawallX - width * 0.5, -0.58, 0);
  mesh.receiveShadow = false;
  return { mesh, uniforms };
}
