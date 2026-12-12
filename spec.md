# SANDBOX_SPEC.md — Procedural CGI Loop Sandbox

## 1. Product Vision & Core Philosophy
A mobile-first, 100% offline-capable 3D kinetic sandbox ("Cinema 4D meets Mario Maker for seamless loops") that lets creators build, light, and export mathematically perfect 9:16 mechanical CGI videos for TikTok, Reels, and YouTube Shorts—with zero AI artifacts and near-zero marginal cost.

- **Core Principle:** **User skill and creativity are the ceiling, not the app.** Every tool, material, camera rig, and mechanical part is open-ended and composable.
- **Creation Model:** **Modular 3D Sandbox + Autocomplete Loop** from Day 1.
- **Role of Templates:** Pre-built scenes exist strictly as **interactive demos, learning examples, and automated test fixtures**—and every demo is built using the exact same JSON scene format as user creations.
- **Target Audience:** Faceless content creators (high-retention 9:16 backgrounds), visual ASMR / "satisfying" niche pages, and 3D hobbyists who want desktop-grade CGI without desktop software.

---

## 2. The Two Core Pillars

### Pillar A: Modular 3D Kinetic Sandbox
Users build contraptions on a snap-to-grid 3D stage (with optional free-transform) by placing and connecting **Kinetic Parts**:
1. **Actuators (Powered):** Interlocking Gears (auto-mesh tooth ratios), Linear Pistons, Rotating Turntables, Flipping Tiles, Conveyors.
2. **Track & Flow Parts:** Straight/Curved Rails, Ramps, Funnels, Bumpers, Launchers, Portals, and Emitters (Marbles, Cubes, Capsules).
3. **Field Effectors:** Radial Wave, Spiral Vortex, Magnetic Pulse, and Trigger Gates (for procedural foley).
4. **Full Lookdev & Camera Control:**
   - Per-part or global **TSL Procedural Materials** (roughness, metalness, clearcoat, iridescence, frosted glass, ceramic, 2-color gradients).
   - **Lighting Studio:** Swappable HDRI environments, rotatable key light, shadow softness, background studio backdrops.
   - **Camera Rig:** Isometric, Macro Tilt-Shift, Orbit, or Follow-Cam—with keyframeable/looping camera motion.

### Pillar B: The "Autocomplete Loop" Engine
Freeform 3D sandboxes normally break seamless looping. The **Autocomplete Loop** feature solves this mathematically so any user contraption can become a perfect loop in one tap:

1. **Harmonic Kinematic Locking (Actuators & Effectors):**
   - Every powered part (gears, pistons, waves) locks its speed to an **integer harmonic** ($1\times, 2\times, 4\times, \dots$) of the global loop duration $T$.
   - Meshed gears automatically compute valid tooth/RPM ratios so teeth align identically at $t = 0$ and $t = 1$.
2. **Smart Path Closure (Tracks & Emitters):**
   - When a user builds an open-ended path (e.g., an emitter at Point A ending at Point B), tapping **Autocomplete Loop** analyzes the start/end sockets and offers three one-tap closure strategies:
     - **Mechanical Return:** Auto-generates a timed elevator, spiral lift, or return conveyor connecting Point B back to Point A, synchronized to an integer multiple of $T$.
     - **Portal Wrap:** Places linked Entry/Exit portals at Point B and Point A so objects seamlessly teleport across the loop boundary.
     - **Phase-Staggered Stream:** Bakes the deterministic trajectory from A to B (duration $D$), then spawns $N$ identical objects at intervals $T / N$ so Object $k$ seamlessly replaces Object $k-1$ at $t = 0$.
3. **Deterministic Trajectory Baking:**
   - Dynamic elements (e.g., rolling marbles) run through a fast, deterministic headless simulation pass to bake position/rotation keyframes into a normalized lookup table $f(t)$ for $t \in [0, 1)$.
   - Both live preview and offline video export read purely from $f(t)$, guaranteeing zero physics drift and frame-exact loops.

---

## 3. Technical Architecture

| Layer | Technology | Requirements |
| :--- | :--- | :--- |
| **Build & Language** | Vite + TypeScript | Strict TypeScript, touch-friendly mobile-first UI. |
| **3D Engine & Shaders** | Three.js (`three/webgpu` + `three/tsl`) | `WebGPURenderer` with automatic WebGL 2 fallback. All materials written in TSL so they compile to both WGSL and GLSL. |
| **Scene Architecture** | **Serializable `ContraptionGraph` (JSON)** | Every part is a node with transform, socket connections, parameters, and material overrides. Future-proofs the app for v2 WebGPU/WASM XPBD soft-body nodes. |
| **Offline Video Export** | WebCodecs API + `mp4-muxer` | Decouples export from real-time FPS. Steps $t \in [0, 1)$ by exact `1 / fps`, encodes H.264 (`avc1.64002A`) + AAC audio locally, and muxes to MP4 (`fastStart: 'in-memory'`). (`ffmpeg.wasm` fallback for older browsers.) |
| **Procedural Audio** | Web Audio API | Toggleable, frame-accurate foley (clicks, clacks, rolling, thuds) triggered by baked collision/harmonic events. |
| **App Packaging** | PWA + Capacitor (Android first, iOS fast-follow) | 100% local-first (zero backend). User contraptions, custom presets, and demos stored in IndexedDB; assets cached via Service Worker. |

