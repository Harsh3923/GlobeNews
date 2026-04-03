/**
 * globe.js — Three.js interactive globe (bobbyroe/3d-globe-with-threejs style)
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

let scene, camera, renderer, controls, pinMesh;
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

// ── GeoJSON land outlines ──────────────────────────────────────────────────────

function makeGeoLines(json) {
  const group = new THREE.Group();

  function drawRing(coords) {
    if (!coords || coords.length < 2) return;
    const pts = coords.map(([lng, lat]) => latLngToXYZ(lat, lng, GLOBE_RADIUS + 0.003));
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const hue = 0.3 + (Math.random() * 0.4 - 0.2);
    const mat = new THREE.LineBasicMaterial({
      color: new THREE.Color().setHSL(hue, 1.0, 0.55),
      transparent: true,
      opacity: 0.9,
    });
    group.add(new THREE.Line(geo, mat));
  }

  const features = json.features || [json];
  for (const f of features) {
    const g = f.geometry || f;
    if (!g) continue;
    if      (g.type === 'Polygon')         g.coordinates.forEach(drawRing);
    else if (g.type === 'MultiPolygon')    g.coordinates.forEach(p => p.forEach(drawRing));
    else if (g.type === 'LineString')      drawRing(g.coordinates);
    else if (g.type === 'MultiLineString') g.coordinates.forEach(drawRing);
  }

  return group;
}

// ── Init ──────────────────────────────────────────────────────────────────────

// Invisible sphere used only for raycasting clicks
const clickSphere = new THREE.Mesh(
  new THREE.SphereGeometry(GLOBE_RADIUS, 32, 32),
  new THREE.MeshBasicMaterial({ visible: false })
);

function init() {
  const container = document.getElementById('globe-container');
  if (!container) return;

  const w = container.clientWidth;
  const h = container.clientHeight;

  // Scene
  scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x060614, 0.04);

  // Camera
  camera = new THREE.PerspectiveCamera(50, w / h, 0.1, 200);
  camera.position.z = 7;

  // Renderer
  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setSize(w, h);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setClearColor(currentTheme === 'dark' ? 0x060614 : 0xc8d8f0, 1);
  container.appendChild(renderer.domElement);

  // Orbit controls
  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping   = true;
  controls.dampingFactor   = 0.05;
  controls.autoRotate      = true;
  controls.autoRotateSpeed = 0.6;
  controls.minDistance     = 3;
  controls.maxDistance     = 20;
  controls.addEventListener('start', () => {
    controls.autoRotate = false;
    flyTarget = null;
  });

  // White wireframe sphere
  const sphereGeo = new THREE.SphereGeometry(GLOBE_RADIUS, 40, 40);
  const edgesGeo  = new THREE.EdgesGeometry(sphereGeo, 1);
  scene.add(new THREE.LineSegments(
    edgesGeo,
    new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.25 })
  ));

  // Starfield
  scene.add(makeStarfield(1000));

  // GeoJSON land outlines
  fetch('/static/geojson/ne_110m_land.json')
    .then(r => r.json())
    .then(data => scene.add(makeGeoLines(data)))
    .catch(err => console.error('GeoJSON load failed:', err));

  // Click detection
  renderer.domElement.addEventListener('click', onGlobeClick);

  // Responsive resize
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
  // Smooth camera flyTo
  if (flyTarget) {
    camera.position.lerp(flyTarget, 0.06);
    if (camera.position.distanceTo(flyTarget) < 0.05) flyTarget = null;
  }
  controls.update();
  renderer.render(scene, camera);
}

// ── Click → lat/lng ───────────────────────────────────────────────────────────

const raycaster = new THREE.Raycaster();
let clickDebounce = null;

function onGlobeClick(event) {
  clearTimeout(clickDebounce);
  clickDebounce = setTimeout(() => {
    const rect = renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
       ((event.clientX - rect.left) / rect.width)  * 2 - 1,
      -((event.clientY - rect.top)  / rect.height) * 2 + 1
    );
    raycaster.setFromCamera(ndc, camera);
    const hits = raycaster.intersectObject(clickSphere);
    if (hits.length > 0) {
      const { lat, lng } = xyzToLatLng(hits[0].point);
      window.GlobeState.onLocationSelected(lat, lng);
    }
  }, 150);
}

// ── Public API ────────────────────────────────────────────────────────────────

function flyTo(lat, lng, zoomLevel) {
  if (!camera) return;
  controls.autoRotate = false;
  const alt = ZOOM_ALTITUDES[zoomLevel] ?? ZOOM_ALTITUDES.city;
  flyTarget = latLngToXYZ(lat, lng, alt);
}

function dropPin(lat, lng) {
  if (!scene) return;
  if (pinMesh) scene.remove(pinMesh);
  const pos = latLngToXYZ(lat, lng, GLOBE_RADIUS + 0.08);
  pinMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.06, 16, 16),
    new THREE.MeshBasicMaterial({ color: 0xef4444 })
  );
  pinMesh.position.copy(pos);
  scene.add(pinMesh);
}

function setTexture(theme) {
  currentTheme = theme;
  if (renderer) {
    renderer.setClearColor(theme === 'dark' ? 0x060614 : 0xc8d8f0, 1);
  }
}

window.GlobeAPI = { flyTo, dropPin, setTexture };

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
