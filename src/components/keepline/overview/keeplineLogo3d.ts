import * as THREE from 'three';

type TrackFn = <T extends { dispose: () => void }>(item: T) => T;

interface GlyphDef {
  width: number;
  build: () => THREE.Shape[];
}

const STROKE = 0.145;

function buildK(): THREE.Shape[] {
  const t = STROKE;
  const s = new THREE.Shape();
  s.moveTo(0, -0.5);
  s.lineTo(t, -0.5);
  s.lineTo(t, -0.06);
  s.lineTo(0.47, -0.5);
  s.lineTo(0.66, -0.5);
  s.lineTo(0.26, 0);
  s.lineTo(0.65, 0.5);
  s.lineTo(0.46, 0.5);
  s.lineTo(t, 0.06);
  s.lineTo(t, 0.5);
  s.lineTo(0, 0.5);
  s.closePath();
  return [s];
}

function buildE(): THREE.Shape[] {
  const t = STROKE;
  const w = 0.58;
  const midW = 0.47;
  const s = new THREE.Shape();
  s.moveTo(0, -0.5);
  s.lineTo(w, -0.5);
  s.lineTo(w, -0.5 + t);
  s.lineTo(t, -0.5 + t);
  s.lineTo(t, -0.072);
  s.lineTo(midW, -0.072);
  s.lineTo(midW, 0.072);
  s.lineTo(t, 0.072);
  s.lineTo(t, 0.5 - t);
  s.lineTo(w, 0.5 - t);
  s.lineTo(w, 0.5);
  s.lineTo(0, 0.5);
  s.closePath();
  return [s];
}

function buildP(): THREE.Shape[] {
  const t = STROKE;
  const w = 0.62;
  const s = new THREE.Shape();
  s.moveTo(0, -0.5);
  s.lineTo(t, -0.5);
  s.lineTo(t, -0.04);
  s.lineTo(0.44, -0.04);
  s.quadraticCurveTo(w, -0.04, w, 0.23);
  s.quadraticCurveTo(w, 0.5, 0.44, 0.5);
  s.lineTo(0, 0.5);
  s.closePath();

  const hole = new THREE.Path();
  hole.moveTo(t, 0.105);
  hole.lineTo(0.41, 0.105);
  hole.quadraticCurveTo(0.475, 0.105, 0.475, 0.23);
  hole.quadraticCurveTo(0.475, 0.355, 0.41, 0.355);
  hole.lineTo(t, 0.355);
  hole.closePath();
  s.holes.push(hole);

  return [s];
}

function buildL(): THREE.Shape[] {
  const t = STROKE;
  const w = 0.54;
  const s = new THREE.Shape();
  s.moveTo(0, -0.5);
  s.lineTo(w, -0.5);
  s.lineTo(w, -0.5 + t);
  s.lineTo(t, -0.5 + t);
  s.lineTo(t, 0.5);
  s.lineTo(0, 0.5);
  s.closePath();
  return [s];
}

function buildI(): THREE.Shape[] {
  const w = 0.155;
  const s = new THREE.Shape();
  s.moveTo(0, -0.5);
  s.lineTo(w, -0.5);
  s.lineTo(w, 0.5);
  s.lineTo(0, 0.5);
  s.closePath();
  return [s];
}

function buildN(): THREE.Shape[] {
  const t = STROKE;
  const w = 0.66;
  const s = new THREE.Shape();
  s.moveTo(0, -0.5);
  s.lineTo(t, -0.5);
  s.lineTo(t, 0.2);
  s.lineTo(w - t, -0.5);
  s.lineTo(w, -0.5);
  s.lineTo(w, 0.5);
  s.lineTo(w - t, 0.5);
  s.lineTo(w - t, -0.2);
  s.lineTo(t, 0.5);
  s.lineTo(0, 0.5);
  s.closePath();
  return [s];
}

const GLYPHS: Record<string, GlyphDef> = {
  K: { width: 0.66, build: buildK },
  E: { width: 0.58, build: buildE },
  P: { width: 0.62, build: buildP },
  L: { width: 0.54, build: buildL },
  I: { width: 0.155, build: buildI },
  N: { width: 0.66, build: buildN },
};

/**
 * Builds the sculptural 3D beveled KEEPLINE centerpiece (signature mark + extruded
 * monochrome typography + brushed-graphite plinth) for the center of the orbital ring.
 */