---

## 4. Visual Quality & Cinema-Grade Export Standards
To match or beat AI-generated satisfying loops at zero cloud inference cost, the renderer uses **Dual-Quality Mode**:

- **Preview Mode (Interactive 60fps):** Lightweight shadows and fast post-processing for smooth touch building on mobile.
- **Export Mode (Offline Cinema Quality):** Automatically enables the full Three.js `RenderPipeline` (WebGPU/TSL) with MRT (`output`, `normalView`, `emissive`) during offline frame stepping:
  - **SSAO** for realistic crevice/contact shadows.
  - **Depth of Field (DOF)** for macro/miniature lens realism.
  - **Selective Bloom** on emissive accents.
  - **`ACESFilmicToneMapping`** + subtle vignette/film grain.
  - High-resolution soft shadow maps (2048px+).
- **Surface Realism:** All sandbox parts must use **beveled/chamfered procedural geometry** (never raw sharp primitives) and `MeshPhysicalNodeMaterial` with subtle TSL micro-roughness variation.

---

## 5. Export Specs & Monetization
- **Aspect Ratio:** Strictly **9:16 Vertical** (preview includes a toggleable **TikTok UI & Split-Screen Safe-Zone** HTML overlay, never rendered to the video).
- **Loop Durations:** 3s, 6s, or 10s base loops, plus a **"Repeat Loop to 60s"** export toggle.
- **Monetization (Hybrid):**
  - **Free Tier:** Full Sandbox + Autocomplete Loop access, 720p/30fps export, subtle corner watermark, core parts & studio materials.
  - **Pro ($4.99/mo, $24.99–$29.99/yr, or $49.99 Lifetime):** 1080p/60fps export, no watermark, 60s Repeat Export, and all premium TSL Material Packs, Foley Packs, and advanced part packs.
- **v2 Greenlight (Revenue-Driven):** Once recurring revenue hits the target milestone, add **WebGPU Compute / Rust-WASM XPBD Soft-Body Nodes** (jelly emitters, slicers, squishers) directly into the same `ContraptionGraph`.

---

## 6. Phase 1: Sandbox Core, Autocomplete & Export Spike (CURRENT TASK)

### Goal
Build a working Vite + TypeScript prototype where a user can place/connect modular 3D kinetic parts on a 9:16 stage, click **Autocomplete Loop** to mathematically seal the animation, and export a cinema-grade **1080x1920 @ 60fps MP4** offline.

### Required Folder Structure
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
└── main.ts                    # Mobile-first Sandbox UI (Part Palette, Grid Placement, Inspector, Autocomplete button, Safe-Zone toggle, Export MP4)
```

### Phase 1 Implementation Requirements
1. **`PartRegistry.ts` (MVP Starter Parts):**
   - Implement at least 4 composable, beveled 3D parts with snap sockets: `GearPart`, `TrackSegmentPart`, `MarbleEmitterPart`, and `PortalPart`.
   - Every part exposes a `sampleAt(t: number)` method for deterministic evaluation.
2. **`LoopSolver.ts` (Autocomplete Loop):**
   - Implement `autocompleteLoop(graph: ContraptionGraph, durationSec: number)`:
     - Snaps all actuator frequencies to integer harmonics of `durationSec`.
     - Detects open emitter/track chains and automatically closes them via **Portal Wrap** or **Phase-Staggered Stream** (with **Mechanical Return** stubbed/extensible).
     - Bakes dynamic trajectories into a normalized lookup table `t ∈ [0, 1)` so `t = 0` and `t = 1` are identical.
3. **`SceneShell.ts`:**
   - Initialize `THREE.WebGPURenderer({ antialias: true })` with `RenderPipeline` (SSAO, DOF, Bloom, `ACESFilmicToneMapping`) toggled to full quality during `setExportSize(1080, 1920)`.
   - Include raycasted tap-to-place / select / rotate on the 3D grid.
4. **`OfflineExporter.ts`:**
   - Pause live preview, step `i` from `0` to `totalFrames - 1`, enforce backpressure (`encoder.encodeQueueSize > 5`), capture `new VideoFrame(shell.canvas, ...)`, and **immediately call `frame.close()`**.
5. **`main.ts` (Sandbox UI):**
   - 9:16 viewport with toggleable TikTok Safe-Zone overlay.
   - Bottom drawer for: **Add Part**, **Inspect/Material Lookdev**, **Load Demo**, **Autocomplete Loop** button, and **Export MP4** (720p/1080p, 30/60fps, 1x–10x repeat) with progress bar.

### Phase 1 Acceptance Criteria
- [ ] User can place, rotate, and delete modular beveled 3D parts on the 9:16 stage and customize their TSL materials/colors.
- [ ] Clicking **Autocomplete Loop** turns an open-ended user contraption into a mathematically seamless loop with zero boundary stutter.
- [ ] Loading a JSON demo from `StarterDemos.ts` populates the exact same editable sandbox state.
- [ ] Clicking **Export MP4** renders in Cinema Export mode and downloads a valid, seamlessly looping `1080x1920` H.264 MP4 with no unclosed `VideoFrame` memory leaks.
