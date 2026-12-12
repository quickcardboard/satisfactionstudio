import './style.css';
import { OfflineExporter } from './core/OfflineExporter.ts';
import { SandboxEngine } from './core/SandboxEngine.ts';
import { SceneShell } from './core/SceneShell.ts';
import type {
  ContraptionGraph,
  EmitterParams,
  ExportFps,
  ExportProgress,
  ExportQualityPreset,
  ExportResolution,
  ExportResult,
  GearParams,
  LoopDurationSec,
  MaterialRole,
  PaletteId,
  PartNode,
  PipelineTier,
  PlacementToolId,
  PortalParams,
  QualityMode,
  RendererBackendType,
} from './core/types.ts';
import {
  cloneContraptionGraph,
  createBlankContraption,
  STARTER_DEMOS,
} from './demos/StarterDemos.ts';
import { PART_CATALOG } from './parts/PartRegistry.ts';
import { TestKineticRig } from './parts/TestKineticRig.ts';
import { STARTER_PALETTE_LIST } from './parts/TSLMaterials.ts';

interface StudioDebugHandle {
  readonly backendType: RendererBackendType;
  readonly isSoftwareRenderer: boolean;
  readonly qualityMode: QualityMode;
  readonly pipelineTier: PipelineTier;
  readonly activeDemoId: string;
  readonly nodeCount: number;
  readonly selectedNodeId: string | null;
  readonly activeTool: PlacementToolId;
  getLastExportResult(): ExportResult | null;
  getGraph(): ContraptionGraph | null;
}

