import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import JSZip from 'jszip';
import {
  buildPropAnimationClips,
  buildUvManifest,
  instantiatePackedProp,
  triangleCountForTab,
  type PackedProp,
  type PackedTab,
} from './atlasPacker';
import { buildTexturePrompts } from './promptBuilder';
import { generateLabeledTemplateCanvas, generateStarterMapCanvas } from './referenceGen';
import { computeShowcasePositions } from './viewport';
import type { ExportFormat, ExportResolution, TabKitDefinition } from './types';

export interface ExportBundleResult {
  filename: string;
}

interface ExportCanvases {
  albedo: HTMLCanvasElement;
  normal: HTMLCanvasElement;
  orm: HTMLCanvasElement;
  emissive: HTMLCanvasElement | null;
}

function slugify(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function createCanvas(size: number, fill: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Unable to create export canvas.');
  ctx.fillStyle = fill;
  ctx.fillRect(0, 0, size, size);
  return canvas;
}

function resizeTextureToCanvas(texture: THREE.Texture | null, size: number): HTMLCanvasElement | null {
  if (!texture) return null;
  const image = texture.image as CanvasImageSource | undefined;
  if (!image) return null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(image, 0, 0, size, size);
    return canvas;
  } catch {
    return null;
  }
}

/**
 * Bug 1 fix: bake the viewer's Roughness and Metalness multiplier sliders directly into
 * the exported ORM canvas (G = Roughness, B = Metalness) so both the embedded GLB AND
 * the loose `Textures/orm.{png|webp}` match the preview 1:1 with zero double-multiply.
 */
function bakeOrmMultipliers(canvas: HTMLCanvasElement, roughMult: number, metalMult: number): HTMLCanvasElement {
  if (Math.abs(roughMult - 1) < 0.001 && Math.abs(metalMult - 1) < 0.001) return canvas;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return canvas;
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    d[i + 1] = clampByte(d[i + 1] * roughMult);
    d[i + 2] = clampByte(d[i + 2] * metalMult);
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

/**
 * Bug 3 fix: bake `normalScale` (strength + optional DirectX -Y flip) into the exported
 * OpenGL (+Y) tangent-space normal canvas and renormalize so both the embedded GLB AND
 * loose `Textures/normal.{png|webp}` carry the exact same relief & orientation.
 */
function bakeNormalScale(canvas: HTMLCanvasElement, scaleX: number, scaleY: number): HTMLCanvasElement {
  if (Math.abs(scaleX - 1) < 0.001 && Math.abs(scaleY - 1) < 0.001) return canvas;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return canvas;
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const nx = ((d[i] / 255) * 2 - 1) * scaleX;
    const ny = ((d[i + 1] / 255) * 2 - 1) * scaleY;
    const nz = Math.max(0.001, (d[i + 2] / 255) * 2 - 1);
    const inv = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
    d[i] = clampByte((nx * inv * 0.5 + 0.5) * 255);
    d[i + 1] = clampByte((ny * inv * 0.5 + 0.5) * 255);
    d[i + 2] = clampByte((nz * inv * 0.5 + 0.5) * 255);
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function buildExportCanvases(material: THREE.MeshStandardMaterial, size: number): ExportCanvases {
  const albedo = resizeTextureToCanvas(material.map, size) ?? createCanvas(size, '#8a8a8a');
  const rawNormal = resizeTextureToCanvas(material.normalMap, size) ?? createCanvas(size, 'rgb(128,128,255)');
  const normal = bakeNormalScale(rawNormal, material.normalScale.x, material.normalScale.y);
  const rawOrm =
    resizeTextureToCanvas(material.aoMap ?? material.roughnessMap ?? material.metalnessMap, size) ??
    createCanvas(size, 'rgb(255,200,0)');
  const orm = bakeOrmMultipliers(rawOrm, material.roughness, material.metalness);
  const emissive = material.emissiveMap ? resizeTextureToCanvas(material.emissiveMap, size) : null;
  return { albedo, normal, orm, emissive };
}

/**
 * Use `flipY = false` paired with glTF top-left UVs (`v = 1 - v` inside `instantiatePackedProp`).
 * That guarantees embedded GLB images and loose `Textures/*.{png|webp}` match 1:1 pixel-for-pixel
 * and look right-side up in every image viewer and game engine (Unity, Godot, Unreal, Blender, Web).
 */
function toExportTexture(canvas: HTMLCanvasElement, colorSpace: THREE.ColorSpace, name: string): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = colorSpace;
  tex.flipY = false;
  tex.anisotropy = 8;
  tex.name = name;
  tex.needsUpdate = true;
  return tex;
}

function buildGlTFMaterial(source: THREE.MeshStandardMaterial, canvases: ExportCanvases): THREE.MeshStandardMaterial {
  const ormTex = toExportTexture(canvases.orm, THREE.NoColorSpace, 'Atlas_ORM');
  const mat = new THREE.MeshStandardMaterial({
    name: 'Shared_Atlas_PBR',
    color: 0xffffff,
    map: toExportTexture(canvases.albedo, THREE.SRGBColorSpace, 'Atlas_Albedo'),
    normalMap: toExportTexture(canvases.normal, THREE.NoColorSpace, 'Atlas_Normal'),
    aoMap: ormTex,
    roughnessMap: ormTex,
    metalnessMap: ormTex,
    // Already baked directly into `canvases.orm` so glTF factor stays 1.0 (zero double-multiply)
    roughness: 1,
    metalness: 1,
    aoMapIntensity: source.aoMapIntensity,
    emissive: canvases.emissive ? new THREE.Color(0xffffff) : new THREE.Color(0x000000),
    emissiveMap: canvases.emissive
      ? toExportTexture(canvases.emissive, THREE.SRGBColorSpace, 'Atlas_Emissive')
      : null,
    emissiveIntensity: canvases.emissive ? source.emissiveIntensity : 0,
    flatShading: source.flatShading,
  });
  // Strength & DirectX flip are already baked into `canvases.normal`
  mat.normalScale.set(1, 1);
  mat.needsUpdate = true;
  return mat;
}

function disposeGlTFMaterial(mat: THREE.MeshStandardMaterial): void {
  const seen = new Set<THREE.Texture>();
  for (const t of [mat.map, mat.normalMap, mat.aoMap, mat.roughnessMap, mat.metalnessMap, mat.emissiveMap]) {
    if (t) seen.add(t);
  }
  seen.forEach((t) => t.dispose());
  mat.dispose();
}

function disposeClonedGeometries(root: THREE.Object3D): void {
  root.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      (child as THREE.Mesh).geometry.dispose();
    }
  });
}

