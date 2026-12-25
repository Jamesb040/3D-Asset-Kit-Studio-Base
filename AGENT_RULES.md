# AGENT_RULES — 3D Asset Kit Studio Base (`CORE_VERSION = 2.1.0`)

Permanent operating rules for AI agents building new 3D asset kits from this template.

## 1. Core vs. Kit Boundary (Mandatory)

- **`src/core/` is LOCKED studio infrastructure. Never edit `src/core/` when creating a new asset kit.**
- Everything for a new kit lives ONLY in **`src/kit/`**:
  - `src/kit/kit.config.ts` — title, quality profile, atlas size, scale bar, video defaults (`720p`/`1080p`, `30`/`60` FPS), feature flags (`sunnyTheme`, `enableDepth`, `enableVideo`, etc.).
  - `src/kit/palette.ts` — material IDs, colors, styles, linear roughness/metalness, optional emissive.
  - `src/kit/props/*.ts` — pure Three.js geometry builders returning `PropBlueprint[]`.
  - `src/kit/index.ts` — registers tabs/kits in `REGISTERED_KITS`.
- Need a custom procedural texture painter? Call `registerMaterialPainter(styleId, fn)` from `src/core/materialRegistry` inside `src/kit/` — do not modify `src/core/`.

## 2. Universal 3D Material Standard (NB3-Friendly → glTF 2.0)

This template targets **Godot 4, Unity (URP/HDRP), Unreal Engine 5, Three.js, and Babylon.js** using **glTF 2.0 Metallic-Roughness PBR**:
- **Albedo (Base Color)**: sRGB
- **Normal Map**: Tangent-space, **OpenGL `+Y`** (Linear). DirectX `-Y` flip and strength are baked into both the GLB and loose `Textures/normal.{png|webp}` on export.
- **ORM Map**: Linear, channel-packed **`R` = AO, `G` = Roughness, `B` = Metalness**. Upload individual grayscale `AO` / `Roughness` / `Metalness` maps (easier for NB3!) and missing channels fall back to `palette.ts` automatically. Roughness/Metalness sliders are baked into both the GLB and loose `Textures/orm.{png|webp}`.
- **Optional Depth / Height**: Never attached as a raw glTF `bumpMap`. Instead, Sobel slopes fold relief directly into `normalMap` (plus optional crevice AO) and optionally export as `Textures/height.{png|webp}` in the Release ZIP.
- **Optional Emissive**: sRGB on pure black background.
- **Mandatory Colored Placeholder Base for Image Gen**: Every material in `src/kit/palette.ts` MUST have a clear, distinct `color` hex and semantic `style`. Those colors render the exported **placeholder Albedo PNG** (clean, procedural base to edit/repaint), **Color-ID PNG** (high-contrast segmentation mask), and **Labeled Template PNG** (cell boxes + names + color legend inside the Reference Pack ZIP). Never ship blank/gray-only UV atlases — image generators (like NB3) need colored placeholder shapes to edit accurately.
- **UV Orientation**: Exports use top-left glTF origin (`v = 1 - v`, `flipY = false`) so embedded GLB textures and loose `Textures/*.{png|webp}` match 1:1 pixel-for-pixel.
- **Low-Poly Flat Shading**: When `flatShading` is enabled, export splits vertex normals automatically so assets stay faceted in every engine.

## 3. Geometry Helper Cheat Sheet (`src/core/geometryKit.ts`)

Import from `../../core/geometryKit` inside `src/kit/props/*.ts`:

| Helper | Exact Signature |
| :--- | :--- |
| `groundToY0` | `(geo: BufferGeometry, groundY = 0) => BufferGeometry` |
| `centerXZ` | `(geo: BufferGeometry) => BufferGeometry` |
| `placeAt` | `(geo: BufferGeometry, x, y, z, rx = 0, ry = 0, rz = 0) => BufferGeometry` |
| `createBevelBox` | `(width, height, depth, bevel = 0.025, bevelSegments = 1) => BufferGeometry` |
| `createTaperedBox` | `(bottomW, bottomD, topW, topD, height) => BufferGeometry` |
| `createCylinderPart` | `(topR, bottomR, height, radialSegments = 16, openEnded = false) => BufferGeometry` |
| `createConePart` | `(radius, height, radialSegments = 12, openEnded = false) => BufferGeometry` |
| `createSpherePart` | `(radius, widthSegments = 14, heightSegments = 10) => BufferGeometry` |
| `createTorusPart` | `(radius, tube, radialSegments = 10, tubularSegments = 20, arc = 2π) => BufferGeometry` |
| `createLathePart` | `(profile: Array<[r, y]>, segments = 16) => BufferGeometry` |
| `createExtrudePolygon` | `(points: Array<[x, y]>, depth, bevel = 0.015) => BufferGeometry` |
| `createFramePart` | `(outerW, outerH, thickness, depth, bevel = 0.008) => BufferGeometry` |
| `createTubeAlongPoints` | `(points: Array<[x, y, z]>, radius = 0.04, tubularSegs = 20, radialSegs = 8, closed = false) => BufferGeometry` |
| `radialArray` | `(count, radius, buildOne: (angleRad, index) => BufferGeometry, y = 0) => BufferGeometry[]` |
| `mirrorX` | `(source: BufferGeometry) => BufferGeometry` |
| `applyRockJitter` | `(source: BufferGeometry, amount = 0.06, seed = 1337) => BufferGeometry` |

