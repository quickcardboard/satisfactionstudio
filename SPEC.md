# SANDBOX_SPEC.md — Procedural CGI Loop Sandbox

## 1. Product Vision & Core Philosophy

A mobile-first, 100% offline-capable 3D kinetic sandbox ("Cinema 4D meets Mario Maker for seamless loops") that lets creators build, light, and export mathematically perfect 9:16 mechanical CGI videos for TikTok, Reels, and YouTube Shorts—with zero AI artifacts and near-zero marginal cost.

* **Core Principle:** **User skill and creativity are the ceiling, not the app.** Every tool, material, camera rig, and mechanical part is open-ended and composable.
* **Creation Model:** **Modular 3D Sandbox + Autocomplete Loop** from Day 1.
* **Role of Templates:** Pre-built scenes exist strictly as **interactive demos, learning examples, and automated test fixtures**—and every demo is built using the exact same JSON scene format as user creations.
* **Target Audience:** Faceless content creators (high-retention 9:16 backgrounds), visual ASMR / "satisfying" niche pages, and 3D hobbyists who want desktop-grade CGI without desktop software.

## 2. The Two Core Pillars

### Pillar A: Modular 3D Kinetic Sandbox

Users build contraptions on a snap-to-grid 3D stage (with optional free-transform) by placing and connecting **Kinetic Parts**:

1. **Actuators (Powered):** Interlocking Gears (auto-mesh tooth ratios), Linear Pistons, Rotating Turntables, Flipping Tiles, Conveyors.
2. **Track & Flow Parts:** Straight/Curved Rails, Ramps, Funnels, Bumpers, Launchers, Portals, and Emitters (Marbles, Cubes, Capsules).
3. **Field Effectors:** Radial Wave, Spiral Vortex, Magnetic Pulse, and Trigger Gates (for procedural foley).
4. **Full Lookdev & Camera Control:**
   * Per-part or global **TSL Procedural Materials** (roughness, metalness, clearcoat, iridescence, frosted glass, ceramic, 2-color gradients).
   * **Lighting Studio:** Swappable HDRI environments, rotatable key light, shadow softness, background studio backdrops.
   * **Camera Rig:** Isometric, Macro Tilt-Shift, Orbit, or Follow-Cam—with keyframeable/looping camera motion.

### Pillar B: The "Autocomplete Loop" Engine

Freeform 3D sandboxes normally break seamless looping. The **Autocomplete Loop** feature solves this mathematically so any user contraption can become a perfect loop in one tap:

1. **Harmonic Kinematic Locking (Actuators & Effectors):**
   * Every powered part (gears, pistons, waves) locks its speed to an **integer harmonic** ($1\times, 2\times, 4\times, \dots$) of the global loop duration $T$.
   * Meshed gears automatically compute valid tooth/RPM ratios so teeth align identically at $t = 0$ and $t = 1$.
2. **Smart Path Closure (Tracks & Emitters):**
   * When a user builds an open-ended path (e.g., an emitter at Point A ending at Point B), tapping **Autocomplete Loop** analyzes the start/end sockets and offers three one-tap closure strategies:
     * **Mechanical Return:** Auto-generates a timed elevator, spiral lift, or return conveyor connecting Point B back to Point A, synchronized to an integer multiple of $T$.
     * **Portal Wrap:** Places linked Entry/Exit portals at Point B and Point A so objects seamlessly teleport across the loop boundary.
     * **Phase-Staggered Stream:** Bakes the deterministic trajectory from A to B (duration $D$), then spawns $N$ identical objects at intervals $T / N$ so Object $k$ seamlessly replaces Object $k-1$ at $t = 0$.
3. **Deterministic Trajectory Baking:**
   * Dynamic elements (e.g., rolling marbles) run through a fast, deterministic headless simulation pass to bake position/rotation keyframes into a normalized lookup table $f(t)$ for $t \in [0, 1)$.
   * Both live preview and offline video export read purely from $f(t)$, guaranteeing zero physics drift and frame-exact loops.

## 3. Technical Architecture

