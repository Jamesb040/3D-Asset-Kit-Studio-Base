import * as THREE from 'three';
import type { PackedSubPart, PackedTab } from './atlasPacker';
import { getMaterialPainter, hexToRgb, shade } from './materialRegistry';
import type { MaterialPalette, Rect, UVTriangle } from './types';

export type ReferenceMode = 'procedural' | 'color-id';
export type StarterMapKind = 'albedo' | 'color-id' | 'normal' | 'depth' | 'orm' | 'emissive';

const ALBEDO_BG = '#14171d';
const NORMAL_BG = 'rgb(128, 128, 255)';
const DEPTH_BG = '#808080';
const ORM_BG = 'rgb(255, 210, 0)'; // R=AO 1.0, G=Rough ~0.82, B=Metal 0.0
const EMISSIVE_BG = '#000000';

const COLOR_ID_PALETTE = [
  '#e8832a', '#8c52ff', '#3898ff', '#e04f3e',
  '#eef1f5', '#f2c938', '#2bb5a8', '#ff8ed4',
  '#c96f28', '#78c2ff', '#3fc45a', '#ff6b6b',
];

function hashString(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function hslToHex(h: number, s: number, l: number): string {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0; let g = 0; let b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const toHex = (v: number): string => Math.max(0, Math.min(255, Math.round((v + m) * 255))).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function resolveColorIdHex(materialId: string, palette: MaterialPalette): string {
  const keys = Object.keys(palette);
  const index = keys.indexOf(materialId);
  if (index >= 0 && index < COLOR_ID_PALETTE.length) return COLOR_ID_PALETTE[index];
  const seedIndex = index >= 0 ? index : hashString(materialId) % 360;
  return hslToHex((seedIndex * 137.508) % 360, 0.78, 0.56);
}

function trianglePath(ctx: CanvasRenderingContext2D, triangles: UVTriangle[]): void {
  ctx.beginPath();
  for (const t of triangles) {
    ctx.moveTo(t.uv[0], t.uv[1]);
    ctx.lineTo(t.uv[2], t.uv[3]);
    ctx.lineTo(t.uv[4], t.uv[5]);
    ctx.closePath();
  }
}

function chartTriangleArea(triangles: UVTriangle[]): number {
  let area = 0;
  for (const t of triangles) {
    area += Math.abs((t.uv[2] - t.uv[0]) * (t.uv[5] - t.uv[1]) - (t.uv[4] - t.uv[0]) * (t.uv[3] - t.uv[1])) * 0.5;
  }
  return area;
}

function computeBleed(part: PackedSubPart, chartIndex: number, atlasSize: number): number {
  const scale = atlasSize / 2048;
  const r = part.charts[chartIndex] ?? part.rect;
  return Math.max(2, Math.min(Math.round(5 * scale), Math.min(r.w, r.h) * 0.14));
}

function clearBlankRegions(ctx: CanvasRenderingContext2D, layout: PackedTab, bg: string): void {
  ctx.fillStyle = bg;
  for (const region of layout.blankRegions) {
    ctx.fillRect(region.x, region.y, region.w, region.h);
  }
  if (layout.watermark.w > 0 && layout.watermark.h > 0) {
    ctx.fillRect(layout.watermark.x, layout.watermark.y, layout.watermark.w, layout.watermark.h);
  }
}

function drawWireframeOverlay(ctx: CanvasRenderingContext2D, layout: PackedTab): void {
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.lineWidth = Math.max(0.8, layout.atlasSize / 2048);
  for (const prop of layout.props) {
    const triangles = (prop.geometry.userData.uvTriangles ?? []) as UVTriangle[];
    trianglePath(ctx, triangles);
    ctx.stroke();
  }
  ctx.restore();
}

function paintBevelNormalRect(ctx: CanvasRenderingContext2D, r: Rect, strength = 0.45): void {
  const edge = Math.max(2, Math.min(6, Math.min(r.w, r.h) * 0.08));
  const delta = Math.round(58 * Math.max(0.1, Math.min(1, strength)));
  // OpenGL tangent-space normal (+Y up):
  // Top edge leans +Y (G up), Bottom edge leans -Y (G down),
  // Left edge leans -X (R down), Right edge leans +X (R up)
  ctx.fillStyle = `rgba(128, ${128 + delta}, 242, 0.85)`;
  ctx.fillRect(r.x, r.y, r.w, edge);
  ctx.fillStyle = `rgba(128, ${128 - delta}, 242, 0.85)`;
  ctx.fillRect(r.x, r.y + r.h - edge, r.w, edge);
  ctx.fillStyle = `rgba(${128 - delta}, 128, 242, 0.85)`;
  ctx.fillRect(r.x, r.y, edge, r.h);
  ctx.fillStyle = `rgba(${128 + delta}, 128, 242, 0.85)`;
  ctx.fillRect(r.x + r.w - edge, r.y, edge, r.h);
}

function createSizedCanvas(size: number, fill: string): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Unable to create 2D atlas canvas.');
  ctx.fillStyle = fill;
  ctx.fillRect(0, 0, size, size);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  return { canvas, ctx };
}

function forEachChart(
  layout: PackedTab,
  cb: (info: {
    propId: string;
    part: PackedSubPart;
    chartRect: Rect;
    chartIndex: number;
    triangles: UVTriangle[];
    bleed: number;
    isRectFill: boolean;
  }) => void,
): void {
  for (const prop of layout.props) {
    const triangles = (prop.geometry.userData.uvTriangles ?? []) as UVTriangle[];
    const byPartChart = new Map<string, UVTriangle[]>();
    for (const tri of triangles) {
      const key = `${tri.partIndex}:${tri.chartIndex ?? 0}`;
      const list = byPartChart.get(key);
      if (list) list.push(tri);
      else byPartChart.set(key, [tri]);
    }
    prop.parts.forEach((part, partIndex) => {
      const charts = part.charts.length > 0 ? part.charts : [part.rect];
      charts.forEach((chartRect, chartIndex) => {
        const list = byPartChart.get(`${partIndex}:${chartIndex}`) ?? [];
        if (list.length === 0) return;
        const bleed = computeBleed(part, chartIndex, layout.atlasSize);
        const isRectFill = chartTriangleArea(list) >= chartRect.w * chartRect.h * 0.96;
        cb({ propId: prop.blueprint.id, part, chartRect, chartIndex, triangles: list, bleed, isRectFill });
      });
    });
  }
}

export function generateStarterMapCanvas(
  layout: PackedTab,
  palette: MaterialPalette,
  kind: StarterMapKind,
  wireframe = false,
): HTMLCanvasElement {
  const bg =
    kind === 'normal'
      ? NORMAL_BG
      : kind === 'depth'
        ? DEPTH_BG
        : kind === 'orm'
          ? ORM_BG
          : kind === 'emissive'
            ? EMISSIVE_BG
            : ALBEDO_BG;
  const { canvas, ctx } = createSizedCanvas(layout.atlasSize, bg);

  forEachChart(layout, ({ propId, part, chartRect, chartIndex, triangles, bleed, isRectFill }) => {
    const style = palette[part.materialId];
    let fill = '#8b8b8b';

    if (kind === 'color-id') {
      fill = resolveColorIdHex(part.materialId, palette);
    } else if (kind === 'albedo') {
      fill = style?.color ?? '#8b8b8b';
    } else if (kind === 'normal') {
      fill = NORMAL_BG;
    } else if (kind === 'depth') {
      fill = '#9a9a9a';
    } else if (kind === 'orm') {
      const ao = Math.round(THREE.MathUtils.clamp(style?.ao ?? 1, 0, 1) * 255);
      const rough = Math.round(THREE.MathUtils.clamp(style?.roughness ?? 0.65, 0, 1) * 255);
      const metal = Math.round(THREE.MathUtils.clamp(style?.metalness ?? 0.04, 0, 1) * 255);
      fill = `rgb(${ao}, ${rough}, ${metal})`;
    } else if (kind === 'emissive') {
      fill = style?.emissive ?? EMISSIVE_BG;
    }

    trianglePath(ctx, triangles);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = fill;
    ctx.lineWidth = bleed * 2;
    ctx.stroke();

    if (kind === 'albedo' && style) {
      const random = mulberry32(hashString(`${propId}:${part.materialId}:${part.name}:${chartIndex}`));
      const painter = getMaterialPainter(style.style);
      const expandedRect: Rect = {
        x: chartRect.x - bleed,
        y: chartRect.y - bleed,
        w: chartRect.w + bleed * 2,
        h: chartRect.h + bleed * 2,
      };
      ctx.save();
      if (isRectFill) {
        ctx.beginPath();
        ctx.rect(expandedRect.x, expandedRect.y, expandedRect.w, expandedRect.h);
        ctx.clip();
        painter({ ctx, rect: expandedRect, style, baseRgb: hexToRgb(style.color), random });
      } else {
        trianglePath(ctx, triangles);
        ctx.clip();
        painter({ ctx, rect: chartRect, style, baseRgb: hexToRgb(style.color), random });
      }
      ctx.restore();
    } else if (kind === 'normal' && style && chartRect.w > 14 && chartRect.h > 14) {
      ctx.save();
      trianglePath(ctx, triangles);
      ctx.clip();
      paintBevelNormalRect(ctx, chartRect, style.normalStrength ?? 0.45);
      ctx.restore();
    } else if (kind === 'depth' && chartRect.w > 14 && chartRect.h > 14) {
      ctx.save();
      trianglePath(ctx, triangles);
      ctx.clip();
      const edge = Math.max(2, Math.min(8, Math.min(chartRect.w, chartRect.h) * 0.1));
      ctx.fillStyle = '#a8a8a8';
      ctx.fillRect(chartRect.x + edge, chartRect.y + edge, Math.max(chartRect.w - edge * 2, 1), Math.max(chartRect.h - edge * 2, 1));
      ctx.strokeStyle = '#5c5c5c';
      ctx.lineWidth = Math.max(2, edge * 0.55);
      ctx.strokeRect(chartRect.x + 1, chartRect.y + 1, Math.max(chartRect.w - 2, 1), Math.max(chartRect.h - 2, 1));
      ctx.restore();
    } else if (kind === 'orm' && style && chartRect.w > 18 && chartRect.h > 18) {
      // Subtle edge AO darkening in the R channel only
      const rough = Math.round(THREE.MathUtils.clamp(style.roughness, 0, 1) * 255);
      const metal = Math.round(THREE.MathUtils.clamp(style.metalness, 0, 1) * 255);
      const aoEdge = Math.round(THREE.MathUtils.clamp((style.ao ?? 1) * 0.78, 0, 1) * 255);
      ctx.save();
      trianglePath(ctx, triangles);
      ctx.clip();
      ctx.strokeStyle = `rgba(${aoEdge}, ${rough}, ${metal}, 0.55)`;
      ctx.lineWidth = 4;
      ctx.strokeRect(chartRect.x + 1, chartRect.y + 1, Math.max(chartRect.w - 2, 1), Math.max(chartRect.h - 2, 1));
      ctx.restore();
    } else if (kind === 'emissive' && style?.emissive) {
      const rgb = hexToRgb(style.emissive);
      const cx = chartRect.x + chartRect.w * 0.5;
      const cy = chartRect.y + chartRect.h * 0.5;
      const rad = Math.max(chartRect.w, chartRect.h) * 0.65;
      ctx.save();
      trianglePath(ctx, triangles);
      ctx.clip();
      const grad = ctx.createRadialGradient(cx, cy, 1, cx, cy, rad);
      const hot = shade(rgb, 0.55);
      grad.addColorStop(0, `rgb(${Math.round(hot.r)}, ${Math.round(hot.g)}, ${Math.round(hot.b)})`);
      grad.addColorStop(1, style.emissive);
      ctx.fillStyle = grad;
      ctx.fillRect(chartRect.x, chartRect.y, chartRect.w, chartRect.h);
      ctx.restore();
    }
  });

  if (wireframe && (kind === 'albedo' || kind === 'color-id')) {
    drawWireframeOverlay(ctx, layout);
  }
  clearBlankRegions(ctx, layout, bg);
  return canvas;
}

export function generateReferenceCanvas(
  layout: PackedTab,
  palette: MaterialPalette,
  mode: ReferenceMode = 'procedural',
  wireframe = false,
): HTMLCanvasElement {
  return generateStarterMapCanvas(layout, palette, mode === 'color-id' ? 'color-id' : 'albedo', wireframe);
}

export function canvasToStarterTexture(canvas: HTMLCanvasElement, colorSpace: THREE.ColorSpace): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = colorSpace;
  texture.flipY = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

export function renderAtlasPreview(
  targetCanvas: HTMLCanvasElement,
  sourceCanvas: HTMLCanvasElement,
  layout: PackedTab,
  showLabels = true,
): void {
  const ctx = targetCanvas.getContext('2d');
  if (!ctx) return;
  const w = targetCanvas.width;
  const h = targetCanvas.height;
  const sx = w / layout.atlasSize;
  const sy = h / layout.atlasSize;

  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(sourceCanvas, 0, 0, w, h);

  if (!showLabels) return;

  ctx.save();
  ctx.strokeStyle = 'rgba(255, 210, 96, 0.5)';
  ctx.lineWidth = 1.2;
  ctx.setLineDash([6, 4]);
  for (const prop of layout.props) {
    const c = prop.cell;
    ctx.strokeRect(c.x * sx, c.y * sy, c.w * sx, c.h * sy);
  }
  ctx.setLineDash([]);

  for (const prop of layout.props) {
    const c = prop.cell;
    const tx = c.x * sx + 8;
    const ty = c.y * sy + 8;
    const text = `${c.label} · ${prop.blueprint.name}`;
    ctx.font = '600 12px "Segoe UI", system-ui, sans-serif';
    const tw = Math.min(ctx.measureText(text).width + 14, c.w * sx - 12);
    ctx.fillStyle = 'rgba(10, 12, 16, 0.8)';
    ctx.fillRect(tx, ty, tw, 22);
    ctx.fillStyle = '#ffd08a';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, tx + 7, ty + 11, tw - 10);
  }

  if (layout.watermark.w > 0 && layout.watermark.h > 0) {
    const wm = layout.watermark;
    ctx.strokeStyle = 'rgba(255, 92, 92, 0.8)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 4]);
    ctx.strokeRect(wm.x * sx, wm.y * sy, wm.w * sx, wm.h * sy);
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(255, 92, 92, 0.14)';
    ctx.fillRect(wm.x * sx, wm.y * sy, wm.w * sx, wm.h * sy);
    ctx.fillStyle = '#ff9d9d';
    ctx.font = '600 11px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('SAFE ZONE', (wm.x + wm.w * 0.5) * sx, (wm.y + wm.h * 0.5) * sy);
  }
  ctx.restore();
}

