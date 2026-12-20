import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { UVTriangle } from './types';

const ALLOWED_ATTRIBUTES = new Set(['position', 'normal', 'uv']);

export interface UvChartBounds {
  minU: number;
  minV: number;
  maxU: number;
  maxV: number;
}

export interface UnwrappedPartUv {
  geometry: THREE.BufferGeometry;
  aspectRatio: number;
  chartIndices: Int32Array;
  chartBounds: UvChartBounds[];
}

interface RawChart {
  triangles: number[];
  uvs: Float32Array;
  w: number;
  h: number;
}

interface FreeRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface PackedChartPos {
  chart: RawChart;
  x: number;
  y: number;
}

function isFiniteAttribute(attribute: THREE.BufferAttribute): boolean {
  const array = attribute.array;
  for (let i = 0; i < array.length; i += 1) {
    if (!Number.isFinite(array[i])) return false;
  }
  return true;
}

export function normalizeGeometry(source: THREE.BufferGeometry): THREE.BufferGeometry {
  const geometry = source.index ? source.toNonIndexed() : source.clone();

  const position = geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!position || position.count === 0) {
    throw new Error('Geometry normalization failed: missing position attribute.');
  }

  if (!isFiniteAttribute(position)) {
    const array = position.array as Float32Array;
    for (let i = 0; i < array.length; i += 1) {
      if (!Number.isFinite(array[i])) array[i] = 0;
    }
  }

  let normal = geometry.getAttribute('normal') as THREE.BufferAttribute | undefined;
  if (!normal || normal.count !== position.count || !isFiniteAttribute(normal)) {
    geometry.deleteAttribute('normal');
    geometry.computeVertexNormals();
    normal = geometry.getAttribute('normal') as THREE.BufferAttribute | undefined;
  }

  if (!normal || normal.count !== position.count) {
    const normals = new Float32Array(position.count * 3);
    normals.fill(0);
    for (let i = 1; i < normals.length; i += 3) normals[i] = 1;
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  }

  const uv = geometry.getAttribute('uv') as THREE.BufferAttribute | undefined;
  if (!uv || uv.count !== position.count) {
    const uvs = new Float32Array(position.count * 2);
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  } else if (!isFiniteAttribute(uv)) {
    const array = uv.array as Float32Array;
    for (let i = 0; i < array.length; i += 1) {
      if (!Number.isFinite(array[i])) array[i] = 0;
    }
  }

  for (const name of Object.keys(geometry.attributes)) {
    if (!ALLOWED_ATTRIBUTES.has(name)) geometry.deleteAttribute(name);
  }

  geometry.clearGroups();
  geometry.morphAttributes = {};
  geometry.morphTargetsRelative = false;
  geometry.index = null;

  return geometry;
}

