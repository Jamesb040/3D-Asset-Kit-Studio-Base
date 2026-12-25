import * as THREE from 'three';
import {
  buildUvTriangles,
  computeSurfaceArea,
  copyUvToUv1,
  geometryTriangleCount,
  mergeNormalizedGeometries,
  unwrapPartUvs,
  type UnwrappedPartUv,
} from './geometryUtils';
import type {
  AtlasCell,
  AtlasPreset,
  AtlasPresetId,
  AtlasSize,
  PropBlueprint,
  Rect,
  UVManifest,
  UVManifestProp,
  UVTriangle,
} from './types';

export const DEFAULT_ATLAS_SIZE: AtlasSize = 2048;

const BASE_GAP = 16;
const CELL_INSET = 10;
const PART_GAP = 12;
const TARGET_FILL = 0.96;
const MIN_PART_SIZE = 20;

export interface PackedSubPart {
  name: string;
  materialId: string;
  pivot?: string;
  rect: Rect;
  charts: Rect[];
  surfaceArea: number;
}

export interface PackedRigPart {
  name: string;
  parentPivot?: string;
  /** World-space pivot origin defined by the author. */
  pivotOrigin: [number, number, number];
  geometry: THREE.BufferGeometry;
}

export interface PackedProp {
  blueprint: PropBlueprint;
  cell: AtlasCell;
  /** Merged single geometry (always populated; used for UV preview, stats, and `merged` mode). */
  geometry: THREE.BufferGeometry;
  /** Named pivot geometries when `blueprint.mode === 'rigged'`. Empty for `merged` props. */
  rigParts: PackedRigPart[];
  parts: PackedSubPart[];
  fillPercent: number;
  triangleCount: number;
}

export interface PackedTab {
  preset: AtlasPreset;
  atlasSize: AtlasSize;
  cells: AtlasCell[];
  blankRegions: Rect[];
  watermark: Rect;
  props: PackedProp[];
  fillPercent: number;
}

interface PartRequest {
  index: number;
  materialId: string;
  materialRank: number;
  innerW: number;
  innerH: number;
  surfaceArea: number;
}

interface Placement {
  x: number;
  y: number;
  w: number;
  h: number;
  request: PartRequest;
}

function makeCells(
  rows: number,
  cols: number,
  cellWidth: number,
  cellHeight: number,
  gap: number,
  startY = gap,
  skipLast = false,
): AtlasCell[] {
  const cells: AtlasCell[] = [];
  let index = 1;
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      if (skipLast && row === rows - 1 && col === cols - 1) {
        index += 1;
        continue;
      }
      cells.push({
        index,
        label: String(index).padStart(2, '0'),
        x: gap + col * (cellWidth + gap),
        y: startY + row * (cellHeight + gap),
        w: cellWidth,
        h: cellHeight,
      });
      index += 1;
    }
  }
  return cells;
}

export function buildWatermarkRect(atlasSize: AtlasSize, watermarkSize: number): Rect {
  const clamped = Math.max(0, Math.min(watermarkSize, Math.floor(atlasSize * 0.25)));
  return {
    x: atlasSize - clamped,
    y: atlasSize - clamped,
    w: clamped,
    h: clamped,
  };
}

