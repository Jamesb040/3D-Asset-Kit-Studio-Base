import type { MaterialStyle, Rect } from './types';

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export interface PainterContext {
  ctx: CanvasRenderingContext2D;
  rect: Rect;
  style: MaterialStyle;
  baseRgb: Rgb;
  random: () => number;
}

export type MaterialPainter = (params: PainterContext) => void;

export function hexToRgb(hex: string): Rgb {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((ch) => ch + ch)
          .join('')
      : clean;
  const val = Number.parseInt(full, 16);
  return { r: (val >> 16) & 255, g: (val >> 8) & 255, b: val & 255 };
}

export function rgba(rgb: Rgb, alpha: number): string {
  return `rgba(${Math.round(rgb.r)}, ${Math.round(rgb.g)}, ${Math.round(rgb.b)}, ${alpha})`;
}

export function shade(rgb: Rgb, amount: number): Rgb {
  if (amount >= 0) {
    return {
      r: rgb.r + (255 - rgb.r) * amount,
      g: rgb.g + (255 - rgb.g) * amount,
      b: rgb.b + (255 - rgb.b) * amount,
    };
  }
  return {
    r: rgb.r * (1 + amount),
    g: rgb.g * (1 + amount),
    b: rgb.b * (1 + amount),
  };
}

function drawEdgeBevel(ctx: CanvasRenderingContext2D, r: Rect, strength = 0.2): void {
  ctx.strokeStyle = `rgba(255,255,255,${strength * 0.65})`;
  ctx.lineWidth = 2;
  ctx.strokeRect(r.x + 1, r.y + 1, Math.max(r.w - 2, 1), Math.max(r.h - 2, 1));
  ctx.strokeStyle = `rgba(0,0,0,${strength})`;
  ctx.strokeRect(r.x + 3, r.y + 3, Math.max(r.w - 6, 1), Math.max(r.h - 6, 1));
}

function drawSpeckle(ctx: CanvasRenderingContext2D, r: Rect, rgb: Rgb, random: () => number, density = 140, alpha = 0.12): void {
  const count = Math.min(Math.floor((r.w * r.h) / Math.max(density, 20)), 700);
  for (let i = 0; i < count; i += 1) {
    const px = r.x + random() * r.w;
    const py = r.y + random() * r.h;
    const sz = 1 + random() * 3.2;
    ctx.fillStyle = rgba(shade(rgb, random() > 0.5 ? 0.16 : -0.2), alpha * (0.5 + random() * 0.6));
    ctx.fillRect(px, py, sz, sz);
  }
}

function paintWood({ ctx, rect: r, baseRgb, random }: PainterContext): void {
  const lines = Math.max(8, Math.floor(r.h / 10));
  for (let i = 0; i < lines; i += 1) {
    const y = r.y + (i / lines) * r.h + (random() - 0.5) * 4;
    ctx.strokeStyle = rgba(shade(baseRgb, random() > 0.5 ? -0.22 : 0.12), 0.24 + random() * 0.14);
    ctx.lineWidth = 1 + random() * 2.2;
    ctx.beginPath();
    ctx.moveTo(r.x, y);
    ctx.bezierCurveTo(
      r.x + r.w * 0.33,
      y + (random() - 0.5) * 6,
      r.x + r.w * 0.66,
      y + (random() - 0.5) * 6,
      r.x + r.w,
      y,
    );
    ctx.stroke();
  }
  const planks = Math.max(1, Math.floor(r.h / 68));
  ctx.strokeStyle = rgba(shade(baseRgb, -0.45), 0.36);
  ctx.lineWidth = 1.5;
  for (let p = 1; p < planks; p += 1) {
    const y = r.y + (p / planks) * r.h;
    ctx.beginPath();
    ctx.moveTo(r.x, y);
    ctx.lineTo(r.x + r.w, y);
    ctx.stroke();
  }
  drawEdgeBevel(ctx, r, 0.16);
}

