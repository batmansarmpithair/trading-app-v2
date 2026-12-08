import {
  OVERVIEW_CARD_ORDER,
  type CardPose,
  type OverviewCardId,
  type SceneAtmosphereState,
} from './overviewTypes';

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function createInitialPoses(): Record<OverviewCardId, CardPose> {
  const out = {} as Record<OverviewCardId, CardPose>;
  for (const id of OVERVIEW_CARD_ORDER) {
    out[id] = {
      px: 0,
      py: 0,
      pz: -6,
      rx: 0,
      ry: 0,
      rz: 0,
      scale: 0.72,
      opacity: 0.5,
      contentOpacity: 0.25,
      orbitFocus: 0,
    };
  }
  return out;
}

export function computeCameraAndAtmosphere(
  rawProgress: number,
  aspect: number
): SceneAtmosphereState {
  const p = clamp01(rawProgress);

  // Pull camera back proportionally on narrow / portrait mobile viewports
  const portraitPull =
    aspect < 1.15 ? (1.15 / Math.max(aspect, 0.44) - 1) * 10.6 : 0;

  const angle = p * Math.PI * 2;
  const camX = Math.sin(angle) * 0.45;
  const camY = 0.72 + Math.cos(angle * 2) * 0.14;
  const camZ = 13.4 + portraitPull;

  const lookX = camX * 0.15;
  const lookY = 0.18;
  const lookZ = -4.2;

  const fov = 44 + (aspect < 0.85 ? 4 : 0);

  return {
    camX,
    camY,
    camZ,
    lookX,
    lookY,
    lookZ,
    fov,
    haloIntensity: 0.82 + Math.sin(angle * 2) * 0.08,
    rimIntensity: 0.72 + Math.cos(angle) * 0.08,
    particleDrift: 0.36,
    distortion: 0.22,
    ringRotation: p * Math.PI * 2,
  };
}

/**
 * Computes a continuous 3D elliptical orbit of all 14 cards around the central Keepline focal sculpture.
 * Every card remains visible and discoverable along the 3D orbital ring, orbiting smoothly into
 * the front focal stage as the user scrolls or selects a card.
 */
export function computeCardPoses(
  rawProgress: number,
  aspect: number,
  out: Record<OverviewCardId, CardPose>
): void {
  const p = clamp01(rawProgress);
  const count = OVERVIEW_CARD_ORDER.length;
  const activeIndex = p * (count - 1);
  const isNarrow = aspect < 0.88;

  const orbitCenterY = isNarrow ? 0.36 : 0.26;
  const orbitCenterZ = isNarrow ? -5.8 : -4.9;
  const radiusX = isNarrow ? 4.4 : 8.55;
  const radiusZ = isNarrow ? 4.8 : 6.1;
  const tiltY = isNarrow ? 1.55 : 1.78;

  for (let i = 0; i < count; i++) {
    const id = OVERVIEW_CARD_ORDER[i];

    // Shortest signed orbital offset in [-count/2, +count/2]
    let delta = i - activeIndex;
    while (delta > count / 2) delta -= count;
    while (delta < -count / 2) delta += count;

    const absDelta = Math.abs(delta);
    const theta = (delta / count) * Math.PI * 2;
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);

    // Smooth focal prominence bell curve (peaks cleanly at front center delta = 0)
    const orbitFocus = Math.exp(-delta * delta * 2.15);
    const frontArc = Math.max(0, cosT);

    // Elliptical 3D coordinates + smooth forward glide for the focused foreground card
    const px = sinT * radiusX + (isNarrow ? 0 : sinT * (1 - orbitFocus) * 0.6);
    const py =
      orbitCenterY -
      cosT * tiltY +
      orbitFocus * (isNarrow ? -0.05 : -0.18);
    const pz =
      orbitCenterZ +
      cosT * radiusZ +
      orbitFocus * (isNarrow ? 1.55 : 1.75);

    // Cards fan radially around the central hub while leveling flat at the front focal spot
    const rx = (1 - frontArc) * 0.14 * (1 - orbitFocus);
    const ry = -sinT * (isNarrow ? 0.42 : 0.54) * (1 - orbitFocus);
    const rz = -sinT * (isNarrow ? 0.08 : 0.14) * (1 - orbitFocus);

    // Focal card scales to full readable size; orbiting flanks step down cleanly
    const baseScale = isNarrow ? 0.46 : 0.56;
    const focalScale = isNarrow ? 0.8 : 1.0;
    const scale =
      baseScale +
      frontArc * (isNarrow ? 0.12 : 0.16) +
      orbitFocus * (focalScale - baseScale - (isNarrow ? 0.12 : 0.16));

    // Never permanently hide cards; keep rear orbital cards softly visible around the central hub
    const opacity = Math.min(1, 0.34 + frontArc * 0.42 + orbitFocus * 0.35);

    // Full legibility on foreground card + readable previews on flanking neighbor cards
    const contentOpacity =
      absDelta < 1.85
        ? Math.min(1, 0.36 + orbitFocus * 0.64 + Math.max(0, 1 - absDelta / 1.85) * 0.25)
        : 0.24 + frontArc * 0.18;

    out[id] = {
      px,
      py,
      pz,
      rx,
      ry,
      rz,
      scale,
      opacity,
      contentOpacity,
      orbitFocus,
    };
  }
}
