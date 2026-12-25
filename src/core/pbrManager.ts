import * as THREE from 'three';
import { canvasToStarterTexture } from './referenceGen';
import type { AtlasSize, MaterialPalette } from './types';

export type IndividualChannel = 'ao' | 'roughness' | 'metalness';

export interface PbrState {
  albedoName: string | null;
  normalName: string | null;
  depthName: string | null;
  ormName: string | null;
  aoName: string | null;
  roughnessName: string | null;
  metalnessName: string | null;
  emissiveName: string | null;
  hasOrm: boolean;
  normalFlipY: boolean;
  normalStrength: number;
  depthToNormal: boolean;
  depthNormalStrength: number;
  depthAoStrength: number;
  roughness: number;
  metalness: number;
  aoIntensity: number;
  emissiveIntensity: number;
  flatShading: boolean;
}

function loadImageFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`Unable to decode image "${file.name}".`));
    };
    image.src = url;
  });
}

function makeTexture(image: HTMLImageElement, colorSpace: THREE.ColorSpace): THREE.Texture {
  const texture = new THREE.Texture(image);
  texture.colorSpace = colorSpace;
  texture.flipY = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

function drawToImageData(source: CanvasImageSource, size: AtlasSize): ImageData | null {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(source, 0, 0, size, size);
  return ctx.getImageData(0, 0, size, size);
}

function readLuminance(source: CanvasImageSource, size: AtlasSize, fallback: number): Uint8ClampedArray {
  const imgData = drawToImageData(source, size);
  const result = new Uint8ClampedArray(size * size);
  if (!imgData) {
    result.fill(fallback);
    return result;
  }
  const px = imgData.data;
  for (let i = 0; i < result.length; i += 1) {
    const o = i * 4;
    result[i] = Math.round(px[o] * 0.2126 + px[o + 1] * 0.7152 + px[o + 2] * 0.0722);
  }
  return result;
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/**
 * Blend Sobel slope normals derived from a grayscale Depth/Height map onto a base
 * OpenGL (+Y) tangent-space Normal map using whiteout normal blending.
 */
function bakeDepthIntoNormalCanvas(
  baseNormalSource: CanvasImageSource,
  depthSource: CanvasImageSource,
  size: AtlasSize,
  strength: number,
): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = size;
  out.height = size;
  const ctx = out.getContext('2d');
  if (!ctx) return out;

  const baseData = drawToImageData(baseNormalSource, size);
  const height = readLuminance(depthSource, size, 128);
  if (!baseData) return out;

  const dst = baseData.data;
  const s = strength * 2.2;

  const sample = (x: number, y: number): number => {
    const cx = x < 0 ? 0 : x >= size ? size - 1 : x;
    const cy = y < 0 ? 0 : y >= size ? size - 1 : y;
    return height[cy * size + cx] / 255;
  };

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      // Sobel gradient
      const tl = sample(x - 1, y - 1);
      const tc = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const ml = sample(x - 1, y);
      const mr = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const bc = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dx = (tr + 2 * mr + br - (tl + 2 * ml + bl)) * s;
      // OpenGL +Y: top brighter than bottom leans +Y
      const dy = (tl + 2 * tc + tr - (bl + 2 * bc + br)) * s;

      const idx = (y * size + x) * 4;
      const nx1 = (dst[idx] / 255) * 2 - 1;
      const ny1 = (dst[idx + 1] / 255) * 2 - 1;
      const nz1 = Math.max(0.001, (dst[idx + 2] / 255) * 2 - 1);

      // Whiteout blend: base normal + depth slope normal
      const nx = nx1 - dx;
      const ny = ny1 + dy;
      const nz = nz1;
      const invLen = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);

      dst[idx] = clampByte((nx * invLen * 0.5 + 0.5) * 255);
      dst[idx + 1] = clampByte((ny * invLen * 0.5 + 0.5) * 255);
      dst[idx + 2] = clampByte((nz * invLen * 0.5 + 0.5) * 255);
      dst[idx + 3] = 255;
    }
  }

  ctx.putImageData(baseData, 0, 0);
  return out;
}

