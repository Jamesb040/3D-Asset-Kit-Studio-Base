import * as THREE from 'three';

/**
 * Translate a geometry so its minimum Y rests cleanly on `groundY` (default 0).
 */
export function groundToY0(geometry: THREE.BufferGeometry, groundY = 0): THREE.BufferGeometry {
  geometry.computeBoundingBox();
  if (geometry.boundingBox) {
    geometry.translate(0, groundY - geometry.boundingBox.min.y, 0);
  }
  return geometry;
}

/**
 * Center a geometry horizontally on X = 0, Z = 0 without changing Y.
 */
export function centerXZ(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  geometry.computeBoundingBox();
  if (geometry.boundingBox) {
    const center = new THREE.Vector3();
    geometry.boundingBox.getCenter(center);
    geometry.translate(-center.x, 0, -center.z);
  }
  return geometry;
}

/**
 * Apply position and optional Euler rotation (in radians) directly to vertices.
 */
export function placeAt(
  geometry: THREE.BufferGeometry,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
): THREE.BufferGeometry {
  if (rx !== 0) geometry.rotateX(rx);
  if (ry !== 0) geometry.rotateY(ry);
  if (rz !== 0) geometry.rotateZ(rz);
  geometry.translate(x, y, z);
  return geometry;
}

/**
 * Create a clean box with optional bevel via Rounded-Corner ExtrudeGeometry.
 */
export function createBevelBox(
  width: number,
  height: number,
  depth: number,
  bevel = 0.025,
  bevelSegments = 1,
): THREE.BufferGeometry {
  const b = Math.min(bevel, width * 0.22, height * 0.22, depth * 0.22);
  if (b <= 0.0005) {
    return new THREE.BoxGeometry(width, height, depth);
  }

  const hw = width * 0.5 - b;
  const hh = height * 0.5 - b;
  const shape = new THREE.Shape();
  shape.moveTo(-hw, -hh);
  shape.lineTo(hw, -hh);
  shape.lineTo(hw, hh);
  shape.lineTo(-hw, hh);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(depth - b * 2, 0.002),
    bevelEnabled: true,
    bevelThickness: b,
    bevelSize: b,
    bevelSegments,
    curveSegments: 1,
  });
  geo.center();
  return geo;
}

/**
 * Create a chamfered/tapered cylinder part (wheels, drums, barrels, gun barrels, bollards).
 */
export function createCylinderPart(
  topRadius: number,
  bottomRadius: number,
  height: number,
  radialSegments = 16,
  openEnded = false,
): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(topRadius, bottomRadius, height, radialSegments, 1, openEnded);
}

/**
 * Create a lathe-turned vessel, dome, bell, nozzle, or wheel hub from `[radius, y]` pairs.
 */
export function createLathePart(
  profile: Array<[number, number]>,
  segments = 16,
): THREE.BufferGeometry {
  const points = profile.map(([r, y]) => new THREE.Vector2(Math.max(r, 0.0001), y));
  return new THREE.LatheGeometry(points, segments);
}

/**
 * Extrude a 2D polygon profile (given as `[x, y]` pairs) centered on Z.
 */
export function createExtrudePolygon(
  points: Array<[number, number]>,
  depth: number,
  bevel = 0.015,
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  points.forEach(([x, y], index) => {
    if (index === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  });
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 1,
    curveSegments: 1,
  });
  geo.translate(0, 0, -depth * 0.5);
  return geo;
}

/**
 * Build a rectangular frame / collar / strap from outer and inner dimensions.
 */
export function createFramePart(
  outerW: number,
  outerH: number,
  thickness: number,
  depth: number,
  bevel = 0.008,
): THREE.BufferGeometry {
  const hw = outerW * 0.5;
  const hh = outerH * 0.5;
  const ihw = Math.max(hw - thickness, 0.01);
  const ihh = Math.max(hh - thickness, 0.01);

  const shape = new THREE.Shape();
  shape.moveTo(-hw, -hh);
  shape.lineTo(hw, -hh);
  shape.lineTo(hw, hh);
  shape.lineTo(-hw, hh);
  shape.closePath();

  const hole = new THREE.Path();
  hole.moveTo(-ihw, -ihh);
  hole.lineTo(ihw, -ihh);
  hole.lineTo(ihw, ihh);
  hole.lineTo(-ihw, ihh);
  hole.closePath();
  shape.holes.push(hole);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 1,
  });
  geo.translate(0, 0, -depth * 0.5);
  return geo;
}

/**
 * Clone and mirror a geometry across the X plane (fixing winding order).
 */
