# 3D Asset Studio Template (`v2.0.0`)

A **standalone, copy-and-reuse** Three.js + TypeScript asset creation studio template. Copy this folder whenever you want to build a new Low-Poly, Stylized, or High-Poly 3D asset pack—without rebuilding the viewer, camera, UV packer, PBR slots, video renderer, or exporter.

## What's Already Built In (`src/core/` — Locked)

- **NB3-Friendly Inputs → Universal glTF 2.0 PBR Pipeline** (works natively in **Godot 4, Unity, Unreal Engine 5, Three.js, and Babylon.js**):
  - Upload whatever clean single-purpose maps your generator produces: **Albedo**, **Normal (OpenGL `+Y`, DX flip toggle)**, optional **Depth/Height**, and separate grayscale **AO / Roughness / Metalness** (or pre-packed **ORM** from Substance/Blender/Polyhaven), plus optional **Emissive**.
  - **Smart Per-Channel Fallback:** Any un-uploaded AO/Roughness/Metalness channel falls back cleanly to your `palette.ts` values — never wipes out metals or matte materials.
  - **Fold Depth → Normal (+Y) & Crevice AO:** Uploaded Depth/Height maps fold crisp micro-relief directly into the exported glTF `normalMap` via Sobel blending (so relief survives inside `.glb`!), and optionally bundle as `Textures/height.{png|webp}` in the Release `.zip`.
- **Auto-Fit Viewer & Quality Profiles**:
  - Automatic bounding-box grid layout & camera framing (`3/4`, `Front`, `Side`, `Top`).
  - Live switcher for **`Low Poly`**, **`Stylized`**, and **`High Poly`** presets (shadows, flat shading, exposure, tri budgets).
  - Checker, wireframe, flat shading, grid, configurable scale bar, turntable, rigged animation toggle, FPS / draw-call / triangle HUD.
- **UV Atlas Packer (`1024²` / `2048²` / `4096²`)**:
  - Presets: `auto-grid`, `grid-2x2-strip`, `grid-3x2-strip`, `grid-3x3-corner`, `single-hero`, plus reserved watermark-free safe zone.
  - Supports both **`merged`** static props and **`rigged`** animated hierarchies sharing one atlas material.
- **Synchronized Starter Reference Generator & AI Prompts**:
  - Generates aligned **Albedo**, **Color-ID**, **Normal (OpenGL `+Y`)**, **ORM**, and optional **Emissive** starter atlases + copyable AI prompts + Reference Pack `.zip`.
- **Showcase Video Renderer (`.webm`)**:
  - Choice of **`720p` (1280×720)** or **`1080p` (1920×1080)** at **`30` or `60 FPS`**.
  - Solo orbit per asset + group finale sweep with live progress bar and cancel/restore.
- **Game-Ready Exporter**:
  - Single asset `.glb`, full kit `.glb`, and **Release Pack `.zip`** (`Models_GLB/` kit + individual GLBs, `Textures/` in **PNG or WebP** at `512`–`4096px`, `manifest.json`, `uv_manifest.json`, and 5-engine `README.md`).

## Quick Start (New Kit in 30 Seconds)

1. Copy this folder to a new project name (e.g., `military-asset-kit`).
2. Run:
   ```bash
   npm install
   npm run dev
   ```
3. Only edit files inside **`src/kit/`**:
   - `src/kit/kit.config.ts` (title, quality tier, scale bar, video defaults, feature flags)
   - `src/kit/palette.ts` (material definitions)
   - `src/kit/props/*.ts` (3D asset geometry builders)
   - `src/kit/index.ts` (register tabs)
4. Verify:
   ```bash
   npm run typecheck
   npm run build
   ```

See [AGENT_RULES.md](./AGENT_RULES.md) for the exact AI agent rules.
