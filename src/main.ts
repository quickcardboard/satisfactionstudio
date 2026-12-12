import './style.css';
import { OfflineExporter } from './core/OfflineExporter.ts';
import { SceneShell } from './core/SceneShell.ts';
import type {
  ExportFps,
  ExportProgress,
  ExportQualityPreset,
  ExportResolution,
  ExportResult,
  LoopDurationSec,
  PaletteId,
  PipelineTier,
  QualityMode,
  RendererBackendType,
} from './core/types.ts';
import { TestKineticRig } from './parts/TestKineticRig.ts';
import { STARTER_PALETTE_LIST } from './parts/TSLMaterials.ts';

interface StudioDebugHandle {
  readonly backendType: RendererBackendType;
  readonly isSoftwareRenderer: boolean;
  readonly qualityMode: QualityMode;
  readonly pipelineTier: PipelineTier;
  getLastExportResult(): ExportResult | null;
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
            <button type="button" class="pill-btn is-active" id="dur-3" data-duration="3">3s</button>
            <button type="button" class="pill-btn" id="dur-6" data-duration="6">6s</button>
            <button type="button" class="pill-btn" id="dur-10" data-duration="10">10s</button>
          </div>
          <div class="status-badge" id="backend-badge" title="Active Renderer Backend">
            <span class="status-dot"></span>
            <span id="backend-label">INIT</span>
          </div>
        </div>

        <div class="top-group">
          <button type="button" class="icon-btn" id="btn-safe-zone" aria-pressed="false">
            Safe Zone
          </button>
          <button type="button" class="icon-btn btn-primary-top" id="btn-top-export">
            Export MP4
          </button>
        </div>
      </header>

      <section class="bottom-sheet" id="bottom-sheet" aria-label="Studio Controls">
        <div class="action-bar">
          <button type="button" class="transport-btn" id="btn-play-pause" aria-label="Pause Loop">
            &#10074;&#10074;
          </button>

          <div class="scrubber-wrap">
            <div class="scrubber-meta">
              <span id="loop-status-text">3s Seamless Loop</span>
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

          <button type="button" class="chip-toggle" id="btn-quality-mode" aria-pressed="false">
            Cinema FX
          </button>

          <button type="button" class="sheet-chevron" id="btn-sheet-toggle" aria-label="Toggle Drawer">
            &#9662;
          </button>
        </div>

        <div class="sheet-body" id="sheet-body">
          <div class="tab-row" role="tablist">
            <button type="button" class="tab-btn is-active" id="tab-btn-lookdev" role="tab" aria-selected="true">
              Lookdev
            </button>
            <button type="button" class="tab-btn" id="tab-btn-export" role="tab" aria-selected="false">
              Export
            </button>
          </div>

          <div class="tab-panel is-active" id="panel-lookdev" role="tabpanel">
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
          </div>

          <div class="tab-panel" id="panel-export" role="tabpanel">
            <div class="export-row">
              <div class="control-header">
                <span>Resolution (9:16)</span>
                <span class="control-val" id="export-summary">3s &middot; 180 frames</span>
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
                <span id="export-frame-counter">0 / 180</span>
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

  let shell: SceneShell;
  try {
    shell = await SceneShell.create(stageEl, 'pastel-studio');
  } catch (err) {
    fatalBanner.textContent = `3D Renderer initialization failed: ${
      err instanceof Error ? err.message : String(err)
    }`;
    fatalBanner.classList.add('is-visible');
    throw err;
  }

  const rig = new TestKineticRig(shell.getMaterialSet());
  shell.setLoopModule(rig);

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
  const bottomSheet = document.getElementById('bottom-sheet')!;
  const btnSheetToggle = document.getElementById('btn-sheet-toggle')!;
  const btnPlayPause = document.getElementById('btn-play-pause')!;
  const timelineScrubber = document.getElementById(
    'timeline-scrubber',
  ) as HTMLInputElement;
  const phaseReadout = document.getElementById('phase-readout')!;
  const loopStatusText = document.getElementById('loop-status-text')!;
  const btnQualityMode = document.getElementById('btn-quality-mode')!;

  const tabBtnLookdev = document.getElementById('tab-btn-lookdev')!;
  const tabBtnExport = document.getElementById('tab-btn-export')!;
  const panelLookdev = document.getElementById('panel-lookdev')!;
  const panelExport = document.getElementById('panel-export')!;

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
  const paletteCards = Array.from(
    document.querySelectorAll<HTMLButtonElement>('[data-palette-id]'),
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

  const setActiveTab = (tab: 'lookdev' | 'export'): void => {
    bottomSheet.classList.remove('is-collapsed');
    const isLookdev = tab === 'lookdev';
    tabBtnLookdev.classList.toggle('is-active', isLookdev);
    tabBtnLookdev.setAttribute('aria-selected', String(isLookdev));
    tabBtnExport.classList.toggle('is-active', !isLookdev);
    tabBtnExport.setAttribute('aria-selected', String(!isLookdev));
    panelLookdev.classList.toggle('is-active', isLookdev);
    panelExport.classList.toggle('is-active', !isLookdev);
  };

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
    getLastExportResult() {
      return lastExportResult;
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
  });

  syncThemeAndBadge();
  syncExportQualityUI();
  syncExportSummary();

  // Top bar duration controls
  for (const btn of durationButtons) {
    btn.addEventListener('click', () => {
      const sec = Number(btn.dataset.duration) as LoopDurationSec;
      shell.setLoopDuration(sec);
      for (const b of durationButtons) {
        b.classList.toggle('is-active', b === btn);
      }
      syncExportSummary();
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

  timelineScrubber.addEventListener('input', () => {
    shell.pause();
    const t = Number(timelineScrubber.value) / 1000;
    shell.setNormalizedTime(t);
  });

  btnQualityMode.addEventListener('click', () => {
    const next = shell.getQualityMode() === 'preview' ? 'export' : 'preview';
    shell.setQualityMode(next);
  });

  tabBtnLookdev.addEventListener('click', () => setActiveTab('lookdev'));
  tabBtnExport.addEventListener('click', () => setActiveTab('export'));

  // Lookdev palette cards & sliders
  for (const card of paletteCards) {
    card.addEventListener('click', () => {
      const id = card.dataset.paletteId as PaletteId;
      shell.setPalette(id);
      for (const c of paletteCards) {
        c.classList.toggle('is-active', c === card);
      }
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
      exportPreviewVideo.setAttribute('data-video-error', String(exportPreviewVideo.error.code));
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
    const modeLabel = selectedExportQuality === 'cinema' ? 'Cinema FX' : 'Studio Fast';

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
    if (lastObjectUrl) {
      URL.revokeObjectURL(lastObjectUrl);
      lastObjectUrl = null;
    }
    shell.dispose();
  });
}

void bootstrap();