export interface StarterCanvases {
  albedo: HTMLCanvasElement;
  normal: HTMLCanvasElement;
  orm: HTMLCanvasElement;
  emissive?: HTMLCanvasElement;
}

/**
 * NB3-Friendly → Universal glTF 2.0 Metallic-Roughness PBR Manager.
 *
 * Accepts whatever clean single-purpose maps an AI generator (like Nano Banana 3)
 * produces easily — Albedo, Normal (+Y), Depth/Height, and separate grayscale
 * AO / Roughness / Metalness (or a pre-packed ORM from Substance/Blender/Polyhaven)
 * — and automatically synthesizes standard glTF 2.0 maps for Godot 4, Unity,
 * Unreal Engine 5, Three.js, and Babylon.js:
 *  - Missing A/R/M channels seamlessly fall back to the kit's `starterOrm` (palette values).
 *  - An uploaded Depth/Height map folds crisp relief into `normalMap` via Sobel blending
 *    (and optionally adds subtle crevice darkening to AO) — so relief survives inside `.glb`!
 */
export class TabPbrManager {
  readonly material: THREE.MeshStandardMaterial;

  private readonly atlasSize: AtlasSize;
  private readonly starterAlbedoCanvas: HTMLCanvasElement;
  private readonly starterNormalCanvas: HTMLCanvasElement;
  private readonly starterOrmCanvas: HTMLCanvasElement;

  private readonly starterAlbedo: THREE.CanvasTexture;
  private readonly starterNormal: THREE.CanvasTexture;
  private readonly starterOrm: THREE.CanvasTexture;
  private readonly hasPaletteEmissive: boolean;
  private readonly starterEmissive: THREE.CanvasTexture | null;

  private albedoTex: THREE.Texture | null = null;
  private normalTex: THREE.Texture | null = null;
  private uploadedNormalImage: HTMLImageElement | null = null;
  private uploadedDepthImage: HTMLImageElement | null = null;
  private uploadedDepthCanvas: HTMLCanvasElement | null = null;
  private primaryOrmTex: THREE.Texture | null = null;
  private synthesizedOrmTex: THREE.Texture | null = null;
  private emissiveTex: THREE.Texture | null = null;

  private individualImages: Partial<Record<IndividualChannel, HTMLImageElement>> = {};
  private state: PbrState;

  onChange: (() => void) | null = null;

  constructor(
    starters: StarterCanvases,
    palette: MaterialPalette,
    atlasSize: AtlasSize,
    flatShadingDefault = false,
  ) {
    this.atlasSize = atlasSize;
    this.starterAlbedoCanvas = starters.albedo;
    this.starterNormalCanvas = starters.normal;
    this.starterOrmCanvas = starters.orm;

    this.starterAlbedo = canvasToStarterTexture(starters.albedo, THREE.SRGBColorSpace);
    this.starterAlbedo.name = 'starter-albedo';
    this.starterNormal = canvasToStarterTexture(starters.normal, THREE.NoColorSpace);
    this.starterNormal.name = 'starter-normal';
    this.starterOrm = canvasToStarterTexture(starters.orm, THREE.NoColorSpace);
    this.starterOrm.name = 'starter-orm';
    this.starterEmissive = starters.emissive
      ? canvasToStarterTexture(starters.emissive, THREE.SRGBColorSpace)
      : null;
    if (this.starterEmissive) this.starterEmissive.name = 'starter-emissive';

    this.hasPaletteEmissive = Object.values(palette).some((s) => Boolean(s.emissive));
    const hasPaletteEmissive = this.hasPaletteEmissive;

    this.material = new THREE.MeshStandardMaterial({
      name: 'SharedAtlasMaterial',
      map: this.starterAlbedo,
      normalMap: this.starterNormal,
      aoMap: this.starterOrm,
      roughnessMap: this.starterOrm,
      metalnessMap: this.starterOrm,
      emissive: new THREE.Color(hasPaletteEmissive ? 0xffffff : 0x000000),
      emissiveMap: hasPaletteEmissive ? this.starterEmissive : null,
      emissiveIntensity: hasPaletteEmissive ? 1.3 : 0,
      color: new THREE.Color(0xffffff),
      roughness: 1,
      metalness: 1,
      aoMapIntensity: 1,
      envMapIntensity: 0.92,
      flatShading: flatShadingDefault,
    });
    this.material.normalScale.set(1, 1);

    this.state = {
      albedoName: null,
      normalName: null,
      depthName: null,
      ormName: null,
      aoName: null,
      roughnessName: null,
      metalnessName: null,
      emissiveName: null,
      hasOrm: true,
      normalFlipY: false,
      normalStrength: 1,
      depthToNormal: true,
      depthNormalStrength: 0.75,
      depthAoStrength: 0.35,
      roughness: 1,
      metalness: 1,
      aoIntensity: 1,
      emissiveIntensity: hasPaletteEmissive ? 1.3 : 0,
      flatShading: flatShadingDefault,
    };
  }

