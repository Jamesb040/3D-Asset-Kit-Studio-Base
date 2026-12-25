import type * as THREE from 'three';

export type QualityProfileId = 'low-poly' | 'stylized' | 'high-poly';

export type AtlasSize = 1024 | 2048 | 4096;

export type ExportResolution = 512 | 1024 | 2048 | 4096;

export type ExportFormat = 'png' | 'webp';

export type VideoResolution = '720p' | '1080p';

export type VideoFps = 30 | 60;

export type PropBuildMode = 'merged' | 'rigged';

export type AtlasPresetId =
  | 'auto-grid'
  | 'grid-3x2-strip'
  | 'grid-3x3-corner'
  | 'grid-2x2-strip'
  | 'single-hero';

export type BuiltInProceduralStyle =
  | 'wood'
  | 'iron'
  | 'painted_metal'
  | 'brushed_steel'
  | 'rubber'
  | 'glass'
  | 'camo'
  | 'concrete'
  | 'stone'
  | 'fabric'
  | 'linen'
  | 'straw'
  | 'terracotta'
  | 'wax'
  | 'wicker'
  | 'pewter'
  | 'herb'
  | 'plastic'
  | 'emissive'
  | 'leather';

/**
 * Extensible style identifier: use any built-in style or a custom name
 * registered via `registerMaterialPainter()` in `src/kit/`.
 */
export type ProceduralStyle = BuiltInProceduralStyle | (string & {});

export interface MaterialStyle {
  id: string;
  label: string;
  color: string;
  style: ProceduralStyle;
  /** Linear roughness [0..1] (written to ORM green channel). */
  roughness: number;
  /** Linear metalness [0..1] (written to ORM blue channel). */
  metalness: number;
  /** Optional AO baseline [0..1] (written to ORM red channel, default 1.0). */
  ao?: number;
  /** Optional emissive hex color for glowing lights/lenses/beacons. */
  emissive?: string;
  /** Optional bevel/bump strength hint [0..1] for starter Normal generation. */
  normalStrength?: number;
}

export type MaterialPalette = Record<string, MaterialStyle>;

export interface KeyframeTrackDef {
  /** Named pivot group (must match a `SubPart.pivot` name). */
  pivot: string;
  /** Property to animate in radians (for rotation) or meters (for position). */
  property: 'rotation.x' | 'rotation.y' | 'rotation.z' | 'position.x' | 'position.y' | 'position.z';
  /** Keyframe timestamps in seconds. */
  times: number[];
  /** Values matching `times` length. */
  values: number[];
}

export interface AnimationClipDef {
  name: string;
  duration: number;
  tracks: KeyframeTrackDef[];
}

export interface SubPart {
  name: string;
  materialId: string;
  geometry: THREE.BufferGeometry;
  /**
   * Optional pivot name for `mode: 'rigged'` props.
   * Sub-parts sharing the same pivot are merged together as a separate named
   * child group so engines & studio hooks can rotate/animate them.
   */
  pivot?: string;
  /** Optional parent pivot name for nested hierarchies (e.g. `Barrel` under `Turret`). */
  parentPivot?: string;
  /** Optional world-space pivot origin in meters (defaults to [0, 0, 0]). */
  pivotOrigin?: [number, number, number];
}

export interface PropBlueprint {
  id: string;
  name: string;
  description?: string;
  /** Defaults to `'merged'` (1 draw call per prop). Use `'rigged'` for articulated parts. */
  mode?: PropBuildMode;
  subParts: SubPart[];
  /** Declarative keyframe clips exported natively inside `.glb` files. */
  animations?: AnimationClipDef[];
  /** Optional per-frame viewport preview hook (not exported unless listed in `animations`). */
  onAnimate?: (root: THREE.Object3D, delta: number, elapsed: number) => void;
}