Built-in `MaterialStyle.style` painters (`src/core/materialRegistry.ts`):
`wood`, `iron`, `painted_metal`, `brushed_steel`, `rubber`, `glass`, `camo`, `concrete`, `stone`, `fabric`, `linen`, `straw`, `terracotta`, `wax`, `wicker`, `pewter`, `herb`, `plastic`, `emissive`, `leather`.

## 4. Example Prop (Nested Rig + Exported glTF Animation Clip)

```ts
import { createBevelBox, createCylinderPart, groundToY0, placeAt } from '../../core/geometryKit';
import type { PropBlueprint } from '../../core/types';

export function makeMiniTurret(): PropBlueprint {
  return {
    id: 'mini-turret',
    name: 'Mini Turret',
    mode: 'rigged',
    subParts: [
      { name: 'Base', materialId: 'steel', pivot: 'Hull', geometry: groundToY0(createBevelBox(1.2, 0.4, 1.4, 0.03)) },
      { name: 'TurretHead', materialId: 'coral_paint', pivot: 'Turret', parentPivot: 'Hull', pivotOrigin: [0, 0.55, 0], geometry: placeAt(createBevelBox(0.7, 0.35, 0.8, 0.03), 0, 0.58, 0) },
      { name: 'Barrel', materialId: 'navy_iron', pivot: 'Barrel', parentPivot: 'Turret', pivotOrigin: [0, 0.58, 0.35], geometry: placeAt(createCylinderPart(0.06, 0.07, 0.9, 10), 0, 0.58, 0.78, Math.PI / 2, 0, 0) },
    ],
    animations: [
      {
        name: 'ScanLoop',
        duration: 4,
        tracks: [{ pivot: 'Turret', property: 'rotation.y', times: [0, 1, 2, 3, 4], values: [0, 0.6, 0, -0.6, 0] }],
      },
    ],
    onAnimate: (root, _dt, elapsed) => {
      const turret = root.getObjectByName('Turret');
      if (turret) turret.rotation.y = Math.sin(elapsed * 1.4) * 0.6;
    },
  };
}
```

## 5. Conventions, Z-Fighting Check & Cross-Platform Verification

- **1 unit = 1 meter**, **Y-Up**, **Forward = `+Z`**, grounded at **`y = 0`**, centered near `x = z = 0`.
- Use `mode: 'merged'` (default) for static props; `mode: 'rigged'` for articulated assets.
- Use `atlasPreset: 'auto-grid'` for arbitrary counts, or `'grid-2x2-strip' | 'grid-3x2-strip' | 'grid-3x3-corner' | 'single-hero'`.
- **Avoid Coplanar Z-Fighting**: `npm run validate` runs a pure-JS **Sutherland–Hodgman coplanar overlap detector** on every prop's sub-parts (flags triangles from different sub-parts within `2 mm` along a parallel plane with `>= 1 mm²` 2D overlap). When flagged, offset overlapping trim, stripes, straps, or windows by **`0.005–0.01 m`**. Pass `--strict-zfight` (`npm run validate -- --strict-zfight`) to fail on z-fight hits.
- **Cross-Platform Shell Discipline (Windows PowerShell vs Linux/macOS bash)**:
  - Check which OS and shell you are in before running commands.
  - Run npm commands **separately** instead of chaining with `&&` (fails on Windows PowerShell 5.1; on PS 5.1 use `;` and check `$LASTEXITCODE`).
  - Never assume POSIX tools (`rm -rf`, `grep`, `head`, `tail`, `sed`, `export`) on Windows, and never run PowerShell cmdlets or Windows `C:\...` paths on Linux/macOS remotes.
  - Keep all `package.json` scripts pure Node / Vite / TypeScript.
- Always run all three checks after edits (no Playwright/headless browsers unless requested):
  ```text
  npm run typecheck
  npm run validate
  npm run build
  ```
- Never read Three.js GLSL internals inside `node_modules/three`.
