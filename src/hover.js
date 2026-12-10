import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { FXAAShader } from 'three/examples/jsm/shaders/FXAAShader.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Pane } from 'tweakpane';
import defaultSvg from '../pr02.svg?raw';
import {
  parseSvgTriangles,
  applyColorMode,
  applyEmissiveStrength,
  setFaceOpacity,
  updateWireframeLineResolutions,
  updateWireframeLineWidths,
  updateVertexDotSizes,
  applyLogoLayerDepth,
  applyWhiteExtrusion,
  getWireGlowScale,
  getWireEmissiveStrength,
  DEFAULT_WIREFRAME_COLOR,
  DEFAULT_CONSTRUCTION_COLOR,
  DEFAULT_SOLID_COLOR,
  DEFAULT_WIREFRAME_LINE_WIDTH,
  DEFAULT_DOT_PIXEL_SIZE,
} from './svgParser.js';
import {
  AberrationShader,
  applyChromaticAberrationToPass,
  isChromaticAberrationActive,
  defaultAberration,
  ABERRATION_FALLOFF_MIN,
  ABERRATION_FALLOFF_MAX,
} from './chromaticAberration.js';
import { mountPageNav, consumeUiOpenFlag, lockPageScroll } from './pageNav.js';
import { createActionRow, markPrimary, confirmReset } from './paneChrome.js';

lockPageScroll();

const DEFAULT_SVG = defaultSvg;

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

const DEFAULT_PARAMS = {
  hoverMode: 'lift',
  hoverRadius: 0.055,
  coloredRadiusScale: 1.6,
  wireRadiusScale: 2.4,
  dotRadiusScale: 1.6,
  hoverDepth: 1.43,
  hoverSoftness: 0.45,
  hoverFadeIn: 0.08,
  hoverFadeOut: 0.6,
  hoverStyle: 'digital',
  solidFade: 'soft',
  cameraMode: 'locked',
  autoGimbal: false,
  colorMode: 'override',
  overrideColor: DEFAULT_CONSTRUCTION_COLOR,
  wireframeColor: DEFAULT_WIREFRAME_COLOR,
  dotColor: '#e064ff',
  constructionColor: DEFAULT_CONSTRUCTION_COLOR,
  solidColor: DEFAULT_SOLID_COLOR,
  wireframeLineWidth: DEFAULT_WIREFRAME_LINE_WIDTH,
  dotPixelSize: DEFAULT_DOT_PIXEL_SIZE,
  logoDepth: 0.5,
  logoScale: 0.93,
  layerDots: true,
  layerWireframe: true,
  layerColored: true,
  layerWhite: true,
  extrudePieces: false,
  extrudeDepth: 0.5,
  background: '#000000',
  emissiveStrength: 5,
  solidBrightness: 0.7,
  sceneBrightness: 1.4,
  bloom: true,
  bloomIntensity: 0.15,
  fxaa: true,
};

const params = {
  ...DEFAULT_PARAMS,
  aberration: { ...defaultAberration },
};

const urlParams = new URLSearchParams(window.location.search);

function urlFlag(name) {
  const value = urlParams.get(name);
  return value === '' || value === '1' || value === 'true';
}

function applyUrlNumber(key) {
  const raw = urlParams.get(key);
  if (raw == null || raw === '') return;
  const value = Number(raw);
  if (!Number.isNaN(value)) params[key] = value;
}

// Same page for authoring + embed: ?embed=1 (or any iframe) strips chrome; ?ui=1 forces the panel hint.
const forceUi = urlFlag('ui');
const embedMode = forceUi ? false : urlFlag('embed') || window.self !== window.top;
const transparentMode = urlFlag('transparent');

const EMBED_NUMBER_KEYS = [
  'hoverRadius',
  'coloredRadiusScale',
  'wireRadiusScale',
  'dotRadiusScale',
  'hoverDepth',
  'logoDepth',
  'logoScale',
  'extrudeDepth',
  'bloomIntensity',
  'dotPixelSize',
  'wireframeLineWidth',
  'emissiveStrength',
  'solidBrightness',
  'sceneBrightness',
];

const EMBED_COLOR_KEYS = [
  'background',
  'wireframeColor',
  'dotColor',
  'constructionColor',
  'solidColor',
];

for (const key of EMBED_NUMBER_KEYS) applyUrlNumber(key);

function applyUrlColor(key) {
  const raw = urlParams.get(key);
  if (!raw) return;
  params[key] = raw.startsWith('#') ? raw : `#${raw}`;
}

for (const key of EMBED_COLOR_KEYS) applyUrlColor(key);

{
  const mode = urlParams.get('hoverMode');
  if (mode === 'lift' || mode === 'hole') params.hoverMode = mode;
  const style = urlParams.get('hoverStyle');
  if (style === 'smooth' || style === 'digital' || style === 'hard') {
    params.hoverStyle = style;
  }
  const solidFade = urlParams.get('solidFade');
  if (solidFade === 'soft' || solidFade === 'static') params.solidFade = solidFade;
  const cameraMode = urlParams.get('cameraMode');
  if (cameraMode === 'locked' || cameraMode === 'free') params.cameraMode = cameraMode;
  if (urlParams.has('autoGimbal')) params.autoGimbal = urlFlag('autoGimbal');
  if (urlParams.has('bloom')) params.bloom = urlFlag('bloom');
  if (urlParams.has('fxaa')) params.fxaa = urlFlag('fxaa');
  if (urlParams.has('extrudePieces')) params.extrudePieces = urlFlag('extrudePieces');
  if (params.constructionColor) params.overrideColor = params.constructionColor;
}

document.documentElement.classList.toggle('is-embed', embedMode);
document.documentElement.classList.toggle('is-transparent', transparentMode);

const LOGO_SCALE_MIN = 0.2;
const LOGO_SCALE_MAX = 1;
const LOGO_VERTICAL_FILL = 0.9;
const CAMERA_FOV = 35;
const BLOOM_THRESHOLD = 0.82;
const DIGITAL_THRESHOLD = 0.5;
const FREE_ZOOM_MIN = 0.4;
const FREE_ZOOM_MAX = 4;
const VISIBLE_EPSILON = 0.002;
/** Idle dots are half the base size; peak hover is 25% above base. */
const DOT_SIZE_IDLE = 0.5;
const DOT_SIZE_PEAK = 1.25;

/** Hole pushes the peeled stack away from the camera; lift bulges it toward the camera. */
function hoverDirection() {
  return params.hoverMode === 'hole' ? -1 : 1;
}

/**
 * Stagger so the stack always widens in the travel direction and white stays foremost:
 * hole sinks back layers further; lift raises the front layer furthest.
 */