export function buildAtlasPreset(
  id: AtlasPresetId,
  propCount: number,
  atlasSize: AtlasSize = DEFAULT_ATLAS_SIZE,
  watermarkSize = 256,
): AtlasPreset {
  const scale = atlasSize / 2048;
  const gap = Math.max(6, Math.round(BASE_GAP * scale));
  const wm = Math.max(0, Math.min(Math.round(watermarkSize * (watermarkSize > 0 ? scale : 0)), Math.floor(atlasSize * 0.25)));
  const watermark = buildWatermarkRect(atlasSize, wm);
  const usableH = wm > 0 ? atlasSize - wm : atlasSize;

  if (id === 'single-hero') {
    return {
      id,
      label: 'Single Hero',
      description: `One ${atlasSize}² hero zone${wm > 0 ? ` with bottom-right ${wm}² reserved` : ''}.`,
      atlasSize,
      cells: [{ index: 1, label: '01', x: gap, y: gap, w: atlasSize - gap * 2, h: atlasSize - gap * 2 }],
      blankRegions: wm > 0 ? [watermark] : [],
      watermark,
    };
  }

  if (id === 'grid-2x2-strip') {
    const cellW = Math.floor((atlasSize - gap * 3) / 2);
    const cellH = Math.floor((usableH - gap * 3) / 2);
    return {
      id,
      label: '2 × 2 Strip',
      description: `Four ${cellW} × ${cellH} cells${wm > 0 ? `; bottom ${wm}px strip blank` : ''}.`,
      atlasSize,
      cells: makeCells(2, 2, cellW, cellH, gap),
      blankRegions: wm > 0 ? [{ x: 0, y: atlasSize - wm, w: atlasSize, h: wm }] : [],
      watermark,
    };
  }

  if (id === 'grid-3x2-strip') {
    const cellW = Math.floor((atlasSize - gap * 4) / 3);
    const cellH = Math.floor((usableH - gap * 3) / 2);
    return {
      id,
      label: '3 × 2 Strip',
      description: `Six ${cellW} × ${cellH} cells${wm > 0 ? `; bottom ${wm}px strip blank` : ''}.`,
      atlasSize,
      cells: makeCells(2, 3, cellW, cellH, gap),
      blankRegions: wm > 0 ? [{ x: 0, y: atlasSize - wm, w: atlasSize, h: wm }] : [],
      watermark,
    };
  }

  if (id === 'grid-3x3-corner') {
    const cellW = Math.floor((atlasSize - gap * 4) / 3);
    const cellH = Math.floor((atlasSize - gap * 4) / 3);
    const cells = makeCells(3, 3, cellW, cellH, gap, gap, true);
    const lastX = gap + 2 * (cellW + gap);
    const lastY = gap + 2 * (cellH + gap);
    return {
      id,
      label: '3 × 3 Corner',
      description: `Eight ${cellW} × ${cellH} cells; bottom-right corner cell blank.`,
      atlasSize,
      cells,
      blankRegions: [{ x: lastX, y: lastY, w: atlasSize - lastX, h: atlasSize - lastY }],
      watermark,
    };
  }

  // 'auto-grid': cleanly packs 1..24 props with balanced rows × cols
  const count = Math.max(1, propCount);
  const cols = Math.ceil(Math.sqrt(count));
  const rows = Math.ceil(count / cols);
  const cellW = Math.floor((atlasSize - gap * (cols + 1)) / cols);
  const cellH = Math.floor((usableH - gap * (rows + 1)) / rows);
  return {
    id: 'auto-grid',
    label: `Auto ${cols} × ${rows}`,
    description: `${count} auto-sized ${cellW} × ${cellH} cells${wm > 0 ? `; bottom ${wm}px strip blank` : ''}.`,
    atlasSize,
    cells: makeCells(rows, cols, cellW, cellH, gap).slice(0, count),
    blankRegions: wm > 0 ? [{ x: 0, y: atlasSize - wm, w: atlasSize, h: wm }] : [],
    watermark,
  };
}

function intersects(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.w - 1e-5 &&
    a.x + a.w > b.x + 1e-5 &&
    a.y < b.y + b.h - 1e-5 &&
    a.y + a.h > b.y + 1e-5
  );
}

function subtractRect(free: Rect, used: Rect): Rect[] {
  if (!intersects(free, used)) return [free];
  const result: Rect[] = [];
  if (used.x > free.x + 1e-5) {
    result.push({ x: free.x, y: free.y, w: used.x - free.x, h: free.h });
  }
  if (used.x + used.w < free.x + free.w - 1e-5) {
    result.push({
      x: used.x + used.w,
      y: free.y,
      w: free.x + free.w - (used.x + used.w),
      h: free.h,
    });
  }
  if (used.y > free.y + 1e-5) {
    result.push({ x: free.x, y: free.y, w: free.w, h: used.y - free.y });
  }
  if (used.y + used.h < free.y + free.h - 1e-5) {
    result.push({
      x: free.x,
      y: used.y + used.h,
      w: free.w,
      h: free.y + free.h - (used.y + used.h),
    });
  }
  return result;
}