  getState(): PbrState {
    return { ...this.state };
  }

  /** Returns the uploaded Depth/Height canvas if the user provided one (for optional ZIP export). */
  getUploadedDepthCanvas(): HTMLCanvasElement | null {
    return this.uploadedDepthCanvas;
  }

  private notify(): void {
    this.onChange?.();
  }

  private updateNormalScale(): void {
    const flip = this.state.normalFlipY ? -1 : 1;
    this.material.normalScale.set(this.state.normalStrength, this.state.normalStrength * flip);
    this.material.needsUpdate = true;
  }

  async loadAlbedo(file: File): Promise<void> {
    const image = await loadImageFile(file);
    this.albedoTex?.dispose();
    this.albedoTex = makeTexture(image, THREE.SRGBColorSpace);
    this.albedoTex.name = file.name;
    this.material.map = this.albedoTex;
    this.material.needsUpdate = true;
    this.state.albedoName = file.name;
    this.notify();
  }

  async loadNormal(file: File): Promise<void> {
    const image = await loadImageFile(file);
    this.uploadedNormalImage = image;
    this.state.normalName = file.name;
    this.rebuildNormal();
    this.notify();
  }

  async loadDepth(file: File): Promise<void> {
    const image = await loadImageFile(file);
    this.uploadedDepthImage = image;
    this.state.depthName = file.name;

    // Cache resized canvas for optional standalone height.{png|webp} export
    const canvas = document.createElement('canvas');
    canvas.width = this.atlasSize;
    canvas.height = this.atlasSize;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.drawImage(image, 0, 0, this.atlasSize, this.atlasSize);
      this.uploadedDepthCanvas = canvas;
    }