declare global {
  interface Window {
    __STUDIO__?: StudioDebugHandle;
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getPartDisplayName(node: PartNode): string {
  if (node.type === 'gear') {
    return `Gear ${(node.params as GearParams).teeth}T`;
  }
  if (node.type === 'track') {
    const v = (node.params as { variant: string }).variant;
    return `Track ${v[0].toUpperCase()}${v.slice(1)}`;
  }
  if (node.type === 'emitter') {
    return 'Marble Emitter';
  }
  const role = (node.params as PortalParams).role;
  return role === 'entry' ? 'Portal Entry' : 'Portal Exit';
}

function getEffectivePartMaterialValues(
  node: PartNode,
  palette: ReturnType<SceneShell['getPalette']>,
): {
  color: string;
  roughness: number;
  metalness: number;
  clearcoat: number;
} {
  const defaultRole: Exclude<MaterialRole, 'stage'> =
    node.type === 'emitter' ? 'secondary' : 'primary';
  const role = (
    node.material.role && node.material.role !== 'stage'
      ? node.material.role
      : defaultRole
  ) as Exclude<MaterialRole, 'stage'>;
  const base = palette.materials[role];
  return {
    color: node.material.color ?? base.color,
    roughness: node.material.roughness ?? base.roughness,
    metalness: node.material.metalness ?? base.metalness,
    clearcoat: node.material.clearcoat ?? base.clearcoat,
  };
}

function renderShellMarkup(root: HTMLElement): void {
  const paletteCardsHtml = STARTER_PALETTE_LIST.map(
    (p) => `
      <button
        type="button"
        class="palette-card${p.id === 'pastel-studio' ? ' is-active' : ''}"
        id="palette-${p.id}"
        data-palette-id="${p.id}"
      >
        <div class="palette-swatches">
          <span class="swatch-dot" style="background:${p.backdrop}"></span>
          <span class="swatch-dot" style="background:${p.materials.primary.color}"></span>
          <span class="swatch-dot" style="background:${p.materials.secondary.color}"></span>
          <span class="swatch-dot" style="background:${p.materials.accent.color}"></span>
        </div>
        <div class="palette-title">${p.name}</div>
        <div class="palette-sub">${p.finishVibe}</div>
      </button>
    `,
  ).join('');

  const partsStripHtml = PART_CATALOG.map(
    (entry) => `
      <button
        type="button"
        class="part-tool-btn${entry.toolId === 'select' ? ' is-active' : ''}"
        id="tool-${entry.toolId}"
        data-tool-id="${entry.toolId}"
      >
        ${entry.shortLabel}
      </button>
    `,
  ).join('');

  root.innerHTML = `
    <main class="studio-viewport" id="studio-viewport">
      <h1 class="sr-only">Satisfaction Studio — Procedural 3D CGI Loop Sandbox</h1>

      <div class="canvas-stage" id="canvas-stage"></div>

      <div class="safe-zone-overlay" id="safe-zone-overlay" aria-hidden="true">
        <div class="safe-zone-top">
          <span class="safe-zone-label">Following / Search Zone</span>
        </div>
        <div class="safe-zone-frame"></div>
        <div class="safe-zone-right">
          <div class="safe-zone-dot"></div>
          <div class="safe-zone-dot"></div>
          <div class="safe-zone-dot"></div>
          <div class="safe-zone-dot"></div>
        </div>
        <div class="safe-zone-bottom">
          <span class="safe-zone-label">Caption &amp; Audio Safe Margin</span>
        </div>
      </div>

      <header class="top-bar">
        <div class="top-group">
          <div class="glass-pill" role="group" aria-label="Loop Duration">
            <button type="button" class="pill-btn" id="dur-3" data-duration="3">3s</button>
            <button type="button" class="pill-btn is-active" id="dur-6" data-duration="6">6s</button>
            <button type="button" class="pill-btn" id="dur-10" data-duration="10">10s</button>
          </div>
          <button type="button" class="icon-btn" id="btn-demo-menu" aria-expanded="false">
            Demos
          </button>
        </div>

        <div class="top-group">
          <div class="status-badge" id="backend-badge" title="Active Renderer Backend">
            <span class="status-dot"></span>
            <span id="backend-label">INIT</span>
          </div>
          <button type="button" class="icon-btn" id="btn-safe-zone" aria-pressed="false">
            Safe
          </button>
          <button type="button" class="icon-btn btn-primary-top" id="btn-top-export">
            Export
          </button>
        </div>
      </header>

      <div class="demo-popover" id="demo-popover" role="menu" aria-label="Starter Demos">
        <button type="button" class="demo-item is-active" id="demo-portal-relay" data-demo-id="demo-portal-relay">
          <span class="demo-item-title">Portal Relay &amp; Gearworks</span>
          <span class="demo-item-sub">Pastel Studio · 19 parts · Closed portal loop</span>
        </button>
        <button type="button" class="demo-item" id="demo-terracotta-s-track" data-demo-id="demo-terracotta-s-track">
          <span class="demo-item-title">Terracotta S-Track &amp; Gears</span>
          <span class="demo-item-sub">Terracotta &amp; Copper · 17 parts · Arch ramp</span>
        </button>
        <button type="button" class="demo-item" id="demo-empty-stage" data-demo-id="blank-sandbox">
          <span class="demo-item-title">Empty 5&times;5 Stage</span>
          <span class="demo-item-sub">Blank tactile deck for custom builds</span>
        </button>
        <button type="button" class="demo-item" id="demo-chronometer-rig" data-demo-id="chronometer-rig">
          <span class="demo-item-title">Chronometer Rig</span>
          <span class="demo-item-sub">Classic gyroscopic sculpture showcase</span>
        </button>
      </div>

      <section class="bottom-sheet" id="bottom-sheet" aria-label="Studio Controls">
        <div class="action-bar">
          <button type="button" class="transport-btn" id="btn-play-pause" aria-label="Pause Loop">
            &#10074;&#10074;
          </button>

          <div class="scrubber-wrap">
            <div class="scrubber-meta">
              <span id="loop-status-text">6s Seamless Loop</span>
              <span id="phase-readout">t 0.00</span>
            </div>
            <input
              type="range"
              class="range-input"
              id="timeline-scrubber"
              min="0"
              max="1000"
              value="0"
              aria-label="Normalized Loop Phase"
            />
          </div>

          <button type="button" class="history-btn" id="btn-undo" aria-label="Undo" disabled title="Undo">
            &#8630;
          </button>
          <button type="button" class="history-btn" id="btn-redo" aria-label="Redo" disabled title="Redo">
            &#8631;
          </button>

          <button type="button" class="chip-toggle" id="btn-quality-mode" aria-pressed="false">
            FX
          </button>

          <button type="button" class="sheet-chevron" id="btn-sheet-toggle" aria-label="Toggle Drawer">
            &#9662;
          </button>
        </div>

        <div class="sheet-body" id="sheet-body">
          <div class="tab-row" role="tablist">
            <button type="button" class="tab-btn is-active" id="tab-btn-parts" role="tab" aria-selected="true">
              Parts
            </button>
            <button type="button" class="tab-btn" id="tab-btn-lookdev" role="tab" aria-selected="false">
              Lookdev
            </button>
            <button type="button" class="tab-btn" id="tab-btn-export" role="tab" aria-selected="false">
              Export
            </button>
          </div>

          <div class="tab-panel is-active" id="panel-parts" role="tabpanel">
            <div class="parts-strip" role="group" aria-label="Kinetic Parts">
              ${partsStripHtml}
            </div>

            <div class="parts-hint" id="parts-hint">
              Tap a part on the 5&times;5 deck to select, or pick a part above and tap any open cell to place.
            </div>

            <div class="selected-part-bar" id="selected-part-bar">
              <span class="selected-part-info" id="selected-part-label">No part selected</span>
              <div class="selected-part-actions">
                <button type="button" class="mini-action-btn" id="btn-part-param" style="display:none">
                  12T
                </button>
                <button type="button" class="mini-action-btn" id="btn-part-rotate">
                  Rotate 90&deg;
                </button>
                <button type="button" class="mini-action-btn is-danger" id="btn-part-delete">
                  Delete
                </button>
              </div>
            </div>
          </div>

          <div class="tab-panel" id="panel-lookdev" role="tabpanel">
            <div class="palette-grid">
              ${paletteCardsHtml}
            </div>

            <div class="slider-grid">
              <label class="control-field" for="slider-light-angle">
                <span class="control-header">
                  <span>Key Light Orbit</span>
                  <span class="control-val" id="val-light-angle">36&deg;</span>
                </span>
                <input
                  type="range"
                  class="range-input"
                  id="slider-light-angle"
                  min="0"
                  max="360"
                  value="36"
                />
              </label>

              <label class="control-field" for="slider-exposure">
                <span class="control-header">
                  <span>Exposure</span>
                  <span class="control-val" id="val-exposure">1.00</span>
                </span>
                <input
                  type="range"
                  class="range-input"
                  id="slider-exposure"
                  min="75"
                  max="135"
                  value="100"
                />
              </label>
            </div>

            <div class="part-material-section" id="part-material-section">
              <div class="color-override-row">
                <span class="control-header" id="part-material-title">Selected Part Material</span>
                <button type="button" class="mini-action-btn" id="btn-part-mat-reset">
                  Reset
                </button>
              </div>

              <div class="color-override-row">
                <div class="color-swatches-inline">
                  <button type="button" class="color-chip-btn" id="chip-role-primary" data-role-chip="primary" title="Primary Role"></button>
                  <button type="button" class="color-chip-btn" id="chip-role-secondary" data-role-chip="secondary" title="Secondary Role"></button>
                  <button type="button" class="color-chip-btn" id="chip-role-accent" data-role-chip="accent" title="Accent Role"></button>
                  <button type="button" class="color-chip-btn" id="chip-role-glass" data-role-chip="glass" title="Glass / Stone Role"></button>
                </div>
                <input type="color" class="color-input" id="input-part-color" value="#FF9E8A" aria-label="Custom Part Color" />
              </div>

              <div class="slider-grid">
                <label class="control-field" for="slider-part-roughness">
                  <span class="control-header">
                    <span>Roughness</span>
                    <span class="control-val" id="val-part-roughness">0.44</span>
                  </span>
                  <input type="range" class="range-input" id="slider-part-roughness" min="4" max="95" value="44" />
                </label>

                <label class="control-field" for="slider-part-metalness">
                  <span class="control-header">
                    <span>Metalness</span>
                    <span class="control-val" id="val-part-metalness">0.02</span>
                  </span>
                  <input type="range" class="range-input" id="slider-part-metalness" min="0" max="100" value="2" />
                </label>
              </div>

              <label class="control-field" for="slider-part-clearcoat">
                <span class="control-header">
                  <span>Clearcoat</span>
                  <span class="control-val" id="val-part-clearcoat">0.14</span>
                </span>
                <input type="range" class="range-input" id="slider-part-clearcoat" min="0" max="100" value="14" />
              </label>
            </div>
          </div>

          <div class="tab-panel" id="panel-export" role="tabpanel">
            <div class="export-row">
              <div class="control-header">
                <span>Resolution (9:16)</span>
                <span class="control-val" id="export-summary">6s &middot; 360 frames</span>
              </div>
              <div class="segment-group" role="group" aria-label="Export Resolution">
                <button type="button" class="segment-btn" id="select-res-720p" data-res="720p">
                  720&times;1280
                </button>
                <button type="button" class="segment-btn is-active" id="select-res-1080p" data-res="1080p">
                  1080&times;1920
                </button>
              </div>
            </div>

            <div class="slider-grid">
              <div class="export-row">
                <span class="control-header"><span>Frame Rate</span></span>
                <div class="segment-group" role="group" aria-label="Export FPS">
                  <button type="button" class="segment-btn" id="select-fps-30" data-fps="30">30 fps</button>
                  <button type="button" class="segment-btn is-active" id="select-fps-60" data-fps="60">60 fps</button>
                </div>
              </div>

              <div class="export-row">
                <span class="control-header"><span>Repeat Loop</span></span>
                <div class="segment-group" role="group" aria-label="Repeat Count">
                  <button type="button" class="segment-btn is-active" id="select-repeat-1" data-repeat="1">1&times;</button>
                  <button type="button" class="segment-btn" id="select-repeat-2" data-repeat="2">2&times;</button>
                  <button type="button" class="segment-btn" id="select-repeat-5" data-repeat="5">5&times;</button>
                  <button type="button" class="segment-btn" id="select-repeat-10" data-repeat="10">10&times;</button>
                </div>
              </div>
            </div>

            <div class="export-row">
              <div class="control-header">
                <span>Export Quality</span>
                <span class="control-val" id="export-quality-hint">Cinema FX</span>
              </div>
              <div class="segment-group" role="group" aria-label="Export Quality">
                <button type="button" class="segment-btn is-active" id="select-quality-cinema" data-export-quality="cinema">
                  Cinema FX
                </button>
                <button type="button" class="segment-btn" id="select-quality-fast" data-export-quality="fast">
                  Studio Fast
                </button>
              </div>
            </div>

            <button type="button" class="export-action-btn" id="btn-start-export">
              Render &amp; Export MP4
            </button>

            <div class="progress-card" id="export-progress-wrap">
              <div class="progress-head">
                <span id="export-status">Preparing WebCodecs...</span>
                <button type="button" class="cancel-btn" id="btn-cancel-export">Cancel</button>
              </div>
              <div class="progress-track">
                <div class="progress-fill" id="export-progress-bar"></div>
              </div>
              <div class="progress-meta">
                <span id="export-frame-counter">0 / 360</span>
                <span id="export-codec-label">avc1</span>
              </div>
            </div>

            <div class="result-card" id="export-result-card">
              <div class="progress-meta">
                <span id="export-result-meta">1080&times;1920 &middot; 60fps</span>
                <span id="export-result-size">0 MB</span>
              </div>
              <div class="result-actions">
                <a
                  class="result-link"
                  id="btn-download-mp4"
                  href="#"
                  download="satisfaction-loop-1080p60.mp4"
                >
                  Download MP4
                </a>
                <button type="button" class="result-preview-btn" id="btn-toggle-preview">
                  Preview MP4
                </button>
              </div>
              <div class="preview-video-wrap" id="export-preview-wrap">
                <video
                  class="preview-video"
                  id="export-preview-video"
                  controls
                  loop
                  muted
                  playsinline
                ></video>
                <div class="progress-meta video-telemetry" id="export-video-telemetry">
                  Waiting for video metadata...
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <div class="fatal-banner" id="fatal-banner"></div>
    </main>
  `;
}

async function bootstrap(): Promise<void> {
  const appEl = document.getElementById('app');
  if (!appEl) {
    throw new Error('Root #app element not found.');
  }
  renderShellMarkup(appEl);

  const stageEl = document.getElementById('canvas-stage')!;
  const fatalBanner = document.getElementById('fatal-banner')!;

  const initialDemo = STARTER_DEMOS[0];

  let shell: SceneShell;
  try {
    shell = await SceneShell.create(stageEl, initialDemo.paletteId);
  } catch (err) {
    fatalBanner.textContent = `3D Renderer initialization failed: ${
      err instanceof Error ? err.message : String(err)
    }`;
    fatalBanner.classList.add('is-visible');
    throw err;
  }

  shell.setLoopDuration(initialDemo.durationSec);

  let activeDemoId = initialDemo.id;
  let activeSandbox: SandboxEngine | null = null;
  const exporter = new OfflineExporter();

  // State
  let selectedRes: ExportResolution = '1080p';
  let selectedFps: ExportFps = 60;
  let selectedRepeat = 1;
  let selectedExportQuality: ExportQualityPreset = shell.isSoftwareRenderer
    ? 'fast'
    : 'cinema';
  let isExporting = false;
  let exportAbortController: AbortController | null = null;
  let lastExportResult: ExportResult | null = null;
  let lastObjectUrl: string | null = null;

  // DOM Elements
  const studioViewport = document.getElementById('studio-viewport')!;
  const backendLabel = document.getElementById('backend-label')!;
  const safeZoneOverlay = document.getElementById('safe-zone-overlay')!;
  const btnSafeZone = document.getElementById('btn-safe-zone')!;
  const btnTopExport = document.getElementById('btn-top-export')!;
  const btnDemoMenu = document.getElementById('btn-demo-menu')!;
  const demoPopover = document.getElementById('demo-popover')!;
  const bottomSheet = document.getElementById('bottom-sheet')!;
  const btnSheetToggle = document.getElementById('btn-sheet-toggle')!;
  const btnPlayPause = document.getElementById('btn-play-pause')!;
  const btnUndo = document.getElementById('btn-undo') as HTMLButtonElement;
  const btnRedo = document.getElementById('btn-redo') as HTMLButtonElement;
  const timelineScrubber = document.getElementById(
    'timeline-scrubber',
  ) as HTMLInputElement;
  const phaseReadout = document.getElementById('phase-readout')!;
  const loopStatusText = document.getElementById('loop-status-text')!;
  const btnQualityMode = document.getElementById('btn-quality-mode')!;

  const tabBtnParts = document.getElementById('tab-btn-parts')!;
  const tabBtnLookdev = document.getElementById('tab-btn-lookdev')!;
  const tabBtnExport = document.getElementById('tab-btn-export')!;
  const panelParts = document.getElementById('panel-parts')!;
  const panelLookdev = document.getElementById('panel-lookdev')!;
  const panelExport = document.getElementById('panel-export')!;

  const partsHint = document.getElementById('parts-hint')!;
  const selectedPartBar = document.getElementById('selected-part-bar')!;
  const selectedPartLabel = document.getElementById('selected-part-label')!;
  const btnPartParam = document.getElementById('btn-part-param')!;
  const btnPartRotate = document.getElementById('btn-part-rotate')!;
  const btnPartDelete = document.getElementById('btn-part-delete')!;

  const partMaterialSection = document.getElementById('part-material-section')!;
  const partMaterialTitle = document.getElementById('part-material-title')!;
  const btnPartMatReset = document.getElementById('btn-part-mat-reset')!;
  const inputPartColor = document.getElementById(
    'input-part-color',
  ) as HTMLInputElement;
  const sliderPartRoughness = document.getElementById(
    'slider-part-roughness',
  ) as HTMLInputElement;
  const valPartRoughness = document.getElementById('val-part-roughness')!;
  const sliderPartMetalness = document.getElementById(
    'slider-part-metalness',
  ) as HTMLInputElement;
  const valPartMetalness = document.getElementById('val-part-metalness')!;
  const sliderPartClearcoat = document.getElementById(
    'slider-part-clearcoat',
  ) as HTMLInputElement;
  const valPartClearcoat = document.getElementById('val-part-clearcoat')!;

  const sliderLightAngle = document.getElementById(
    'slider-light-angle',
  ) as HTMLInputElement;
  const valLightAngle = document.getElementById('val-light-angle')!;
  const sliderExposure = document.getElementById(
    'slider-exposure',
  ) as HTMLInputElement;
  const valExposure = document.getElementById('val-exposure')!;

  const exportSummary = document.getElementById('export-summary')!;
  const exportQualityHint = document.getElementById('export-quality-hint')!;
  const btnStartExport = document.getElementById(
    'btn-start-export',
  ) as HTMLButtonElement;
  const exportProgressWrap = document.getElementById('export-progress-wrap')!;
  const exportProgressBar = document.getElementById('export-progress-bar')!;
  const exportStatus = document.getElementById('export-status')!;
  const exportFrameCounter = document.getElementById('export-frame-counter')!;
  const exportCodecLabel = document.getElementById('export-codec-label')!;
  const btnCancelExport = document.getElementById('btn-cancel-export')!;
  const exportResultCard = document.getElementById('export-result-card')!;
  const exportResultMeta = document.getElementById('export-result-meta')!;
  const exportResultSize = document.getElementById('export-result-size')!;
  const btnDownloadMp4 = document.getElementById(
    'btn-download-mp4',
  ) as HTMLAnchorElement;
  const btnTogglePreview = document.getElementById('btn-toggle-preview')!;
  const exportPreviewWrap = document.getElementById('export-preview-wrap')!;
  const exportPreviewVideo = document.getElementById(
    'export-preview-video',
  ) as HTMLVideoElement;
  const exportVideoTelemetry = document.getElementById(
    'export-video-telemetry',
  )!;

  const durationButtons = Array.from(
    document.querySelectorAll<HTMLButtonElement>('[data-duration]'),
  );
  const demoButtons = Array.from(
    document.querySelectorAll<HTMLButtonElement>('[data-demo-id]'),
  );
  const partToolButtons = Array.from(
    document.querySelectorAll<HTMLButtonElement>('[data-tool-id]'),
  );
  const paletteCards = Array.from(
    document.querySelectorAll<HTMLButtonElement>('[data-palette-id]'),
  );
  const roleChipButtons = Array.from(
    document.querySelectorAll<HTMLButtonElement>('[data-role-chip]'),
  );
  const resButtons = Array.from(
    document.querySelectorAll<HTMLButtonElement>('[data-res]'),
  );
  const fpsButtons = Array.from(
    document.querySelectorAll<HTMLButtonElement>('[data-fps]'),
  );
  const repeatButtons = Array.from(
    document.querySelectorAll<HTMLButtonElement>('[data-repeat]'),
  );
  const exportQualityButtons = Array.from(
    document.querySelectorAll<HTMLButtonElement>('[data-export-quality]'),
  );

  const syncThemeAndBadge = (): void => {
    const palette = shell.getPalette();
    document.documentElement.setAttribute('data-theme', palette.uiTheme);

    const backendText = shell.backendType === 'webgpu' ? 'WebGPU' : 'WebGL2';
    const qualitySuffix =
      shell.getQualityMode() === 'export'
        ? ` · ${shell.getPipelineTier() === 'full-cinema' ? 'FX' : shell.getPipelineTier()}`
        : '';
    backendLabel.textContent = `${backendText}${qualitySuffix}`;

    studioViewport.setAttribute('data-backend', shell.backendType);
    studioViewport.setAttribute('data-quality', shell.getQualityMode());
    studioViewport.setAttribute('data-pipeline-tier', shell.getPipelineTier());
    studioViewport.setAttribute(
      'data-software-gpu',
      String(shell.isSoftwareRenderer),
    );

    for (const c of paletteCards) {
      c.classList.toggle('is-active', c.dataset.paletteId === palette.id);
    }
    for (const b of durationButtons) {
      b.classList.toggle(
        'is-active',
        Number(b.dataset.duration) === shell.getLoopDurationSec(),
      );
    }
    for (const chip of roleChipButtons) {
      const role = chip.dataset.roleChip as Exclude<MaterialRole, 'stage'>;
      chip.style.background = palette.materials[role].color;
    }

    const isCinema = shell.getQualityMode() === 'export';
    btnQualityMode.classList.toggle('is-active', isCinema);
    btnQualityMode.setAttribute('aria-pressed', String(isCinema));

    const playing = shell.getIsPlaying();
    btnPlayPause.innerHTML = playing ? '&#10074;&#10074;' : '&#9654;';
    btnPlayPause.setAttribute(
      'aria-label',
      playing ? 'Pause Loop' : 'Play Loop',
    );
  };

  const syncSandboxUI = (): void => {
    const sandbox = activeSandbox;
    const nodeCount = sandbox ? sandbox.getGraph().nodes.length : 0;
    const selectedNode = sandbox ? sandbox.getSelectedNode() : null;
    const activeTool = sandbox ? sandbox.getActiveTool() : 'select';

    studioViewport.setAttribute('data-active-demo', activeDemoId);
    studioViewport.setAttribute('data-node-count', String(nodeCount));
    studioViewport.setAttribute(
      'data-selected-node',
      selectedNode ? selectedNode.id : '',
    );
    studioViewport.setAttribute('data-active-tool', activeTool);

    for (const b of demoButtons) {
      b.classList.toggle('is-active', b.dataset.demoId === activeDemoId);
    }

    for (const btn of partToolButtons) {
      btn.classList.toggle('is-active', btn.dataset.toolId === activeTool);
    }

    btnUndo.disabled = !(sandbox && sandbox.canUndo());
    btnRedo.disabled = !(sandbox && sandbox.canRedo());

    if (!sandbox) {
      partsHint.textContent =
        'Chronometer showcase active. Choose a Sandbox Demo from Demos to edit parts.';
      selectedPartBar.classList.remove('is-visible');
      partMaterialSection.classList.remove('is-visible');
      return;
    }

    if (selectedNode) {
      partsHint.style.display = 'none';
      selectedPartBar.classList.add('is-visible');
      const [gx, , gz] = selectedNode.gridPosition;
      selectedPartLabel.textContent = `${getPartDisplayName(selectedNode)} · (${gx}, ${gz}) · ${selectedNode.rotationSteps * 90}°`;

      if (selectedNode.type === 'gear') {
        btnPartParam.style.display = 'inline-flex';
        btnPartParam.textContent = `${(selectedNode.params as GearParams).teeth}T`;
      } else if (selectedNode.type === 'emitter') {
        btnPartParam.style.display = 'inline-flex';
        btnPartParam.textContent = `${(selectedNode.params as EmitterParams).marbleCount} Balls`;
      } else if (selectedNode.type === 'portal') {
        btnPartParam.style.display = 'inline-flex';
        const ch = (selectedNode.params as PortalParams).channelId;
        btnPartParam.textContent = `Ch ${ch === 'alpha' ? 'A' : 'B'}`;
      } else {
        btnPartParam.style.display = 'none';
      }

      // Sync Lookdev material override section
      partMaterialSection.classList.add('is-visible');
      partMaterialTitle.textContent = `${getPartDisplayName(selectedNode)} Material`;
      const eff = getEffectivePartMaterialValues(
        selectedNode,
        shell.getPalette(),
      );
      inputPartColor.value = eff.color;
      sliderPartRoughness.value = String(Math.round(eff.roughness * 100));
      valPartRoughness.textContent = eff.roughness.toFixed(2);
      sliderPartMetalness.value = String(Math.round(eff.metalness * 100));
      valPartMetalness.textContent = eff.metalness.toFixed(2);
      sliderPartClearcoat.value = String(Math.round(eff.clearcoat * 100));
      valPartClearcoat.textContent = eff.clearcoat.toFixed(2);
    } else {
      partsHint.style.display = 'block';
      partsHint.textContent =
        activeTool === 'select'
          ? 'Tap any placed part on the 5×5 deck to select, rotate, or customize.'
          : 'Tap any open cell on the 5×5 deck to place this part.';
      selectedPartBar.classList.remove('is-visible');
      partMaterialSection.classList.remove('is-visible');
    }
  };

  const syncExportQualityUI = (): void => {
    for (const btn of exportQualityButtons) {
      btn.classList.toggle(
        'is-active',
        btn.dataset.exportQuality === selectedExportQuality,
      );
    }
    if (shell.isSoftwareRenderer && selectedExportQuality === 'fast') {
      exportQualityHint.textContent = 'Software GPU · Studio Fast active';
    } else if (selectedExportQuality === 'fast') {
      exportQualityHint.textContent = 'Studio Fast (Direct PBR)';
    } else {
      exportQualityHint.textContent = 'Cinema FX (SSAO + DOF + Bloom)';
    }
  };

  const syncExportSummary = (): void => {
    const durationSec = shell.getLoopDurationSec();
    const totalSec = durationSec * selectedRepeat;
    const totalFrames = totalSec * selectedFps;
    exportSummary.textContent = `${totalSec}s · ${totalFrames} frames`;
    loopStatusText.textContent = `${durationSec}s Seamless Loop`;
  };

  const setActiveTab = (tab: 'parts' | 'lookdev' | 'export'): void => {
    bottomSheet.classList.remove('is-collapsed');
    const isParts = tab === 'parts';
    const isLookdev = tab === 'lookdev';
    const isExport = tab === 'export';

    tabBtnParts.classList.toggle('is-active', isParts);
    tabBtnParts.setAttribute('aria-selected', String(isParts));
    tabBtnLookdev.classList.toggle('is-active', isLookdev);
    tabBtnLookdev.setAttribute('aria-selected', String(isLookdev));
    tabBtnExport.classList.toggle('is-active', isExport);
    tabBtnExport.setAttribute('aria-selected', String(isExport));

    panelParts.classList.toggle('is-active', isParts);
    panelLookdev.classList.toggle('is-active', isLookdev);
    panelExport.classList.toggle('is-active', isExport);
  };

  const activateSandboxGraph = (graph: ContraptionGraph): void => {
    activeDemoId = graph.id;
    shell.setPalette(graph.paletteId);
    shell.setLoopDuration(graph.durationSec);

    if (!activeSandbox) {
      const sandbox = new SandboxEngine(
        graph,
        shell.getPalette(),
        shell.getMaterialSet(),
        { allowTransmission: !shell.isSoftwareRenderer },
      );
      activeSandbox = sandbox;
      sandbox.onChange(() => {
        syncSandboxUI();
        shell.requestRender();
      });
      shell.setLoopModule(sandbox);
      sandbox.attachPointerEvents(shell.canvas, shell.camera);
      shell.frameSubject('sandbox');
    } else {
      activeSandbox.loadGraph(graph, { resetHistory: true });
    }
    syncThemeAndBadge();
    syncSandboxUI();
  };

  const activateChronometerRig = (): void => {
    activeDemoId = 'chronometer-rig';
    activeSandbox = null;
    const rig = new TestKineticRig(shell.getMaterialSet());
    shell.setLoopModule(rig);
    shell.frameSubject('rig');
    syncThemeAndBadge();
    syncSandboxUI();
  };

  // Boot into Demo 1 (Portal Relay & Gearworks)
  activateSandboxGraph(cloneContraptionGraph(initialDemo));

  const onCanvasHoverMove = (): void => {
    if (
      !shell.getIsPlaying() &&
      activeSandbox &&
      activeSandbox.getActiveTool() !== 'select'
    ) {
      shell.requestRender();
    }
  };
  shell.canvas.addEventListener('pointermove', onCanvasHoverMove);

  // Expose lightweight read-only debug handle
  window.__STUDIO__ = {
    get backendType() {
      return shell.backendType;
    },
    get isSoftwareRenderer() {
      return shell.isSoftwareRenderer;
    },
    get qualityMode() {
      return shell.getQualityMode();
    },
    get pipelineTier() {
      return shell.getPipelineTier();
    },
    get activeDemoId() {
      return activeDemoId;
    },
    get nodeCount() {
      return activeSandbox ? activeSandbox.getGraph().nodes.length : 0;
    },
    get selectedNodeId() {
      return activeSandbox ? activeSandbox.getSelectedNodeId() : null;
    },
    get activeTool() {
      return activeSandbox ? activeSandbox.getActiveTool() : 'select';
    },
    getLastExportResult() {
      return lastExportResult;
    },
    getGraph() {
      return activeSandbox ? activeSandbox.getGraph() : null;
    },
  };

  shell.onTimeChange((t) => {
    if (document.activeElement !== timelineScrubber) {
      timelineScrubber.value = String(Math.round(t * 1000));
    }
    phaseReadout.textContent = `t ${t.toFixed(2)}`;
  });

  shell.onStateChange(() => {
    syncThemeAndBadge();
    syncExportSummary();
    syncSandboxUI();
  });

  syncThemeAndBadge();
  syncExportQualityUI();
  syncExportSummary();
  syncSandboxUI();

  // Top bar duration controls
  for (const btn of durationButtons) {
    btn.addEventListener('click', () => {
      const sec = Number(btn.dataset.duration) as LoopDurationSec;
      shell.setLoopDuration(sec);
      if (activeSandbox) {
        activeSandbox.getGraph().durationSec = sec;
      }
      syncThemeAndBadge();
      syncExportSummary();
    });
  }

  // Demos popover menu
  const closeDemoPopover = (): void => {
    demoPopover.classList.remove('is-open');
    btnDemoMenu.setAttribute('aria-expanded', 'false');
    btnDemoMenu.classList.remove('is-active');
  };

  btnDemoMenu.addEventListener('click', (ev) => {
    ev.stopPropagation();
    const isOpen = demoPopover.classList.toggle('is-open');
    btnDemoMenu.setAttribute('aria-expanded', String(isOpen));
    btnDemoMenu.classList.toggle('is-active', isOpen);
  });

  document.addEventListener('click', (ev) => {
    if (
      demoPopover.classList.contains('is-open') &&
      !demoPopover.contains(ev.target as Node) &&
      ev.target !== btnDemoMenu
    ) {
      closeDemoPopover();
    }
  });

  for (const btn of demoButtons) {
    btn.addEventListener('click', () => {
      const id = btn.dataset.demoId;
      closeDemoPopover();
      if (id === 'chronometer-rig') {
        activateChronometerRig();
        return;
      }
      if (id === 'blank-sandbox') {
        activateSandboxGraph(createBlankContraption(shell.getPalette().id));
        setActiveTab('parts');
        return;
      }
      const demo = STARTER_DEMOS.find((d) => d.id === id);
      if (demo) {
        activateSandboxGraph(cloneContraptionGraph(demo));
      }
    });
  }

  btnSafeZone.addEventListener('click', () => {
    const visible = safeZoneOverlay.classList.toggle('is-visible');
    safeZoneOverlay.setAttribute('aria-hidden', String(!visible));
    btnSafeZone.classList.toggle('is-active', visible);
    btnSafeZone.setAttribute('aria-pressed', String(visible));
  });

  btnTopExport.addEventListener('click', () => {
    setActiveTab('export');
  });

  // Bottom sheet & action bar
  btnSheetToggle.addEventListener('click', () => {
    bottomSheet.classList.toggle('is-collapsed');
  });

  btnPlayPause.addEventListener('click', () => {
    shell.togglePlay();
  });

  btnUndo.addEventListener('click', () => {
    activeSandbox?.undo();
  });

  btnRedo.addEventListener('click', () => {
    activeSandbox?.redo();
  });

  timelineScrubber.addEventListener('input', () => {
    shell.pause();
    const t = Number(timelineScrubber.value) / 1000;
    shell.setNormalizedTime(t);
  });

  btnQualityMode.addEventListener('click', () => {
    const next = shell.getQualityMode() === 'preview' ? 'export' : 'preview';
    shell.setQualityMode(next);
  });

  tabBtnParts.addEventListener('click', () => setActiveTab('parts'));
  tabBtnLookdev.addEventListener('click', () => setActiveTab('lookdev'));
  tabBtnExport.addEventListener('click', () => setActiveTab('export'));

  // Parts tab controls
  for (const btn of partToolButtons) {
    btn.addEventListener('click', () => {
      if (!activeSandbox) {
        activateSandboxGraph(createBlankContraption(shell.getPalette().id));
      }
      const toolId = btn.dataset.toolId as PlacementToolId;
      activeSandbox?.setActiveTool(toolId);
    });
  }

  btnPartRotate.addEventListener('click', () => {
    const id = activeSandbox?.getSelectedNodeId();
    if (id) activeSandbox?.rotatePart(id);
  });

  btnPartDelete.addEventListener('click', () => {
    const id = activeSandbox?.getSelectedNodeId();
    if (id) activeSandbox?.removePart(id);
  });

  btnPartParam.addEventListener('click', () => {
    const node = activeSandbox?.getSelectedNode();
    if (!node || !activeSandbox) return;
    if (node.type === 'gear') {
      const teeth = (node.params as GearParams).teeth;
      const nextTeeth: 8 | 12 | 16 =
        teeth === 8 ? 12 : teeth === 12 ? 16 : 8;
      activeSandbox.updatePartParams(node.id, { teeth: nextTeeth });
    } else if (node.type === 'emitter') {
      const count = (node.params as EmitterParams).marbleCount;
      const nextCount = count === 2 ? 4 : count === 4 ? 6 : 2;
      activeSandbox.updatePartParams(node.id, { marbleCount: nextCount });
    } else if (node.type === 'portal') {
      const ch = (node.params as PortalParams).channelId;
      activeSandbox.updatePartParams(node.id, {
        channelId: ch === 'alpha' ? 'beta' : 'alpha',
      });
    }
  });

  // Lookdev palette cards & lighting sliders
  for (const card of paletteCards) {
    card.addEventListener('click', () => {
      const id = card.dataset.paletteId as PaletteId;
      shell.setPalette(id);
    });
  }

  sliderLightAngle.addEventListener('input', () => {
    const deg = Number(sliderLightAngle.value);
    valLightAngle.textContent = `${deg}°`;
    shell.setKeyLightAngle(deg);
  });

  sliderExposure.addEventListener('input', () => {
    const mult = Number(sliderExposure.value) / 100;
    valExposure.textContent = mult.toFixed(2);
    shell.setExposureMultiplier(mult);
  });

  // Per-part Material Override controls
  for (const chip of roleChipButtons) {
    chip.addEventListener('click', () => {
      const node = activeSandbox?.getSelectedNode();
      if (!node || !activeSandbox) return;
      const role = chip.dataset.roleChip as Exclude<MaterialRole, 'stage'>;
      activeSandbox.updatePartMaterial(
        node.id,
        { role, color: undefined },
        true,
      );
    });
  }

  inputPartColor.addEventListener('input', () => {
    const node = activeSandbox?.getSelectedNode();
    if (!node || !activeSandbox) return;
    activeSandbox.updatePartMaterial(
      node.id,
      { color: inputPartColor.value },
      false,
    );
  });

  sliderPartRoughness.addEventListener('input', () => {
    const node = activeSandbox?.getSelectedNode();
    if (!node || !activeSandbox) return;
    const val = Number(sliderPartRoughness.value) / 100;
    valPartRoughness.textContent = val.toFixed(2);
    activeSandbox.updatePartMaterial(node.id, { roughness: val }, false);
  });

  sliderPartMetalness.addEventListener('input', () => {
    const node = activeSandbox?.getSelectedNode();
    if (!node || !activeSandbox) return;
    const val = Number(sliderPartMetalness.value) / 100;
    valPartMetalness.textContent = val.toFixed(2);
    activeSandbox.updatePartMaterial(node.id, { metalness: val }, false);
  });

  sliderPartClearcoat.addEventListener('input', () => {
    const node = activeSandbox?.getSelectedNode();
    if (!node || !activeSandbox) return;
    const val = Number(sliderPartClearcoat.value) / 100;
    valPartClearcoat.textContent = val.toFixed(2);
    activeSandbox.updatePartMaterial(node.id, { clearcoat: val }, false);
  });

  btnPartMatReset.addEventListener('click', () => {
    const id = activeSandbox?.getSelectedNodeId();
    if (id) activeSandbox?.resetPartMaterial(id);
  });

  // Export configuration toggles
  for (const btn of resButtons) {
    btn.addEventListener('click', () => {
      selectedRes = btn.dataset.res as ExportResolution;
      for (const b of resButtons) {
        b.classList.toggle('is-active', b === btn);
      }
    });
  }

  for (const btn of fpsButtons) {
    btn.addEventListener('click', () => {
      selectedFps = Number(btn.dataset.fps) as ExportFps;
      for (const b of fpsButtons) {
        b.classList.toggle('is-active', b === btn);
      }
      syncExportSummary();
    });
  }

  for (const btn of repeatButtons) {
    btn.addEventListener('click', () => {
      selectedRepeat = Number(btn.dataset.repeat);
      for (const b of repeatButtons) {
        b.classList.toggle('is-active', b === btn);
      }
      syncExportSummary();
    });
  }

  for (const btn of exportQualityButtons) {
    btn.addEventListener('click', () => {
      selectedExportQuality = btn.dataset.exportQuality as ExportQualityPreset;
      syncExportQualityUI();
    });
  }

  const updateVideoTelemetry = (): void => {
    if (exportPreviewVideo.error) {
      exportVideoTelemetry.textContent = `Video error code ${exportPreviewVideo.error.code}`;
      exportPreviewVideo.setAttribute(
        'data-video-error',
        String(exportPreviewVideo.error.code),
      );
      return;
    }
    const w = exportPreviewVideo.videoWidth;
    const h = exportPreviewVideo.videoHeight;
    const dur = Number.isFinite(exportPreviewVideo.duration)
      ? exportPreviewVideo.duration.toFixed(2)
      : '0.00';
    const rs = exportPreviewVideo.readyState;

    exportPreviewVideo.setAttribute('data-video-width', String(w));
    exportPreviewVideo.setAttribute('data-video-height', String(h));
    exportPreviewVideo.setAttribute('data-video-duration', dur);
    exportPreviewVideo.setAttribute('data-video-ready-state', String(rs));
    exportVideoTelemetry.textContent = `Video: ${w}×${h} · ${dur}s · readyState ${rs}`;
  };

  exportPreviewVideo.addEventListener('loadedmetadata', updateVideoTelemetry);
  exportPreviewVideo.addEventListener('loadeddata', updateVideoTelemetry);
  exportPreviewVideo.addEventListener('canplay', updateVideoTelemetry);
  exportPreviewVideo.addEventListener('error', updateVideoTelemetry);

  const updateProgressUI = (p: ExportProgress): void => {
    exportProgressBar.style.width = `${p.percent}%`;
    exportFrameCounter.textContent = `${p.currentFrame} / ${p.totalFrames}`;
    exportCodecLabel.textContent =
      p.phase === 'rendering' && p.lastRenderMs !== undefined
        ? `${p.codec} · ${p.lastRenderMs}/${p.lastCaptureMs ?? 0}/${p.lastEncodeMs ?? 0}ms`
        : p.codec;
    const modeLabel =
      selectedExportQuality === 'cinema' ? 'Cinema FX' : 'Studio Fast';

    if (p.phase === 'preparing') {
      exportStatus.textContent = 'Probing H.264 encoder...';
    } else if (p.phase === 'rendering') {
      const etaSec = (p.estimatedRemainingMs / 1000).toFixed(1);
      exportStatus.textContent = `Rendering ${modeLabel} · ${p.percent}% (${etaSec}s left)`;
    } else if (p.phase === 'finalizing') {
      exportStatus.textContent = 'Muxing fast-start MP4...';
    } else if (p.phase === 'done') {
      exportStatus.textContent = `Complete in ${(p.elapsedMs / 1000).toFixed(2)}s`;
    } else if (p.phase === 'cancelled') {
      exportStatus.textContent = 'Export cancelled';
    } else if (p.phase === 'error') {
      exportStatus.textContent = 'Export failed';
    }
  };

  btnStartExport.addEventListener('click', async () => {
    if (isExporting) return;
    isExporting = true;
    btnStartExport.disabled = true;
    exportResultCard.classList.remove('is-visible');
    exportPreviewWrap.classList.remove('is-visible');
    btnTogglePreview.textContent = 'Preview MP4';
    exportVideoTelemetry.textContent = 'Waiting for video metadata...';
    exportProgressWrap.classList.add('is-visible');

    const width = selectedRes === '1080p' ? 1080 : 720;
    const height = selectedRes === '1080p' ? 1920 : 1280;
    const durationSec = shell.getLoopDurationSec();

    exportAbortController = new AbortController();

    try {
      const result = await exporter.exportLoop(
        shell,
        {
          width,
          height,
          fps: selectedFps,
          durationSec,
          repeatCount: selectedRepeat,
          qualityPreset: selectedExportQuality,
        },
        {
          onProgress: updateProgressUI,
          signal: exportAbortController.signal,
        },
      );

      lastExportResult = result;
      if (lastObjectUrl) {
        URL.revokeObjectURL(lastObjectUrl);
      }
      lastObjectUrl = URL.createObjectURL(result.blob);

      exportResultMeta.textContent = `${result.width}×${result.height} · ${result.fps}fps · ${result.codec}`;
      exportResultSize.textContent = `${formatBytes(result.byteLength)} · ${(result.elapsedMs / 1000).toFixed(1)}s`;
      btnDownloadMp4.href = lastObjectUrl;
      btnDownloadMp4.download = `satisfaction-loop-${selectedRes}-${selectedFps}fps.mp4`;
      exportPreviewVideo.src = lastObjectUrl;
      exportPreviewVideo.load();
      exportResultCard.classList.add('is-visible');
    } catch (err) {
      const isAbort =
        err instanceof DOMException && err.name === 'AbortError';
      if (!isAbort) {
        console.error('[Studio Export] Failed:', err);
        exportStatus.textContent = `Error: ${
          err instanceof Error ? err.message : String(err)
        }`;
      }
    } finally {
      isExporting = false;
      btnStartExport.disabled = false;
      exportAbortController = null;
    }
  });

  btnCancelExport.addEventListener('click', () => {
    exportAbortController?.abort();
  });

  btnTogglePreview.addEventListener('click', () => {
    const visible = exportPreviewWrap.classList.toggle('is-visible');
    btnTogglePreview.textContent = visible ? 'Hide Preview' : 'Preview MP4';
    if (visible) {
      updateVideoTelemetry();
      void exportPreviewVideo.play().catch(() => {
        // Ignore autoplay rejection when user interaction is detached
      });
    } else {
      exportPreviewVideo.pause();
    }
  });

  window.addEventListener('beforeunload', () => {
    shell.canvas.removeEventListener('pointermove', onCanvasHoverMove);
    if (lastObjectUrl) {
      URL.revokeObjectURL(lastObjectUrl);
      lastObjectUrl = null;
    }
    shell.dispose();
  });
}

void bootstrap();
