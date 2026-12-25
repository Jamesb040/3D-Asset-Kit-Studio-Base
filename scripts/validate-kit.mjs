import * as THREE from 'three';
import { createServer } from 'vite';

const FLOAT_TOLERANCE = 0.08;
const GROUND_TOLERANCE = 0.04;
const CENTER_TOLERANCE = 0.35;
const ZFIGHT_PLANE_TOL = 0.002; // 2 mm coplanar threshold
const ZFIGHT_MIN_OVERLAP = 1e-6; // 1 mm² minimum real 2D overlap area
const ZFIGHT_NORMAL_DOT = 0.999; // ~2.5° parallel threshold
const STRICT_ZFIGHT = process.argv.includes('--strict-zfight');
const INCLUDE_TOUCHING = process.argv.includes('--include-touching');

function vecKey(v) {
  return `${v[0].toFixed(4)},${v[1].toFixed(4)},${v[2].toFixed(4)}`;
}

function boxesGap(a, b) {
  const dx = Math.max(0, a.min.x - b.max.x, b.min.x - a.max.x);
  const dy = Math.max(0, a.min.y - b.max.y, b.min.y - a.max.y);
  const dz = Math.max(0, a.min.z - b.max.z, b.min.z - a.max.z);
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

// Sutherland–Hodgman 2D polygon clipper for exact triangle-triangle overlap area
function signedPolyArea(poly) {
  let sum = 0;
  for (let i = 0; i < poly.length; i += 1) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return 0.5 * sum;
}

function clipPolygon(subject, clip) {
  const clipPoly = signedPolyArea(clip) < 0 ? [...clip].reverse() : clip;
  let output = subject.map((p) => [p[0], p[1]]);
  for (let i = 0; i < clipPoly.length; i += 1) {
    if (output.length === 0) break;
    const A = clipPoly[i];
    const B = clipPoly[(i + 1) % clipPoly.length];
    const cross = (P) => (B[0] - A[0]) * (P[1] - A[1]) - (B[1] - A[1]) * (P[0] - A[0]);
    const inside = (P) => cross(P) >= -1e-12;
    const intersect = (P, Q) => {
      const d1 = cross(P);
      const d2 = cross(Q);
      const denom = d1 - d2;
      const t = Math.abs(denom) > 1e-14 ? d1 / denom : 0.5;
      return [P[0] + (Q[0] - P[0]) * t, P[1] + (Q[1] - P[1]) * t];
    };
    const input = output;
    output = [];
    let S = input[input.length - 1];
    for (const E of input) {
      if (inside(E)) {
        if (!inside(S)) output.push(intersect(S, E));
        output.push(E);
      } else if (inside(S)) {
        output.push(intersect(S, E));
      }
      S = E;
    }
  }
  return output;
}

function extractTriangles(partName, geometry) {
  const pos = geometry.getAttribute('position');
  if (!pos) return [];
  const idx = geometry.getIndex();
  const count = idx ? idx.count : pos.count;
  const tris = [];
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();

  for (let t = 0; t + 2 < count; t += 3) {
    const i0 = idx ? idx.getX(t) : t;
    const i1 = idx ? idx.getX(t + 1) : t + 1;
    const i2 = idx ? idx.getX(t + 2) : t + 2;
    a.fromBufferAttribute(pos, i0);
    b.fromBufferAttribute(pos, i1);
    c.fromBufferAttribute(pos, i2);
    ab.subVectors(b, a);
    ac.subVectors(c, a);
    const n = new THREE.Vector3().crossVectors(ab, ac);
    const len = n.length();
    if (len < 1e-10) continue; // degenerate sliver
    n.divideScalar(len);
    tris.push({
      owner: partName,
      v: [
        [a.x, a.y, a.z],
        [b.x, b.y, b.z],
        [c.x, c.y, c.z],
      ],
      n: [n.x, n.y, n.z],
      c: [(a.x + b.x + c.x) / 3, (a.y + b.y + c.y) / 3, (a.z + b.z + c.z) / 3],
      minX: Math.min(a.x, b.x, c.x),
      maxX: Math.max(a.x, b.x, c.x),
      minY: Math.min(a.y, b.y, c.y),
      maxY: Math.max(a.y, b.y, c.y),
      minZ: Math.min(a.z, b.z, c.z),
      maxZ: Math.max(a.z, b.z, c.z),
    });
  }
  return tris;
}

/**
 * Pure-JS coplanar Z-fighting detector run on every prop's sub-parts.
 * Detects triangle pairs from DIFFERENT sub-parts that are near-parallel, within 2 mm
 * along their shared plane, and genuinely overlap in 2D (>= 1 mm²).
 */
function checkCoplanarZFighting(propLabel, subParts, outList) {
  if (subParts.length <= 1) return;
  const partBoxes = subParts.map((p) => {
    p.geometry.computeBoundingBox();
    return p.geometry.boundingBox ? p.geometry.boundingBox.clone() : new THREE.Box3();
  });

  // Pre-extract triangles lazily only for sub-parts whose AABBs touch/overlap another sub-part
  const triCache = new Map();
  const getTris = (idx) => {
    if (!triCache.has(idx)) {
      triCache.set(idx, extractTriangles(subParts[idx].name, subParts[idx].geometry));
    }
    return triCache.get(idx);
  };

  const hitPairs = new Map(); // aggregate per (partA <-> partB) pair

  for (let i = 0; i < subParts.length; i += 1) {
    for (let j = i + 1; j < subParts.length; j += 1) {
      if (boxesGap(partBoxes[i], partBoxes[j]) > ZFIGHT_PLANE_TOL) continue;
      const trisA = getTris(i);
      const trisB = getTris(j);

      for (const ta of trisA) {
        for (const tb of trisB) {
          // Fast AABB rejection
          if (ta.maxX + ZFIGHT_PLANE_TOL < tb.minX || tb.maxX + ZFIGHT_PLANE_TOL < ta.minX) continue;
          if (ta.maxY + ZFIGHT_PLANE_TOL < tb.minY || tb.maxY + ZFIGHT_PLANE_TOL < ta.minY) continue;
          if (ta.maxZ + ZFIGHT_PLANE_TOL < tb.minZ || tb.maxZ + ZFIGHT_PLANE_TOL < ta.minZ) continue;

          const dot = ta.n[0] * tb.n[0] + ta.n[1] * tb.n[1] + ta.n[2] * tb.n[2];
          // Default: flag same-facing coplanar overlaps (true visible Z-fighting).
          // Flush stacked solid caps are back-to-back (dot < 0); pass --include-touching to inspect them too.
          if (INCLUDE_TOUCHING ? Math.abs(dot) < ZFIGHT_NORMAL_DOT : dot < ZFIGHT_NORMAL_DOT) continue;

          const planeDist = Math.abs(
            (ta.c[0] - tb.c[0]) * ta.n[0] +
              (ta.c[1] - tb.c[1]) * ta.n[1] +
              (ta.c[2] - tb.c[2]) * ta.n[2],
          );
          if (planeDist > ZFIGHT_PLANE_TOL) continue;

          // Project onto the two axes perpendicular to the dominant normal component
          const ax = Math.abs(ta.n[0]);
          const ay = Math.abs(ta.n[1]);
          const az = Math.abs(ta.n[2]);
          const drop = ax >= ay && ax >= az ? 0 : ay >= az ? 1 : 2;
          const uAxis = drop === 0 ? 1 : 0;
          const vAxis = drop === 2 ? 1 : 2;

          const projA = ta.v.map((p) => [p[uAxis], p[vAxis]]);
          const projB = tb.v.map((p) => [p[uAxis], p[vAxis]]);
          const clipped = clipPolygon(projA, projB);
          if (clipped.length < 3) continue;
          const area = Math.abs(signedPolyArea(clipped));
          if (area < ZFIGHT_MIN_OVERLAP) continue;

          const key = `${ta.owner} <-> ${tb.owner}`;
          const prev = hitPairs.get(key) ?? {
            sameFacing: dot > 0,
            minDistMm: Infinity,
            totalAreaCm2: 0,
            count: 0,
            samplePos: ta.c,
          };
          prev.minDistMm = Math.min(prev.minDistMm, planeDist * 1000);
          prev.totalAreaCm2 += area * 1e4;
          prev.count += 1;
          prev.sameFacing = prev.sameFacing || dot > 0;
          hitPairs.set(key, prev);
        }
      }
    }
  }

  for (const [pairKey, info] of hitPairs.entries()) {
    const facing = info.sameFacing ? 'same-facing' : 'back-to-back';
    const pos = info.samplePos.map((v) => v.toFixed(2)).join(', ');
    outList.push(
      `[${propLabel}] Z-fight risk (${facing}): ${pairKey} | gap=${info.minDistMm.toFixed(2)}mm | overlap=${info.totalAreaCm2.toFixed(1)}cm² (${info.count} tri pairs) near (${pos}) — offset one part by ≥0.005m.`,
    );
  }
}

function checkFloatingParts(propName, subParts, warnings) {
  if (subParts.length <= 1) return;
  const boxes = subParts.map((p) => {
    p.geometry.computeBoundingBox();
    return p.geometry.boundingBox ? p.geometry.boundingBox.clone() : new THREE.Box3();
  });

  const visited = new Set([0]);
  const queue = [0];
  while (queue.length > 0) {
    const cur = queue.shift();
    for (let i = 0; i < boxes.length; i += 1) {
      if (visited.has(i)) continue;
      if (boxesGap(boxes[cur], boxes[i]) <= FLOAT_TOLERANCE) {
        visited.add(i);
        queue.push(i);
      }
    }
  }
  if (visited.size < subParts.length) {
    const detached = subParts
      .filter((_, i) => !visited.has(i))
      .map((p) => p.name)
      .join(', ');
    warnings.push(`[${propName}] Possibly floating/disconnected sub-part(s): ${detached}`);
  }
}

function checkPivotHierarchy(prop, errors) {
  if (prop.mode !== 'rigged') return;
  const origins = new Map();
  const parents = new Map();
  const names = new Set();

  for (const part of prop.subParts) {
    const name = part.pivot ?? 'Body';
    names.add(name);

    if (part.pivotOrigin) {
      const k = vecKey(part.pivotOrigin);
      if (origins.has(name) && origins.get(name) !== k) {
        errors.push(`[${prop.id}] Conflicting pivotOrigin for pivot "${name}" (${origins.get(name)} vs ${k}).`);
      } else {
        origins.set(name, k);
      }
    }

    if (part.parentPivot) {
      if (parents.has(name) && parents.get(name) !== part.parentPivot) {
        errors.push(`[${prop.id}] Conflicting parentPivot for pivot "${name}".`);
      } else {
        parents.set(name, part.parentPivot);
      }
    }
  }

  for (const [child, parent] of parents.entries()) {
    if (child === parent) {
      errors.push(`[${prop.id}] Pivot "${child}" cannot be its own parentPivot.`);
    } else if (!names.has(parent)) {
      errors.push(`[${prop.id}] Pivot "${child}" references missing parentPivot "${parent}".`);
    }
    const seen = new Set([child]);
    let cur = parent;
    while (cur) {
      if (seen.has(cur)) {
        errors.push(`[${prop.id}] Cyclic parentPivot chain detected involving "${cur}".`);
        break;
      }
      seen.add(cur);
      cur = parents.get(cur);
    }
  }

  if (prop.animations) {
    for (const clip of prop.animations) {
      if (clip.duration <= 0) {
        errors.push(`[${prop.id}] Animation "${clip.name}" must have duration > 0.`);
      }
      for (const track of clip.tracks) {
        if (!names.has(track.pivot)) {
          errors.push(`[${prop.id}] Animation "${clip.name}" targets unknown pivot "${track.pivot}".`);
        }
        if (track.times.length !== track.values.length || track.times.length < 2) {
          errors.push(`[${prop.id}] Animation "${clip.name}" track on "${track.pivot}" needs matching times/values (>=2 keys).`);
        }
      }
    }
  }
}

async function main() {
  const server = await createServer({
    logLevel: 'silent',
    server: { middlewareMode: true, hmr: false },
    appType: 'custom',
  });

  const errors = [];
  const warnings = [];
  const zfightHits = [];

  try {
    const kitMod = await server.ssrLoadModule('/src/kit/index.ts');
    const packerMod = await server.ssrLoadModule('/src/core/atlasPacker.ts');
    const qualityMod = await server.ssrLoadModule('/src/core/qualityProfiles.ts');

    const { REGISTERED_KITS, STUDIO_CONFIG } = kitMod;
    const { packTab, triangleCountForTab } = packerMod;
    const { QUALITY_PROFILES } = qualityMod;

    if (!Array.isArray(REGISTERED_KITS) || REGISTERED_KITS.length === 0) {
      errors.push('REGISTERED_KITS is empty.');
    }

    const kitIds = new Set();
    const tabIds = new Set();

    for (const kit of REGISTERED_KITS) {
      if (kitIds.has(kit.id)) errors.push(`Duplicate kit id: "${kit.id}".`);
      kitIds.add(kit.id);

      for (const tab of kit.tabs) {
        if (tabIds.has(tab.id)) errors.push(`Duplicate tab id: "${tab.id}".`);
        tabIds.add(tab.id);

        const propIds = new Set();
        const palette = tab.palette ?? {};
        const profileId = tab.qualityProfile ?? STUDIO_CONFIG.qualityProfile;
        const profile = QUALITY_PROFILES[profileId];
        const atlasSize = tab.atlasSize ?? STUDIO_CONFIG.atlasSize;

        for (const prop of tab.props) {
          if (propIds.has(prop.id)) errors.push(`[${tab.id}] Duplicate prop id: "${prop.id}".`);
          propIds.add(prop.id);

          if (!prop.subParts || prop.subParts.length === 0) {
            errors.push(`[${tab.id}/${prop.id}] Prop has no subParts.`);
            continue;
          }

          for (const part of prop.subParts) {
            if (!palette[part.materialId]) {
              errors.push(`[${tab.id}/${prop.id}/${part.name}] Missing materialId "${part.materialId}" in tab palette.`);
            }
          }

          checkPivotHierarchy(prop, errors);
          checkFloatingParts(`${tab.id}/${prop.id}`, prop.subParts, warnings);
          checkCoplanarZFighting(`${tab.id}/${prop.id}`, prop.subParts, zfightHits);
        }

        let layout;
        try {
          layout = packTab(tab.props, tab.atlasPreset, atlasSize, STUDIO_CONFIG.watermarkSize);
        } catch (err) {
          errors.push(`[${tab.id}] Atlas packing failed: ${err instanceof Error ? err.message : String(err)}`);
          continue;
        }

        const totalTris = triangleCountForTab(layout);
        if (profile && totalTris > profile.maxRecommendedTabTris) {
          warnings.push(
            `[${tab.id}] Triangle count ${totalTris.toLocaleString()} exceeds ${profile.label} budget (${profile.maxRecommendedTabTris.toLocaleString()}).`,
          );
        }

        const wm = layout.watermark;
        for (const packed of layout.props) {
          packed.geometry.computeBoundingBox();
          const box = packed.geometry.boundingBox;
          if (box) {
            if (Math.abs(box.min.y) > GROUND_TOLERANCE) {
              warnings.push(`[${tab.id}/${packed.blueprint.id}] Not grounded at y=0 (min.y = ${box.min.y.toFixed(3)}m).`);
            }
            const cx = (box.min.x + box.max.x) * 0.5;
            const cz = (box.min.z + box.max.z) * 0.5;
            if (Math.abs(cx) > CENTER_TOLERANCE || Math.abs(cz) > CENTER_TOLERANCE) {
              warnings.push(`[${tab.id}/${packed.blueprint.id}] Off-center horizontally (cx=${cx.toFixed(2)}, cz=${cz.toFixed(2)}).`);
            }
          }

          if (wm.w > 0 && wm.h > 0) {
            for (const part of packed.parts) {
              for (const chart of part.charts) {
                const hitsWm =
                  chart.x < wm.x + wm.w - 0.5 &&
                  chart.x + chart.w > wm.x + 0.5 &&
                  chart.y < wm.y + wm.h - 0.5 &&
                  chart.y + chart.h > wm.y + 0.5;
                if (hitsWm) {
                  errors.push(`[${tab.id}/${packed.blueprint.id}/${part.name}] UV chart enters reserved watermark zone.`);
                }
              }
            }
          }
        }

        console.log(
          `PASS  [${tab.id}] ${layout.props.length} props | ${totalTris.toLocaleString()} tris | ${layout.fillPercent.toFixed(1)}% UV fill | ${atlasSize}² ${layout.preset.label}`,
        );
      }
    }

    if (zfightHits.length > 0) {
      if (STRICT_ZFIGHT) {
        errors.push(...zfightHits);
      } else {
        warnings.push(...zfightHits);
      }
    }

    if (warnings.length > 0) {
      console.log(`\nWarnings (${warnings.length}):`);
      for (const w of warnings) console.log(`  WARN  ${w}`);
    }
    if (errors.length > 0) {
      console.error(`\nErrors (${errors.length}):`);
      for (const e of errors) console.error(`  FAIL  ${e}`);
      process.exitCode = 1;
    } else {
      console.log(`\nValidation passed with 0 errors (0 z-fight errors${STRICT_ZFIGHT ? ', strict mode' : `, ${zfightHits.length} z-fight warning(s)`}).`);
    }
  } finally {
    await server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