function paintPaintedMetal({ ctx, rect: r, baseRgb, random }: PainterContext): void {
  const grad = ctx.createLinearGradient(r.x, r.y, r.x, r.y + r.h);
  grad.addColorStop(0, rgba(shade(baseRgb, 0.12), 0.35));
  grad.addColorStop(0.55, rgba(baseRgb, 0.0));
  grad.addColorStop(1, rgba(shade(baseRgb, -0.18), 0.32));
  ctx.fillStyle = grad;
  ctx.fillRect(r.x, r.y, r.w, r.h);

  // Subtle panel seam & corner rivets
  if (r.w > 48 && r.h > 48) {
    ctx.strokeStyle = rgba(shade(baseRgb, -0.38), 0.35);
    ctx.lineWidth = 1.5;
    ctx.strokeRect(r.x + 8, r.y + 8, r.w - 16, r.h - 16);

    const rivetPts: Array<[number, number]> = [
      [r.x + 14, r.y + 14],
      [r.x + r.w - 14, r.y + 14],
      [r.x + 14, r.y + r.h - 14],
      [r.x + r.w - 14, r.y + r.h - 14],
    ];
    for (const [rx, ry] of rivetPts) {
      ctx.fillStyle = rgba(shade(baseRgb, 0.25), 0.45);
      ctx.beginPath();
      ctx.arc(rx, ry, 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = rgba(shade(baseRgb, -0.45), 0.42);
      ctx.beginPath();
      ctx.arc(rx + 0.6, ry + 0.8, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  drawSpeckle(ctx, r, baseRgb, random, 480, 0.08);
  drawEdgeBevel(ctx, r, 0.22);
}

function paintBrushedSteel({ ctx, rect: r, baseRgb, random }: PainterContext): void {
  const streaks = Math.max(14, Math.floor(r.h / 4));
  for (let i = 0; i < streaks; i += 1) {
    const y = r.y + random() * r.h;
    ctx.strokeStyle = rgba(shade(baseRgb, random() > 0.5 ? 0.22 : -0.18), 0.16);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(r.x, y);
    ctx.lineTo(r.x + r.w, y);
    ctx.stroke();
  }
  drawEdgeBevel(ctx, r, 0.25);
}

function paintIron({ ctx, rect: r, baseRgb, random }: PainterContext): void {
  drawSpeckle(ctx, r, baseRgb, random, 180, 0.2);
  const scratches = Math.min(24, Math.floor((r.w + r.h) / 28));
  for (let i = 0; i < scratches; i += 1) {
    const x1 = r.x + random() * r.w;
    const y1 = r.y + random() * r.h;
    ctx.strokeStyle = rgba(shade(baseRgb, 0.28), 0.14);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x1 + (random() - 0.5) * 28, y1 + (random() - 0.5) * 18);
    ctx.stroke();
  }
  drawEdgeBevel(ctx, r, 0.24);
}

function paintRubber({ ctx, rect: r, baseRgb, random }: PainterContext): void {
  const step = Math.max(12, Math.floor(r.h / 10));
  ctx.fillStyle = rgba(shade(baseRgb, -0.3), 0.34);
  for (let y = r.y; y < r.y + r.h; y += step) {
    ctx.fillRect(r.x, y, r.w, Math.max(2, step * 0.28));
  }
  drawSpeckle(ctx, r, baseRgb, random, 220, 0.14);
}

function paintGlass({ ctx, rect: r, baseRgb }: PainterContext): void {
  const grad = ctx.createLinearGradient(r.x, r.y, r.x + r.w, r.y + r.h);
  grad.addColorStop(0, rgba(shade(baseRgb, 0.45), 0.55));
  grad.addColorStop(0.35, rgba(baseRgb, 0.15));
  grad.addColorStop(0.5, 'rgba(255,255,255,0.28)');
  grad.addColorStop(0.7, rgba(shade(baseRgb, -0.25), 0.25));
  grad.addColorStop(1, rgba(shade(baseRgb, 0.2), 0.3));
  ctx.fillStyle = grad;
  ctx.fillRect(r.x, r.y, r.w, r.h);
  drawEdgeBevel(ctx, r, 0.22);
}

function paintCamo({ ctx, rect: r, baseRgb, random }: PainterContext): void {
  const blobCount = Math.max(6, Math.floor((r.w * r.h) / 5500));
  const tones = [shade(baseRgb, -0.32), shade(baseRgb, 0.2), shade(baseRgb, -0.14)];
  for (let i = 0; i < blobCount; i += 1) {
    const cx = r.x + random() * r.w;
    const cy = r.y + random() * r.h;
    const rx = 16 + random() * Math.max(r.w * 0.24, 18);
    const ry = 12 + random() * Math.max(r.h * 0.22, 14);
    ctx.fillStyle = rgba(tones[i % tones.length], 0.55);
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, random() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  drawSpeckle(ctx, r, baseRgb, random, 400, 0.1);
  drawEdgeBevel(ctx, r, 0.16);
}

function paintStoneOrConcrete({ ctx, rect: r, baseRgb, random }: PainterContext): void {
  drawSpeckle(ctx, r, baseRgb, random, 110, 0.18);
  const blocks = Math.max(2, Math.floor(r.h / 72));
  ctx.strokeStyle = rgba(shade(baseRgb, -0.36), 0.28);
  ctx.lineWidth = 1.6;
  for (let i = 1; i < blocks; i += 1) {
    const y = r.y + (i / blocks) * r.h;
    ctx.beginPath();
    ctx.moveTo(r.x, y);
    ctx.lineTo(r.x + r.w, y);
    ctx.stroke();
  }
  drawEdgeBevel(ctx, r, 0.18);
}

function paintWeave({ ctx, rect: r, baseRgb }: PainterContext, step = 8): void {
  ctx.strokeStyle = rgba(shade(baseRgb, -0.14), 0.22);
  ctx.lineWidth = 1;
  for (let x = r.x; x < r.x + r.w; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, r.y);
    ctx.lineTo(x, r.y + r.h);
    ctx.stroke();
  }
  ctx.strokeStyle = rgba(shade(baseRgb, 0.12), 0.16);
  for (let y = r.y; y < r.y + r.h; y += step) {
    ctx.beginPath();
    ctx.moveTo(r.x, y);
    ctx.lineTo(r.x + r.w, y);
    ctx.stroke();
  }
}

function paintEmissive({ ctx, rect: r, baseRgb }: PainterContext): void {
  const cx = r.x + r.w * 0.5;
  const cy = r.y + r.h * 0.5;
  const radius = Math.max(r.w, r.h) * 0.65;
  const grad = ctx.createRadialGradient(cx, cy, 2, cx, cy, radius);
  grad.addColorStop(0, rgba(shade(baseRgb, 0.65), 0.95));
  grad.addColorStop(0.55, rgba(baseRgb, 0.7));
  grad.addColorStop(1, rgba(shade(baseRgb, -0.25), 0.9));
  ctx.fillStyle = grad;
  ctx.fillRect(r.x, r.y, r.w, r.h);
  drawEdgeBevel(ctx, r, 0.3);
}

function paintPlastic({ ctx, rect: r, baseRgb, random }: PainterContext): void {
  const grad = ctx.createLinearGradient(r.x, r.y, r.x + r.w, r.y + r.h);
  grad.addColorStop(0, rgba(shade(baseRgb, 0.14), 0.22));
  grad.addColorStop(1, rgba(shade(baseRgb, -0.14), 0.22));
  ctx.fillStyle = grad;
  ctx.fillRect(r.x, r.y, r.w, r.h);
  drawSpeckle(ctx, r, baseRgb, random, 700, 0.05);
  drawEdgeBevel(ctx, r, 0.18);
}

function paintStraw({ ctx, rect: r, baseRgb, random }: PainterContext): void {
  const count = Math.max(12, Math.floor((r.w * r.h) / 220));
  for (let i = 0; i < Math.min(count, 420); i += 1) {
    const x = r.x + random() * r.w;
    const y = r.y + random() * r.h;
    const ang = (random() - 0.5) * 0.7;
    const len = 10 + random() * 24;
    ctx.strokeStyle = rgba(shade(baseRgb, (random() - 0.5) * 0.35), 0.45);
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    ctx.stroke();
  }
}

const PAINTER_REGISTRY = new Map<string, MaterialPainter>([
  ['wood', paintWood],
  ['iron', paintIron],
  ['painted_metal', paintPaintedMetal],
  ['brushed_steel', paintBrushedSteel],
  ['pewter', paintBrushedSteel],
  ['rubber', paintRubber],
  ['glass', paintGlass],
  ['camo', paintCamo],
  ['concrete', paintStoneOrConcrete],
  ['stone', paintStoneOrConcrete],
  ['terracotta', (p) => { drawSpeckle(p.ctx, p.rect, p.baseRgb, p.random, 150, 0.16); drawEdgeBevel(p.ctx, p.rect, 0.14); }],
  ['fabric', (p) => paintWeave(p, 7)],
  ['linen', (p) => paintWeave(p, 9)],
  ['wicker', (p) => paintWeave(p, 12)],
  ['leather', (p) => { drawSpeckle(p.ctx, p.rect, p.baseRgb, p.random, 170, 0.16); drawEdgeBevel(p.ctx, p.rect, 0.22); }],
  ['straw', paintStraw],
  ['wax', paintPlastic],
  ['plastic', paintPlastic],
  ['herb', (p) => drawSpeckle(p.ctx, p.rect, p.baseRgb, p.random, 90, 0.28)],
  ['emissive', paintEmissive],
]);

/**
 * Register a custom procedural painter from any kit without modifying `src/core/`.
 */
export function registerMaterialPainter(styleId: string, painter: MaterialPainter): void {
  PAINTER_REGISTRY.set(styleId, painter);
}

export function getMaterialPainter(styleId: string): MaterialPainter {
  return PAINTER_REGISTRY.get(styleId) ?? paintPaintedMetal;
}

export function listMaterialPainters(): string[] {
  return Array.from(PAINTER_REGISTRY.keys());
}
