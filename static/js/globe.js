/**
 * globe.js — Photorealistic Three.js Earth (bobbyroe/threejs-earth style)
 * Exposes window.GlobeAPI = { flyTo, dropPin, setTexture }
 */

import * as THREE from 'three';
import { OrbitControls } from 'jsm/controls/OrbitControls.js';

const GLOBE_RADIUS = 2;

const ZOOM_ALTITUDES = {
  neighborhood: 3.2,
  city:         4.2,
  state:        5.5,
  country:      7.0,
  continent:    10.5,
};

let scene, camera, renderer, controls, pinMesh, earthGroup;
let lightsMesh, cloudsMesh;
let flyTarget = null;
let currentTheme = document.documentElement.getAttribute('data-theme') || 'dark';

// ── Coordinate helpers ────────────────────────────────────────────────────────

function latLngToXYZ(lat, lng, r) {
  const phi   = lat * Math.PI / 180;
  const theta = lng * Math.PI / 180;
  return new THREE.Vector3(
     r * Math.cos(phi) * Math.cos(theta),
     r * Math.sin(phi),
    -r * Math.cos(phi) * Math.sin(theta)
  );
}

function xyzToLatLng(v) {
  const r   = v.length();
  const lat = Math.asin(v.y / r) * 180 / Math.PI;
  const lng = Math.atan2(-v.z, v.x) * 180 / Math.PI;
  return { lat, lng };
}

// ── Fresnel atmosphere shader ─────────────────────────────────────────────────

function getFresnelMat({ rimHex = 0x0088ff, facingHex = 0x000000 } = {}) {
  const uniforms = {
    color1:       { value: new THREE.Color(rimHex) },
    color2:       { value: new THREE.Color(facingHex) },
    fresnelBias:  { value: 0.1 },
    fresnelScale: { value: 1.0 },
    fresnelPower: { value: 4.0 },
  };
  const vertexShader = `
    uniform float fresnelBias;
    uniform float fresnelScale;
    uniform float fresnelPower;
    varying float vReflectionFactor;
    void main() {
      vec4 mvPosition    = modelViewMatrix * vec4(position, 1.0);
      vec4 worldPosition = modelMatrix * vec4(position, 1.0);
      vec3 worldNormal   = normalize(mat3(modelMatrix[0].xyz, modelMatrix[1].xyz, modelMatrix[2].xyz) * normal);
      vec3 I             = worldPosition.xyz - cameraPosition;
      vReflectionFactor  = fresnelBias + fresnelScale * pow(1.0 + dot(normalize(I), worldNormal), fresnelPower);
      gl_Position        = projectionMatrix * mvPosition;
    }
  `;
  const fragmentShader = `
    uniform vec3 color1;
    uniform vec3 color2;
    varying float vReflectionFactor;
    void main() {
      float f      = clamp(vReflectionFactor, 0.0, 1.0);
      gl_FragColor = vec4(mix(color2, color1, vec3(f)), f);
    }
  `;
  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    transparent: true,
    blending: THREE.AdditiveBlending,
  });
}

// ── Starfield ─────────────────────────────────────────────────────────────────

function makeStarfield(numStars = 1000) {
  const verts = [], colors = [];
  for (let i = 0; i < numStars; i++) {
    const radius = Math.random() * 25 + 25;
    const u = Math.random(), v = Math.random();
    const theta = 2 * Math.PI * u;
    const phi   = Math.acos(2 * v - 1);
    verts.push(
      radius * Math.sin(phi) * Math.cos(theta),
      radius * Math.sin(phi) * Math.sin(theta),
      radius * Math.cos(phi)
    );
    const col = new THREE.Color().setHSL(0.6, 0.2, Math.random());
    colors.push(col.r, col.g, col.b);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute('color',    new THREE.Float32BufferAttribute(colors, 3));
  return new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.15, vertexColors: true, fog: false }));
}

// ── Invisible sphere for raycasting ──────────────────────────────────────────

const clickSphere = new THREE.Mesh(
  new THREE.SphereGeometry(GLOBE_RADIUS, 32, 32),
  new THREE.MeshBasicMaterial({ visible: false })
);