export function mirrorX(source: THREE.BufferGeometry): THREE.BufferGeometry {
  const geo = source.clone();
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i += 1) {
    pos.setX(i, -pos.getX(i));
  }
  if (geo.index) {
    const arr = geo.index.array;
    for (let i = 0; i < arr.length; i += 3) {
      const tmp = arr[i + 1];
      (arr as unknown as number[])[i + 1] = arr[i + 2];
      (arr as unknown as number[])[i + 2] = tmp;
    }
    geo.index.needsUpdate = true;
  } else {
    for (let i = 0; i < pos.count; i += 3) {
      const x1 = pos.getX(i + 1);
      const y1 = pos.getY(i + 1);
      const z1 = pos.getZ(i + 1);
      pos.setXYZ(i + 1, pos.getX(i + 2), pos.getY(i + 2), pos.getZ(i + 2));
      pos.setXYZ(i + 2, x1, y1, z1);
    }
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/**
 * Create a sphere / dome / rounded knob part.
 */
export function createSpherePart(
  radius: number,
  widthSegments = 14,
  heightSegments = 10,
): THREE.BufferGeometry {
  return new THREE.SphereGeometry(radius, widthSegments, heightSegments);
}

/**
 * Create a cone / roof cap / spike / tree tier part.
 */
export function createConePart(
  radius: number,
  height: number,
  radialSegments = 12,
  openEnded = false,
): THREE.BufferGeometry {
  return new THREE.ConeGeometry(radius, height, radialSegments, 1, openEnded);
}

/**
 * Create a torus / ring / tire / life preserver / collar part.
 */
export function createTorusPart(
  radius: number,
  tube: number,
  radialSegments = 10,
  tubularSegments = 20,
  arc = Math.PI * 2,
): THREE.BufferGeometry {
  return new THREE.TorusGeometry(radius, tube, radialSegments, tubularSegments, arc);
}

/**
 * Create a smooth tube swept along 3D `[x, y, z]` control points (pipes, rails, hoses, handles).
 */
export function createTubeAlongPoints(
  points: Array<[number, number, number]>,
  radius = 0.04,
  tubularSegments = 20,
  radialSegments = 8,
  closed = false,
): THREE.BufferGeometry {
  const vectors = points.map(([x, y, z]) => new THREE.Vector3(x, y, z));
  const curve = new THREE.CatmullRomCurve3(vectors, closed);
  return new THREE.TubeGeometry(curve, tubularSegments, radius, radialSegments, closed);
}

/**
 * Create a tapered box (wider or narrower at the top — great for hulls, pedestals, rooftops, crates).
 */
export function createTaperedBox(
  bottomW: number,
  bottomD: number,
  topW: number,
  topD: number,
  height: number,
): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(1, height, 1);
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i += 1) {
    const isTop = pos.getY(i) > 0;
    const sx = isTop ? topW : bottomW;
    const sz = isTop ? topD : bottomD;
    pos.setX(i, pos.getX(i) * sx);
    pos.setZ(i, pos.getZ(i) * sz);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/**
 * Place `count` copies of a geometry evenly around the Y axis at `radius`.
 * Useful for bolts, rivets, spokes, pillars, and turret ring details.
 */
export function radialArray(
  count: number,
  radius: number,
  buildOne: (angleRad: number, index: number) => THREE.BufferGeometry,
  y = 0,
): THREE.BufferGeometry[] {
  const items: THREE.BufferGeometry[] = [];
  for (let i = 0; i < count; i += 1) {
    const angle = (i / Math.max(1, count)) * Math.PI * 2;
    const g = buildOne(angle, i);
    placeAt(g, Math.sin(angle) * radius, y, Math.cos(angle) * radius, 0, angle, 0);
    items.push(g);
  }
  return items;
}

/**
 * Deterministic rock/terrain vertex jitter using a seeded PRNG (no `Math.random()`).
 * Vertices sharing the same rounded position move together so seams never tear.
 */
export function applyRockJitter(
  source: THREE.BufferGeometry,
  amount = 0.06,
  seed = 1337,
): THREE.BufferGeometry {
  const geo = source.clone();
  const pos = geo.getAttribute('position');
  const offsets = new Map<string, [number, number, number]>();

  const hash = (key: string): number => {
    let h = seed >>> 0;
    for (let i = 0; i < key.length; i += 1) {
      h ^= key.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  };
  const unit = (h: number, salt: number): number => {
    const x = Math.imul((h ^ salt) >>> 0, 2654435761) >>> 0;
    return (x / 4294967295) * 2 - 1;
  };

  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const key = `${Math.round(x * 1000)}:${Math.round(y * 1000)}:${Math.round(z * 1000)}`;
    let off = offsets.get(key);
    if (!off) {
      const h = hash(key);
      off = [unit(h, 17) * amount, unit(h, 53) * amount, unit(h, 97) * amount];
      offsets.set(key, off);
    }
    pos.setXYZ(i, x + off[0], y + off[1], z + off[2]);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

