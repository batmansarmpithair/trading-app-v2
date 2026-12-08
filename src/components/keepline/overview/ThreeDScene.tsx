import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  CSS3DObject,
  CSS3DRenderer,
} from 'three/addons/renderers/CSS3DRenderer.js';
import {
  computeCameraAndAtmosphere,
  computeCardPoses,
  createInitialPoses,
} from './cardChoreography';
import {
  CARD_SPECS,
  OVERVIEW_CARD_ORDER,
  type OverviewCardId,
} from './overviewTypes';
import { createKeepline3DCenterpiece } from './keeplineLogo3d';

const CSS3D_UNIT_SCALE = 0.01;
const SLAB_DEPTH = 0.085;
const SLAB_BEVEL = 0.028;

export interface ThreeDCardRegistryContextValue {
  attachCardSlot: (
    id: OverviewCardId,
    slotEl: HTMLElement | null,
    faceEl: HTMLElement | null
  ) => void;
  setHoveredCard: (id: OverviewCardId | null) => void;
  focusCard: (id: OverviewCardId) => void;
  activeCardId: OverviewCardId;
  isFallbackMode: boolean;
}

const ThreeDCardRegistryContext =
  createContext<ThreeDCardRegistryContextValue | null>(null);

export function useThreeDCardRegistry(): ThreeDCardRegistryContextValue {
  const ctx = useContext(ThreeDCardRegistryContext);
  if (!ctx) {
    throw new Error('useThreeDCardRegistry must be used inside ThreeDScene');
  }
  return ctx;
}

function detectSoftwareWebGL(): boolean {
  if (typeof document === 'undefined') return false;
  const probe = document.createElement('canvas');
  try {
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const rendererStr = ext
      ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '')
      : String(gl.getParameter(gl.RENDERER) || '');
    const software =
      /swiftshader|llvmpipe|softpipe|warp|software|basic render/i.test(
        rendererStr
      );
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return software;
  } catch {
    return true;
  }
}

function createRoundedCardShape(
  width: number,
  height: number,
  radius: number
): THREE.Shape {
  const x = -width / 2;
  const y = -height / 2;
  const r = Math.min(radius, width * 0.25, height * 0.25);
  const shape = new THREE.Shape();
  shape.moveTo(x + r, y);
  shape.lineTo(x + width - r, y);
  shape.quadraticCurveTo(x + width, y, x + width, y + r);
  shape.lineTo(x + width, y + height - r);
  shape.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  shape.lineTo(x + r, y + height);
  shape.quadraticCurveTo(x, y + height, x, y + height - r);
  shape.lineTo(x, y + r);
  shape.quadraticCurveTo(x, y, x + r, y);
  return shape;
}

interface ThreeDSceneProps {
  progressRef: React.MutableRefObject<number>;
  activeCardId: OverviewCardId;
  onFocusCard: (id: OverviewCardId) => void;
  reducedMotion: boolean;
  children: React.ReactNode;
}

interface CardVisualNodes {
  webglGroup: THREE.Group;
  worldW: number;
  worldH: number;
  baseSlabHex: number;
  slabMat: THREE.MeshPhysicalMaterial;
  rimMat: THREE.LineBasicMaterial;
  accentBarMat: THREE.MeshStandardMaterial;
  backPlateMat: THREE.MeshBasicMaterial;
  backlightMat: THREE.ShaderMaterial;
  backlightUniforms: {
    uHover: { value: number };
    uOpacity: { value: number };
    uMouseUv: { value: THREE.Vector2 };
  };
  cssAnchor: THREE.Group;
  cssObj: CSS3DObject | null;
  slotEl: HTMLElement | null;
  faceEl: HTMLElement | null;
  hoverAmount: number;
  mouseU: number;
  mouseV: number;
}

const SLAB_SURFACE_HEX: Record<'primary' | 'secondary' | 'silver', number> = {
  primary: 0x151515,
  secondary: 0x202020,
  silver: 0x19191b,
};

const BASE_RIM_COLOR = new THREE.Color(0x9a9a9e);
const HOVER_RIM_COLOR = new THREE.Color(0xf5f5f5);
const _tempColor = new THREE.Color();