// ── Init ──────────────────────────────────────────────────────────────────────

function init() {
  const container = document.getElementById('globe-container');
  if (!container) return;

  const w = container.clientWidth;
  const h = container.clientHeight;

  // Scene (no fog — Fresnel glow needs a clean limb)
  scene = new THREE.Scene();

  // Camera
  camera = new THREE.PerspectiveCamera(50, w / h, 0.1, 200);
  camera.position.z = 7;

  // Renderer
  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setSize(w, h);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.toneMapping          = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure  = 1.0;
  renderer.outputColorSpace     = THREE.LinearSRGBColorSpace;
  renderer.setClearColor(currentTheme === 'dark' ? 0x0c0a06 : 0xe0d8c0, 1);

  // Fade canvas in once textures load
  renderer.domElement.style.opacity    = '0';
  renderer.domElement.style.transition = 'opacity 0.6s ease';
  container.appendChild(renderer.domElement);

  // Orbit controls
  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping   = true;
  controls.dampingFactor   = 0.05;
  controls.autoRotate      = true;
  controls.autoRotateSpeed = 0.5;
  controls.minDistance     = 3;
  controls.maxDistance     = 20;
  controls.addEventListener('start', () => {
    controls.autoRotate = false;
    flyTarget = null;
  });

  // Real-world day/night: move the sun rather than rotating the earth.
  // This keeps the earth in standard orientation so all lat/lng math is correct.
  // sunAngle = (12 − utcHours) × π/12 → at UTC 12 sun is at +X (noon over lng=0).
  const now = new Date();
  const utcHours = now.getUTCHours() + now.getUTCMinutes() / 60;
  const sunAngle = (12 - utcHours) * Math.PI / 12;
  const sunLight = new THREE.DirectionalLight(0xffffff, 2.0);
  sunLight.position.set(10 * Math.cos(sunAngle), 3, -10 * Math.sin(sunAngle));
  scene.add(sunLight);
  scene.add(new THREE.AmbientLight(0x111122, 0.3));

  // Textures — fade canvas in when all loaded
  const loadingManager = new THREE.LoadingManager();
  loadingManager.onLoad = () => {
    renderer.domElement.style.opacity = '1';
  };
  const loader = new THREE.TextureLoader(loadingManager);

  // Earth group — axial tilt only; no Y rotation needed because the sun moves instead.
  earthGroup = new THREE.Group();
  earthGroup.rotation.z = -23.4 * Math.PI / 180;
  scene.add(earthGroup);

  const geo = new THREE.IcosahedronGeometry(GLOBE_RADIUS, 12);

  // Layer 1 — day texture (diffuse + specular + bump)
  const dayMat = new THREE.MeshPhongMaterial({
    map:         loader.load('/static/textures/earth-day.jpg'),
    specularMap: loader.load('/static/textures/earth-specular.jpg'),
    bumpMap:     loader.load('/static/textures/earth-topology.png'),
    bumpScale:   0.04,
  });
  earthGroup.add(new THREE.Mesh(geo, dayMat));

  // Layer 2 — city lights (night side, additive blend)
  const nightMat = new THREE.MeshBasicMaterial({
    map:         loader.load('/static/textures/earth-night.jpg'),
    blending:    THREE.AdditiveBlending,
    transparent: true,
    opacity:     currentTheme === 'dark' ? 1.0 : 0.0,
  });
  lightsMesh = new THREE.Mesh(geo, nightMat);
  lightsMesh.visible = currentTheme === 'dark';
  earthGroup.add(lightsMesh);

  // Layer 3 — cloud cover (slightly larger, additive blend)
  const cloudMat = new THREE.MeshStandardMaterial({
    map:         loader.load('/static/textures/earth-clouds.jpg'),
    alphaMap:    loader.load('/static/textures/earth-clouds-alpha.jpg'),
    transparent: true,
    opacity:     0.8,
    blending:    THREE.AdditiveBlending,
  });
  cloudsMesh = new THREE.Mesh(geo, cloudMat);
  cloudsMesh.scale.setScalar(1.003);
  earthGroup.add(cloudsMesh);

  // Layer 4 — Fresnel atmosphere glow
  const glowMesh = new THREE.Mesh(geo, getFresnelMat());
  glowMesh.scale.setScalar(1.01);
  earthGroup.add(glowMesh);

  // Starfield
  scene.add(makeStarfield(1000));

  // Click detection sphere (in scene root, not earthGroup — unaffected by tilt)
  scene.add(clickSphere);

  // Event listeners
  renderer.domElement.addEventListener('click', onGlobeClick);
  window.addEventListener('resize', () => {
    const w = container.clientWidth;
    const h = container.clientHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  });

  animate();
}