function parseGlb(root: THREE.Object3D, animations: THREE.AnimationClip[] = []): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const exporter = new GLTFExporter();
    root.updateMatrixWorld(true);
    exporter.parse(
      root,
      (res) => {
        if (res instanceof ArrayBuffer) resolve(new Blob([res], { type: 'model/gltf-binary' }));
        else reject(new Error('GLTFExporter did not return binary GLB output.'));
      },
      (err) => reject(err instanceof Error ? err : new Error(String(err))),
      { binary: true, onlyVisible: true, trs: true, animations },
    );
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, format: ExportFormat): Promise<Blob> {
  const mime = format === 'webp' ? 'image/webp' : 'image/png';
  const quality = format === 'webp' ? 0.9 : undefined;
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error(`Failed to encode ${mime}.`))),
      mime,
      quality,
    );
  });
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function buildEngineReadme(tab: TabKitDefinition, layout: PackedTab, res: ExportResolution, fmt: ExportFormat): string {
  const ext = fmt;
  const hasEmissive = layout.props.some((p) =>
    p.parts.some((pt) => Boolean(tab.palette[pt.materialId]?.emissive)),
  );
  const hasClips = layout.props.some((p) => (p.blueprint.animations?.length ?? 0) > 0);
  return [
    `# ${tab.title} — Game-Ready 3D Asset Pack`,
    ``,
    `Standard: **glTF 2.0 Metallic-Roughness PBR** (Albedo + OpenGL Normal +Y + ORM)`,
    `Resolution: **${res} × ${res}** | Texture format: **${ext.toUpperCase()}** | Assets: **${layout.props.length}** | Total Tris: **${triangleCountForTab(layout).toLocaleString()}**`,
    ``,
    `## Contents`,
    `- \`Models_GLB/${tab.id}_kit.glb\` — Full kit laid out in one scene (embedded PBR textures${hasClips ? ' + animations' : ''})`,
    `- \`Models_GLB/<asset>.glb\` — Individual asset GLBs grounded at \`Y = 0\`, centered at origin`,
    `- \`Textures/albedo.${ext}\` — Base Color / Albedo (**sRGB**, right-side-up, matches GLB UVs 1:1)`,
    `- \`Textures/normal.${ext}\` — Tangent-Space Normal (**Linear, OpenGL +Y**, strength & flip baked in)`,
    `- \`Textures/orm.${ext}\` — Channel-packed **ORM** (**Linear**: \`R\`=AO, \`G\`=Roughness, \`B\`=Metalness, sliders baked in)`,
    hasEmissive ? `- \`Textures/emissive.${ext}\` — Emissive glow map (**sRGB**)` : null,
    `- \`manifest.json\` & \`uv_manifest.json\` — Metadata and exact pixel/UV island coordinates`,
    ``,
    `## Engine Import Guide`,
    `- **Godot 4:** Drag \`.glb\` files directly into your project. Godot imports Albedo, Normal (+Y), ORM${hasClips ? ', and animation clips' : ''} natively with zero manual setup.`,
    `- **Unity (URP/HDRP):** Use \`glTFast\` (recommended) to import \`.glb\` directly, or wire \`albedo\`, \`normal\` (OpenGL), and split \`orm\` channels into your Mask/Metallic-Smoothness map (\`Smoothness = 1 - Roughness\`).`,
    `- **Unreal Engine 5:** Drag \`.glb\` into the Content Browser (Interchange/glTF importer). Set \`normal\` to flip Green channel if using DirectX normal convention, and ensure \`orm\` has **sRGB OFF**.`,
    `- **Three.js / Babylon.js:** Load \`.glb\` directly with \`GLTFLoader\` / \`SceneLoader.ImportMeshAsync\`. All PBR channels and \`uv1\` AO coordinates are pre-configured.`,
    ``,
    `## Scale & Axis Convention`,
    `- **1 unit = 1 meter** | **Y-Up** | Grounded at **Y = 0** | Forward **+Z**`,
    `- Rigged assets (e.g. rotating turrets/barrels/wheels/beacons) export nested named pivot nodes (\`trs: true\`).`,
  ]
    .filter((line): line is string => line !== null)
    .join('\n');
}

