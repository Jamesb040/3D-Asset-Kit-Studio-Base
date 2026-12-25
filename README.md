# 3D Asset Kit Studio Base (`v2.1.0`)

A cheerful, **standalone, reusable** Three.js + TypeScript 3D asset studio template. Copy or use this GitHub template whenever you want to build a Low-Poly, Stylized, or High-Poly asset kit—without rebuilding the viewer, camera, UV packer, PBR pipeline, video renderer, validator, or exporter.

## Highlights

- **Sunny Toy Workshop Theme + Neutral Studio Toggle:** Bright sky-blue backdrop (`#CDEBFF`), cream floor (`#FFF4D6`), coral/teal/sun-yellow UI, `NeutralToneMapping`, rounded typography (`Nunito`), and a one-click **Neutral** toggle in the toolbar for unbiased PBR material checks.
- **NB3-Friendly Inputs → Universal glTF 2.0 Standard:** Drop any single-purpose maps (**Albedo, Normal +Y, optional Depth/Height, and separate grayscale AO / Roughness / Metalness** or pre-packed ORM + Emissive). Missing channels fall back cleanly to `palette.ts`; Depth folds relief directly into `normalMap` (and optional crevice AO).
- **1:1 Export Parity for Godot 4, Unity, Unreal 5, Three.js & Babylon.js:**
  - Embedded GLB textures and loose `Textures/*.{png|webp}` share top-left UV orientation (`flipY = false`), baked Roughness/Metalness sliders, baked Normal strength + DX flip, and automatic split-normal flat shading for Low-Poly kits.
- **Nested Rigs + Exportable glTF Animation Clips:** `parentPivot` trees (e.g., `Tower → LanternRoom → BeaconSpin` or `Turret → Barrel`) and declarative `animations` export directly inside `.glb` files.
- **720p & 1080p @ 30 / 60 FPS Showcase Video Renderer (`.webm`):** Solo 360° orbit per asset + group finale sweep, UI lock during capture, clean restore of Solo/Grid positions, progress bar & cancel.
- **Colored Placeholder UV Atlas Exports for Image Gen:** Exports clean **placeholder Albedo**, high-contrast **Color-ID** segmentation mask, AND a **Labeled Template PNG** (with cell names, wireframes, and material color legend) alongside Normal, Depth, and ORM sheets + NB3 prompts.
- **Expanded Geometry Helpers + Headless Validator (`npm run validate`):** Runs on every prop to catch missing material IDs, duplicate IDs, conflicting/cyclic pivots, floating parts, **coplanar Z-fighting** (`Sutherland–Hodgman` triangle overlap check, optional `--strict-zfight`), grounding/centering issues, triangle budget overflows, and watermark-zone UV collisions—without opening a browser.
- **Cross-Platform Ready (Windows PowerShell & Linux/macOS bash):** All scripts run through pure Node/Vite/TypeScript with explicit cross-platform shell rules in `AGENTS.md`, `CLAUDE.md`, and `AGENT_RULES.md`.
- **Mobile-Responsive Layout.**

## Quick Start

Run each command separately (works on Windows PowerShell 5.1, PowerShell 7+, and Linux/macOS bash):

```text
npm install
npm run dev
```

Only edit files inside **`src/kit/`**. Start with **[AGENTS.md](./AGENTS.md)** and **[AGENT_RULES.md](./AGENT_RULES.md)** (Claude Code users: **[CLAUDE.md](./CLAUDE.md)**).

```text
npm run typecheck
npm run validate
npm run build
```
