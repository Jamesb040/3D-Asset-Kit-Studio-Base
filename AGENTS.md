# AGENTS.md — 3D Asset Kit Studio Base (`CORE_VERSION = 2.1.0`)

Welcome! Read **[AGENT_RULES.md](./AGENT_RULES.md)** before writing any code.

## Golden Rule
- **`src/core/` is LOCKED.** Do not edit it when creating a new asset kit.
- Build your entire kit inside **`src/kit/`** (`kit.config.ts`, `palette.ts`, `props/*.ts`, `index.ts`).

## Fill-In Asset Brief (Copy for Every New Kit)

```text
Theme:            (e.g., Sunny Toy Vehicles / WWII Military Outpost / Cozy Bakery)
Style / Profile:  low-poly | stylized | high-poly
Scale Bar:        (e.g., 1.7 m Human | 4.5 m Sedan | 7.0 m MBT)
Atlas Size:       1024 | 2048 | 4096
Tri Budget:       (per asset & per tab)
Assets List:
  1. [name] — merged | rigged (pivots + parentPivot + looping animations?)
  2. [name] — ...
  3. [name] — ...
Palette Mood:     (warm/cheerful | grounded military | industrial | pastel)
Emissive Parts:   (headlights, beacons, lanterns, radar screens, or none)
```

## Verification & "Done" Checklist
1. Every prop has a unique `id`, valid `materialId`s in `palette.ts`, and rests cleanly at `y = 0`.
2. Any rigged prop uses consistent `pivotOrigin` and valid `parentPivot` names (plus declarative `animations` if it should move in Godot/Unity/Unreal/Web).
3. Run all three checks and confirm zero errors:
   ```bash
   npm run typecheck
   npm run validate
   npm run build
   ```
4. Stop and summarize the created assets, triangle counts, UV fill %, and any warnings.