    this.rebuildNormal();
    if (!this.primaryOrmTex) this.rebuildOrmWithSmartFallback();
    this.notify();
  }

  async loadOrm(file: File): Promise<void> {
    const image = await loadImageFile(file);
    this.primaryOrmTex?.dispose();
    this.primaryOrmTex = makeTexture(image, THREE.NoColorSpace);
    this.primaryOrmTex.name = file.name;
    this.applyOrmTexture(this.primaryOrmTex);
    this.state.ormName = file.name;
    this.state.aoName = null;
    this.state.roughnessName = null;
    this.state.metalnessName = null;
    this.individualImages = {};
    this.notify();
  }

  async loadIndividual(channel: IndividualChannel, file: File): Promise<void> {
    const image = await loadImageFile(file);
    this.individualImages[channel] = image;
    if (channel === 'ao') this.state.aoName = file.name;
    if (channel === 'roughness') this.state.roughnessName = file.name;
    if (channel === 'metalness') this.state.metalnessName = file.name;
    this.primaryOrmTex?.dispose();
    this.primaryOrmTex = null;
    this.state.ormName = null;
    this.rebuildOrmWithSmartFallback();
    this.notify();
  }

  async loadEmissive(file: File): Promise<void> {
    const image = await loadImageFile(file);
    this.emissiveTex?.dispose();
    this.emissiveTex = makeTexture(image, THREE.SRGBColorSpace);
    this.emissiveTex.name = file.name;
    this.material.emissive.set(0xffffff);
    this.material.emissiveMap = this.emissiveTex;
    if (this.state.emissiveIntensity <= 0) this.state.emissiveIntensity = 1.25;
    this.material.emissiveIntensity = this.state.emissiveIntensity;
    this.material.needsUpdate = true;
    this.state.emissiveName = file.name;
    this.notify();
  }

  private rebuildNormal(): void {
    this.normalTex?.dispose();
    this.normalTex = null;

    const baseSource: CanvasImageSource | null = this.uploadedNormalImage ?? this.starterNormalCanvas;
    if (this.uploadedDepthImage && this.state.depthToNormal && this.state.depthNormalStrength > 0.001) {
      const baked = bakeDepthIntoNormalCanvas(
        baseSource,
        this.uploadedDepthImage,
        this.atlasSize,
        this.state.depthNormalStrength,
      );
      this.normalTex = canvasToStarterTexture(baked, THREE.NoColorSpace);
      this.normalTex.name = 'normal-with-depth';
      this.material.normalMap = this.normalTex;
    } else if (this.uploadedNormalImage) {
      this.normalTex = makeTexture(this.uploadedNormalImage, THREE.NoColorSpace);
      this.normalTex.name = this.state.normalName ?? 'uploaded-normal';
      this.material.normalMap = this.normalTex;
    } else {
      this.material.normalMap = this.starterNormal;
    }
    this.updateNormalScale();
  }

  /**
   * Per-channel smart fallback: start from `starterOrmCanvas` (palette roughness/metalness/AO),
   * override ONLY the channels uploaded individually, and optionally darken AO crevices from Depth.
   */
  private rebuildOrmWithSmartFallback(): void {
    const hasIndividual = Boolean(
      this.individualImages.ao || this.individualImages.roughness || this.individualImages.metalness,
    );
    const useDepthAo = Boolean(
      !this.individualImages.ao && this.uploadedDepthImage && this.state.depthAoStrength > 0.001,
    );

    if (!hasIndividual && !useDepthAo) {
      this.synthesizedOrmTex?.dispose();
      this.synthesizedOrmTex = null;
      this.applyOrmTexture(this.starterOrm);
      return;
    }

    const size = this.atlasSize;
    const baseData = drawToImageData(this.starterOrmCanvas, size);
    if (!baseData) return;
    const data = baseData.data;

    const ao = this.individualImages.ao ? readLuminance(this.individualImages.ao, size, 255) : null;
    const roughness = this.individualImages.roughness
      ? readLuminance(this.individualImages.roughness, size, 200)
      : null;
    const metalness = this.individualImages.metalness
      ? readLuminance(this.individualImages.metalness, size, 0)
      : null;
    const depth = useDepthAo && this.uploadedDepthImage ? readLuminance(this.uploadedDepthImage, size, 128) : null;
    const aoStr = this.state.depthAoStrength;

    for (let i = 0; i < size * size; i += 1) {
      const o = i * 4;
      if (ao) {
        data[o] = ao[i];
      } else if (depth) {
        // Darken AO only in recessed areas below mid-gray (0.5)
        const recess = Math.max(0, 0.5 - depth[i] / 255) * 2;
        const factor = 1 - recess * aoStr;
        data[o] = clampByte(data[o] * factor);
      }
      if (roughness) data[o + 1] = roughness[i];
      if (metalness) data[o + 2] = metalness[i];
      data[o + 3] = 255;
    }

    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.putImageData(baseData, 0, 0);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.NoColorSpace;
    tex.flipY = true;
    tex.anisotropy = 8;
    tex.name = 'auto-packed-orm';
    tex.needsUpdate = true;

    this.synthesizedOrmTex?.dispose();
    this.synthesizedOrmTex = tex;
    this.applyOrmTexture(tex);
  }

  private applyOrmTexture(texture: THREE.Texture): void {
    this.material.aoMap = texture;
    this.material.roughnessMap = texture;
    this.material.metalnessMap = texture;
    this.material.roughness = 1;
    this.material.metalness = 1;
    this.state.hasOrm = true;
    this.material.needsUpdate = true;
  }

  setNormalFlipY(value: boolean): void {
    this.state.normalFlipY = value;
    this.updateNormalScale();
    this.notify();
  }

  setNormalStrength(value: number): void {
    this.state.normalStrength = value;
    this.updateNormalScale();
  }

  setDepthToNormal(value: boolean): void {
    this.state.depthToNormal = value;
    this.rebuildNormal();
    this.notify();
  }

  setDepthNormalStrength(value: number): void {
    this.state.depthNormalStrength = value;
    if (this.uploadedDepthImage && this.state.depthToNormal) this.rebuildNormal();
  }

  setDepthAoStrength(value: number): void {
    this.state.depthAoStrength = value;
    if (!this.primaryOrmTex && this.uploadedDepthImage && !this.individualImages.ao) {
      this.rebuildOrmWithSmartFallback();
    }
  }

  setRoughness(value: number): void {
    this.state.roughness = value;
    this.material.roughness = value;
    this.material.needsUpdate = true;
  }

  setMetalness(value: number): void {
    this.state.metalness = value;
    this.material.metalness = value;
    this.material.needsUpdate = true;
  }

  setAoIntensity(value: number): void {
    this.state.aoIntensity = value;
    this.material.aoMapIntensity = value;
    this.material.needsUpdate = true;
  }

  setEmissiveIntensity(value: number): void {
    this.state.emissiveIntensity = value;
    this.material.emissiveIntensity = value;
    this.material.needsUpdate = true;
  }

  setFlatShading(value: boolean): void {
    this.state.flatShading = value;
    this.material.flatShading = value;
    this.material.needsUpdate = true;
    this.notify();
  }

  reset(): void {
    this.albedoTex?.dispose();
    this.albedoTex = null;
    this.normalTex?.dispose();
    this.normalTex = null;
    this.uploadedNormalImage = null;
    this.uploadedDepthImage = null;
    this.uploadedDepthCanvas = null;
    this.primaryOrmTex?.dispose();
    this.primaryOrmTex = null;
    this.synthesizedOrmTex?.dispose();
    this.synthesizedOrmTex = null;
    this.emissiveTex?.dispose();
    this.emissiveTex = null;
    this.individualImages = {};

    // Bug 5 fix: restore emissive color & intensity strictly from palette (no white glow leak!)
    this.material.map = this.starterAlbedo;
    this.material.normalMap = this.starterNormal;
    this.material.aoMap = this.starterOrm;
    this.material.roughnessMap = this.starterOrm;
    this.material.metalnessMap = this.starterOrm;
    this.material.emissive.set(this.hasPaletteEmissive ? 0xffffff : 0x000000);
    this.material.emissiveMap = this.hasPaletteEmissive ? this.starterEmissive : null;
    this.material.emissiveIntensity = this.hasPaletteEmissive ? 1.3 : 0;
    this.material.roughness = 1;
    this.material.metalness = 1;
    this.material.aoMapIntensity = 1;
    this.material.normalScale.set(1, 1);
    this.material.needsUpdate = true;

    this.state = {
      ...this.state,
      albedoName: null,
      normalName: null,
      depthName: null,
      ormName: null,
      aoName: null,
      roughnessName: null,
      metalnessName: null,
      emissiveName: null,
      hasOrm: true,
      normalFlipY: false,
      normalStrength: 1,
      depthToNormal: true,
      depthNormalStrength: 0.75,
      depthAoStrength: 0.35,
      roughness: 1,
      metalness: 1,
      aoIntensity: 1,
      emissiveIntensity: this.hasPaletteEmissive ? 1.3 : 0,
    };
    this.notify();
  }

  dispose(): void {
    this.albedoTex?.dispose();
    this.normalTex?.dispose();
    this.primaryOrmTex?.dispose();
    this.synthesizedOrmTex?.dispose();
    this.emissiveTex?.dispose();
    this.starterAlbedo.dispose();
    this.starterNormal.dispose();
    this.starterOrm.dispose();
    this.starterEmissive?.dispose();
    this.material.dispose();
    // Silence unused-field lint if ever inspected
    void this.starterAlbedoCanvas;
  }
}