export function mergeNormalizedGeometries(geometries: THREE.BufferGeometry[]): THREE.BufferGeometry {
  if (geometries.length === 0) {
    throw new Error('Cannot merge an empty geometry list.');
  }

  const normalized = geometries.map((geometry) => normalizeGeometry(geometry));
  const merged = mergeGeometries(normalized, false);

  if (!merged) {
    throw new Error('BufferGeometryUtils.mergeGeometries returned null.');
  }

  merged.clearGroups();
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

export function copyUvToUv1(geometry: THREE.BufferGeometry): void {
  const uv = geometry.getAttribute('uv');
  if (!uv) return;
  geometry.setAttribute('uv1', uv.clone());
}

export function geometryTriangleCount(geometry: THREE.BufferGeometry): number {
  if (geometry.index) return geometry.index.count / 3;
  const position = geometry.getAttribute('position');
  return position ? position.count / 3 : 0;
}

export function computeSurfaceArea(geometry: THREE.BufferGeometry): number {
  const position = geometry.getAttribute('position');
  if (!position) return 0;

  const index = geometry.index;
  const count = index ? index.count : position.count;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const cross = new THREE.Vector3();
  let area = 0;

  for (let i = 0; i < count; i += 3) {
    const ia = index ? index.getX(i) : i;
    const ib = index ? index.getX(i + 1) : i + 1;
    const ic = index ? index.getX(i + 2) : i + 2;
    a.fromBufferAttribute(position, ia);
    b.fromBufferAttribute(position, ib);
    c.fromBufferAttribute(position, ic);
    ab.subVectors(b, a);
    ac.subVectors(c, a);
    cross.crossVectors(ab, ac);
    area += cross.length() * 0.5;
  }

  return area;
}

export function geometryAspectRatio(geometry: THREE.BufferGeometry): number {
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  if (!box) return 1;

  const size = new THREE.Vector3();
  box.getSize(size);
  const dims = [size.x, size.y, size.z].sort((left, right) => right - left);
  const largest = Math.max(dims[0], 0.001);
  const second = Math.max(dims[1], 0.001);
  return THREE.MathUtils.clamp(largest / second, 0.35, 3.4);
}

export function buildUvTriangles(
  geometry: THREE.BufferGeometry,
  partIndex: number,
  materialId: string,
  chartIndices?: Int32Array,
): UVTriangle[] {
  const source = geometry.index ? geometry.toNonIndexed() : geometry;
  const position = source.getAttribute('position');
  const uv = source.getAttribute('uv');
  if (!position || !uv) return [];

  const triangles: UVTriangle[] = [];
  for (let i = 0, tri = 0; i < position.count; i += 3, tri += 1) {
    triangles.push({
      partIndex,
      chartIndex: chartIndices ? (chartIndices[tri] ?? 0) : 0,
      materialId,
      uv: [
        uv.getX(i),
        uv.getY(i),
        uv.getX(i + 1),
        uv.getY(i + 1),
        uv.getX(i + 2),
        uv.getY(i + 2),
      ],
    });
  }
  return triangles;
}

function quantizeVertexKey(x: number, y: number, z: number): string {
  return `${Math.round(x * 10000)},${Math.round(y * 10000)},${Math.round(z * 10000)}`;
}

function splitConnectedTriangles(position: THREE.BufferAttribute, triangleIndices: number[]): number[][] {
  const count = triangleIndices.length;
  if (count <= 1) return count === 1 ? [triangleIndices] : [];

  const parent = new Int32Array(count);
  for (let i = 0; i < count; i += 1) parent[i] = i;

  const find = (x: number): number => {
    let root = x;
    while (parent[root] !== root) root = parent[root];
    let curr = x;
    while (parent[curr] !== root) {
      const next = parent[curr];
      parent[curr] = root;
      curr = next;
    }
    return root;
  };

  const unite = (a: number, b: number): void => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  const vertexOwner = new Map<string, number>();
  for (let localIdx = 0; localIdx < count; localIdx += 1) {
    const base = triangleIndices[localIdx] * 3;
    for (let k = 0; k < 3; k += 1) {
      const key = quantizeVertexKey(
        position.getX(base + k),
        position.getY(base + k),
        position.getZ(base + k),
      );
      const owner = vertexOwner.get(key);
      if (owner === undefined) {
        vertexOwner.set(key, localIdx);
      } else {
        unite(owner, localIdx);
      }
    }
  }

  const groups = new Map<number, number[]>();
  for (let localIdx = 0; localIdx < count; localIdx += 1) {
    const root = find(localIdx);
    const list = groups.get(root);
    if (list) list.push(triangleIndices[localIdx]);
    else groups.set(root, [triangleIndices[localIdx]]);
  }

  return Array.from(groups.values());
}

function measureChartPhysicalSize(
  position: THREE.BufferAttribute,
  uv: THREE.BufferAttribute,
  triangles: number[],
): {
  w: number;
  h: number;
  minU: number;
  minV: number;
  rangeU: number;
  rangeV: number;
  signedArea: number;
  absArea: number;
  surfaceArea: number;
} {
  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  let signedArea = 0;
  let absArea = 0;
  let surfaceArea = 0;
  let sumDuWeight = 0;
  let sumDvWeight = 0;
  let weightTotal = 0;

  const p0 = new THREE.Vector3();
  const p1 = new THREE.Vector3();
  const p2 = new THREE.Vector3();
  const dp1 = new THREE.Vector3();
  const dp2 = new THREE.Vector3();
  const cross = new THREE.Vector3();
  const dPdu = new THREE.Vector3();
  const dPdv = new THREE.Vector3();

  for (const tri of triangles) {
    const i0 = tri * 3;
    const i1 = i0 + 1;
    const i2 = i0 + 2;

    const u0 = uv.getX(i0);
    const v0 = uv.getY(i0);
    const u1 = uv.getX(i1);
    const v1 = uv.getY(i1);
    const u2 = uv.getX(i2);
    const v2 = uv.getY(i2);

    if (u0 < minU) minU = u0;
    if (u1 < minU) minU = u1;
    if (u2 < minU) minU = u2;
    if (u0 > maxU) maxU = u0;
    if (u1 > maxU) maxU = u1;
    if (u2 > maxU) maxU = u2;
    if (v0 < minV) minV = v0;
    if (v1 < minV) minV = v1;
    if (v2 < minV) minV = v2;
    if (v0 > maxV) maxV = v0;
    if (v1 > maxV) maxV = v1;
    if (v2 > maxV) maxV = v2;

    p0.fromBufferAttribute(position, i0);
    p1.fromBufferAttribute(position, i1);
    p2.fromBufferAttribute(position, i2);
    dp1.subVectors(p1, p0);
    dp2.subVectors(p2, p0);
    cross.crossVectors(dp1, dp2);
    const tri3dArea = cross.length() * 0.5;
    surfaceArea += tri3dArea;

    const du1 = u1 - u0;
    const dv1 = v1 - v0;
    const du2 = u2 - u0;
    const dv2 = v2 - v0;
    const det = du1 * dv2 - du2 * dv1;
    signedArea += det * 0.5;
    absArea += Math.abs(det) * 0.5;

    if (Math.abs(det) > 1e-10 && tri3dArea > 1e-10) {
      const invDet = 1 / det;
      dPdu.copy(dp1).multiplyScalar(dv2 * invDet).addScaledVector(dp2, -dv1 * invDet);
      dPdv.copy(dp2).multiplyScalar(du1 * invDet).addScaledVector(dp1, -du2 * invDet);
      const lenU = dPdu.length();
      const lenV = dPdv.length();
      if (Number.isFinite(lenU) && Number.isFinite(lenV)) {
        sumDuWeight += lenU * tri3dArea;
        sumDvWeight += lenV * tri3dArea;
        weightTotal += tri3dArea;
      }
    }
  }

  const rangeU = Math.max(maxU - minU, 1e-5);
  const rangeV = Math.max(maxV - minV, 1e-5);

  let w = Math.sqrt(Math.max(surfaceArea, 1e-6));
  let h = w;
  if (weightTotal > 1e-10) {
    const scaleU = sumDuWeight / weightTotal;
    const scaleV = sumDvWeight / weightTotal;
    w = Math.max(scaleU * rangeU, 1e-4);
    h = Math.max(scaleV * rangeV, 1e-4);
  }

  return { w, h, minU, minV, rangeU, rangeV, signedArea, absArea, surfaceArea };
}

function buildExistingUvChart(
  position: THREE.BufferAttribute,
  uv: THREE.BufferAttribute,
  triangles: number[],
  maxAspect = 4.2,
): RawChart {
  const stats = measureChartPhysicalSize(position, uv, triangles);
  const flipU = stats.signedArea < 0;
  let w = stats.w;
  let h = stats.h;

  const aspect = w / Math.max(h, 1e-5);
  const clampedAspect = THREE.MathUtils.clamp(aspect, 1 / maxAspect, maxAspect);
  if (Math.abs(clampedAspect - aspect) > 1e-4) {
    const area = Math.max(w * h, 1e-6);
    w = Math.sqrt(area * clampedAspect);
    h = area / Math.max(w, 1e-5);
  }

  const uvs = new Float32Array(triangles.length * 6);
  for (let i = 0; i < triangles.length; i += 1) {
    const base = triangles[i] * 3;
    const out = i * 6;
    for (let k = 0; k < 3; k += 1) {
      const nu = (uv.getX(base + k) - stats.minU) / stats.rangeU;
      const nv = (uv.getY(base + k) - stats.minV) / stats.rangeV;
      uvs[out + k * 2] = (flipU ? 1 - nu : nu) * w;
      uvs[out + k * 2 + 1] = nv * h;
    }
  }

  return { triangles, uvs, w, h };
}

function reparameterizeLatheV(geometry: THREE.BufferGeometry): void {
  const position = geometry.getAttribute('position') as THREE.BufferAttribute;
  const uv = geometry.getAttribute('uv') as THREE.BufferAttribute;
  const levelSet = new Set<number>();

  for (let i = 0; i < uv.count; i += 1) {
    levelSet.add(Math.round(uv.getY(i) * 10000));
  }

  const levels = Array.from(levelSet).sort((a, b) => a - b);
  if (levels.length < 3) return;

  const levelToIndex = new Map<number, number>();
  levels.forEach((level, index) => levelToIndex.set(level, index));

  const segSum = new Float64Array(levels.length - 1);
  const segCount = new Uint32Array(levels.length - 1);
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();

  for (let i = 0; i < position.count; i += 3) {
    const verts = [i, i + 1, i + 2];
    const pairs: Array<[number, number]> = [
      [verts[0], verts[1]],
      [verts[1], verts[2]],
      [verts[2], verts[0]],
    ];
    for (const [va, vb] of pairs) {
      if (Math.abs(uv.getX(va) - uv.getX(vb)) > 1e-4) continue;
      const la = levelToIndex.get(Math.round(uv.getY(va) * 10000));
      const lb = levelToIndex.get(Math.round(uv.getY(vb) * 10000));
      if (la === undefined || lb === undefined || Math.abs(la - lb) !== 1) continue;
      const seg = Math.min(la, lb);
      a.fromBufferAttribute(position, va);
      b.fromBufferAttribute(position, vb);
      segSum[seg] += a.distanceTo(b);
      segCount[seg] += 1;
    }
  }

  const cumulative = new Float64Array(levels.length);
  for (let seg = 0; seg < levels.length - 1; seg += 1) {
    const avg = segCount[seg] > 0 ? segSum[seg] / segCount[seg] : 0;
    cumulative[seg + 1] = cumulative[seg] + Math.max(avg, 1e-5);
  }

  const total = cumulative[levels.length - 1];
  if (total <= 1e-6) return;

  for (let i = 0; i < uv.count; i += 1) {
    const idx = levelToIndex.get(Math.round(uv.getY(i) * 10000));
    if (idx !== undefined) {
      uv.setY(i, cumulative[idx] / total);
    }
  }
  uv.needsUpdate = true;
}

function hasCleanSingleSheetUv(
  position: THREE.BufferAttribute,
  uv: THREE.BufferAttribute,
  triangles: number[],
): boolean {
  const stats = measureChartPhysicalSize(position, uv, triangles);
  if (stats.absArea < 1e-7) return false;
  if (stats.minU < -0.02 || stats.minU + stats.rangeU > 1.02) return false;
  if (stats.minV < -0.02 || stats.minV + stats.rangeV > 1.02) return false;
  const windingConsistency = Math.abs(stats.signedArea) / stats.absArea;
  if (windingConsistency < 0.95) return false;
  const bboxArea = stats.rangeU * stats.rangeV;
  const coverage = stats.absArea / Math.max(bboxArea, 1e-7);
  return coverage >= 0.72 && coverage <= 1.08;
}

function computeLocalBasis(
  position: THREE.BufferAttribute,
  triangles: number[],
): { axX: THREE.Vector3; axY: THREE.Vector3; axZ: THREE.Vector3; tieOrder: Array<'X' | 'Y' | 'Z'> } {
  const clusters: Array<{ dir: THREE.Vector3; area: number }> = [];
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const n = new THREE.Vector3();
  const normals: THREE.Vector3[] = [];

  for (const tri of triangles) {
    const base = tri * 3;
    a.fromBufferAttribute(position, base);
    b.fromBufferAttribute(position, base + 1);
    c.fromBufferAttribute(position, base + 2);
    ab.subVectors(b, a);
    ac.subVectors(c, a);
    n.crossVectors(ab, ac);
    const area = n.length() * 0.5;
    if (area < 1e-10) continue;
    n.normalize();
    normals.push(n.clone());

    const canonical = n.clone();
    if (
      canonical.x < -1e-5 ||
      (Math.abs(canonical.x) <= 1e-5 && canonical.y < -1e-5) ||
      (Math.abs(canonical.x) <= 1e-5 && Math.abs(canonical.y) <= 1e-5 && canonical.z < 0)
    ) {
      canonical.negate();
    }

    let matched = false;
    for (const cluster of clusters) {
      if (Math.abs(cluster.dir.dot(canonical)) > 0.985) {
        const aligned = cluster.dir.dot(canonical) >= 0 ? canonical : canonical.clone().negate();
        cluster.dir.multiplyScalar(cluster.area).addScaledVector(aligned, area).normalize();
        cluster.area += area;
        matched = true;
        break;
      }
    }
    if (!matched) {
      clusters.push({ dir: canonical, area });
    }
  }

  clusters.sort((left, right) => right.area - left.area);

  const a0 = clusters.length > 0 ? clusters[0].dir.clone().normalize() : new THREE.Vector3(0, 0, 1);
  let a1: THREE.Vector3 | null = null;
  for (let i = 1; i < clusters.length; i += 1) {
    if (Math.abs(clusters[i].dir.dot(a0)) < 0.35) {
      a1 = clusters[i].dir.clone().addScaledVector(a0, -clusters[i].dir.dot(a0));
      if (a1.lengthSq() > 1e-6) {
        a1.normalize();
        break;
      }
    }
  }

  if (!a1) {
    const fallback = Math.abs(a0.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    a1 = fallback.addScaledVector(a0, -fallback.dot(a0)).normalize();
  }

  const a2 = new THREE.Vector3().crossVectors(a0, a1).normalize();
  const candidates = [a0, a1, a2];

  let yIdx = 0;
  for (let i = 1; i < 3; i += 1) {
    if (Math.abs(candidates[i].y) > Math.abs(candidates[yIdx].y)) yIdx = i;
  }
  const axY = candidates[yIdx].clone();
  if (axY.y < 0) axY.negate();

  const remaining = candidates.filter((_v, idx) => idx !== yIdx);
  const measureSpan = (axis: THREE.Vector3): number => {
    let minD = Infinity;
    let maxD = -Infinity;
    for (const tri of triangles) {
      const base = tri * 3;
      for (let k = 0; k < 3; k += 1) {
        a.fromBufferAttribute(position, base + k);
        const d = a.dot(axis);
        if (d < minD) minD = d;
        if (d > maxD) maxD = d;
      }
    }
    return maxD - minD;
  };
  const span0 = measureSpan(remaining[0]);
  const span1 = measureSpan(remaining[1]);
  const axX =
    Math.abs(span0 - span1) > 1e-4
      ? (span0 >= span1 ? remaining[0] : remaining[1]).clone()
      : (Math.abs(remaining[0].x) >= Math.abs(remaining[1].x) ? remaining[0] : remaining[1]).clone();
  if (axX.x < -1e-4 || (Math.abs(axX.x) <= 1e-4 && axX.z < 0)) axX.negate();
  const axZ = new THREE.Vector3().crossVectors(axX, axY).normalize();

  const bevelTouch: Record<'X' | 'Y' | 'Z', number> = { X: 0, Y: 0, Z: 0 };
  for (const normal of normals) {
    const dx = Math.abs(normal.dot(axX));
    const dy = Math.abs(normal.dot(axY));
    const dz = Math.abs(normal.dot(axZ));
    if (dx > 0.55 && dx < 0.85) bevelTouch.X += 1;
    if (dy > 0.55 && dy < 0.85) bevelTouch.Y += 1;
    if (dz > 0.55 && dz < 0.85) bevelTouch.Z += 1;
  }

  const basePriority: Record<'X' | 'Y' | 'Z', number> = { Z: 3, X: 2, Y: 1 };
  const tieOrder = (['Z', 'X', 'Y'] as Array<'X' | 'Y' | 'Z'>).sort((left, right) => {
    if (bevelTouch[right] !== bevelTouch[left]) return bevelTouch[right] - bevelTouch[left];
    return basePriority[right] - basePriority[left];
  });

  return { axX, axY, axZ, tieOrder };
}

type FaceKey = '+X' | '-X' | '+Y' | '-Y' | '+Z' | '-Z';

function unwrapShellTriplanar(position: THREE.BufferAttribute, shellTriangles: number[]): RawChart[] {
  const { axX, axY, axZ, tieOrder } = computeLocalBasis(position, shellTriangles);
  const buckets: Record<FaceKey, number[]> = {
    '+X': [],
    '-X': [],
    '+Y': [],
    '-Y': [],
    '+Z': [],
    '-Z': [],
  };

  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const n = new THREE.Vector3();

  for (const tri of shellTriangles) {
    const base = tri * 3;
    a.fromBufferAttribute(position, base);
    b.fromBufferAttribute(position, base + 1);
    c.fromBufferAttribute(position, base + 2);
    ab.subVectors(b, a);
    ac.subVectors(c, a);
    n.crossVectors(ab, ac);
    if (n.lengthSq() < 1e-18) {
      buckets['+Z'].push(tri);
      continue;
    }
    n.normalize();

    const comps: Record<'X' | 'Y' | 'Z', number> = {
      X: n.dot(axX),
      Y: n.dot(axY),
      Z: n.dot(axZ),
    };

    let bestAxis = tieOrder[0];
    for (let i = 1; i < tieOrder.length; i += 1) {
      const axis = tieOrder[i];
      if (Math.abs(comps[axis]) > Math.abs(comps[bestAxis]) + 1e-4) {
        bestAxis = axis;
      }
    }
    const key = `${comps[bestAxis] >= 0 ? '+' : '-'}${bestAxis}` as FaceKey;
    buckets[key].push(tri);
  }

  const charts: RawChart[] = [];
  const v = new THREE.Vector3();

  const projectVertex = (key: FaceKey, pt: THREE.Vector3): [number, number] => {
    const lx = pt.dot(axX);
    const ly = pt.dot(axY);
    const lz = pt.dot(axZ);
    switch (key) {
      case '+Z':
        return [lx, ly];
      case '-Z':
        return [-lx, ly];
      case '+X':
        return [-lz, ly];
      case '-X':
        return [lz, ly];
      case '+Y':
        return [lx, -lz];
      case '-Y':
        return [lx, lz];
    }
  };

  for (const key of ['+Z', '-Z', '+X', '-X', '+Y', '-Y'] as FaceKey[]) {
    const bucketTris = buckets[key];
    if (bucketTris.length === 0) continue;

    const islands = splitConnectedTriangles(position, bucketTris);
    for (const island of islands) {
      const uvs = new Float32Array(island.length * 6);
      let minU = Infinity;
      let maxU = -Infinity;
      let minV = Infinity;
      let maxV = -Infinity;

      for (let i = 0; i < island.length; i += 1) {
        const base = island[i] * 3;
        const out = i * 6;
        for (let k = 0; k < 3; k += 1) {
          v.fromBufferAttribute(position, base + k);
          const [pu, pv] = projectVertex(key, v);
          uvs[out + k * 2] = pu;
          uvs[out + k * 2 + 1] = pv;
          if (pu < minU) minU = pu;
          if (pu > maxU) maxU = pu;
          if (pv < minV) minV = pv;
          if (pv > maxV) maxV = pv;
        }
      }

      for (let i = 0; i < uvs.length; i += 2) {
        uvs[i] -= minU;
        uvs[i + 1] -= minV;
      }

      const w = Math.max(maxU - minU, 1e-4);
      const h = Math.max(maxV - minV, 1e-4);
      charts.push({ triangles: island, uvs, w, h });
    }
  }

  return charts;
}

function splitFreeRect(free: FreeRect, used: FreeRect): FreeRect[] {
  if (
    used.x >= free.x + free.w - 1e-7 ||
    used.x + used.w <= free.x + 1e-7 ||
    used.y >= free.y + free.h - 1e-7 ||
    used.y + used.h <= free.y + 1e-7
  ) {
    return [free];
  }

  const result: FreeRect[] = [];
  if (used.x > free.x + 1e-7) {
    result.push({ x: free.x, y: free.y, w: used.x - free.x, h: free.h });
  }
  if (used.x + used.w < free.x + free.w - 1e-7) {
    result.push({
      x: used.x + used.w,
      y: free.y,
      w: free.x + free.w - (used.x + used.w),
      h: free.h,
    });
  }
  if (used.y > free.y + 1e-7) {
    result.push({ x: free.x, y: free.y, w: free.w, h: used.y - free.y });
  }
  if (used.y + used.h < free.y + free.h - 1e-7) {
    result.push({
      x: free.x,
      y: used.y + used.h,
      w: free.w,
      h: free.y + free.h - (used.y + used.h),
    });
  }
  return result;
}

function pruneFreeRects(rects: FreeRect[]): FreeRect[] {
  const kept: FreeRect[] = [];
  for (let i = 0; i < rects.length; i += 1) {
    const a = rects[i];
    if (a.w < 1e-6 || a.h < 1e-6) continue;
    let contained = false;
    for (let j = 0; j < rects.length; j += 1) {
      if (i === j) continue;
      const b = rects[j];
      if (
        a.x >= b.x - 1e-7 &&
        a.y >= b.y - 1e-7 &&
        a.x + a.w <= b.x + b.w + 1e-7 &&
        a.y + a.h <= b.y + b.h + 1e-7
      ) {
        if (
          j < i ||
          a.w < b.w - 1e-7 ||
          a.h < b.h - 1e-7 ||
          a.x > b.x + 1e-7 ||
          a.y > b.y + 1e-7
        ) {
          contained = true;
          break;
        }
      }
    }
    if (!contained) kept.push(a);
  }
  return kept;
}

function packChartsIntoWidth(
  charts: RawChart[],
  targetWidth: number,
  gap: number,
): { positions: PackedChartPos[]; width: number; height: number } | null {
  let freeRects: FreeRect[] = [{ x: 0, y: 0, w: targetWidth, h: 1e6 }];
  const positions: PackedChartPos[] = [];
  let maxRight = 0;
  let maxTop = 0;

  for (const chart of charts) {
    const rw = chart.w + gap;
    const rh = chart.h + gap;
    let bestRect: FreeRect | null = null;
    let bestY = Infinity;
    let bestX = Infinity;

    for (const free of freeRects) {
      if (free.w + 1e-7 < rw || free.h + 1e-7 < rh) continue;
      if (free.y < bestY - 1e-6 || (Math.abs(free.y - bestY) <= 1e-6 && free.x < bestX - 1e-6)) {
        bestY = free.y;
        bestX = free.x;
        bestRect = free;
      }
    }

    if (!bestRect) return null;

    const used: FreeRect = { x: bestRect.x, y: bestRect.y, w: rw, h: rh };
    positions.push({ chart, x: used.x, y: used.y });
    if (used.x + chart.w > maxRight) maxRight = used.x + chart.w;
    if (used.y + chart.h > maxTop) maxTop = used.y + chart.h;

    const nextFree: FreeRect[] = [];
    for (const free of freeRects) {
      nextFree.push(...splitFreeRect(free, used));
    }
    freeRects = pruneFreeRects(nextFree);
  }

  return {
    positions,
    width: Math.max(maxRight, 1e-5),
    height: Math.max(maxTop, 1e-5),
  };
}

function assemblePackedCharts(
  geometry: THREE.BufferGeometry,
  charts: RawChart[],
): UnwrappedPartUv {
  const position = geometry.getAttribute('position') as THREE.BufferAttribute;
  const triCount = Math.floor(position.count / 3);
  const uv = geometry.getAttribute('uv') as THREE.BufferAttribute;
  const chartIndices = new Int32Array(triCount);

  if (charts.length === 0) {
    return {
      geometry,
      aspectRatio: 1,
      chartIndices,
      chartBounds: [{ minU: 0, minV: 0, maxU: 1, maxV: 1 }],
    };
  }

  if (charts.length === 1) {
    const chart = charts[0];
    const invW = 1 / Math.max(chart.w, 1e-5);
    const invH = 1 / Math.max(chart.h, 1e-5);
    for (let i = 0; i < chart.triangles.length; i += 1) {
      const tri = chart.triangles[i];
      chartIndices[tri] = 0;
      const base = tri * 3;
      const src = i * 6;
      uv.setXY(base, chart.uvs[src] * invW, chart.uvs[src + 1] * invH);
      uv.setXY(base + 1, chart.uvs[src + 2] * invW, chart.uvs[src + 3] * invH);
      uv.setXY(base + 2, chart.uvs[src + 4] * invW, chart.uvs[src + 5] * invH);
    }
    uv.needsUpdate = true;
    return {
      geometry,
      aspectRatio: THREE.MathUtils.clamp(chart.w / Math.max(chart.h, 1e-5), 0.42, 2.35),
      chartIndices,
      chartBounds: [{ minU: 0, minV: 0, maxU: 1, maxV: 1 }],
    };
  }

  const sorted = [...charts].sort((left, right) => {
    const lh = Math.max(left.h, left.w * 0.65);
    const rh = Math.max(right.h, right.w * 0.65);
    if (Math.abs(rh - lh) > 1e-5) return rh - lh;
    return right.w * right.h - left.w * left.h;
  });

  const totalArea = sorted.reduce((sum, chart) => sum + chart.w * chart.h, 0);
  const refSpan = Math.sqrt(Math.max(totalArea, 1e-6));
  const gap = Math.max(refSpan * 0.022, 1e-4);
  const minW = Math.max(...sorted.map((chart) => chart.w + gap));
  const sumW = sorted.reduce((sum, chart) => sum + chart.w + gap, 0);
  const paddedArea = sorted.reduce((sum, chart) => sum + (chart.w + gap) * (chart.h + gap), 0);

  const candidateWidths = new Set<number>([minW, sumW]);
  const ratios = [0.45, 0.55, 0.65, 0.78, 0.9, 1.0, 1.15, 1.3, 1.5, 1.75, 2.1];
  for (const ratio of ratios) {
    const width = Math.sqrt(paddedArea * ratio);
    if (width >= minW && width <= sumW) candidateWidths.add(width);
  }
  for (let count = 2; count <= Math.min(sorted.length, 4); count += 1) {
    let acc = 0;
    for (let i = 0; i < count; i += 1) acc += sorted[i].w + gap;
    if (acc >= minW && acc <= sumW) candidateWidths.add(acc);
  }

  let bestPack: { positions: PackedChartPos[]; width: number; height: number } | null = null;
  let bestScore = -Infinity;

  for (const width of candidateWidths) {
    const packed = packChartsIntoWidth(sorted, width, gap);
    if (!packed) continue;
    const fill = totalArea / Math.max(packed.width * packed.height, 1e-7);
    const aspect = packed.width / Math.max(packed.height, 1e-5);
    const aspectPenalty =
      aspect < 0.55 ? aspect / 0.55 : aspect > 1.75 ? 1.75 / aspect : 1;
    const score = fill * (0.76 + 0.24 * aspectPenalty);
    if (score > bestScore) {
      bestScore = score;
      bestPack = packed;
    }
  }

  if (!bestPack) {
    bestPack = packChartsIntoWidth(sorted, sumW + gap, gap);
  }
  if (!bestPack) {
    throw new Error('Unable to pack UV charts for sub-part.');
  }

  const invW = 1 / bestPack.width;
  const invH = 1 / bestPack.height;
  const chartBounds: UvChartBounds[] = [];

  bestPack.positions.forEach(({ chart, x, y }, chartIdx) => {
    chartBounds.push({
      minU: x * invW,
      minV: y * invH,
      maxU: (x + chart.w) * invW,
      maxV: (y + chart.h) * invH,
    });
    for (let i = 0; i < chart.triangles.length; i += 1) {
      const tri = chart.triangles[i];
      chartIndices[tri] = chartIdx;
      const base = tri * 3;
      const src = i * 6;
      uv.setXY(base, (x + chart.uvs[src]) * invW, (y + chart.uvs[src + 1]) * invH);
      uv.setXY(base + 1, (x + chart.uvs[src + 2]) * invW, (y + chart.uvs[src + 3]) * invH);
      uv.setXY(base + 2, (x + chart.uvs[src + 4]) * invW, (y + chart.uvs[src + 5]) * invH);
    }
  });

  uv.needsUpdate = true;
  return {
    geometry,
    aspectRatio: THREE.MathUtils.clamp(bestPack.width / Math.max(bestPack.height, 1e-5), 0.38, 2.6),
    chartIndices,
    chartBounds,
  };
}

export function unwrapPartUvs(source: THREE.BufferGeometry): UnwrappedPartUv {
  const sourceType = source.type;
  const sourceGroups = source.groups.map((group) => ({ ...group }));
  const geometry = normalizeGeometry(source);
  const position = geometry.getAttribute('position') as THREE.BufferAttribute;
  const uv = geometry.getAttribute('uv') as THREE.BufferAttribute;
  const triCount = Math.floor(position.count / 3);
  const allTriangles = Array.from({ length: triCount }, (_v, idx) => idx);

  if (sourceType === 'LatheGeometry') {
    reparameterizeLatheV(geometry);
    const chart = buildExistingUvChart(position, uv, allTriangles, 2.35);
    return assemblePackedCharts(geometry, [chart]);
  }

  if (sourceType === 'TorusGeometry') {
    const chart = buildExistingUvChart(position, uv, allTriangles, 2.35);
    return assemblePackedCharts(geometry, [chart]);
  }

  if (sourceType === 'CylinderGeometry') {
    if (sourceGroups.length <= 1) {
      const chart = buildExistingUvChart(position, uv, allTriangles, 2.35);
      return assemblePackedCharts(geometry, [chart]);
    }

    const byGroup = new Map<number, number[]>();
    for (const group of sourceGroups) {
      const startTri = Math.floor(group.start / 3);
      const endTri = Math.min(triCount, Math.floor((group.start + group.count) / 3));
      const key = group.materialIndex ?? 0;
      const list = byGroup.get(key) ?? [];
      for (let t = startTri; t < endTri; t += 1) list.push(t);
      byGroup.set(key, list);
    }

    const charts: RawChart[] = [];
    for (const [groupKey, groupTris] of byGroup.entries()) {
      if (groupTris.length === 0) continue;
      const maxAspect = groupKey === 0 ? 4.2 : 2.5;
      charts.push(buildExistingUvChart(position, uv, groupTris, maxAspect));
    }

    if (charts.length > 0) {
      return assemblePackedCharts(geometry, charts);
    }
  }

  const shells = splitConnectedTriangles(position, allTriangles);
  const charts: RawChart[] = [];
  const forceTriplanar = sourceType === 'ExtrudeGeometry' || sourceType === 'BoxGeometry';

  for (const shell of shells) {
    if (!forceTriplanar && hasCleanSingleSheetUv(position, uv, shell)) {
      charts.push(buildExistingUvChart(position, uv, shell, 3.8));
    } else {
      charts.push(...unwrapShellTriplanar(position, shell));
    }
  }

  return assemblePackedCharts(geometry, charts);
}