function layerDepthScale(backness) {
  return params.hoverMode === 'hole' ? backness : 4 - backness;
}

/**
 * Hover-driven layers: the front layers peel over the widest radius (white uses the wire
 * radius), and depth stagger keeps white in front of construction, wire and dots.
 */
const HOVER_LAYERS = [
  { key: 'white', radiusScale: () => params.wireRadiusScale, depthScale: () => layerDepthScale(1) },
  { key: 'colored', radiusScale: () => params.coloredRadiusScale, depthScale: () => layerDepthScale(2) },
  { key: 'wire', radiusScale: () => 1, depthScale: () => layerDepthScale(3) },
  { key: 'dots', radiusScale: () => params.dotRadiusScale, depthScale: () => layerDepthScale(3) },
];

const scene = new THREE.Scene();

const camera = new THREE.PerspectiveCamera(
  CAMERA_FOV,
  window.innerWidth / window.innerHeight,
  0.1,
  200,
);

// Post-processing only ever draws one fullscreen quad to the canvas, so canvas MSAA is
// pure resolve cost; edges are handled by FXAA (and export-time MSAA/supersampling).
const renderer = new THREE.WebGLRenderer({
  antialias: false,
  // Alpha only for transparent embeds — otherwise the CSS black body shows through
  // postprocessing and the Background picker looks "stuck" on black.
  alpha: transparentMode,
  premultipliedAlpha: true,
});
renderer.setSize(window.innerWidth, window.innerHeight);
// Full Retina density puts the post stack over the 120 Hz frame budget.
const VIEWPORT_MAX_PIXEL_RATIO = 1.5;
renderer.setPixelRatio(Math.min(window.devicePixelRatio, VIEWPORT_MAX_PIXEL_RATIO));
renderer.domElement.style.touchAction = 'none';
document.body.appendChild(renderer.domElement);

const orbitControls = new OrbitControls(camera, renderer.domElement);
orbitControls.enableDamping = true;
orbitControls.dampingFactor = 0.08;
orbitControls.zoomSpeed = 0.6;
orbitControls.enablePan = false;
orbitControls.enabled = params.cameraMode === 'free';
orbitControls.addEventListener('change', () => {
  if (params.cameraMode === 'free') refreshVertexDotSizes();
});

/** Slow two-axis sway; periods are coprime-ish so the path doesn't visibly loop. */
const GIMBAL_YAW = THREE.MathUtils.degToRad(20);
const GIMBAL_PITCH = THREE.MathUtils.degToRad(9);
const GIMBAL_YAW_PERIOD = 17;
const GIMBAL_PITCH_PERIOD = 11;
const GIMBAL_EASE = 1.2;

const gimbal = {
  amount: 0,
  time: 0,
  base: new THREE.Spherical(1, Math.PI / 2, 0),
  sway: { theta: 0, phi: 0 },
};

function updateGimbal(dt) {
  const target = params.autoGimbal ? 1 : 0;
  gimbal.amount += (target - gimbal.amount) * (1 - Math.exp(-dt / GIMBAL_EASE));
  if (target === 0 && gimbal.amount < 1e-3) gimbal.amount = 0;
  if (gimbal.amount === 0) {
    gimbal.time = 0;
    gimbal.sway.theta = 0;
    gimbal.sway.phi = 0;
    return;
  }

  gimbal.time += dt;
  if (params.cameraMode === 'locked') {
    gimbal.base.theta = 0;
    gimbal.base.phi = Math.PI / 2;
  } else {
    // Sway around wherever orbit/zoom/damping left the camera this frame.
    gimbal.base.setFromVector3(camera.position.clone().sub(orbitControls.target));
    gimbal.base.theta -= gimbal.sway.theta;
    gimbal.base.phi -= gimbal.sway.phi;
  }
  gimbal.sway.theta =
    gimbal.amount * GIMBAL_YAW * Math.sin((gimbal.time * Math.PI * 2) / GIMBAL_YAW_PERIOD);
  gimbal.sway.phi =
    gimbal.amount * GIMBAL_PITCH * Math.sin((gimbal.time * Math.PI * 2) / GIMBAL_PITCH_PERIOD);

  const radius = camera.position.distanceTo(orbitControls.target);
  const view = new THREE.Spherical(
    radius,
    THREE.MathUtils.clamp(gimbal.base.phi + gimbal.sway.phi, 0.01, Math.PI - 0.01),
    gimbal.base.theta + gimbal.sway.theta,
  );
  camera.position.setFromSpherical(view).add(orbitControls.target);
  camera.lookAt(orbitControls.target);
}

function toggleAutoGimbal() {
  params.autoGimbal = !params.autoGimbal;
  pane?.refresh();
}

function resolveBackgroundColor() {
  return new THREE.Color(params.background);
}

function applyBackground() {
  if (transparentMode) {
    scene.background = null;
    renderer.setClearColor(0x000000, 0);
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
    return;
  }
  const color = resolveBackgroundColor();
  scene.background = color;
  renderer.setClearColor(color, 1);
  const hex = `#${color.getHexString()}`;
  document.documentElement.style.background = hex;
  document.body.style.background = hex;
}

applyBackground();