// ── Render loop ───────────────────────────────────────────────────────────────

function animate() {
  requestAnimationFrame(animate);

  if (flyTarget) {
    // Quaternion slerp arcs the camera around the globe surface instead of
    // cutting through it. controls.update() is intentionally skipped here —
    // it would recompute camera.position from its own stale spherical state
    // each frame and completely cancel the slerp.
    const fromQ = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 0, 1),
      camera.position.clone().normalize()
    );
    const toQ = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 0, 1),
      flyTarget.clone().normalize()
    );
    fromQ.slerp(toQ, 0.07);
    const newDist = camera.position.length() + (flyTarget.length() - camera.position.length()) * 0.07;
    camera.position.set(0, 0, newDist).applyQuaternion(fromQ);
    camera.lookAt(0, 0, 0);

    if (camera.position.distanceTo(flyTarget) < 0.08) {
      camera.position.copy(flyTarget);
      camera.lookAt(0, 0, 0);
      flyTarget = null;
    }
  } else {
    controls.update();
  }

  renderer.render(scene, camera);
}

// ── Click → lat/lng ───────────────────────────────────────────────────────────

const raycaster = new THREE.Raycaster();
let clickDebounce = null;

function onGlobeClick(event) {
  clearTimeout(clickDebounce);
  clickDebounce = setTimeout(() => {
    const rect = renderer.domElement.getBoundingClientRect();
    const ndc  = new THREE.Vector2(
       ((event.clientX - rect.left) / rect.width)  * 2 - 1,
      -((event.clientY - rect.top)  / rect.height) * 2 + 1
    );
    raycaster.setFromCamera(ndc, camera);
    const hits = raycaster.intersectObject(clickSphere);
    if (hits.length > 0) {
      // Transform world-space hit into earthGroup local space so lat/lng
      // correctly accounts for the UTC Y-rotation and axial tilt.
      const localPoint = earthGroup.worldToLocal(hits[0].point.clone());
      const { lat, lng } = xyzToLatLng(localPoint);
      window.GlobeState.onLocationSelected(lat, lng);
    }
  }, 150);
}

// ── Public API ────────────────────────────────────────────────────────────────

function flyTo(lat, lng, zoomLevel) {
  if (!camera || !earthGroup) return;
  controls.autoRotate = false;
  const alt = ZOOM_ALTITUDES[zoomLevel] ?? ZOOM_ALTITUDES.city;
  // localPos is in earthGroup space; convert to world space for camera target.
  const localPos = latLngToXYZ(lat, lng, alt);
  earthGroup.updateWorldMatrix(true, false);
  flyTarget = earthGroup.localToWorld(localPos);
}

function dropPin(lat, lng) {
  if (!earthGroup) return;
  if (pinMesh) earthGroup.remove(pinMesh);
  // Pin lives in earthGroup local space so it stays on the correct
  // geographic location regardless of the earth's rotation state.
  const pos = latLngToXYZ(lat, lng, GLOBE_RADIUS + 0.08);
  pinMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.06, 16, 16),
    new THREE.MeshBasicMaterial({ color: 0xef4444 })
  );
  pinMesh.position.copy(pos);
  earthGroup.add(pinMesh);
}

function setTexture(theme) {
  currentTheme = theme;
  if (renderer) {
    renderer.setClearColor(theme === 'dark' ? 0x0c0a06 : 0xe0d8c0, 1);
  }
  if (lightsMesh) {
    const isDark = theme === 'dark';
    lightsMesh.visible         = isDark;
    lightsMesh.material.opacity = isDark ? 1.0 : 0.0;
  }
}

window.GlobeAPI = { flyTo, dropPin, setTexture };

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