export const ThreeDScene: React.FC<ThreeDSceneProps> = ({
  progressRef,
  activeCardId,
  onFocusCard,
  reducedMotion,
  children,
}) => {
  const webglMountRef = useRef<HTMLDivElement | null>(null);
  const cssMountRef = useRef<HTMLDivElement | null>(null);

  const [contextLost, setContextLost] = useState(false);
  const [webglUnsupported, setWebglUnsupported] = useState(false);

  const cardsMapRef = useRef<Map<OverviewCardId, CardVisualNodes>>(new Map());
  const cssSceneRef = useRef<THREE.Scene | null>(null);
  const pendingSlotsRef = useRef<
    Map<OverviewCardId, { slotEl: HTMLElement; faceEl: HTMLElement | null }>
  >(new Map());
  const hoveredCardRef = useRef<OverviewCardId | null>(null);
  const activeCardRef = useRef<OverviewCardId>(activeCardId);
  const reducedMotionRef = useRef<boolean>(reducedMotion);

  useEffect(() => {
    reducedMotionRef.current = reducedMotion;
  }, [reducedMotion]);

  useEffect(() => {
    activeCardRef.current = activeCardId;
  }, [activeCardId]);

  const setHoveredCard = useCallback((id: OverviewCardId | null) => {
    hoveredCardRef.current = id;
  }, []);

  const attachCardSlot = useCallback(
    (
      id: OverviewCardId,
      slotEl: HTMLElement | null,
      faceEl: HTMLElement | null
    ) => {
      const node = cardsMapRef.current.get(id);
      const cssScene = cssSceneRef.current;

      if (!slotEl) {
        pendingSlotsRef.current.delete(id);
        if (node && node.cssObj) {
          node.cssAnchor.remove(node.cssObj);
          node.cssObj = null;
          node.slotEl = null;
          node.faceEl = null;
        }
        return;
      }

      if (!node || !cssScene) {
        pendingSlotsRef.current.set(id, { slotEl, faceEl });
        return;
      }

      if (node.cssObj) {
        node.cssAnchor.remove(node.cssObj);
      }

      const cssObj = new CSS3DObject(slotEl);
      cssObj.position.set(0, 0, SLAB_DEPTH * 0.5 + SLAB_BEVEL + 0.022);
      cssObj.scale.setScalar(CSS3D_UNIT_SCALE);
      node.cssAnchor.add(cssObj);
      node.cssObj = cssObj;
      node.slotEl = slotEl;
      node.faceEl = faceEl;
    },
    []
  );

  useEffect(() => {
    if (reducedMotion) return;

    const webglContainer = webglMountRef.current;
    const cssContainer = cssMountRef.current;
    if (!webglContainer || !cssContainer) return;

    const isSoftwareGl = detectSoftwareWebGL();
    let webglRenderer: THREE.WebGLRenderer;

    try {
      webglRenderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
        alpha: false,
      });
    } catch {
      setWebglUnsupported(true);
      return;
    }

    const width = webglContainer.clientWidth || window.innerWidth;
    const height = webglContainer.clientHeight || window.innerHeight;
    const pixelRatio = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);

    webglRenderer.setPixelRatio(pixelRatio);
    webglRenderer.setSize(width, height);
    webglRenderer.toneMapping = THREE.ACESFilmicToneMapping;
    webglRenderer.toneMappingExposure = 1.06;
    webglRenderer.outputColorSpace = THREE.SRGBColorSpace;
    webglRenderer.domElement.style.display = 'block';
    webglRenderer.domElement.style.width = '100%';
    webglRenderer.domElement.style.height = '100%';
    webglRenderer.domElement.setAttribute('aria-hidden', 'true');
    webglContainer.appendChild(webglRenderer.domElement);

    const cssRenderer = new CSS3DRenderer();
    cssRenderer.setSize(width, height);
    cssRenderer.domElement.style.position = 'absolute';
    cssRenderer.domElement.style.inset = '0';
    cssRenderer.domElement.style.pointerEvents = 'none';
    cssRenderer.domElement.style.overflow = 'hidden';
    cssContainer.appendChild(cssRenderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x080808);
    scene.fog = new THREE.FogExp2(0x080808, 0.015);

    const cssScene = new THREE.Scene();
    cssSceneRef.current = cssScene;

    const camera = new THREE.PerspectiveCamera(
      44,
      width / Math.max(height, 1),
      0.1,
      240
    );
    camera.position.set(0, 0.72, 13.4);

    // Environment reflection map via RoomEnvironment (generator disposed immediately)
    const pmremGenerator = new THREE.PMREMGenerator(webglRenderer);
    const roomEnv = new RoomEnvironment();
    const envRT = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envRT.texture;
    roomEnv.dispose();
    pmremGenerator.dispose();

    // Architectural Monochrome Three-Point Studio Lighting Rig
    const hemiLight = new THREE.HemisphereLight(0xf5f5f5, 0x080808, 0.95);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.35);
    keyLight.position.set(8, 10, 12);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xd9d9d9, 1.45);
    rimLight.position.set(-10, 6, -14);
    scene.add(rimLight);

    const softLeftLight = new THREE.PointLight(0xd9d9d9, 1.6, 38, 1.5);
    softLeftLight.position.set(-7, 1, 4);
    scene.add(softLeftLight);

    const softRightLight = new THREE.PointLight(0xf5f5f5, 1.5, 38, 1.5);
    softRightLight.position.set(7, 2, 4);
    scene.add(softRightLight);

    const disposables: { dispose: () => void }[] = [envRT];
    const track = <T extends { dispose: () => void }>(item: T): T => {
      disposables.push(item);
      return item;
    };

    // =========================================================================
    // 1. MONOCHROME ARCHITECTURAL ATMOSPHERE BACKDROP (#080808 + subtle halo)
    // =========================================================================
    const bgUniforms = {
      uTime: { value: 0 },
      uHaloIntensity: { value: 0.82 },
      uRimIntensity: { value: 0.72 },
      uDistortion: { value: 0.22 },
    };
    const bgGeo = track(new THREE.PlaneGeometry(144, 88, 1, 1));
    const bgMat = track(
      new THREE.ShaderMaterial({
        depthWrite: false,
        transparent: true,
        uniforms: bgUniforms,
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          varying vec2 vUv;
          uniform float uTime;
          uniform float uHaloIntensity;
          uniform float uRimIntensity;
          uniform float uDistortion;

          void main() {
            vec2 p = vUv - vec2(0.5);
            p.x *= 1.65;

            float wave = sin(p.x * 2.1 + uTime * 0.16) * cos(p.y * 1.9 - uTime * 0.14) * uDistortion;
            float r = length(p + vec2(wave * 0.2, wave * 0.12));

            vec3 obsidian = vec3(0.031, 0.031, 0.031);
            vec3 softSilver = vec3(0.85, 0.85, 0.85);
            vec3 graphiteGlow = vec3(0.32, 0.32, 0.32);

            float centerHalo = exp(-r * 2.45) * uHaloIntensity * 0.17;
            float upperCrown = exp(-length(p - vec2(0.0, 0.28)) * 2.7) * uRimIntensity * 0.12;
            float ringSheen = exp(-abs(r - 0.36) * 8.5) * 0.065;

            vec3 col = obsidian + softSilver * centerHalo + graphiteGlow * upperCrown + softSilver * ringSheen;
            gl_FragColor = vec4(col, 0.96);
          }
        `,
      })
    );
    const bgMesh = new THREE.Mesh(bgGeo, bgMat);
    bgMesh.position.set(0, 0, -38);
    scene.add(bgMesh);

    // =========================================================================
    // 2. CENTRAL 3D KEEPLINE FOCAL SCULPTURE
    // =========================================================================
    const focalHub = new THREE.Group();
    focalHub.position.set(0, 0.36, -4.9);
    scene.add(focalHub);

    const keepline3D = createKeepline3DCenterpiece(track);
    focalHub.add(keepline3D.group);

    const hubHaloGeo = track(new THREE.PlaneGeometry(7.6, 4.4));
    const hubHaloMat = track(
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vec2 p = (vUv - vec2(0.5)) * vec2(2.0, 2.3);
            float d = length(p);
            float glow = exp(-d * d * 3.8) * 0.24;
            gl_FragColor = vec4(vec3(0.95), glow);
          }
        `,
      })
    );
    const hubHalo = new THREE.Mesh(hubHaloGeo, hubHaloMat);
    hubHalo.position.z = -0.55;
    focalHub.add(hubHalo);

    // =========================================================================
    // 3. SUBTLE MONOCHROME ORBITAL DUST PARTICLES
    // =========================================================================
    const particleCount = isSoftwareGl ? 70 : 140;
    const pPositions = new Float32Array(particleCount * 3);
    const pColors = new Float32Array(particleCount * 3);
    const pSizes = new Float32Array(particleCount);
    const pSpeeds = new Float32Array(particleCount);

    for (let i = 0; i < particleCount; i++) {
      pPositions[i * 3] = (Math.random() - 0.5) * 34;
      pPositions[i * 3 + 1] = (Math.random() - 0.5) * 18;
      pPositions[i * 3 + 2] = 6 - Math.random() * 30;

      const bright = i % 5 === 0;
      const c = bright ? new THREE.Color(0xf5f5f5) : new THREE.Color(0xa5a5a5);
      pColors[i * 3] = c.r;
      pColors[i * 3 + 1] = c.g;
      pColors[i * 3 + 2] = c.b;
      pSizes[i] = bright ? 14 + Math.random() * 8 : 9 + Math.random() * 7;
      pSpeeds[i] = 0.25 + Math.random() * 0.55;
    }

    const particleGeo = track(new THREE.BufferGeometry());
    particleGeo.setAttribute('position', new THREE.BufferAttribute(pPositions, 3));
    particleGeo.setAttribute('aColor', new THREE.BufferAttribute(pColors, 3));
    particleGeo.setAttribute('aSize', new THREE.BufferAttribute(pSizes, 1));

    const particleMat = track(
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uPixelRatio: { value: pixelRatio },
        },
        vertexShader: /* glsl */ `
          attribute vec3 aColor;
          attribute float aSize;
          varying vec3 vColor;
          varying float vDistAlpha;
          uniform float uPixelRatio;

          void main() {
            vColor = aColor;
            vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
            float dist = max(-mvPos.z, 1.0);
            vDistAlpha = smoothstep(38.0, 8.0, dist) * smoothstep(1.5, 4.0, dist);
            gl_PointSize = clamp(aSize * uPixelRatio * (9.5 / dist), 1.4, 9.0);
            gl_Position = projectionMatrix * mvPos;
          }
        `,
        fragmentShader: /* glsl */ `
          varying vec3 vColor;
          varying float vDistAlpha;
          void main() {
            vec2 uv = gl_PointCoord - vec2(0.5);
            float d = length(uv);
            if (d > 0.5) discard;
            float glow = pow(1.0 - d * 2.0, 2.6);
            gl_FragColor = vec4(vColor, glow * vDistAlpha * 0.34);
          }
        `,
      })
    );
    const particlePoints = new THREE.Points(particleGeo, particleMat);
    scene.add(particlePoints);

    // =========================================================================
    // 4. COMPOSITE 5-PART MONOCHROME GRAPHITE GLASS SLABS + RADIAL BACKLIGHT
    // =========================================================================
    const barGeoShared = track(new THREE.BoxGeometry(1, 0.022, 0.022));
    const cardsMap = new Map<OverviewCardId, CardVisualNodes>();

    OVERVIEW_CARD_ORDER.forEach((id) => {
      const spec = CARD_SPECS[id];
      const worldW = spec.pxWidth * CSS3D_UNIT_SCALE;
      const worldH = spec.pxHeight * CSS3D_UNIT_SCALE;
      const baseSlabHex = SLAB_SURFACE_HEX[spec.surfaceTone];

      const webglGroup = new THREE.Group();
      scene.add(webglGroup);

      // Part 1: Beveled physical dark graphite glass slab
      const shape = createRoundedCardShape(worldW, worldH, spec.cornerRadius);
      const slabGeo = track(
        new THREE.ExtrudeGeometry(shape, {
          depth: SLAB_DEPTH,
          bevelEnabled: true,
          bevelThickness: SLAB_BEVEL,
          bevelSize: SLAB_BEVEL,
          bevelSegments: 3,
          curveSegments: 10,
        })
      );
      slabGeo.translate(0, 0, -SLAB_DEPTH * 0.5);

      const slabMat = track(
        new THREE.MeshPhysicalMaterial({
          color: baseSlabHex,
          metalness: 0.42,
          roughness: 0.16,
          clearcoat: 1.0,
          clearcoatRoughness: 0.09,
          emissive: 0xffffff,
          emissiveIntensity: 0.015,
          transparent: true,
          opacity: 0.96,
        })
      );
      const slabMesh = new THREE.Mesh(slabGeo, slabMat);
      webglGroup.add(slabMesh);

      // Part 2: Silver-white beveled edge highlight
      const edgesGeo = track(new THREE.EdgesGeometry(slabGeo, 24));
      const rimMat = track(
        new THREE.LineBasicMaterial({
          color: BASE_RIM_COLOR.clone(),
          transparent: true,
          opacity: 0.46,
        })
      );
      const rimLines = new THREE.LineSegments(edgesGeo, rimMat);
      webglGroup.add(rimLines);

      // Part 3: Recessed interior graphite plate
      const backGeo = track(new THREE.PlaneGeometry(worldW - 0.14, worldH - 0.14));
      const backPlateMat = track(
        new THREE.MeshBasicMaterial({
          color: 0x111111,
          transparent: true,
          opacity: 0.94,
        })
      );
      const backPlate = new THREE.Mesh(backGeo, backPlateMat);
      backPlate.position.z = SLAB_DEPTH * 0.5 + SLAB_BEVEL + 0.005;
      webglGroup.add(backPlate);

      // Part 4: Restrained brushed-silver top inlay bar
      const accentBarMat = track(
        new THREE.MeshStandardMaterial({
          color: 0xd9d9d9,
          emissive: 0xffffff,
          emissiveIntensity: 0.28,
          metalness: 0.88,
          roughness: 0.18,
          transparent: true,
          opacity: 0.72,
        })
      );
      const topBar = new THREE.Mesh(barGeoShared, accentBarMat);
      topBar.scale.x = worldW * 0.36;
      topBar.position.set(0, worldH * 0.5 + SLAB_BEVEL * 0.35, 0);
      webglGroup.add(topBar);

      // Part 5: Physical Soft White Radial Backlight Plane behind the glass card
      const backlightUniforms = {
        uHover: { value: 0 },
        uOpacity: { value: 1 },
        uMouseUv: { value: new THREE.Vector2(0.5, 0.5) },
      };
      const backlightGeo = track(
        new THREE.PlaneGeometry(worldW * 1.62, worldH * 1.62)
      );
      const backlightMat = track(
        new THREE.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          uniforms: backlightUniforms,
          vertexShader: /* glsl */ `
            varying vec2 vUv;
            void main() {
              vUv = uv;
              gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
          `,
          fragmentShader: /* glsl */ `
            varying vec2 vUv;
            uniform float uHover;
            uniform float uOpacity;
            uniform vec2 uMouseUv;

            void main() {
              vec2 center = mix(vec2(0.5), clamp(uMouseUv, 0.18, 0.82), 0.35 * uHover);
              vec2 d = (vUv - center) * vec2(1.12, 1.18);
              float dist = length(d);

              // Soft physical diffused falloff + outer silver aura
              float coreGlow = exp(-dist * dist * 6.5);
              float haloGlow = exp(-dist * 3.1) * 0.55;
              float intensity = (coreGlow * 0.52 + haloGlow * 0.36) * uHover * uOpacity;

              vec3 lightCol = mix(vec3(0.85, 0.85, 0.87), vec3(0.98, 0.98, 1.0), coreGlow);
              gl_FragColor = vec4(lightCol, clamp(intensity, 0.0, 0.85));
            }
          `,
        })
      );
      const backlightPlane = new THREE.Mesh(backlightGeo, backlightMat);
      backlightPlane.position.z = -0.24;
      webglGroup.add(backlightPlane);

      const cssAnchor = new THREE.Group();
      cssScene.add(cssAnchor);

      const node: CardVisualNodes = {
        webglGroup,
        worldW,
        worldH,
        baseSlabHex,
        slabMat,
        rimMat,
        accentBarMat,
        backPlateMat,
        backlightMat,
        backlightUniforms,
        cssAnchor,
        cssObj: null,
        slotEl: null,
        faceEl: null,
        hoverAmount: 0,
        mouseU: 0.5,
        mouseV: 0.5,
      };

      const pending = pendingSlotsRef.current.get(id);
      if (pending) {
        const cssObj = new CSS3DObject(pending.slotEl);
        cssObj.position.set(0, 0, SLAB_DEPTH * 0.5 + SLAB_BEVEL + 0.022);
        cssObj.scale.setScalar(CSS3D_UNIT_SCALE);
        cssAnchor.add(cssObj);
        node.cssObj = cssObj;
        node.slotEl = pending.slotEl;
        node.faceEl = pending.faceEl;
        pendingSlotsRef.current.delete(id);
      }

      cardsMap.set(id, node);
    });

    cardsMapRef.current = cardsMap;

    // =========================================================================
    // POINTER PARALLAX, 3D SURFACE RAY-PLANE SPOTLIGHT TRACKING & RESIZE
    // =========================================================================
    const pointerTarget = { x: 0, y: 0 };
    const pointerSmooth = { x: 0, y: 0 };
    const pointerNdc = new THREE.Vector2(0, 0);
    const raycaster = new THREE.Raycaster();
    const _planeNormal = new THREE.Vector3();
    const _planeOrigin = new THREE.Vector3();
    const _hitWorld = new THREE.Vector3();
    const _hitLocal = new THREE.Vector3();
    const _cardPlane = new THREE.Plane();
    const _lookTarget = new THREE.Vector3();
    const _cardWorldPos = new THREE.Vector3();

    const handlePointerMove = (e: PointerEvent) => {
      if (reducedMotionRef.current) return;
      const w = Math.max(window.innerWidth, 1);
      const h = Math.max(window.innerHeight, 1);
      pointerTarget.x = (e.clientX / w - 0.5) * 2;
      pointerTarget.y = (e.clientY / h - 0.5) * 2;
      pointerNdc.set((e.clientX / w) * 2 - 1, -(e.clientY / h) * 2 + 1);

      // Update exact 3D local (u, v) on the currently hovered card for true 3D spotlight tracking
      const hoveredId = hoveredCardRef.current;
      if (hoveredId) {
        const node = cardsMap.get(hoveredId);
        if (node) {
          _planeNormal.set(0, 0, 1).applyQuaternion(node.webglGroup.quaternion);
          _planeOrigin.copy(node.webglGroup.position);
          _cardPlane.setFromNormalAndCoplanarPoint(_planeNormal, _planeOrigin);
          raycaster.setFromCamera(pointerNdc, camera);
          if (raycaster.ray.intersectPlane(_cardPlane, _hitWorld)) {
            _hitLocal.copy(_hitWorld);
            node.webglGroup.worldToLocal(_hitLocal);
            node.mouseU = THREE.MathUtils.clamp(
              _hitLocal.x / node.worldW + 0.5,
              0,
              1
            );
            node.mouseV = THREE.MathUtils.clamp(
              _hitLocal.y / node.worldH + 0.5,
              0,
              1
            );
          }
        }
      }
    };
    window.addEventListener('pointermove', handlePointerMove, { passive: true });

    const handleResize = () => {
      if (!webglContainer) return;
      const w = webglContainer.clientWidth || window.innerWidth;
      const h = webglContainer.clientHeight || window.innerHeight;
      camera.aspect = w / Math.max(h, 1);
      camera.updateProjectionMatrix();
      webglRenderer.setSize(w, h);
      cssRenderer.setSize(w, h);
    };
    window.addEventListener('resize', handleResize);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const handleContextRestored = () => {
      setContextLost(false);
    };
    webglRenderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    webglRenderer.domElement.addEventListener(
      'webglcontextrestored',
      handleContextRestored
    );

    // =========================================================================
    // SOFTWARE WEBGL-SAFE DUAL RENDER LOOP
    // =========================================================================
    let frameId = 0;
    let disposed = false;
    let paused = document.hidden;
    let lastTime = performance.now();

    const afterDraw = (callback: () => void) => {
      const gl = webglRenderer.getContext() as WebGL2RenderingContext;
      if (typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        if (sync) {
          gl.flush();
          const poll = () => {
            if (disposed) {
              gl.deleteSync(sync);
              return;
            }
            const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
            if (state === gl.UNSIGNALED) {
              frameId = window.setTimeout(poll, 5);
            } else {
              gl.deleteSync(sync);
              frameId = window.setTimeout(callback, 80);
            }
          };
          frameId = window.setTimeout(poll, 5);
          return;
        }
      }
      frameId = requestAnimationFrame(callback);
    };

    const scheduleFrame = (fn: () => void) => {
      if (isSoftwareGl) {
        afterDraw(fn);
      } else {
        frameId = requestAnimationFrame(fn);
      }
    };

    const posesBuffer = createInitialPoses();
    const currentPoses = createInitialPoses();
    const initialAtmo = computeCameraAndAtmosphere(
      progressRef.current,
      width / Math.max(height, 1)
    );
    const currentCam = {
      x: initialAtmo.camX,
      y: initialAtmo.camY,
      z: initialAtmo.camZ,
      lx: initialAtmo.lookX,
      ly: initialAtmo.lookY,
      lz: initialAtmo.lookZ,
      fov: initialAtmo.fov,
    };

    let dimGlobal = 0;

    const tick = () => {
      if (disposed || paused) return;

      const now = performance.now();
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;
      const elapsed = now * 0.001;

      const aspect = camera.aspect || 1.6;
      const p = progressRef.current;
      const targetAtmo = computeCameraAndAtmosphere(p, aspect);
      computeCardPoses(p, aspect, posesBuffer);

      // Subtle cursor parallax
      const ptrLambda = 1 - Math.exp(-4.5 * dt);
      pointerSmooth.x += (pointerTarget.x - pointerSmooth.x) * ptrLambda;
      pointerSmooth.y += (pointerTarget.y - pointerSmooth.y) * ptrLambda;

      const px = pointerSmooth.x * 0.32;
      const py = -pointerSmooth.y * 0.18;

      const camLambda = 1 - Math.exp(-8.0 * dt);
      currentCam.x += (targetAtmo.camX + px - currentCam.x) * camLambda;
      currentCam.y += (targetAtmo.camY + py - currentCam.y) * camLambda;
      currentCam.z += (targetAtmo.camZ - currentCam.z) * camLambda;
      currentCam.lx += (targetAtmo.lookX - currentCam.lx) * camLambda;
      currentCam.ly += (targetAtmo.lookY - currentCam.ly) * camLambda;
      currentCam.lz += (targetAtmo.lookZ - currentCam.lz) * camLambda;
      currentCam.fov += (targetAtmo.fov - currentCam.fov) * camLambda;

      camera.position.set(currentCam.x, currentCam.y, currentCam.z);
      _lookTarget.set(currentCam.lx, currentCam.ly, currentCam.lz);
      camera.lookAt(_lookTarget);
      if (Math.abs(camera.fov - currentCam.fov) > 0.04) {
        camera.fov = currentCam.fov;
        camera.updateProjectionMatrix();
      }

      // Update atmosphere backdrop & central Keepline focal sculpture
      bgUniforms.uTime.value = elapsed;
      bgUniforms.uHaloIntensity.value = targetAtmo.haloIntensity;
      bgUniforms.uRimIntensity.value = targetAtmo.rimIntensity;
      bgUniforms.uDistortion.value = targetAtmo.distortion;
      bgMesh.position.set(currentCam.x * 0.45, currentCam.y * 0.45, currentCam.z - 48);

      focalHub.position.y = 0.36 + Math.sin(elapsed * 0.85) * 0.06;
      keepline3D.group.rotation.y =
        Math.sin(elapsed * 0.42 + targetAtmo.ringRotation * 0.25) * 0.24 +
        pointerSmooth.x * 0.12;
      keepline3D.group.rotation.x =
        Math.sin(elapsed * 0.32) * 0.035 - pointerSmooth.y * 0.05;
      keepline3D.emblemGroup.rotation.z =
        Math.sin(elapsed * 0.6) * 0.04;

      // Subtle monochrome ambient particle drift
      const posAttr = particleGeo.getAttribute('position') as THREE.BufferAttribute;
      const pArr = posAttr.array as Float32Array;
      const drift = targetAtmo.particleDrift;
      for (let i = 0; i < particleCount; i++) {
        let z = pArr[i * 3 + 2] + dt * drift * pSpeeds[i];
        if (z > currentCam.z - 2) {
          z = currentCam.z - 28 - Math.random() * 5;
        }
        pArr[i * 3 + 2] = z;
      }
      posAttr.needsUpdate = true;

      const poseLambda = 1 - Math.exp(-9.5 * dt);
      const hoverLambda = 1 - Math.exp(-7.5 * dt);
      const hoveredId = hoveredCardRef.current;
      const activeId = activeCardRef.current;
      const hasHover = hoveredId !== null;

      dimGlobal += ((hasHover ? 1 : 0) - dimGlobal) * hoverLambda;

      cardsMap.forEach((node, id) => {
        const target = posesBuffer[id];
        const curr = currentPoses[id];

        curr.px += (target.px - curr.px) * poseLambda;
        curr.py += (target.py - curr.py) * poseLambda;
        curr.pz += (target.pz - curr.pz) * poseLambda;
        curr.rx += (target.rx - curr.rx) * poseLambda;
        curr.ry += (target.ry - curr.ry) * poseLambda;
        curr.rz += (target.rz - curr.rz) * poseLambda;
        curr.scale += (target.scale - curr.scale) * poseLambda;
        curr.opacity += (target.opacity - curr.opacity) * poseLambda;
        curr.contentOpacity +=
          (target.contentOpacity - curr.contentOpacity) * poseLambda;
        curr.orbitFocus += (target.orbitFocus - curr.orbitFocus) * poseLambda;

        const isHovered = hoveredId === id;
        const isFocusedFront = id === activeId && curr.orbitFocus > 0.72;
        const isDimmedBySibling = hasHover && !isHovered;

        // Soft ambient architectural backlight on focused card (~0.28), full soft white radial backlight on hover (1.0)
        const targetHoverAmount = isHovered ? 1.0 : isFocusedFront ? 0.24 : 0.0;
        node.hoverAmount += (targetHoverAmount - node.hoverAmount) * hoverLambda;

        const floatY = Math.sin(elapsed * 0.8 + curr.px * 0.4) * 0.03;
        const hoverRiseZ = isHovered ? node.hoverAmount * 0.62 : 0;
        const hoverScale = isHovered ? 1 + node.hoverAmount * 0.032 : 1;
        const finalZ = curr.pz + hoverRiseZ;
        const finalScale = curr.scale * hoverScale;

        // Dim non-hovered siblings slightly when inspecting a card
        const dimMultiplier = isDimmedBySibling ? 1 - dimGlobal * 0.28 : 1;
        const finalOpacity = curr.opacity * dimMultiplier;

        node.webglGroup.visible = true;
        node.cssAnchor.visible = true;

        node.webglGroup.position.set(curr.px, curr.py + floatY, finalZ);
        node.webglGroup.rotation.set(curr.rx, curr.ry, curr.rz);
        node.webglGroup.scale.setScalar(finalScale);

        node.slabMat.opacity = finalOpacity * 0.96;
        node.slabMat.emissiveIntensity = isHovered
          ? 0.055 * node.hoverAmount
          : 0.014 * dimMultiplier;

        _tempColor.copy(BASE_RIM_COLOR).lerp(HOVER_RIM_COLOR, node.hoverAmount);
        node.rimMat.color.copy(_tempColor);
        node.rimMat.opacity =
          finalOpacity * (0.42 + node.hoverAmount * 0.52);

        node.accentBarMat.opacity =
          finalOpacity * (0.64 + node.hoverAmount * 0.36);
        node.accentBarMat.emissiveIntensity =
          0.22 + node.hoverAmount * 0.68;

        node.backPlateMat.opacity = finalOpacity * 0.94;

        node.backlightUniforms.uHover.value = node.hoverAmount;
        node.backlightUniforms.uOpacity.value = finalOpacity;
        node.backlightUniforms.uMouseUv.value.set(node.mouseU, node.mouseV);

        node.cssAnchor.position.set(curr.px, curr.py + floatY, finalZ);
        node.cssAnchor.rotation.set(curr.rx, curr.ry, curr.rz);
        node.cssAnchor.scale.setScalar(finalScale);

        if (node.slotEl) {
          const cOp = curr.contentOpacity * dimMultiplier;
          node.slotEl.style.opacity = cOp.toFixed(3);
          node.slotEl.style.visibility = 'visible';
          // All orbiting cards remain clickable and hoverable
          node.slotEl.style.pointerEvents = 'auto';
          (node.slotEl as HTMLElement & { inert?: boolean }).inert = false;

          _cardWorldPos.set(curr.px, curr.py, finalZ);
          const dist = _cardWorldPos.distanceTo(camera.position);
          const hoverBoost = isHovered ? 350 : 0;
          node.slotEl.style.zIndex = String(
            Math.max(1, Math.round(10000 - dist * 40) + hoverBoost)
          );
        }

        if (node.faceEl) {
          node.faceEl.style.setProperty(
            '--mx',
            `${(node.mouseU * 100).toFixed(1)}%`
          );
          node.faceEl.style.setProperty(
            '--my',
            `${((1 - node.mouseV) * 100).toFixed(1)}%`
          );
          node.faceEl.style.setProperty(
            '--spot-alpha',
            isHovered ? '1' : isFocusedFront ? '0.28' : '0'
          );
          node.faceEl.dataset.hovered = isHovered ? 'true' : 'false';
          node.faceEl.dataset.dimmed = isDimmedBySibling ? 'true' : 'false';
          node.faceEl.dataset.focused = isFocusedFront ? 'true' : 'false';
        }
      });

      webglRenderer.render(scene, camera);
      cssRenderer.render(cssScene, camera);
      scheduleFrame(tick);
    };

    const handleVisibilityChange = () => {
      paused = document.hidden;
      if (!paused && !disposed) {
        lastTime = performance.now();
        scheduleFrame(tick);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    if (!paused) {
      scheduleFrame(tick);
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('resize', handleResize);
      webglRenderer.domElement.removeEventListener(
        'webglcontextlost',
        handleContextLost
      );
      webglRenderer.domElement.removeEventListener(
        'webglcontextrestored',
        handleContextRestored
      );

      cardsMap.forEach((node) => {
        if (node.cssObj) {
          node.cssAnchor.remove(node.cssObj);
        }
        cssScene.remove(node.cssAnchor);
        scene.remove(node.webglGroup);
      });
      cardsMap.clear();
      cardsMapRef.current = new Map();
      cssSceneRef.current = null;

      disposables.forEach((d) => d.dispose());
      webglRenderer.dispose();

      if (webglRenderer.domElement.parentNode === webglContainer) {
        webglContainer.removeChild(webglRenderer.domElement);
      }
      if (cssRenderer.domElement.parentNode === cssContainer) {
        cssContainer.removeChild(cssRenderer.domElement);
      }
    };
  }, [reducedMotion]);

  const isFallbackMode = reducedMotion || webglUnsupported || contextLost;

  return (
    <ThreeDCardRegistryContext.Provider
      value={{
        attachCardSlot,
        setHoveredCard,
        focusCard: onFocusCard,
        activeCardId,
        isFallbackMode,
      }}
    >
      {!isFallbackMode ? (
        <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#080808]">
          <div ref={webglMountRef} className="absolute inset-0 z-0" />
          <div ref={cssMountRef} className="absolute inset-0 z-10" />
          {children}
        </div>
      ) : (
        <div className="relative z-10 min-h-screen bg-[#080808] px-4 pb-28 pt-24 sm:px-8">
          <div className="mx-auto grid max-w-6xl grid-cols-1 gap-6 md:grid-cols-2">
            {children}
          </div>
        </div>
      )}
    </ThreeDCardRegistryContext.Provider>
  );
};