// The renderer's `antialias` only covers the canvas; post-processing renders into these targets instead.
// MSAA is export-only: on HiDPI viewports it costs too much framerate for little visible gain.
const EXPORT_MSAA_SAMPLES = 4;
// Offscreen exports render the post stack at 2× and downsample in the final pass, capped to bound GPU memory.
const EXPORT_SUPERSAMPLE = 2;
const MAX_SUPERSAMPLED_HEIGHT = 2160;
const composer = new EffectComposer(
  renderer,
  new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType }),
);
composer.setPixelRatio(renderer.getPixelRatio());
composer.setSize(window.innerWidth, window.innerHeight);
composer.addPass(new RenderPass(scene, camera));
const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  params.bloomIntensity,
  0.4,
  BLOOM_THRESHOLD,
);
composer.addPass(bloomPass);
const brightnessPass = new ShaderPass({
  uniforms: {
    tDiffuse: { value: null },
    brightness: { value: 1 },
    backgroundColor: { value: new THREE.Color(0x000000) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float brightness;
    uniform vec3 backgroundColor;
    varying vec2 vUv;
    // Scales relative to the background so embedders get exactly the background they asked for.
    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      vec3 rgb = backgroundColor + (texel.rgb - backgroundColor) * brightness;
      gl_FragColor = vec4(max(rgb, vec3(0.0)), texel.a);
    }
  `,
});
composer.addPass(brightnessPass);
const aberrationPass = new ShaderPass(AberrationShader);
aberrationPass.uniforms.aspectRatio.value =
  window.innerHeight > 0 ? window.innerWidth / window.innerHeight : 1;
composer.addPass(aberrationPass);
const fxaaPass = new ShaderPass(FXAAShader);
fxaaPass.material.uniforms.resolution.value.set(
  1 / Math.max(window.innerWidth * renderer.getPixelRatio(), 1),
  1 / Math.max(window.innerHeight * renderer.getPixelRatio(), 1),
);
composer.addPass(fxaaPass);
const outputPass = new OutputPass();
composer.addPass(outputPass);
syncPostProcessingOutputs();
applyChromaticAberrationToPass(aberrationPass, params.aberration);

scene.add(new THREE.AmbientLight(0xffffff, 0.35));

const keyLight = new THREE.DirectionalLight(0xffffff, 1.1);
keyLight.position.set(6, 8, 12);
scene.add(keyLight);

const rimLight = new THREE.DirectionalLight(0xff66ee, 0.55);
rimLight.position.set(-8, -4, 6);
scene.add(rimLight);

const fillLight = new THREE.PointLight(0x8844ff, 0.4, 80);
fillLight.position.set(0, -6, 10);
scene.add(fillLight);

const logoHolder = new THREE.Group();
scene.add(logoHolder);

let triangles = [];
let logoLayers = {
  wireLayer: null,
  dotsLayer: null,
  coloredLayer: null,
  whiteLayer: null,
};
let logoSize = new THREE.Vector2(1, 1);
let homeCameraZ = 0;
let pane = null;
let extrudeDepthBinding = null;
let resetViewButton = null;
let uiVisible = false;
let lineWidthScale = 1;
let renderSizeOverride = false;

const recordStatusEl = document.getElementById('record-status');
const clock = new THREE.Clock();

const pointer = {
  active: false,
  ndc: new THREE.Vector2(),
};
const raycaster = new THREE.Raycaster();
const hoverPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
const layerHits = {
  white: new THREE.Vector3(),
  colored: new THREE.Vector3(),
  wire: new THREE.Vector3(),
  dots: new THREE.Vector3(),
};
const layerHitValid = { white: false, colored: false, wire: false, dots: false };

function getLayerGroup(key) {
  if (key === 'white') return logoLayers.whiteLayer;
  if (key === 'colored') return logoLayers.coloredLayer;
  if (key === 'dots') return logoLayers.dotsLayer;
  return logoLayers.wireLayer;
}

function getLayerParts(tri, key) {
  if (key === 'white') {
    return {
      mesh: tri.whiteMesh,
      material: tri.whiteFaceMesh.material,
      home: tri.whiteHomePosition,
    };
  }
  if (key === 'colored') {
    return {
      mesh: tri.mesh,
      material: tri.faceMesh.material,
      home: tri.homePosition,
    };
  }
  if (key === 'dots') {
    return {
      mesh: tri.dotMesh,
      home: tri.dotHomePosition,
      dotMeshes: tri.dotFaceMeshes,
    };
  }
  return {
    mesh: tri.wireMesh,
    material: tri.wireFaceMesh.material,
    home: tri.wireHomePosition,
  };
}

function dotSizeFactor(value) {
  return DOT_SIZE_IDLE + value * (DOT_SIZE_PEAK - DOT_SIZE_IDLE);
}

function applyDotHoverScale(tri, value) {
  const factor = dotSizeFactor(value);
  tri.dotFaceMeshes.forEach((mesh) => {
    const base = mesh.userData.baseDotSize ?? 0;
    mesh.scale.setScalar(base * factor);
  });
}

function clearLogo() {
  while (logoHolder.children.length > 0) {
    const child = logoHolder.children[0];
    child.traverse((obj) => {
      obj.geometry?.dispose();
      if (Array.isArray(obj.material)) {
        obj.material.forEach((material) => material.dispose());
      } else {
        obj.material?.dispose();
      }
    });
    logoHolder.remove(child);
  }
  triangles = [];
  logoLayers = {
    wireLayer: null,
    dotsLayer: null,
    coloredLayer: null,
    whiteLayer: null,
  };
}

function measureLogo() {
  const box = new THREE.Box3();
  for (const tri of triangles) {
    for (const vertex of tri.worldVerts) {
      box.expandByPoint(vertex);
    }
  }
  const size = box.getSize(new THREE.Vector3());
  logoSize = new THREE.Vector2(Math.max(size.x, 0.001), Math.max(size.y, 0.001));
}

function frameCameraToLogo() {
  if (triangles.length === 0) return;

  const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
  const aspect = Math.max(camera.aspect, 0.001);
  const fill = THREE.MathUtils.clamp(params.logoScale, LOGO_SCALE_MIN, LOGO_SCALE_MAX);
  const widthDistance = logoSize.x / (fill * 2 * tanHalfFov * aspect);
  const heightDistance = logoSize.y / (LOGO_VERTICAL_FILL * 2 * tanHalfFov);
  // Fit the resting solid cap; the hover bulge is allowed to swell past this.
  const frontZ = Math.max(0, params.logoDepth) * 2 + whiteExtrudeDepth();
  const nextHomeZ = frontZ + Math.max(widthDistance, heightDistance);

  if (params.cameraMode === 'free' && homeCameraZ > 0) {
    // Keep the user's orbit angle and zoom; only rescale for the new framing.
    const offset = camera.position.clone().sub(orbitControls.target);
    camera.position.copy(orbitControls.target).addScaledVector(offset, nextHomeZ / homeCameraZ);
    orbitControls.update();
  } else {
    orbitControls.target.set(0, 0, 0);
    camera.position.set(0, 0, nextHomeZ);
    camera.lookAt(0, 0, 0);
  }
  homeCameraZ = nextHomeZ;
  // Zoom range scales with the framing so the logo can't be dollied through or lost.
  orbitControls.minDistance = homeCameraZ * FREE_ZOOM_MIN;
  orbitControls.maxDistance = homeCameraZ * FREE_ZOOM_MAX;
  applyHoleLayerAlignment();
}

function applyCameraMode() {
  const free = params.cameraMode === 'free';
  orbitControls.enabled = free;
  if (!free) frameCameraToLogo();
}

function resetCameraView() {
  orbitControls.target.set(0, 0, 0);
  camera.position.set(0, 0, homeCameraZ);
  camera.lookAt(0, 0, 0);
  orbitControls.update();
  refreshVertexDotSizes();
}

function whiteExtrudeDepth() {
  return params.extrudePieces ? Math.max(0, params.extrudeDepth) : 0;
}

/**
 * Hover peels one triangle at a time, so every back layer must sit exactly
 * behind the white cap from the camera's view. Scaling each layer by its distance
 * ratio cancels the perspective parallax between the stacked planes.
 */
function applyHoleLayerAlignment() {
  const { wireLayer, dotsLayer, coloredLayer, whiteLayer } = logoLayers;
  if (!whiteLayer) return;
  whiteLayer.scale.set(1, 1, 1);
  // Aligned for the locked framing, so free orbiting reveals the real layer stack.
  const frontDistance = homeCameraZ - (whiteLayer.position.z + whiteExtrudeDepth());
  for (const group of [wireLayer, dotsLayer, coloredLayer]) {
    if (!group) continue;
    const k = frontDistance > 0 ? (homeCameraZ - group.position.z) / frontDistance : 1;
    group.scale.set(k, k, 1);
  }
}

function applyExtrusion() {
  if (triangles.length === 0) return;
  applyWhiteExtrusion(triangles, whiteExtrudeDepth());
  frameCameraToLogo();
  refreshVertexDotSizes();
}

const COLOR_BINDING_OPTS = {
  color: { type: 'int' },
};

function getLayerColorOptions() {
  return {
    overrideColor: params.constructionColor,
    wireframeColor: params.wireframeColor,
    solidColor: params.solidColor,
    dotColor: params.dotColor,
  };
}

function applyLogoDepth() {
  if (!logoLayers.wireLayer) return;
  applyLogoLayerDepth(logoLayers, params.logoDepth);
  frameCameraToLogo();
}

function applyLayerVisibility() {
  if (logoLayers.dotsLayer) logoLayers.dotsLayer.visible = params.layerDots;
  if (logoLayers.wireLayer) logoLayers.wireLayer.visible = params.layerWireframe;
  if (logoLayers.coloredLayer) logoLayers.coloredLayer.visible = params.layerColored;
  if (logoLayers.whiteLayer) logoLayers.whiteLayer.visible = params.layerWhite;
}

function applyWireframeLineWidths() {
  updateWireframeLineWidths(triangles, params.wireframeLineWidth * lineWidthScale);
}

function refreshVertexDotSizes() {
  const size = renderer.getSize(new THREE.Vector2());
  updateVertexDotSizes(triangles, camera, size.x, size.y, params.dotPixelSize);
  // Cache the neutral pixel-derived size so hover can scale around it.
  triangles.forEach((tri) => {
    tri.dotFaceMeshes?.forEach((mesh) => {
      mesh.userData.baseDotSize = mesh.scale.x;
    });
    applyDotHoverScale(tri, tri.hover?.dots ?? 0);
  });
}

/**
 * Construction, wire and dots glow; the white solid layer sits below its base
 * color so it never competes with the lit layers.
 */
function applyMutedLayers() {
  const solidScale = THREE.MathUtils.clamp(params.solidBrightness, 0, 1);
  const dotScale = getWireGlowScale(getWireEmissiveStrength(params.emissiveStrength));
  triangles.forEach((tri) => {
    tri.whiteFaceMesh.material.color.set(params.solidColor).multiplyScalar(solidScale);
    tri.dotFaceMeshes?.forEach((mesh) => {
      mesh.material.color.set(params.dotColor).multiplyScalar(dotScale);
    });
  });
}

function applyCurrentLayerAppearance() {
  if (triangles.length === 0) return;
  applyColorMode(triangles, params.colorMode, getLayerColorOptions());
  applyEmissiveStrength(triangles, params.emissiveStrength, getLayerColorOptions());
  applyMutedLayers();
  applyWireframeLineWidths();
  applyWhiteExtrusion(triangles, whiteExtrudeDepth());
  applyLogoDepth();
  refreshVertexDotSizes();
  applyLayerVisibility();
}

function showDotsLayer() {
  triangles.forEach((tri) => {
    tri.dotMesh.visible = true;
    tri.dotFaceMeshes.forEach((mesh) => setFaceOpacity(mesh.material, 1));
  });
}

function emptyHoverMap(fill) {
  return { white: fill, colored: fill, wire: fill, dots: fill, dent: fill };
}

function resetHoverState() {
  triangles.forEach((tri) => {
    tri.hover = emptyHoverMap(0);
    tri.hoverShown = emptyHoverMap(-1);
    for (const layer of HOVER_LAYERS) {
      applyHoverIntensity(tri, layer, 0);
    }
  });
}

function loadSvg(svgText) {
  try {
    clearLogo();

    const { group, wireLayer, dotsLayer, whiteLayer, triangles: parsed } =
      parseSvgTriangles(svgText);
    logoHolder.add(wireLayer);
    logoHolder.add(dotsLayer);
    logoHolder.add(group);
    logoHolder.add(whiteLayer);
    logoLayers = {
      wireLayer,
      dotsLayer,
      coloredLayer: group,
      whiteLayer,
    };
    triangles = parsed;
    measureLogo();
    applyCurrentLayerAppearance();
    const size = renderer.getSize(new THREE.Vector2());
    updateWireframeLineResolutions(triangles, size.x, size.y);
    showDotsLayer();
    resetHoverState();
  } catch (error) {
    console.error('Failed to load SVG:', error);
  }
}

function hoverFalloff(distance, radius, softness = params.hoverSoftness) {
  if (radius <= 0) return 0;
  const inner = radius * (1 - THREE.MathUtils.clamp(softness, 0, 1));
  if (distance <= inner) return 1;
  if (distance >= radius) return 0;
  const t = (distance - inner) / (radius - inner);
  return 1 - t * t * (3 - 2 * t);
}

function easeToward(current, target, dt) {
  const tau = target > current ? params.hoverFadeIn : params.hoverFadeOut;
  if (tau <= 0) return target;
  const next = current + (target - current) * (1 - Math.exp(-dt / tau));
  return Math.abs(next - target) < 0.0005 ? target : next;
}

/**
 * Layers start opaque and peel away; each back layer only shows once the
 * layer in front has started peeling, so depth parallax can't leak at rest.
 */
function layerOpacity(tri, key, value) {
  const { hover } = tri;
  if (key === 'white') {
    // Static keeps the solid opaque and pops it off mid-peel instead of alpha fading.
    if (params.solidFade === 'static') return value >= DIGITAL_THRESHOLD ? 0 : 1;
    return 1 - value;
  }
  if (key === 'colored') return hover.white * (1 - value);
  if (key === 'wire') return hover.colored * (1 - value);
  return hover.colored;
}

function applyHoverIntensity(tri, { key, depthScale }, value) {
  const parts = getLayerParts(tri, key);
  const opacity = layerOpacity(tri, key, value);
  // Shared dent, scaled so the stack widens in the travel direction and white stays in front.
  const offset = hoverDirection() * tri.hover.dent * params.hoverDepth * depthScale();
  parts.mesh.position.z = parts.home.z + offset;

  if (key === 'dots') {
    applyDotHoverScale(tri, value);
    if (tri.hoverShown[key] === opacity) return;
    tri.hoverShown[key] = opacity;
    parts.mesh.visible = opacity > VISIBLE_EPSILON;
    parts.dotMeshes.forEach((mesh) => setFaceOpacity(mesh.material, opacity));
    return;
  }

  const { mesh, material } = parts;
  if (tri.hoverShown[key] === opacity) return;
  tri.hoverShown[key] = opacity;

  mesh.visible = opacity > VISIBLE_EPSILON;
  setFaceOpacity(material, opacity);
}

function invalidateHoverShown() {
  triangles.forEach((tri) => {
    tri.hoverShown = emptyHoverMap(-1);
  });
}

function updatePointerHits() {
  for (const { key } of HOVER_LAYERS) {
    layerHitValid[key] = false;
  }
  if (!pointer.active || triangles.length === 0) return;

  raycaster.setFromCamera(pointer.ndc, camera);
  for (const { key } of HOVER_LAYERS) {
    const group = getLayerGroup(key);
    if (!group) continue;
    const capOffset = key === 'white' ? whiteExtrudeDepth() * logoHolder.scale.z : 0;
    hoverPlane.constant = -(group.getWorldPosition(layerHits[key]).z + capOffset);
    layerHitValid[key] = raycaster.ray.intersectPlane(hoverPlane, layerHits[key]) !== null;
  }
}

function updateHover(dt) {
  if (triangles.length === 0) return;
  updatePointerHits();

  const baseRadius = params.hoverRadius * logoSize.x;
  const hardPop = params.hoverStyle === 'hard';
  const layerScale = {};
  for (const { key } of HOVER_LAYERS) {
    layerScale[key] = logoHolder.scale.x * (getLayerGroup(key)?.scale.x ?? 1);
  }

  for (const tri of triangles) {
    // Smooth crater/dome over the widest peel radius, independent of the hover style snap.
    let dentTarget = 0;
    if (layerHitValid.white) {
      const scale = layerScale.white;
      const hit = layerHits.white;
      dentTarget = hoverFalloff(
        Math.hypot(hit.x - tri.centroid.x * scale, hit.y - tri.centroid.y * scale),
        baseRadius * HOVER_LAYERS[0].radiusScale() * scale,
      );
    }
    tri.hover.dent = hardPop ? dentTarget : easeToward(tri.hover.dent, dentTarget, dt);

    for (const { key, radiusScale } of HOVER_LAYERS) {
      let target = 0;
      if (layerHitValid[key]) {
        const hit = layerHits[key];
        const scale = layerScale[key];
        const distance = Math.hypot(
          hit.x - tri.centroid.x * scale,
          hit.y - tri.centroid.y * scale,
        );
        const radius = baseRadius * radiusScale() * scale;
        if (hardPop || (params.hoverStyle === 'digital' && key !== 'dots')) {
          // Hard radius edge. Hard style applies it instantly; digital still eases in/out.
          target = distance <= radius ? 1 : 0;
        } else if (key === 'dots') {
          // Dots grow on a full gradient toward the cursor so the size change stays readable.
          target = hoverFalloff(distance, radius, 1);
        } else {
          target = hoverFalloff(distance, radius);
        }
      }
      tri.hover[key] = hardPop ? target : easeToward(tri.hover[key], target, dt);
    }
    // Applied after all layers update: peel opacity reads neighbouring layers.
    for (const layer of HOVER_LAYERS) {
      applyHoverIntensity(tri, layer, tri.hover[layer.key]);
    }
  }
}

function setPointerFromEvent(event) {
  const rect = renderer.domElement.getBoundingClientRect();
  pointer.ndc.set(
    ((event.clientX - rect.left) / Math.max(rect.width, 1)) * 2 - 1,
    -((event.clientY - rect.top) / Math.max(rect.height, 1)) * 2 + 1,
  );
  pointer.active = true;
}

function releasePointer() {
  pointer.active = false;
}

function buildWhiteLogoDataUrl(svgText) {
  const whiteSvg = svgText
    .replace(/<\?xml[\s\S]*?\?>/i, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/fill:\s*#[0-9a-fA-F]{3,8}/gi, 'fill:#e7e7e5')
    .replace(/\sfill="[^"]*"/gi, ' fill="#e7e7e5"')
    .replace(/<svg\b([^>]*)>/i, '<svg$1 aria-hidden="true" focusable="false">');

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(whiteSvg)}`;
}

function getPaneHost() {
  const root = pane?.element;
  if (!root) return null;
  const host = root.parentElement ?? root;
  host.classList.add('polyrig-pane-host');
  root.classList.add('polyrig-pane-scroll');
  return host;
}

function mountPaneBrandHeader() {
  const host = getPaneHost();
  if (!host || host.querySelector('.polyrig-pane-brand')) return;

  const brand = document.createElement('div');
  brand.className = 'polyrig-pane-brand';
  brand.innerHTML = `<img class="polyrig-pane-logo-img" src="${buildWhiteLogoDataUrl(DEFAULT_SVG)}" alt="Polyrig" draggable="false" />`;
  mountPageNav(brand);
  host.insertBefore(brand, host.firstChild);
}

function mountPaneFooter() {
  const host = getPaneHost();
  if (!host || host.querySelector('.polyrig-pane-footer')) return;

  const footer = document.createElement('div');
  footer.className = 'polyrig-pane-footer';
  footer.appendChild(
    createActionRow([
      { label: 'Copy settings', onClick: () => copySettings() },
      { label: 'Reset all', onClick: () => confirmReset() && resetAllSettings() },
    ]).row,
  );
  footer.appendChild(
    createActionRow([{ label: 'Hide UI (H)', variant: 'ghost', onClick: () => toggleUi() }]).row,
  );

  host.appendChild(footer);
}

function lockColorPickersToHex(root = pane?.element ?? document) {
  root.querySelectorAll('select.tp-coltxtv_ms').forEach((select) => {
    if (select.value === 'hex') return;
    select.value = 'hex';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

function watchColorPickersForHex() {
  const root = pane?.element;
  if (!root || root.dataset.hexColorLock === '1') return;
  root.dataset.hexColorLock = '1';

  lockColorPickersToHex(root);
  const observer = new MutationObserver(() => lockColorPickersToHex(root));
  observer.observe(root, { childList: true, subtree: true });
}

function setUiVisible(visible) {
  uiVisible = visible;
  const host = getPaneHost() ?? pane?.element;
  if (host) {
    host.style.display = visible ? '' : 'none';
  }
}

function toggleUi() {
  setUiVisible(!uiVisible);
}

function mountUiLegend(uiOpen = false) {
  const el = document.getElementById('ui-legend');
  if (!el) return;
  if (embedMode || uiOpen) {
    el.hidden = true;
    return;
  }
  window.setTimeout(() => {
    el.classList.add('is-faded');
  }, 3000);
}

function buildEmbedUrl({ transparent = false } = {}) {
  const url = new URL(window.location.href);
  url.search = '';
  url.searchParams.set('embed', '1');
  if (transparent) url.searchParams.set('transparent', '1');

  // Bake the current tweak session so the iframe matches what you see.
  for (const key of EMBED_NUMBER_KEYS) {
    url.searchParams.set(key, String(params[key]));
  }
  for (const key of EMBED_COLOR_KEYS) {
    url.searchParams.set(key, String(params[key]).replace(/^#/, ''));
  }
  url.searchParams.set('hoverMode', params.hoverMode);
  url.searchParams.set('hoverStyle', params.hoverStyle);
  url.searchParams.set('solidFade', params.solidFade);
  url.searchParams.set('cameraMode', params.cameraMode);
  url.searchParams.set('autoGimbal', params.autoGimbal ? '1' : '0');
  url.searchParams.set('bloom', params.bloom ? '1' : '0');
  url.searchParams.set('fxaa', params.fxaa ? '1' : '0');
  url.searchParams.set('extrudePieces', params.extrudePieces ? '1' : '0');

  return url.href;
}

function buildEmbedSnippet({ transparent = false } = {}) {
  const src = buildEmbedUrl({ transparent });
  const bg = transparent ? 'background:transparent;' : '';
  return [
    '<iframe',
    `  src="${src}"`,
    '  title="Polyrig"',
    '  loading="lazy"',
    `  style="width:100%;height:420px;border:0;display:block;${bg}"`,
    '></iframe>',
  ].join('\n');
}

function setRecordStatus(message = '', visible = false) {
  recordStatusEl.textContent = message;
  recordStatusEl.classList.toggle('is-visible', visible && message.length > 0);
}

function usesPostProcessing() {
  return (
    params.bloom ||
    isChromaticAberrationActive(params.aberration) ||
    params.fxaa ||
    sceneBrightnessActive()
  );
}

function sceneBrightnessActive() {
  return Math.abs(params.sceneBrightness - 1) > 1e-3;
}

function syncPostProcessingOutputs() {
  const bloomOn = params.bloom;
  const aberOn = isChromaticAberrationActive(params.aberration);
  const fxaaOn = !!params.fxaa;

  bloomPass.enabled = bloomOn;
  bloomPass.strength = params.bloomIntensity;
  bloomPass.threshold = BLOOM_THRESHOLD;
  fxaaPass.enabled = fxaaOn;
  brightnessPass.enabled = sceneBrightnessActive();
  brightnessPass.uniforms.brightness.value = params.sceneBrightness;
  if (transparentMode) brightnessPass.uniforms.backgroundColor.value.setRGB(0, 0, 0);
  else brightnessPass.uniforms.backgroundColor.value.copy(resolveBackgroundColor());
  brightnessPass.renderToScreen = false;

  // Earlier passes feed the chain; OutputPass owns the screen so linear → sRGB
  // is applied (without it, mid-gray backgrounds look nearly black).
  bloomPass.renderToScreen = false;
  aberrationPass.renderToScreen = false;
  fxaaPass.renderToScreen = false;
  outputPass.renderToScreen = true;
}

function updateAberrationPass() {
  applyChromaticAberrationToPass(aberrationPass, params.aberration);
  syncPostProcessingOutputs();
}

function exportRenderOptions(height) {
  return {
    supersample: height * EXPORT_SUPERSAMPLE <= MAX_SUPERSAMPLED_HEIGHT ? EXPORT_SUPERSAMPLE : 1,
    msaaSamples: EXPORT_MSAA_SAMPLES,
  };
}

function setComposerMsaaSamples(samples) {
  for (const target of [composer.renderTarget1, composer.renderTarget2]) {
    if (target.samples === samples) continue;
    target.samples = samples;
    target.dispose();
  }
}

function applyRenderSize(
  width,
  height,
  updateStyle = true,
  { supersample = 1, msaaSamples = 0 } = {},
) {
  camera.aspect = width / Math.max(height, 1);
  camera.updateProjectionMatrix();
  renderer.setSize(width, height, updateStyle);
  setComposerMsaaSamples(msaaSamples);
  const composerPixelRatio = renderer.getPixelRatio() * supersample;
  composer.setPixelRatio(composerPixelRatio);
  composer.setSize(width, height);
  bloomPass.resolution.set(width, height);
  aberrationPass.uniforms.aspectRatio.value = height > 0 ? width / height : 1;
  fxaaPass.material.uniforms.resolution.value.set(
    1 / Math.max(width * composerPixelRatio, 1),
    1 / Math.max(height * composerPixelRatio, 1),
  );
  updateWireframeLineResolutions(triangles, width, height);
  // Line width is in render pixels; scale it so offscreen exports keep the on-screen proportions.
  lineWidthScale = height / Math.max(window.innerHeight, 1);
  applyWireframeLineWidths();
  frameCameraToLogo();
  refreshVertexDotSizes();
}

function resizeRenderer() {
  if (renderSizeOverride) return;
  applyRenderSize(window.innerWidth, window.innerHeight, true);
}

function renderFrame() {
  if (usesPostProcessing()) {
    composer.render();
  } else {
    renderer.render(scene, camera);
  }
}

async function exportPngStill(scale = 1) {
  if (triangles.length === 0) return;

  const exportWidth = Math.max(1, Math.round(window.innerWidth * scale));
  const exportHeight = Math.max(1, Math.round(window.innerHeight * scale));
  const prevPixelRatio = renderer.getPixelRatio();

  setRecordStatus(`Exporting PNG ${scale}×…`, true);

  try {
    renderSizeOverride = true;
    renderer.setPixelRatio(1);
    applyRenderSize(exportWidth, exportHeight, false, exportRenderOptions(exportHeight));
    renderFrame();

    const dataUrl = renderer.domElement.toDataURL('image/png');
    const blob = await (await fetch(dataUrl)).blob();
    if (!blob || blob.size === 0) {
      throw new Error('PNG export produced an empty image.');
    }

    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    downloadBlob(blob, `polyrig-hover-${scale}x-${stamp}.png`);
    setRecordStatus('PNG saved', true);
    window.setTimeout(() => setRecordStatus('', false), 2000);
  } catch (error) {
    console.error('PNG export failed:', error);
    setRecordStatus('PNG export failed', true);
    window.setTimeout(() => setRecordStatus('', false), 2500);
  } finally {
    renderSizeOverride = false;
    renderer.setPixelRatio(prevPixelRatio);
    resizeRenderer();
    renderFrame();
  }
}

function resetAllSettings() {
  Object.assign(params, DEFAULT_PARAMS);
  Object.assign(params.aberration, defaultAberration);

  applyBackground();
  updateAberrationPass();
  applyCameraMode();
  applyCurrentLayerAppearance();
  resetHoverState();
  pane?.refresh();
  syncExtrudeControls();
  syncCameraControls();
}

function syncExtrudeControls() {
  if (extrudeDepthBinding) extrudeDepthBinding.hidden = !params.extrudePieces;
}

function syncCameraControls() {
  if (resetViewButton) resetViewButton.hidden = params.cameraMode !== 'free';
}

async function copySettings() {
  const text = JSON.stringify(
    {
      app: 'polyrig-hover',
      capturedAt: new Date().toISOString(),
      params: { ...params, aberration: { ...params.aberration } },
      embed: {
        active: embedMode,
        url: buildEmbedUrl(),
        transparentUrl: buildEmbedUrl({ transparent: true }),
        snippet: buildEmbedSnippet(),
      },
    },
    null,
    2,
  );

  try {
    await navigator.clipboard.writeText(text);
    setRecordStatus('Settings copied to clipboard', true);
    window.setTimeout(() => setRecordStatus('', false), 2000);
  } catch (error) {
    console.error('Copy settings failed:', error);
    setRecordStatus('Copy settings failed', true);
    window.setTimeout(() => setRecordStatus('', false), 2500);
  }
}

async function copyEmbedCode({ transparent = false } = {}) {
  const text = buildEmbedSnippet({ transparent });
  try {
    await navigator.clipboard.writeText(text);
    setRecordStatus(
      transparent ? 'Transparent embed code copied' : 'Embed code copied',
      true,
    );
    window.setTimeout(() => setRecordStatus('', false), 2000);
  } catch (error) {
    console.error('Copy embed code failed:', error);
    setRecordStatus('Copy embed code failed', true);
    window.setTimeout(() => setRecordStatus('', false), 2500);
  }
}

function setupControls() {
  // Live/embed builds stay static — no tweakpane, no H hint.
  if (embedMode) {
    mountUiLegend();
    return;
  }

  pane = new Pane();
  mountPaneBrandHeader();
  mountPaneFooter();
  const uiOpen = !embedMode && consumeUiOpenFlag();
  setUiVisible(uiOpen);
  mountUiLegend(uiOpen);

  const cameraFolder = pane.addFolder({ title: 'Camera', expanded: true });
  cameraFolder
    .addBinding(params, 'cameraMode', {
      label: 'Mode',
      options: { Locked: 'locked', Free: 'free' },
    })
    .on('change', () => {
      applyCameraMode();
      syncCameraControls();
    });
  cameraFolder.addBinding(params, 'autoGimbal', { label: 'Auto gimbal (Space)' });
  resetViewButton = cameraFolder
    .addButton({ title: 'Reset view' })
    .on('click', () => resetCameraView());
  syncCameraControls();

  const hoverFolder = pane.addFolder({ title: 'Hover', expanded: true });
  hoverFolder
    .addBinding(params, 'hoverMode', {
      label: 'Mode',
      options: { Lift: 'lift', 'Inverted (hole)': 'hole' },
    })
    .on('change', () => {
      applyHoleLayerAlignment();
      invalidateHoverShown();
    });
  hoverFolder.addBinding(params, 'hoverRadius', {
    label: 'Hover radius',
    min: 0.01,
    max: 0.5,
    step: 0.005,
  });
  hoverFolder.addBinding(params, 'coloredRadiusScale', {
    label: 'Construction ×',
    min: 1,
    max: 5,
    step: 0.05,
  });
  hoverFolder.addBinding(params, 'wireRadiusScale', {
    label: 'Wireframe ×',
    min: 1,
    max: 8,
    step: 0.05,
  });
  hoverFolder.addBinding(params, 'dotRadiusScale', {
    label: 'Dots ×',
    min: 1,
    max: 10,
    step: 0.05,
  });
  hoverFolder.addBinding(params, 'hoverDepth', {
    label: 'Hover depth',
    min: 0,
    max: 3,
    step: 0.01,
  });
  hoverFolder.addBinding(params, 'hoverSoftness', {
    label: 'Softness',
    min: 0,
    max: 1,
    step: 0.01,
  });
  hoverFolder.addBinding(params, 'hoverFadeIn', {
    label: 'Fade in',
    min: 0,
    max: 1,
    step: 0.01,
  });
  hoverFolder.addBinding(params, 'hoverFadeOut', {
    label: 'Fade out',
    min: 0,
    max: 3,
    step: 0.01,
  });
  hoverFolder
    .addBinding(params, 'hoverStyle', {
      label: 'Style',
      options: { Smooth: 'smooth', Digital: 'digital', Hard: 'hard' },
    })
    .on('change', () => invalidateHoverShown());
  hoverFolder
    .addBinding(params, 'solidFade', {
      label: 'Solid fade',
      options: { Soft: 'soft', 'Static (polygonal)': 'static' },
    })
    .on('change', () => invalidateHoverShown());

  const layersFolder = pane.addFolder({ title: 'Layers', expanded: true });
  layersFolder
    .addBinding(params, 'logoScale', {
      label: 'Logo scale',
      min: LOGO_SCALE_MIN,
      max: LOGO_SCALE_MAX,
      step: 0.01,
    })
    .on('change', () => {
      frameCameraToLogo();
      refreshVertexDotSizes();
    });
  layersFolder
    .addBinding(params, 'logoDepth', {
      label: 'Logo depth',
      min: 0,
      max: 0.5,
      step: 0.001,
    })
    .on('change', () => {
      applyLogoDepth();
      refreshVertexDotSizes();
    });
  layersFolder
    .addBinding(params, 'layerDots', { label: 'Show dots' })
    .on('change', () => applyLayerVisibility());
  layersFolder
    .addBinding(params, 'layerWireframe', { label: 'Show wireframe' })
    .on('change', () => applyLayerVisibility());
  layersFolder
    .addBinding(params, 'layerColored', { label: 'Show construction' })
    .on('change', () => applyLayerVisibility());
  layersFolder
    .addBinding(params, 'layerWhite', { label: 'Show solid' })
    .on('change', () => applyLayerVisibility());
  layersFolder
    .addBinding(params, 'extrudePieces', { label: 'Extrude pieces' })
    .on('change', () => {
      syncExtrudeControls();
      applyExtrusion();
    });
  extrudeDepthBinding = layersFolder
    .addBinding(params, 'extrudeDepth', {
      label: 'Extrude depth',
      min: 0,
      max: 3,
      step: 0.01,
    })
    .on('change', () => applyExtrusion());
  syncExtrudeControls();
  layersFolder
    .addBinding(params, 'wireframeColor', { label: 'Wireframe', ...COLOR_BINDING_OPTS })
    .on('change', () => applyCurrentLayerAppearance());
  layersFolder
    .addBinding(params, 'dotColor', { label: 'Dots', ...COLOR_BINDING_OPTS })
    .on('change', () => applyCurrentLayerAppearance());
  layersFolder
    .addBinding(params, 'constructionColor', {
      label: 'Construction',
      ...COLOR_BINDING_OPTS,
    })
    .on('change', () => {
      params.overrideColor = params.constructionColor;
      if (params.colorMode === 'original') {
        params.colorMode = 'override';
        pane.refresh();
      }
      applyCurrentLayerAppearance();
    });
  layersFolder
    .addBinding(params, 'solidColor', { label: 'Solid', ...COLOR_BINDING_OPTS })
    .on('change', () => applyCurrentLayerAppearance());
  layersFolder
    .addBinding(params, 'wireframeLineWidth', {
      label: 'Line thickness',
      min: 0.5,
      max: 8,
      step: 0.1,
    })
    .on('change', () => applyWireframeLineWidths());
  layersFolder
    .addBinding(params, 'dotPixelSize', {
      label: 'Dot size',
      min: 2,
      max: 24,
      step: 1,
    })
    .on('change', () => refreshVertexDotSizes());

  const lookFolder = pane.addFolder({ title: 'Look', expanded: true });
  lookFolder
    .addBinding(params, 'colorMode', {
      label: 'Color mode',
      options: {
        Original: 'original',
        Override: 'override',
        Gradient: 'gradient',
        'Random palette': 'random',
      },
    })
    .on('change', () => applyCurrentLayerAppearance());

  lookFolder
    .addBinding(params, 'background', { label: 'Background', ...COLOR_BINDING_OPTS })
    .on('change', () => {
      applyBackground();
      syncPostProcessingOutputs();
    });

  lookFolder
    .addBinding(params, 'emissiveStrength', { label: 'Emissive', min: 0, max: 5, step: 0.05 })
    .on('change', () => {
      applyEmissiveStrength(triangles, params.emissiveStrength, getLayerColorOptions());
      applyMutedLayers();
    });
  lookFolder
    .addBinding(params, 'solidBrightness', { label: 'Solid brightness', min: 0, max: 1, step: 0.01 })
    .on('change', () => applyMutedLayers());
  lookFolder
    .addBinding(params, 'sceneBrightness', {
      label: 'Scene brightness',
      min: 0.5,
      max: 2,
      step: 0.01,
    })
    .on('change', () => syncPostProcessingOutputs());

  lookFolder
    .addBinding(params, 'bloom', { label: 'Unreal bloom' })
    .on('change', () => syncPostProcessingOutputs());
  lookFolder
    .addBinding(params, 'bloomIntensity', {
      label: 'Bloom intensity',
      min: 0,
      max: 3,
      step: 0.05,
    })
    .on('change', () => syncPostProcessingOutputs());
  lookFolder
    .addBinding(params, 'fxaa', { label: 'FXAA' })
    .on('change', () => syncPostProcessingOutputs());

  const aberrationFolder = lookFolder.addFolder({ title: 'Chromatic aberration', expanded: false });
  aberrationFolder
    .addBinding(params.aberration, 'enabled', { label: 'Enabled' })
    .on('change', () => updateAberrationPass());
  aberrationFolder
    .addBinding(params.aberration, 'amount', {
      label: 'Amount',
      min: 0,
      max: 0.02,
      step: 0.0001,
    })
    .on('change', () => updateAberrationPass());
  aberrationFolder
    .addBinding(params.aberration, 'blur', {
      label: 'Blur',
      min: 0,
      max: 1,
      step: 0.01,
    })
    .on('change', () => updateAberrationPass());
  aberrationFolder
    .addBinding(params.aberration, 'falloff', {
      label: 'Edge',
      min: ABERRATION_FALLOFF_MIN,
      max: ABERRATION_FALLOFF_MAX,
      step: 0.05,
    })
    .on('change', () => updateAberrationPass());
  aberrationFolder
    .addBinding(params.aberration, 'quality', {
      label: 'Quality',
      options: {
        Low: 'low',
        Medium: 'medium',
        High: 'high',
        Ultra: 'ultra',
      },
    })
    .on('change', () => updateAberrationPass());

  watchColorPickersForHex();

  const sourceFolder = pane.addFolder({ title: 'Source', expanded: false });
  sourceFolder.addButton({ title: 'Load SVG file' }).on('click', () => {
    document.getElementById('file-input').click();
  });
  sourceFolder.addButton({ title: 'Restore default logo' }).on('click', () => loadSvg(DEFAULT_SVG));

  const exportFolder = pane.addFolder({ title: 'Export', expanded: true });
  exportFolder.addBinding(exportOptions, 'stillScale', {
    label: 'Still scale',
    options: { '1×': 1, '2×': 2 },
  });
  markPrimary(
    exportFolder
      .addButton({ title: 'Export PNG still' })
      .on('click', () => exportPngStill(exportOptions.stillScale)),
  );
  exportFolder.addBlade({ view: 'separator' });
  exportFolder.addButton({ title: 'Copy embed code' }).on('click', () => copyEmbedCode());
  exportFolder
    .addButton({ title: 'Copy transparent embed' })
    .on('click', () => copyEmbedCode({ transparent: true }));
}

const exportOptions = { stillScale: 1 };

document.getElementById('file-input').addEventListener('change', (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (e) => loadSvg(e.target.result);
  reader.readAsText(file);
  event.target.value = '';
});

window.addEventListener('resize', resizeRenderer);

renderer.domElement.addEventListener('pointermove', setPointerFromEvent);
renderer.domElement.addEventListener('pointerdown', setPointerFromEvent);
renderer.domElement.addEventListener('pointerleave', releasePointer);
renderer.domElement.addEventListener('pointercancel', releasePointer);
renderer.domElement.addEventListener('pointerup', (event) => {
  if (event.pointerType !== 'mouse') releasePointer();
});
window.addEventListener('blur', releasePointer);

window.addEventListener('keydown', (event) => {
  if (embedMode) return;
  if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) {
    return;
  }
  if (event.key.toLowerCase() === 'h') {
    event.preventDefault();
    toggleUi();
  }
  if (event.code === 'Space' && !event.repeat) {
    event.preventDefault();
    toggleAutoGimbal();
  }
});

function animate() {
  requestAnimationFrame(animate);
  const delta = Math.min(clock.getDelta(), 0.05);
  if (orbitControls.enabled) orbitControls.update();
  updateGimbal(delta);
  updateHover(delta);
  renderFrame();
}

setupControls();
loadSvg(DEFAULT_SVG);
animate();
