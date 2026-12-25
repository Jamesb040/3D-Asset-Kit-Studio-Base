import * as THREE from 'three';
import { createServer } from 'vite';

const FLOAT_TOLERANCE = 0.08;
const GROUND_TOLERANCE = 0.04;
const CENTER_TOLERANCE = 0.35;

function vecKey(v) {
  return `${v[0].toFixed(4)},${v[1].toFixed(4)},${v[2].toFixed(4)}`;
}

function boxesGap(a, b) {
  const dx = Math.max(0, a.min.x - b.max.x, b.min.x - a.max.x);
  const dy = Math.max(0, a.min.y - b.max.y, b.min.y - a.max.y);
  const dz = Math.max(0, a.min.z - b.max.z, b.min.z - a.max.z);
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

function checkFloatingParts(propName, subParts, warnings) {
  if (subParts.length <= 1) return;
  const boxes = subParts.map((p) => {
    p.geometry.computeBoundingBox();
    return p.geometry.boundingBox ? p.geometry.boundingBox.clone() : new THREE.Box3();
  });

  // BFS connectivity from index 0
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
    // Cycle detection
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
        }

        // Pack the tab headless (checks UV unwrap, merges, cell fit, watermark clearance)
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

    if (warnings.length > 0) {
      console.log(`\nWarnings (${warnings.length}):`);
      for (const w of warnings) console.log(`  WARN  ${w}`);
    }
    if (errors.length > 0) {
      console.error(`\nErrors (${errors.length}):`);
      for (const e of errors) console.error(`  FAIL  ${e}`);
      process.exitCode = 1;
    } else {
      console.log('\nValidation passed with 0 errors.');
    }
  } finally {
    await server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