function pruneRects(rects: Rect[]): Rect[] {
  const kept: Rect[] = [];
  for (let i = 0; i < rects.length; i += 1) {
    const a = rects[i];
    if (a.w < 1e-4 || a.h < 1e-4) continue;
    let contained = false;
    for (let j = 0; j < rects.length; j += 1) {
      if (i === j) continue;
      const b = rects[j];
      if (
        a.x >= b.x - 1e-5 &&
        a.y >= b.y - 1e-5 &&
        a.x + a.w <= b.x + b.w + 1e-5 &&
        a.y + a.h <= b.y + b.h + 1e-5
      ) {
        if (
          j < i ||
          a.w < b.w - 1e-5 ||
          a.h < b.h - 1e-5 ||
          a.x > b.x + 1e-5 ||
          a.y > b.y + 1e-5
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

function initialFreeRects(area: Rect, blankRegions: Rect[]): Rect[] {
  let rects: Rect[] = [{ x: 0, y: 0, w: area.w, h: area.h }];
  for (const region of blankRegions) {
    const localRegion: Rect = {
      x: region.x - area.x,
      y: region.y - area.y,
      w: region.w,
      h: region.h,
    };
    const next: Rect[] = [];
    for (const free of rects) next.push(...subtractRect(free, localRegion));
    rects = pruneRects(next);
  }
  return rects;
}

function outerSize(request: PartRequest, scale: number, partGap: number, minPart: number): { w: number; h: number } {
  return {
    w: Math.max(minPart, request.innerW * scale) + partGap,
    h: Math.max(minPart, request.innerH * scale) + partGap,
  };
}

function sortRequests(
  requests: PartRequest[],
  scale: number,
  sortMode: number,
  partGap: number,
  minPart: number,
): PartRequest[] {
  return [...requests].sort((left, right) => {
    const leftSize = outerSize(left, scale, partGap, minPart);
    const rightSize = outerSize(right, scale, partGap, minPart);
    const leftArea = leftSize.w * leftSize.h;
    const rightArea = rightSize.w * rightSize.h;

    if (sortMode === 0) {
      if (left.materialRank !== right.materialRank) return left.materialRank - right.materialRank;
      if (Math.abs(rightSize.h - leftSize.h) > 0.01) return rightSize.h - leftSize.h;
      return rightSize.w - leftSize.w;
    }
    if (sortMode === 1) {
      if (left.materialRank !== right.materialRank) return left.materialRank - right.materialRank;
      if (Math.abs(rightArea - leftArea) > 0.01) return rightArea - leftArea;
      return rightSize.h - leftSize.h;
    }
    if (sortMode === 2) {
      const leftMax = Math.max(leftSize.w, leftSize.h);
      const rightMax = Math.max(rightSize.w, rightSize.h);
      if (Math.abs(rightMax - leftMax) > 0.01) return rightMax - leftMax;
      return rightArea - leftArea;
    }
    if (Math.abs(rightArea - leftArea) > 0.01) return rightArea - leftArea;
    return rightSize.h - leftSize.h;
  });
}

function packRequestsMaxRects(
  requests: PartRequest[],
  area: Rect,
  blankRegions: Rect[],
  scale: number,
  sortMode: number,
  preferTopLeft: boolean,
  partGap: number,
  minPart: number,
): Placement[] | null {
  const sorted = sortRequests(requests, scale, sortMode, partGap, minPart);
  let freeRects = initialFreeRects(area, blankRegions);
  const placements: Placement[] = [];

  for (const request of sorted) {
    const { w, h } = outerSize(request, scale, partGap, minPart);
    let bestRect: Rect | null = null;
    let bestPrimary = Infinity;
    let bestSecondary = Infinity;

    for (const free of freeRects) {
      if (free.w + 0.001 < w || free.h + 0.001 < h) continue;
      let primary: number;
      let secondary: number;
      if (preferTopLeft) {
        primary = free.y + h;
        secondary = free.x;
      } else {
        primary = Math.min(free.w - w, free.h - h);
        secondary = free.y * 0.65 + free.x * 0.35;
      }
      if (
        primary < bestPrimary - 0.001 ||
        (Math.abs(primary - bestPrimary) <= 0.001 && secondary < bestSecondary - 0.001)
      ) {
        bestPrimary = primary;
        bestSecondary = secondary;
        bestRect = free;
      }
    }

    if (!bestRect) return null;
    const used: Rect = { x: bestRect.x, y: bestRect.y, w, h };
    placements.push({ x: used.x, y: used.y, w, h, request });

    const nextFree: Rect[] = [];
    for (const free of freeRects) nextFree.push(...subtractRect(free, used));
    freeRects = pruneRects(nextFree);
  }
  return placements;
}

function placementCoverage(placements: Placement[], area: Rect, partGap: number): number {
  const innerArea = placements.reduce(
    (sum, p) => sum + (p.w - partGap) * (p.h - partGap),
    0,
  );
  return area.w * area.h > 0 ? innerArea / (area.w * area.h) : 0;
}

function layoutParts(
  requests: PartRequest[],
  cell: AtlasCell,
  blankRegions: Rect[],
  atlasSize: AtlasSize,
): Placement[] {
  const scaleFactor = atlasSize / 2048;
  const inset = Math.max(4, Math.round(CELL_INSET * scaleFactor));
  const partGap = Math.max(4, Math.round(PART_GAP * scaleFactor));
  const minPart = Math.max(8, Math.round(MIN_PART_SIZE * scaleFactor));

  const area: Rect = {
    x: cell.x + inset,
    y: cell.y + inset,
    w: cell.w - inset * 2,
    h: cell.h - inset * 2,
  };

  let groupedWinner: Placement[] | null = null;
  let groupedScore = -Infinity;
  let ungroupedWinner: Placement[] | null = null;
  let ungroupedScore = -Infinity;

  const modes: Array<{ sortMode: number; preferTopLeft: boolean; grouped: boolean }> = [
    { sortMode: 0, preferTopLeft: true, grouped: true },
    { sortMode: 1, preferTopLeft: true, grouped: true },
    { sortMode: 0, preferTopLeft: false, grouped: true },
    { sortMode: 1, preferTopLeft: false, grouped: true },
    { sortMode: 2, preferTopLeft: false, grouped: false },
    { sortMode: 3, preferTopLeft: false, grouped: false },
  ];

  for (const config of modes) {
    let low = 0.04;
    let high = 1.6;
    let best = packRequestsMaxRects(
      requests,
      area,
      blankRegions,
      low,
      config.sortMode,
      config.preferTopLeft,
      partGap,
      minPart,
    );

    for (let iteration = 0; iteration < 26; iteration += 1) {
      const mid = (low + high) * 0.5;
      const attempt = packRequestsMaxRects(
        requests,
        area,
        blankRegions,
        mid,
        config.sortMode,
        config.preferTopLeft,
        partGap,
        minPart,
      );
      if (attempt) {
        best = attempt;
        low = mid;
      } else {
        high = mid;
      }
    }

    if (!best) continue;
    const score = placementCoverage(best, area, partGap);
    if (config.grouped) {
      if (score > groupedScore) {
        groupedScore = score;
        groupedWinner = best;
      }
    } else if (score > ungroupedScore) {
      ungroupedScore = score;
      ungroupedWinner = best;
    }
  }

  const winner =
    groupedWinner && (!ungroupedWinner || groupedScore >= ungroupedScore * 0.9)
      ? groupedWinner
      : ungroupedWinner;

  if (!winner) {
    throw new Error(`Unable to pack prop cell ${cell.index}. Try fewer sub-parts or a larger atlas preset.`);
  }

  const contentW = Math.max(...winner.map((p) => p.x + p.w));
  const contentH = Math.max(...winner.map((p) => p.y + p.h));
  const candidateOffsetX = Math.max(0, (area.w - contentW) * 0.5);
  const candidateOffsetY = Math.max(0, (area.h - contentH) * 0.5);

  const isOffsetSafe = (ox: number, oy: number): boolean =>
    winner.every((p) => {
      const worldRect: Rect = { x: area.x + p.x + ox, y: area.y + p.y + oy, w: p.w, h: p.h };
      return !blankRegions.some((region) => intersects(worldRect, region));
    });

  let offsetX = 0;
  let offsetY = 0;
  if (isOffsetSafe(candidateOffsetX, candidateOffsetY)) {
    offsetX = candidateOffsetX;
    offsetY = candidateOffsetY;
  } else if (isOffsetSafe(candidateOffsetX, 0)) {
    offsetX = candidateOffsetX;
  } else if (isOffsetSafe(0, candidateOffsetY)) {
    offsetY = candidateOffsetY;
  }

  return winner.map((p) => ({ ...p, x: area.x + p.x + offsetX, y: area.y + p.y + offsetY }));
}

function mapUnwrappedUvIntoRect(
  unwrapped: UnwrappedPartUv,
  rect: Rect,
  atlasSize: AtlasSize,
): THREE.BufferGeometry {
  const geometry = unwrapped.geometry.clone();
  const uv = geometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i += 1) {
    const u = THREE.MathUtils.clamp(uv.getX(i), 0, 1);
    const v = THREE.MathUtils.clamp(uv.getY(i), 0, 1);
    const px = rect.x + u * rect.w;
    const py = rect.y + (1 - v) * rect.h;
    uv.setXY(i, px / atlasSize, 1 - py / atlasSize);
  }
  uv.needsUpdate = true;
  return geometry;
}

export function packProp(
  blueprint: PropBlueprint,
  cell: AtlasCell,
  blankRegions: Rect[],
  preset: AtlasPreset,
): PackedProp {
  if (blueprint.subParts.length < 1) {
    throw new Error(`Prop "${blueprint.name}" has no sub-parts.`);
  }

  const atlasSize = preset.atlasSize;
  const scaleFactor = atlasSize / 2048;
  const inset = Math.max(4, Math.round(CELL_INSET * scaleFactor));
  const partGap = Math.max(4, Math.round(PART_GAP * scaleFactor));
  const minPart = Math.max(8, Math.round(MIN_PART_SIZE * scaleFactor));

  const unwrappedParts = blueprint.subParts.map((part) => unwrapPartUvs(part.geometry));
  const surfaceAreas = unwrappedParts.map((item) => Math.max(computeSurfaceArea(item.geometry), 0.0001));
  const totalSurfaceArea = surfaceAreas.reduce((sum, area) => sum + area, 0);
  const innerCellArea = (cell.w - inset * 2) * (cell.h - inset * 2);
  const targetContentArea = innerCellArea * TARGET_FILL;

  const materialArea = new Map<string, number>();
  blueprint.subParts.forEach((part, index) => {
    materialArea.set(part.materialId, (materialArea.get(part.materialId) ?? 0) + surfaceAreas[index]);
  });
  const materialRanking = new Map<string, number>();
  Array.from(materialArea.entries())
    .sort((left, right) => {
      if (Math.abs(right[1] - left[1]) > 1e-6) return right[1] - left[1];
      return left[0].localeCompare(right[0]);
    })
    .forEach(([materialId], rank) => materialRanking.set(materialId, rank));

  const requests: PartRequest[] = blueprint.subParts.map((part, index) => {
    const share = surfaceAreas[index] / totalSurfaceArea;
    const targetArea = Math.max(targetContentArea * share, minPart * minPart);
    const aspect = unwrappedParts[index].aspectRatio;
    const width = Math.sqrt(targetArea * aspect);
    const height = targetArea / Math.max(width, 0.001);
    return {
      index,
      materialId: part.materialId,
      materialRank: materialRanking.get(part.materialId) ?? 0,
      innerW: Math.max(width, minPart),
      innerH: Math.max(height, minPart),
      surfaceArea: surfaceAreas[index],
    };
  });

  const placements = layoutParts(requests, cell, blankRegions, atlasSize);
  const mappedGeometries: THREE.BufferGeometry[] = [];
  const uvTriangles: UVTriangle[] = [];
  const packedParts: PackedSubPart[] = [];

  const isRigged = blueprint.mode === 'rigged';

  // Bug 2 fix: resolve pivot origins & parents deterministically BEFORE the sorted placement loop
  const pivotOrigins = new Map<string, [number, number, number]>();
  const pivotParents = new Map<string, string>();
  if (isRigged) {
    for (const part of blueprint.subParts) {
      const name = part.pivot ?? 'Body';
      if (part.pivotOrigin && !pivotOrigins.has(name)) {
        pivotOrigins.set(name, part.pivotOrigin);
      }
      if (part.parentPivot && part.parentPivot !== name && !pivotParents.has(name)) {
        pivotParents.set(name, part.parentPivot);
      }
    }
  }

  const pivotGroups = new Map<
    string,
    { origin: [number, number, number]; parentPivot?: string; geometries: THREE.BufferGeometry[] }
  >();

  for (const placement of placements) {
    const sourceIndex = placement.request.index;
    const sourcePart = blueprint.subParts[sourceIndex];
    const unwrapped = unwrappedParts[sourceIndex];
    const innerRect: Rect = {
      x: placement.x + partGap * 0.5,
      y: placement.y + partGap * 0.5,
      w: Math.max(placement.w - partGap, 1),
      h: Math.max(placement.h - partGap, 1),
    };

    const mapped = mapUnwrappedUvIntoRect(unwrapped, innerRect, atlasSize);
    const packedPartIndex = packedParts.length;
    const charts: Rect[] = unwrapped.chartBounds.map((bounds) => ({
      x: innerRect.x + bounds.minU * innerRect.w,
      y: innerRect.y + (1 - bounds.maxV) * innerRect.h,
      w: Math.max((bounds.maxU - bounds.minU) * innerRect.w, 1),
      h: Math.max((bounds.maxV - bounds.minV) * innerRect.h, 1),
    }));

    mappedGeometries.push(mapped);

    if (isRigged) {
      const pivotName = sourcePart.pivot ?? 'Body';
      const entry = pivotGroups.get(pivotName) ?? {
        origin: pivotOrigins.get(pivotName) ?? [0, 0, 0],
        parentPivot: pivotParents.get(pivotName),
        geometries: [],
      };
      const localGeo = mapped.clone();
      const [ox, oy, oz] = entry.origin;
      if (ox !== 0 || oy !== 0 || oz !== 0) localGeo.translate(-ox, -oy, -oz);
      entry.geometries.push(localGeo);
      pivotGroups.set(pivotName, entry);
    }

    uvTriangles.push(
      ...buildUvTriangles(mapped, packedPartIndex, sourcePart.materialId, unwrapped.chartIndices),
    );
    packedParts.push({
      name: sourcePart.name,
      materialId: sourcePart.materialId,
      pivot: sourcePart.pivot,
      rect: innerRect,
      charts,
      surfaceArea: placement.request.surfaceArea,
    });
  }

  const merged = mergeNormalizedGeometries(mappedGeometries);
  copyUvToUv1(merged);
  merged.name = blueprint.id;

  const rigParts: PackedRigPart[] = [];
  if (isRigged) {
    for (const [name, entry] of pivotGroups.entries()) {
      const geo = mergeNormalizedGeometries(entry.geometries);
      copyUvToUv1(geo);
      geo.name = name;
      rigParts.push({
        name,
        parentPivot: entry.parentPivot,
        pivotOrigin: entry.origin,
        geometry: geo,
      });
    }
  }

  const usableCellArea =
    preset.id === 'single-hero'
      ? cell.w * cell.h - preset.watermark.w * preset.watermark.h
      : cell.w * cell.h;
  const chartAreaTotal = packedParts.reduce(
    (sum, part) => sum + part.charts.reduce((cSum, chart) => cSum + chart.w * chart.h, 0),
    0,
  );
  const fillPercent = (chartAreaTotal / Math.max(usableCellArea, 1)) * 100;
  const triangleCount = geometryTriangleCount(merged);

  merged.userData = {
    propId: blueprint.id,
    propName: blueprint.name,
    atlasPreset: preset.id,
    cell,
    parts: packedParts,
    uvTriangles,
    fillPercent,
    triangleCount,
  };

  return {
    blueprint,
    cell,
    geometry: merged,
    rigParts,
    parts: packedParts,
    fillPercent,
    triangleCount,
  };
}

export function packTab(
  blueprints: PropBlueprint[],
  presetId: AtlasPresetId,
  atlasSize: AtlasSize = DEFAULT_ATLAS_SIZE,
  watermarkSize = 256,
): PackedTab {
  const preset = buildAtlasPreset(presetId, blueprints.length, atlasSize, watermarkSize);
  if (blueprints.length > preset.cells.length) {
    throw new Error(
      `Preset "${preset.label}" supports ${preset.cells.length} props, received ${blueprints.length}. Use "auto-grid" for arbitrary counts.`,
    );
  }

  const props = blueprints.map((blueprint, index) =>
    packProp(blueprint, preset.cells[index], preset.blankRegions, preset),
  );

  const fillPercent =
    props.reduce((sum, prop) => sum + prop.fillPercent, 0) / Math.max(props.length, 1);

  return {
    preset,
    atlasSize,
    cells: preset.cells,
    blankRegions: preset.blankRegions,
    watermark: preset.watermark,
    props,
    fillPercent,
  };
}

export function buildUvManifest(tabId: string, tabTitle: string, layout: PackedTab): UVManifest {
  const props: UVManifestProp[] = layout.props.map((prop) => ({
    id: prop.blueprint.id,
    name: prop.blueprint.name,
    mode: prop.blueprint.mode ?? 'merged',
    cell: prop.cell,
    fillPercent: Number(prop.fillPercent.toFixed(2)),
    triangleCount: prop.triangleCount,
    parts: prop.parts.map((part) => ({
      name: part.name,
      materialId: part.materialId,
      pivot: part.pivot,
      rect: {
        x: Number(part.rect.x.toFixed(2)),
        y: Number(part.rect.y.toFixed(2)),
        w: Number(part.rect.w.toFixed(2)),
        h: Number(part.rect.h.toFixed(2)),
      },
      surfaceArea: Number(part.surfaceArea.toFixed(6)),
    })),
  }));

  return {
    tabId,
    tabTitle,
    preset: layout.preset.id,
    atlasSize: layout.atlasSize,
    watermark: layout.watermark,
    uvWatermark: {
      x: layout.watermark.x / layout.atlasSize,
      y: 1 - (layout.watermark.y + layout.watermark.h) / layout.atlasSize,
      w: layout.watermark.w / layout.atlasSize,
      h: layout.watermark.h / layout.atlasSize,
    },
    fillPercent: Number(layout.fillPercent.toFixed(2)),
    generatedAt: new Date().toISOString(),
    standard: 'glTF 2.0 Metallic-Roughness (Albedo + Normal OpenGL +Y + ORM)',
    props,
  };
}

export function triangleCountForTab(layout: PackedTab): number {
  return layout.props.reduce((sum, prop) => sum + prop.triangleCount, 0);
}

/**
 * Convert declarative `AnimationClipDef[]` on a PropBlueprint into Three.js `AnimationClip[]`.
 * Works identically for both viewport preview and GLB export.
 */
export function buildPropAnimationClips(prop: PackedProp): THREE.AnimationClip[] {
  const defs = prop.blueprint.animations;
  if (!defs || defs.length === 0) return [];

  const partOrigins = new Map<string, [number, number, number]>();
  for (const part of prop.rigParts) {
    partOrigins.set(part.name, part.pivotOrigin);
  }
  const partParents = new Map<string, string | undefined>();
  for (const part of prop.rigParts) {
    partParents.set(part.name, part.parentPivot);
  }

  const localOriginOf = (name: string): [number, number, number] => {
    const o = partOrigins.get(name) ?? [0, 0, 0];
    const pName = partParents.get(name);
    if (!pName || !partOrigins.has(pName)) return o;
    const po = partOrigins.get(pName)!;
    return [o[0] - po[0], o[1] - po[1], o[2] - po[2]];
  };

  return defs.map((clipDef) => {
    const tracks: THREE.KeyframeTrack[] = [];
    for (const t of clipDef.tracks) {
      if (t.property.startsWith('position.')) {
        const axis = t.property.endsWith('.x') ? 0 : t.property.endsWith('.y') ? 1 : 2;
        const base = localOriginOf(t.pivot);
        const flat: number[] = [];
        for (const v of t.values) {
          const p: [number, number, number] = [base[0], base[1], base[2]];
          p[axis] += v;
          flat.push(p[0], p[1], p[2]);
        }
        tracks.push(new THREE.VectorKeyframeTrack(`${t.pivot}.position`, t.times, flat));
      } else {
        // Group rotations cleanly into QuaternionKeyframeTrack for glTF 2.0 compatibility
        const axis = t.property.endsWith('.x') ? 'x' : t.property.endsWith('.y') ? 'y' : 'z';
        const quats: number[] = [];
        const e = new THREE.Euler();
        const q = new THREE.Quaternion();
        for (const angle of t.values) {
          e.set(axis === 'x' ? angle : 0, axis === 'y' ? angle : 0, axis === 'z' ? angle : 0, 'XYZ');
          q.setFromEuler(e);
          quats.push(q.x, q.y, q.z, q.w);
        }
        tracks.push(new THREE.QuaternionKeyframeTrack(`${t.pivot}.quaternion`, t.times, quats));
      }
    }
    return new THREE.AnimationClip(clipDef.name, clipDef.duration, tracks);
  });
}

/**
 * Helper to instantiate either a merged Mesh or a nested rigged Group from a PackedProp.
 * When `options.forGlbExport` is true, UVs are converted to glTF top-left origin (`v = 1 - v`)
 * so embedded and loose PNG/WebP textures match 1:1 without flipping, and `flatShading`
 * splits vertex normals so Low-Poly models stay razor-faceted in every engine.
 */
export function instantiatePackedProp(
  prop: PackedProp,
  material: THREE.Material,
  index = 0,
  options?: { forGlbExport?: boolean; flatShading?: boolean },
): THREE.Object3D {
  const prepGeometry = (source: THREE.BufferGeometry): THREE.BufferGeometry => {
    if (!options?.forGlbExport && !options?.flatShading) return source;
    let geo = source.clone();
    if (options.forGlbExport && options.flatShading && geo.index) {
      const nonIndexed = geo.toNonIndexed();
      geo.dispose();
      geo = nonIndexed;
      geo.computeVertexNormals();
    }
    if (options.forGlbExport) {
      for (const attrName of ['uv', 'uv1']) {
        const attr = geo.getAttribute(attrName);
        if (attr) {
          for (let i = 0; i < attr.count; i += 1) {
            attr.setY(i, 1 - attr.getY(i));
          }
          attr.needsUpdate = true;
        }
      }
    }
    return geo;
  };

  if (prop.blueprint.mode === 'rigged' && prop.rigParts.length > 0) {
    const group = new THREE.Group();
    group.name = prop.blueprint.name;
    group.userData.propIndex = index;
    group.userData.propId = prop.blueprint.id;
    group.userData.mode = 'rigged';

    const nodes = new Map<string, THREE.Group>();
    const partByName = new Map<string, PackedRigPart>();

    for (const part of prop.rigParts) {
      partByName.set(part.name, part);
      const pivotGroup = new THREE.Group();
      pivotGroup.name = part.name;

      const mesh = new THREE.Mesh(prepGeometry(part.geometry), material);
      mesh.name = `${part.name}_Mesh`;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      pivotGroup.add(mesh);
      nodes.set(part.name, pivotGroup);
    }

    // Wire nested parent -> child hierarchy using relative local offsets
    for (const part of prop.rigParts) {
      const node = nodes.get(part.name)!;
      const parentName = part.parentPivot;
      const parentPart = parentName && parentName !== part.name ? partByName.get(parentName) : undefined;
      const parentNode = parentPart ? nodes.get(parentPart.name) : undefined;

      if (parentPart && parentNode) {
        node.position.set(
          part.pivotOrigin[0] - parentPart.pivotOrigin[0],
          part.pivotOrigin[1] - parentPart.pivotOrigin[1],
          part.pivotOrigin[2] - parentPart.pivotOrigin[2],
        );
        parentNode.add(node);
      } else {
        node.position.set(part.pivotOrigin[0], part.pivotOrigin[1], part.pivotOrigin[2]);
        group.add(node);
      }
    }

    return group;
  }

  const mesh = new THREE.Mesh(prepGeometry(prop.geometry), material);
  mesh.name = prop.blueprint.name;
  mesh.userData.propIndex = index;
  mesh.userData.propId = prop.blueprint.id;
  mesh.userData.mode = 'merged';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}
