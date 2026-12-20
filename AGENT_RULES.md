# AGENT_RULES — 3D Asset Studio Template (`CORE_VERSION = 2.0.0`)

Permanent operating rules for AI agents building new 3D asset kits from this standalone template.

## 1. Core vs. Kit Boundary (Mandatory)

- **`src/core/` is LOCKED studio infrastructure. Never edit `src/core/` when creating a new asset kit.**
- Everything for a new kit lives ONLY in **`src/kit/`**:
  - `src/kit/kit.config.ts` — studio title, quality profile, atlas size, scale bar, video defaults (`720p`/`1080p`, `30`/`60` FPS), feature flags.
  - `src/kit/palette.ts` — material IDs, colors, styles, linear roughness/metalness, optional emissive.
  - `src/kit/props/*.ts` — pure Three.js geometry builders returning `PropBlueprint[]`.
  - `src/kit/index.ts` — registers tabs/kits in `REGISTERED_KITS`.
- Need a custom procedural texture painter? Call `registerMaterialPainter(styleId, fn)` from `src/core/materialRegistry` inside `src/kit/` — do not modify `src/core/`.

## 2. Universal 3D Material Standard (Mandatory)

This template targets **Godot 4, Unity (URP/HDRP), Unreal Engine 5, Three.js, and Babylon.js** using the **glTF 2.0 Metallic-Roughness PBR** standard:
- **Albedo (Base Color)**: sRGB
- **Normal Map**: Tangent-space, **OpenGL `+Y`** (Linear / `NoColorSpace`). Flip toggle is built in for DirectX `-Y` inputs.
- **ORM Map**: Linear / `NoColorSpace`, channel-packed **`R` = AO, `G` = Roughness, `B` = Metalness**. (Uploading individual AO/Roughness/Metalness images auto-packs them into ORM.)
- **Optional Emissive**: sRGB on pure black background (for lights, beacons, LEDs, screens).
- **NB3-Friendly Inputs → Automatic Standard Output**: Image generators struggle with packed RGB `ORM` maps, so this studio accepts **separate clean maps** (`Albedo`, `Normal +Y`, optional `Depth/Height`, and individual grayscale `AO` / `Roughness` / `Metalness` / `Emissive`). Missing A/R/M channels automatically fall back to `palette.ts` values, and uploaded `Depth/Height` folds relief directly into `normalMap` via Sobel blending (plus optional crevice AO).
- **Do NOT attach raw `bumpMap`/Depth maps to glTF export materials** — standard engines and `GLTFExporter` ignore them; keep them folded into `normalMap` (and optionally saved as standalone `Textures/height.{png|webp}` in the ZIP).

## 3. Authoring Rules for New Kits

- Ground every asset at **`y = 0`** and center horizontally around `x = z = 0` (`groundToY0`, `centerXZ` in `src/core/geometryKit.ts`).
- **1 unit = 1 meter**, **Y-Up**, **Forward = `+Z`**.
- Use **`mode: 'merged'`** (default) for static props (1 draw call per asset).
- Use **`mode: 'rigged'`** for articulated assets (vehicles with spinning/steering wheels, tanks with rotating turrets, doors, beacons). Assign `pivot` and `pivotOrigin` on `SubPart` and optional `onAnimate(root, delta, elapsed)`.
- Use `atlasPreset: 'auto-grid'` for any number of props, or pick `'grid-2x2-strip' | 'grid-3x2-strip' | 'grid-3x3-corner' | 'single-hero'`.
- Respect the kit's active `QualityProfile` budget (`low-poly`: ≤15k tris/tab, `stylized`: ≤40k tris/tab, `high-poly`: ≤150k tris/tab).
- Every `SubPart.materialId` must exist in the tab's `palette`.
- IDs must be lowercase, stable, and filesystem-safe (used in exported `.glb`/`.zip`/`.webm` filenames).

## 4. Verification Guardrails

- **Never install or run Playwright/Puppeteer or headless browsers unless explicitly requested.**
- **Never read Three.js GLSL internals inside `node_modules/three`.** Use public Three.js APIs only.
- After writing kit files, run:
  ```bash
  npm run typecheck
  npm run build
  ```
- If both pass with zero errors, stop and report the result concisely.