export async function exportSelectedPropGlb(
  prop: PackedProp,
  material: THREE.MeshStandardMaterial,
  tabId: string,
  resolution: ExportResolution,
): Promise<ExportBundleResult> {
  const canvases = buildExportCanvases(material, resolution);
  const expMat = buildGlTFMaterial(material, canvases);
  const root = instantiatePackedProp(prop, expMat, 0, {
    forGlbExport: true,
    flatShading: material.flatShading,
  });
  root.position.set(0, 0, 0);
  const clips = buildPropAnimationClips(prop);
  const filename = `${tabId}_${slugify(prop.blueprint.name)}_${resolution}.glb`;
  try {
    downloadBlob(await parseGlb(root, clips), filename);
    return { filename };
  } finally {
    disposeClonedGeometries(root);
    disposeGlTFMaterial(expMat);
  }
}

export async function exportFullTabGlb(
  layout: PackedTab,
  material: THREE.MeshStandardMaterial,
  tabId: string,
  tabTitle: string,
  resolution: ExportResolution,
): Promise<ExportBundleResult> {
  const canvases = buildExportCanvases(material, resolution);
  const expMat = buildGlTFMaterial(material, canvases);
  const { positions } = computeShowcasePositions(layout);
  const group = new THREE.Group();
  group.name = `${tabTitle}_Kit`;
  const allClips: THREE.AnimationClip[] = [];

  layout.props.forEach((prop, idx) => {
    const obj = instantiatePackedProp(prop, expMat, idx, {
      forGlbExport: true,
      flatShading: material.flatShading,
    });
    const pos = positions[idx] ?? { x: 0, z: 0 };
    obj.position.set(pos.x, 0, pos.z);
    group.add(obj);
    allClips.push(...buildPropAnimationClips(prop));
  });

  const filename = `${tabId}_kit_${resolution}.glb`;
  try {
    downloadBlob(await parseGlb(group, allClips), filename);
    return { filename };
  } finally {
    disposeClonedGeometries(group);
    disposeGlTFMaterial(expMat);
  }
}