| Layer | Technology | Requirements |
| :--- | :--- | :--- |
| **Build & Language** | Vite + TypeScript | Strict TypeScript, touch-friendly mobile-first UI. |
| **3D Engine & Shaders** | Three.js (`three/webgpu` + `three/tsl`) | `WebGPURenderer` with automatic WebGL 2 fallback. All materials written in TSL so they compile to both WGSL and GLSL. |
| **Scene Architecture** | **Serializable `ContraptionGraph` (JSON)** | Every part is a node with transform, socket connections, parameters, and material overrides. Future-proofs the app for v2 WebGPU/WASM XPBD soft-body nodes. |
| **Offline Video Export** | WebCodecs API + `mp4-muxer` | Decouples export from real-time FPS. Steps $t \in [0, 1)$ by exact `1 / fps`, encodes H.264 (`avc1.64002A`) + AAC audio locally, and muxes to MP4 (`fastStart: 'in-memory'`). (`ffmpeg.wasm` fallback for older browsers.) |
| **Procedural Audio** | Web Audio API | Toggleable, frame-accurate foley (clicks, clacks, rolling, thuds) triggered by baked collision/harmonic events. |
| **App Packaging** | PWA + Capacitor (Android first, iOS fast-follow) | 100% local-first (zero backend). User contraptions, custom presets, and demos stored in IndexedDB; assets cached via Service Worker. |

## 4. Visual Quality, Palettes & Cinema-Grade Export Standards

To match or beat AI-generated satisfying loops at zero cloud inference cost, the renderer uses **Dual-Quality Mode**:

* **Preview Mode (Interactive 60fps):** Lightweight shadows and fast post-processing for smooth touch building on mobile.
* **Export Mode (Offline Cinema Quality):** Automatically enables the full Three.js `RenderPipeline` (WebGPU/TSL) with MRT (`output`, `normalView`, `emissive`) during offline frame stepping:
  * **SSAO** for realistic crevice/contact shadows.
  * **Depth of Field (DOF)** for macro/miniature lens realism.
  * **Selective Bloom** on emissive accents.
  * **`ACESFilmicToneMapping`** + subtle vignette/film grain.
  * High-resolution soft shadow maps (2048px+).
* **Surface Realism:** All sandbox parts must use **beveled/chamfered procedural geometry** (never raw sharp primitives) and `MeshPhysicalNodeMaterial` with subtle TSL micro-roughness variation.

### Starter Color Palettes (Starting Points for Lookdev)

| Palette Name | Studio Backdrop | Primary Part | Secondary / Track | Accent / Metallic | Finish Vibe |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Pastel Studio (Default)** | `#F3EFEA` (Warm Cream) | `#FF9E8A` (Soft Coral) | `#9AD1D4` (Dusty Aqua) | `#E8C547` (Satin Brass) | Matte plastic + soft ceramic |
| **Dark Industrial** | `#14171C` (Charcoal Slate) | `#2C323D` (Gunmetal) | `#4B5563` (Brushed Steel) | `#F59E0B` (Anodized Amber) | Brushed metal + subtle emissive |
| **Mint Ceramic & Glass** | `#E8F1EE` (Pale Sage) | `#FFFFFF` (Glazed White) | `#7FC8A9` (Mint Ceramic) | `#C4B5FD` (Frosted Lavender) | High clearcoat + frosted glass |