export function createKeepline3DCenterpiece(track: TrackFn): {
  group: THREE.Group;
  wordmarkGroup: THREE.Group;
  emblemGroup: THREE.Group;
} {
  const group = new THREE.Group();
  const wordmarkGroup = new THREE.Group();
  const emblemGroup = new THREE.Group();

  const silverMetalMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0xe8e8ec,
      metalness: 0.88,
      roughness: 0.16,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
      emissive: 0xffffff,
      emissiveIntensity: 0.08,
    })
  );

  const darkGraphiteMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x161618,
      metalness: 0.72,
      roughness: 0.26,
      clearcoat: 0.9,
      clearcoatRoughness: 0.14,
    })
  );

  const rimEdgeMat = track(
    new THREE.LineBasicMaterial({
      color: 0xf5f5f5,
      transparent: true,
      opacity: 0.42,
    })
  );

  const letters = ['K', 'E', 'E', 'P', 'L', 'I', 'N', 'E'];
  const letterGap = 0.135;
  const totalWordWidth =
    letters.reduce((sum, ch) => sum + GLYPHS[ch].width, 0) +
    letterGap * (letters.length - 1);

  const depth = 0.26;
  const extrudeOptions: THREE.ExtrudeGeometryOptions = {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.032,
    bevelSize: 0.02,
    bevelSegments: 3,
    curveSegments: 12,
  };

  // Cache shared geometries for repeated letters (E appears 3 times)
  const glyphGeoCache = new Map<string, THREE.ExtrudeGeometry>();
  const glyphEdgeCache = new Map<string, THREE.EdgesGeometry>();

  const getGlyphGeo = (ch: string) => {
    let geo = glyphGeoCache.get(ch);
    if (!geo) {
      geo = track(new THREE.ExtrudeGeometry(GLYPHS[ch].build(), extrudeOptions));
      geo.translate(0, 0, -depth * 0.5);
      glyphGeoCache.set(ch, geo);
    }
    return geo;
  };

  const getGlyphEdge = (ch: string) => {
    let edge = glyphEdgeCache.get(ch);
    if (!edge) {
      edge = track(new THREE.EdgesGeometry(getGlyphGeo(ch), 26));
      glyphEdgeCache.set(ch, edge);
    }
    return edge;
  };

  let cursorX = -totalWordWidth * 0.5;
  for (const ch of letters) {
    const def = GLYPHS[ch];
    const geo = getGlyphGeo(ch);
    const edgeGeo = getGlyphEdge(ch);

    const mesh = new THREE.Mesh(geo, silverMetalMat);
    mesh.position.x = cursorX;
    wordmarkGroup.add(mesh);

    const rim = new THREE.LineSegments(edgeGeo, rimEdgeMat);
    rim.position.x = cursorX;
    wordmarkGroup.add(rim);

    cursorX += def.width + letterGap;
  }

  // Scale wordmark cleanly so it sits centered inside the elliptical card orbit
  wordmarkGroup.scale.setScalar(0.76);
  wordmarkGroup.position.set(0.32, 0.02, 0);
  group.add(wordmarkGroup);

  // Signature Keepline geometric emblem to the left of the wordmark
  const diagShape = new THREE.Shape();
  diagShape.moveTo(-0.35, 0.42);
  diagShape.lineTo(0.42, -0.35);
  diagShape.lineTo(0.35, -0.42);
  diagShape.lineTo(-0.42, 0.35);
  diagShape.closePath();

  const topBracket = new THREE.Shape();
  topBracket.moveTo(-0.02, 0.45);
  topBracket.lineTo(0.09, 0.45);
  topBracket.lineTo(0.09, 0.14);
  topBracket.lineTo(0.45, 0.14);
  topBracket.lineTo(0.45, 0.03);
  topBracket.lineTo(0.08, 0.03);
  topBracket.quadraticCurveTo(-0.02, 0.03, -0.02, 0.13);
  topBracket.closePath();

  const botBracket = new THREE.Shape();
  botBracket.moveTo(0.02, -0.45);
  botBracket.lineTo(-0.09, -0.45);
  botBracket.lineTo(-0.09, -0.14);
  botBracket.lineTo(-0.45, -0.14);
  botBracket.lineTo(-0.45, -0.03);
  botBracket.lineTo(-0.08, -0.03);
  botBracket.quadraticCurveTo(0.02, -0.03, 0.02, -0.13);
  botBracket.closePath();

  const emblemOpts: THREE.ExtrudeGeometryOptions = {
    depth: 0.24,
    bevelEnabled: true,
    bevelThickness: 0.026,
    bevelSize: 0.018,
    bevelSegments: 2,
    curveSegments: 8,
  };

  const diagGeo = track(new THREE.ExtrudeGeometry(diagShape, emblemOpts));
  diagGeo.translate(0, 0, -0.12);
  const bracketsGeo = track(
    new THREE.ExtrudeGeometry([topBracket, botBracket], emblemOpts)
  );
  bracketsGeo.translate(0, 0, -0.12);

  const diagMesh = new THREE.Mesh(diagGeo, silverMetalMat);
  const bracketsMesh = new THREE.Mesh(bracketsGeo, darkGraphiteMat);
  const bracketsRim = new THREE.LineSegments(
    track(new THREE.EdgesGeometry(bracketsGeo, 24)),
    rimEdgeMat
  );

  emblemGroup.add(diagMesh, bracketsMesh, bracketsRim);
  emblemGroup.scale.setScalar(0.84);
  emblemGroup.position.set(-totalWordWidth * 0.38 - 0.36, 0.02, 0.02);
  group.add(emblemGroup);

  // Architectural brushed graphite horizon rail underneath the 3D KEEPLINE mark
  const railGeo = track(new THREE.BoxGeometry(4.95, 0.038, 0.34));
  const railMesh = new THREE.Mesh(railGeo, darkGraphiteMat);
  railMesh.position.set(-0.04, -0.52, -0.02);
  const railRim = new THREE.LineSegments(
    track(new THREE.EdgesGeometry(railGeo, 20)),
    rimEdgeMat
  );
  railRim.position.copy(railMesh.position);
  group.add(railMesh, railRim);

  return { group, wordmarkGroup, emblemGroup };
}