export interface TabKitDefinition {
  id: string;
  title: string;
  subtitle?: string;
  badge?: string;
  atlasPreset: AtlasPresetId;
  /** Optional override per tab; defaults to `StudioConfig.atlasSize` (2048). */
  atlasSize?: AtlasSize;
  /** Optional override per tab; defaults to `StudioConfig.qualityProfile`. */
  qualityProfile?: QualityProfileId;
  /** Optional custom AI prompt style guidance injected into generated prompts. */
  stylePromptHint?: string;
  palette: MaterialPalette;
  props: PropBlueprint[];
}

export interface KitDefinition {
  id: string;
  title: string;
  description?: string;
  tabs: TabKitDefinition[];
}

export interface ScaleBarConfig {
  enabled: boolean;
  heightMeters: number;
  label: string;
}

export interface VideoDefaults {
  resolution: VideoResolution;
  fps: VideoFps;
  /** Seconds spent orbiting each individual asset. */
  secondsPerAsset: number;
  /** Seconds spent sweeping the full group showcase. */
  secondsGroupFinale: number;
}

export interface FeatureFlags {
  /** Show the 720p / 1080p WebM showcase video recorder panel. */
  enableVideo: boolean;
  /** Show the optional Depth/Height input (folds into glTF Normal & optional crevice AO). */
  enableDepth: boolean;
  /** Show the optional Emissive map upload slot (for lights, LEDs, screens). */
  enableEmissive: boolean;
  /** Show AI texture prompt copy buttons (Albedo / Normal / Depth / Roughness / Metalness / AO / Emissive). */
  enablePrompts: boolean;
  /** Show Reference Pack ZIP export button. */
  enableRefPack: boolean;
  /** Allow switching Low-Poly / Stylized / High-Poly quality profiles live in the toolbar. */
  enableQualitySwitcher: boolean;
  /** Start in the Sunny Toy Workshop theme (user can toggle Neutral Studio in the toolbar). */
  sunnyTheme?: boolean;
}

export interface StudioConfig {
  title: string;
  subtitle: string;
  version: string;
  qualityProfile: QualityProfileId;
  atlasSize: AtlasSize;
  /** Bottom-right reserved square watermark-free zone in atlas pixels. Set 0 to disable. */
  watermarkSize: number;
  scaleBar: ScaleBarConfig;
  defaultExportResolution: ExportResolution;
  defaultExportFormat: ExportFormat;
  video: VideoDefaults;
  features: FeatureFlags;
}

export interface QualityProfile {
  id: QualityProfileId;
  label: string;
  description: string;
  flatShadingDefault: boolean;
  shadows: boolean;
  shadowMapSize: 1024 | 2048;
  pixelRatioCap: number;
  toneMappingExposure: number;
  envMapIntensity: number;
  keyLightIntensity: number;
  rimLightIntensity: number;
  defaultExportResolution: ExportResolution;
  maxRecommendedTabTris: number;
  maxRecommendedDrawCalls: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface AtlasCell extends Rect {
  index: number;
  label: string;
}

export interface AtlasPreset {
  id: AtlasPresetId;
  label: string;
  description: string;
  atlasSize: AtlasSize;
  cells: AtlasCell[];
  blankRegions: Rect[];
  watermark: Rect;
}

export interface UVTriangle {
  partIndex: number;
  chartIndex: number;
  materialId: string;
  uv: [number, number, number, number, number, number];
}

export interface UVManifestPart {
  name: string;
  materialId: string;
  pivot?: string;
  rect: Rect;
  surfaceArea: number;
}

export interface UVManifestProp {
  id: string;
  name: string;
  mode: PropBuildMode;
  cell: AtlasCell;
  fillPercent: number;
  triangleCount: number;
  parts: UVManifestPart[];
}

export interface UVManifest {
  tabId: string;
  tabTitle: string;
  preset: AtlasPresetId;
  atlasSize: AtlasSize;
  watermark: Rect;
  uvWatermark: Rect;
  fillPercent: number;
  generatedAt: string;
  standard: 'glTF 2.0 Metallic-Roughness (Albedo + Normal OpenGL +Y + ORM)';
  props: UVManifestProp[];
}