export async function exportReleaseZipBundle(
  tab: TabKitDefinition,
  layout: PackedTab,
  material: THREE.MeshStandardMaterial,
  resolution: ExportResolution,
  format: ExportFormat,
  onProgress?: (label: string) => void,
  optionalHeightCanvas: HTMLCanvasElement | null = null,
): Promise<ExportBundleResult> {
  const canvases = buildExportCanvases(material, resolution);
  const expMat = buildGlTFMaterial(material, canvases);
  const { positions } = computeShowcasePositions(layout);
  const zip = new JSZip();

  const group = new THREE.Group();
  group.name = `${tab.title}_Kit`;
  const allClips: THREE.AnimationClip[] = [];

  try {
    onProgress?.('Building full kit GLB...');
    layout.props.forEach((prop, idx) => {
      const obj = instantiatePackedProp(prop, expMat, idx, {
        forGlbExport: true,
        flatShading: material.flatShading,
      });
      const pos = positions[idx] ?? { x: 0, z: 0 };
      obj.position.set(pos.x, 0, pos.z);
      group.add(obj);
      allClips.push(...buildPropAnimationClips(prop));
    });
    zip.file(`Models_GLB/${tab.id}_kit.glb`, await parseGlb(group, allClips));

    for (const [idx, prop] of layout.props.entries()) {
      onProgress?.(`Packing ${prop.blueprint.name}.glb (${idx + 1}/${layout.props.length})...`);
      const single = instantiatePackedProp(prop, expMat, idx, {
        forGlbExport: true,
        flatShading: material.flatShading,
      });
      single.position.set(0, 0, 0);
      try {
        zip.file(`Models_GLB/${slugify(prop.blueprint.name)}.glb`, await parseGlb(single, buildPropAnimationClips(prop)));
      } finally {
        disposeClonedGeometries(single);
      }
    }

    onProgress?.(`Encoding ${format.toUpperCase()} textures (${resolution}²)...`);
    const ext = format;
    zip.file(`Textures/albedo.${ext}`, await canvasToBlob(canvases.albedo, format));
    zip.file(`Textures/normal.${ext}`, await canvasToBlob(canvases.normal, format));
    zip.file(`Textures/orm.${ext}`, await canvasToBlob(canvases.orm, format));
    if (canvases.emissive) {
      zip.file(`Textures/emissive.${ext}`, await canvasToBlob(canvases.emissive, format));
    }
    let exportedHeight: HTMLCanvasElement | null = null;
    if (optionalHeightCanvas) {
      exportedHeight = createCanvas(resolution, '#808080');
      const hCtx = exportedHeight.getContext('2d');
      hCtx?.drawImage(optionalHeightCanvas, 0, 0, resolution, resolution);
      zip.file(`Textures/height.${ext}`, await canvasToBlob(exportedHeight, format));
    }

    const uvManifest = buildUvManifest(tab.id, tab.title, layout);
    const manifest = {
      tabId: tab.id,
      tabTitle: tab.title,
      standard: 'glTF 2.0 Metallic-Roughness',
      uvOrigin: 'top-left (flipY=false, matches loose Textures/* 1:1)',
      resolution,
      textureFormat: ext,
      flatShadingBaked: material.flatShading,
      triangleCount: triangleCountForTab(layout),
      assetCount: layout.props.length,
      textures: {
        albedo: `Textures/albedo.${ext}`,
        normal: `Textures/normal.${ext}`,
        normalConvention: 'OpenGL (+Y)',
        orm: `Textures/orm.${ext}`,
        ormChannels: { r: 'ao', g: 'roughness', b: 'metalness' },
        ...(canvases.emissive ? { emissive: `Textures/emissive.${ext}` } : {}),
      },
      ...(exportedHeight
        ? {
            optionalTextures: {
              height: `Textures/height.${ext}`,
              note: 'Relief is also baked into Textures/normal when Fold Depth->Normal is enabled.',
            },
          }
        : {}),
      assets: layout.props.map((p) => ({
        id: p.blueprint.id,
        name: p.blueprint.name,
        mode: p.blueprint.mode ?? 'merged',
        animations: (p.blueprint.animations ?? []).map((a) => a.name),
        triangles: p.triangleCount,
        glb: `Models_GLB/${slugify(p.blueprint.name)}.glb`,
      })),
    };

    zip.file('manifest.json', JSON.stringify(manifest, null, 2));
    zip.file('uv_manifest.json', JSON.stringify(uvManifest, null, 2));
    zip.file('README.md', buildEngineReadme(tab, layout, resolution, format));

    onProgress?.('Compressing release .zip...');
    const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
    const filename = `${tab.id}_release_${resolution}_${ext}.zip`;
    downloadBlob(blob, filename);
    return { filename };
  } finally {
    disposeClonedGeometries(group);
    disposeGlTFMaterial(expMat);
  }
}