*(Users can override any part's color, roughness, metalness, and clearcoat freely.)*

## 5. Mobile 9:16 UI Layout

Design strictly for thumb-friendly vertical mobile usage (no cramped desktop sidebars):

* **Top Bar (Compact Floating Overlay):**
  * Left: Loop Duration / BPM pill (`3s` / `6s` / `10s`) + **Load Demo** menu.
  * Right: **TikTok Safe-Zone** toggle (HTML/CSS overlay showing caption + right-side icon zones, never rendered to canvas) + **Export MP4** button.
* **Center Stage:**
  * Full-bleed **9:16 interactive 3D canvas** (one-finger tap-to-select/place, two-finger orbit/zoom).
* **Bottom Sheet (Collapsible Drawer):**
  * **Pinned Action Bar:** Prominent **Autocomplete Loop** button + Play/Pause toggle + Undo/Redo.
  * **Tab 1 — Parts:** Horizontal scrollable strip of beveled starter parts (`Gear`, `Track`, `Piston`, `Emitter`, `Portal`) with rotate/delete controls when a part is selected.
  * **Tab 2 — Lookdev:** Starter palette switcher, per-part material sliders (color, roughness, metalness, clearcoat), lighting angle, and camera rig presets.
  * **Tab 3 — Export:** Resolution (`720p`/`1080p`), FPS (`30`/`60`), Repeat Count (`1x`–`10x` for 60s backgrounds), and live export progress bar.

## 6. Export Specs & Monetization

* **Aspect Ratio:** Strictly **9:16 Vertical**.
* **Loop Durations:** 3s, 6s, or 10s base loops, plus a **"Repeat Loop to 60s"** export toggle.
* **Monetization (Hybrid):**
  * **Free Tier:** Full Sandbox + Autocomplete Loop access, 720p/30fps export, subtle corner watermark, core parts & studio materials.
  * **Pro ($4.99/mo, $24.99–$29.99/yr, or $49.99 Lifetime):** 1080p/60fps export, no watermark, 60s Repeat Export, and all premium TSL Material Packs, Foley Packs, and advanced part packs.
* **v2 Greenlight (Revenue-Driven):** Once recurring revenue hits the target milestone, add **WebGPU Compute / Rust-WASM XPBD Soft-Body Nodes** (jelly emitters, slicers, squishers) directly into the same `ContraptionGraph`.

## 7. Repository Setup & Antigravity Execution Plan

### Repo Structure
* Keep `SANDBOX_SPEC.md` and `AGENTS.md` in the repository root so Antigravity discovers them automatically.
* Place visual reference screenshots in `docs/references/` and attach them when building `SceneShell.ts` and `TSLMaterials.ts`.
* *(Optional)* Add scoped domain rules in `.agents/rules/*.md` later for strict TSL shader or WebCodecs conventions.

```text
src/
├── core/
│   ├── types.ts               # ContraptionGraph, PartNode, Socket, MaterialConfig, AudioTrigger
│   ├── SceneShell.ts          # WebGPURenderer, RenderPipeline (Preview vs Export), 9:16 camera, studio lighting
│   ├── LoopSolver.ts          # Autocomplete Loop engine (harmonic locking + portal/return/staggered path closure)
│   └── OfflineExporter.ts     # Deterministic frame-stepper + WebCodecs + mp4-muxer
├── parts/
│   ├── PartRegistry.ts        # Factory for beveled procedural parts (Gear, Track, Emitter, Piston, Portal)
│   └── TSLMaterials.ts        # Procedural studio materials (Matte Plastic, Ceramic, Brushed Metal, Frosted Glass)
├── demos/
│   └── StarterDemos.ts        # 2 JSON ContraptionGraph demos (for testing & onboarding only)
└── main.ts                    # Mobile-first Sandbox UI (Top bar, 9:16 canvas, collapsible bottom sheet)
```

### Phase 1: 3-Thread Execution Plan (CURRENT TASK)

Execute Phase 1 across three focused Antigravity threads (one milestone per thread) to keep plans clean and verifiable:

* **Thread 1 — Core Engine & Export Spike:**
  * Scaffold Vite + TypeScript (`three`, `mp4-muxer`).
  * Build `SceneShell.ts` (`WebGPURenderer` + `RenderPipeline` with SSAO, DOF, Bloom, `ACESFilmicToneMapping`, Dual-Quality Preview vs. Export) and `TSLMaterials.ts` with the 3 starter palettes.
  * Build `OfflineExporter.ts` (pause preview, deterministic frame stepping, backpressure `encodeQueueSize > 5`, immediate `frame.close()`).
  * **Verify:** A beveled test mesh animates smoothly in 9:16 and exports a clean, playable `1080x1920 @ 60fps` MP4 with zero VRAM warnings.
* **Thread 2 — Sandbox Grid & Starter Parts:**
  * Implement `types.ts` (`ContraptionGraph` JSON schema) and `PartRegistry.ts` with 4 beveled, snap-socket parts: `GearPart`, `TrackSegmentPart`, `MarbleEmitterPart`, and `PortalPart`.
  * Add raycasted tap-to-place, select, rotate, and delete on the 3D grid, plus 2 editable JSON demos in `StarterDemos.ts`.
  * **Verify:** User can place/rotate/delete parts, tweak materials, and load/edit starter demos.
* **Thread 3 — Autocomplete Loop & Mobile UI:**
  * Implement `LoopSolver.ts` (`autocompleteLoop(graph, durationSec)`): integer harmonic locking for actuators, plus **Portal Wrap** and **Phase-Staggered Stream** closure with deterministic trajectory baking ($t \in [0, 1)$).
  * Wire up the mobile 9:16 UI layout (top bar, collapsible bottom sheet, TikTok Safe-Zone overlay, and Export progress bar).
  * **Verify:** Clicking **Autocomplete Loop** turns an open-ended user contraption into a mathematically seamless loop that exports cleanly to MP4.
