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
1. Every prop has a unique `id`, valid `materialId`s in `palette.ts` with **distinct placeholder `color` hexes** (used to render the colored placeholder Albedo & Color-ID UV atlases for image generators), and rests cleanly at `y = 0`.
2. Any rigged prop uses consistent `pivotOrigin` and valid `parentPivot` names (plus declarative `animations` if it should move in Godot/Unity/Unreal/Web).
3. Zero coplanar Z-fighting warnings from `npm run validate` (nudge overlapping trim/panels by `0.005–0.01 m` if flagged).
4. Run all three checks **separately** (cross-platform: works on Windows PowerShell 5.1, PowerShell 7+, and Linux/macOS bash):
   ```text
   npm run typecheck
   npm run validate
   npm run build
   ```
5. Stop and summarize the created assets, triangle counts, UV fill %, and any warnings.

## Cross-Platform Shell Rules (Windows vs. Linux/macOS)
Agents may run on **Windows PowerShell** or a **remote Linux/macOS bash** shell:
- **Check your OS and shell first** before running terminal commands.
- **Run `npm run ...` scripts separately** — do NOT assume `&&` or `||` works (Windows PowerShell 5.1 rejects `&&`).
- **On Windows PowerShell 5.1:** use `;` (checking `$LASTEXITCODE`) and PowerShell cmdlets (`Remove-Item`, `Select-String`, `Get-Content`, `Get-ChildItem`) — never assume `rm -rf`, `grep`, `head`, `tail`, `sed`, `touch`, or `export`.
- **On Linux / macOS bash:** use POSIX commands and forward slashes `/` — never run PowerShell cmdlets or Windows `C:\...` paths.
- Keep `package.json` scripts pure Node / Vite / TypeScript so they run identically everywhere.