/**
 * Generates a colored, labeled UV atlas guide (placeholder Albedo + cell boxes + asset names
 * + color legend for every material in the palette + watermark safe-zone outline).
 * Ideal as a visual companion alongside the clean watermark-free Albedo & Color-ID maps.
 */
export function generateLabeledTemplateCanvas(
  layout: PackedTab,
  palette: MaterialPalette,
  mode: ReferenceMode = 'procedural',
): HTMLCanvasElement {
  const base = generateStarterMapCanvas(layout, palette, mode === 'color-id' ? 'color-id' : 'albedo', true);
  const { canvas, ctx } = createSizedCanvas(layout.atlasSize, ALBEDO_BG);
  renderAtlasPreview(canvas, base, layout, true);

  // Draw compact material color legend along the bottom blank strip (if room)
  const scale = layout.atlasSize / 2048;
  const styles = Object.values(palette);
  if (styles.length > 0 && layout.watermark.h > 48) {
    const stripY = layout.atlasSize - layout.watermark.h;
    const maxLegendW = Math.max(200, layout.watermark.x - Math.round(24 * scale));
    const padX = Math.round(20 * scale);
    const chipW = Math.round(24 * scale);
    const chipH = Math.round(24 * scale);
    const fontSize = Math.max(12, Math.round(22 * scale));
    ctx.save();
    ctx.fillStyle = 'rgba(18, 22, 29, 0.9)';
    ctx.fillRect(padX * 0.5, stripY + 8 * scale, maxLegendW, layout.watermark.h - 16 * scale);
    ctx.font = `700 ${fontSize}px "Nunito", "Segoe UI", system-ui, sans-serif`;
    ctx.textBaseline = 'middle';

    let x = padX;
    let y = stripY + Math.round(44 * scale);
    const rowH = Math.round(44 * scale);
    for (const s of styles) {
      const hex = mode === 'color-id' ? resolveColorIdHex(s.id, palette) : s.color;
      const label = `${s.label} (${hex})`;
      const itemW = chipW + Math.round(12 * scale) + Math.ceil(ctx.measureText(label).width) + Math.round(28 * scale);
      if (x + itemW > maxLegendW && x > padX) {
        x = padX;
        y += rowH;
      }
      if (y + chipH > layout.atlasSize - 12 * scale) break;
      ctx.fillStyle = hex;
      ctx.fillRect(x, y - chipH * 0.5, chipW, chipH);
      ctx.strokeStyle = 'rgba(255,255,255,0.6)';
      ctx.lineWidth = Math.max(1, 2 * scale);
      ctx.strokeRect(x, y - chipH * 0.5, chipW, chipH);
      ctx.fillStyle = '#f2f6fb';
      ctx.fillText(label, x + chipW + Math.round(10 * scale), y);
      x += itemW;
    }
    ctx.restore();
  }

  return canvas;
}

export function downloadCanvasPng(canvas: HTMLCanvasElement, filename: string): void {
  canvas.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }, 'image/png');
}

export function downloadJson(value: unknown, filename: string): void {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