export async function exportReferencePackZip(
  tab: TabKitDefinition,
  layout: PackedTab,
  onProgress?: (label: string) => void,
): Promise<ExportBundleResult> {
  const zip = new JSZip();
  onProgress?.('Rendering reference sheets (Albedo / Color-ID / Labeled Template / Normal / Depth / ORM)...');
  const albedo = generateStarterMapCanvas(layout, tab.palette, 'albedo', false);
  const colorId = generateStarterMapCanvas(layout, tab.palette, 'color-id', false);
  const labeledTemplate = generateLabeledTemplateCanvas(layout, tab.palette, 'procedural');
  const normal = generateStarterMapCanvas(layout, tab.palette, 'normal', false);
  const depth = generateStarterMapCanvas(layout, tab.palette, 'depth', false);
  const orm = generateStarterMapCanvas(layout, tab.palette, 'orm', false);
  const hasEmissive = Object.values(tab.palette).some((m) => Boolean(m.emissive));
  const emissive = hasEmissive ? generateStarterMapCanvas(layout, tab.palette, 'emissive', false) : null;

  zip.file(`${tab.id}_ref_albedo_${layout.atlasSize}.png`, await canvasToBlob(albedo, 'png'));
  zip.file(`${tab.id}_ref_color_id_${layout.atlasSize}.png`, await canvasToBlob(colorId, 'png'));
  zip.file(`${tab.id}_ref_labeled_template_${layout.atlasSize}.png`, await canvasToBlob(labeledTemplate, 'png'));
  zip.file(`${tab.id}_ref_normal_gl_${layout.atlasSize}.png`, await canvasToBlob(normal, 'png'));
  zip.file(`${tab.id}_ref_depth_${layout.atlasSize}.png`, await canvasToBlob(depth, 'png'));
  zip.file(`${tab.id}_ref_orm_${layout.atlasSize}.png`, await canvasToBlob(orm, 'png'));
  if (emissive) {
    zip.file(`${tab.id}_ref_emissive_${layout.atlasSize}.png`, await canvasToBlob(emissive, 'png'));
  }

  zip.file('uv_manifest.json', JSON.stringify(buildUvManifest(tab.id, tab.title, layout), null, 2));
  const prompts = buildTexturePrompts(tab, layout);
  zip.file('prompts/PROMPT_ALBEDO.txt', prompts.albedo);
  zip.file('prompts/PROMPT_NORMAL_GL.txt', prompts.normal);
  zip.file('prompts/PROMPT_DEPTH.txt', prompts.depth);
  zip.file('prompts/PROMPT_ROUGHNESS.txt', prompts.roughness);
  zip.file('prompts/PROMPT_METALNESS.txt', prompts.metalness);
  zip.file('prompts/PROMPT_AO.txt', prompts.ao);
  zip.file('prompts/PROMPT_ORM_OPTIONAL.txt', prompts.orm);
  if (emissive) zip.file('prompts/PROMPT_EMISSIVE.txt', prompts.emissive);

  onProgress?.('Compressing reference pack...');
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  const filename = `${tab.id}_reference_pack_${layout.atlasSize}.zip`;
  downloadBlob(blob, filename);
  return { filename };
}
