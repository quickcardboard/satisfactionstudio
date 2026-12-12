import {
  ACESFilmicToneMapping,
  BackSide,
  BoxGeometry,
  CircleGeometry,
  Color,
  DirectionalLight,
  HemisphereLight,
  Mesh,
  PCFSoftShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  Vector2,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { dof } from 'three/addons/tsl/display/DepthOfFieldNode.js';
import { film } from 'three/addons/tsl/display/FilmNode.js';
import { ssao } from 'three/addons/tsl/display/SSAONode.js';
import {
  emissive,
  float,
  mrt,
  normalView,
  output,
  pass,
  screenUV,
  smoothstep,
  uniform,
  vec2,
  vec4,
} from 'three/tsl';
import {
  MeshBasicNodeMaterial,
  PMREMGenerator,
  RenderPipeline,
  WebGPURenderer,
  type Node,
} from 'three/webgpu';
import {
  createStudioMaterialSet,
  STARTER_PALETTES,
} from '../parts/TSLMaterials.ts';
import type {
  ExportQualityPreset,
  ExportRenderTarget,
  LoopDurationSec,
  LoopModule,
  PaletteDefinition,
  PaletteId,
  PipelineTier,
  QualityMode,
  RendererBackendType,
  StudioMaterialSet,
} from './types.ts';

interface Disposable {
  dispose(): void;
}

interface ExportRestoreState {
  wasPlaying: boolean;
  qualityMode: QualityMode;
  pixelRatio: number;
  width: number;
  height: number;
  aspect: number;
}

function detectSoftwareWebGLRenderer(
  renderer: WebGPURenderer,
  backendType: RendererBackendType,
): boolean {
  if (backendType !== 'webgl2') return false;
  try {
    const backendGl = (
      renderer.backend as { gl?: WebGL2RenderingContext | null } | undefined
    )?.gl;
    const gl = backendGl ?? renderer.domElement.getContext('webgl2');
    if (!gl) return false;

    const debugExt = gl.getExtension('WEBGL_debug_renderer_info');
    const unmasked = debugExt
      ? String(gl.getParameter(debugExt.UNMASKED_RENDERER_WEBGL) ?? '')
      : '';
    const glRenderer = String(gl.getParameter(gl.RENDERER) ?? '');
    const combined = `${unmasked} ${glRenderer}`;
    return /swiftshader|llvmpipe|software|mesa offscreen|basic render/i.test(
      combined,
    );
  } catch {
    return false;
  }
}

function buildProceduralStudioEnvironment(renderer: WebGPURenderer): {
  texture: Scene['environment'];
  dispose: () => void;
} {
  const envScene = new Scene();
  envScene.background = new Color('#050608');

  const disposables: Disposable[] = [];

  // Deep velvet negative-fill enclosure for crisp specular-to-dark contrast
  const roomGeo = new BoxGeometry(18, 14, 18);
  const roomMat = new MeshBasicNodeMaterial({
    color: '#06070A',
    side: BackSide,
  });
  const roomMesh = new Mesh(roomGeo, roomMat);
  envScene.add(roomMesh);
  disposables.push(roomGeo, roomMat);

  const addSoftbox = (
    w: number,
    h: number,
    colorHex: string,
    intensity: number,
    pos: [number, number, number],
    lookAt: [number, number, number] = [0, 0, 0],
  ): void => {
    const geo = new PlaneGeometry(w, h);
    const mat = new MeshBasicNodeMaterial();
    mat.color = new Color(colorHex).multiplyScalar(intensity);
    const panel = new Mesh(geo, mat);
    panel.position.set(pos[0], pos[1], pos[2]);
    panel.lookAt(lookAt[0], lookAt[1], lookAt[2]);
    envScene.add(panel);
    disposables.push(geo, mat);
  };

  // Overhead narrow warm-white key strip
  addSoftbox(7.5, 2.8, '#FFFBF4', 6.2, [1.2, 6.5, 1.8]);
  // Right-side warm specular ribbon
  addSoftbox(2.4, 7.5, '#FFE8D2', 4.8, [7.4, 2.2, 1.5]);
  // Back-left cool rim ribbon
  addSoftbox(2.6, 7.2, '#D8ECFF', 2.4, [-7.2, 2.6, -2.5]);
  // Warm tabletop bounce card
  addSoftbox(10.0, 10.0, '#E8DFD5', 0.75, [0, -6.2, 0]);

  const pmrem = new PMREMGenerator(renderer);
  const envTarget = pmrem.fromScene(envScene, 0.018);
  pmrem.dispose();
  for (const item of disposables) {
    item.dispose();
  }

  return {
    texture: envTarget.texture,
    dispose: () => {
      envTarget.dispose();
    },
  };
}

export class SceneShell implements ExportRenderTarget {
  public readonly renderer: WebGPURenderer;
  public readonly backendType: RendererBackendType;
  public readonly isSoftwareRenderer: boolean;
  public readonly scene: Scene;
  public readonly camera: PerspectiveCamera;
  public readonly controls: OrbitControls;

  private readonly container: HTMLElement;
  private readonly keyLight: DirectionalLight;
  private readonly fillLight: HemisphereLight;
  private readonly rimLight: DirectionalLight;
  private readonly stageMesh: Mesh;
  private readonly stageGeometry: CircleGeometry;
  private readonly envHandle: { texture: Scene['environment']; dispose: () => void };

  private currentPalette: PaletteDefinition;
  private materialSet: StudioMaterialSet;
  private loopModule: LoopModule | null = null;

  private qualityMode: QualityMode = 'preview';
  private pipelineTier: PipelineTier = 'direct';
  private renderPipeline: RenderPipeline | null = null;
  private pipelineDisposables: Disposable[] = [];

  private readonly bloomStrengthUniform = uniform(0.24);
  private readonly bloomThresholdUniform = uniform(0.85);
  private readonly focusDistanceUniform = uniform(9.0);
  private readonly focalLengthUniform = uniform(7.2);
  private readonly bokehScaleUniform = uniform(1.7);

  private isPlaying = true;
  private loopDurationSec: LoopDurationSec = 3;
  private normalizedTime = 0;
  private lastTickMs: number | null = null;
  private rafId: number | null = null;
  private keyLightAngleDeg = 36;
  private exposureMultiplier = 1.0;

  private readonly resizeObserver: ResizeObserver;
  private readonly viewportSize = new Vector2(1, 1);
  private readonly timeListeners = new Set<(t: number) => void>();
  private readonly stateListeners = new Set<() => void>();
  private exportRestoreState: ExportRestoreState | null = null;
  private needsRender = true;
  private isDisposed = false;

  private constructor(
    container: HTMLElement,
    renderer: WebGPURenderer,
    backendType: RendererBackendType,
    isSoftwareRenderer: boolean,
    initialPaletteId: PaletteId,
  ) {
    this.container = container;
    this.renderer = renderer;
    this.backendType = backendType;
    this.isSoftwareRenderer = isSoftwareRenderer;
    this.currentPalette = STARTER_PALETTES[initialPaletteId];

    this.scene = new Scene();
    this.scene.background = new Color(this.currentPalette.backdrop);

    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = this.currentPalette.exposure;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFSoftShadowMap;

    const canvas = this.renderer.domElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    canvas.style.touchAction = 'none';
    this.container.appendChild(canvas);

    this.envHandle = buildProceduralStudioEnvironment(this.renderer);
    this.scene.environment = this.envHandle.texture;
    this.scene.environmentIntensity = this.currentPalette.envIntensity;

    // 9:16 macro studio framing centered in upper-middle TikTok/Reels safe area
    this.camera = new PerspectiveCamera(36, 9 / 16, 0.2, 70);
    this.camera.position.set(5.2, 11.8, 15.4);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.target.set(0.0, -0.35, 0.45);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.enablePan = false;
    this.controls.minDistance = 4.2;
    this.controls.maxDistance = 26.0;
    this.controls.minPolarAngle = 0.24;
    this.controls.maxPolarAngle = Math.PI * 0.47;
    this.controls.update();

    // 3-point studio lighting rig with crisp raking key shadow
    this.keyLight = new DirectionalLight(
      this.currentPalette.keyLightColor,
      this.currentPalette.keyLightIntensity,
    );
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.keyLight.shadow.camera.left = -4.4;
    this.keyLight.shadow.camera.right = 4.4;
    this.keyLight.shadow.camera.top = 4.4;
    this.keyLight.shadow.camera.bottom = -4.4;
    this.keyLight.shadow.camera.near = 1.0;
    this.keyLight.shadow.camera.far = 24.0;
    this.keyLight.shadow.bias = -0.0003;
    this.keyLight.shadow.normalBias = 0.02;
    this.keyLight.shadow.radius = 2.5;
    this.scene.add(this.keyLight);
    this.scene.add(this.keyLight.target);
    this.keyLight.target.position.set(0, 0.3, 0);
    this.updateKeyLightPosition();

    this.fillLight = new HemisphereLight(
      this.currentPalette.fillLightColor,
      this.currentPalette.stageTint,
      this.currentPalette.fillLightIntensity,
    );
    this.scene.add(this.fillLight);

    this.rimLight = new DirectionalLight(
      this.currentPalette.rimLightColor,
      this.currentPalette.rimLightIntensity,
    );
    this.rimLight.position.set(-5.8, 4.6, -6.4);
    this.scene.add(this.rimLight);

    // Seamless radial studio floor cyclorama
    this.materialSet = createStudioMaterialSet(this.currentPalette, {
      allowTransmission: !this.isSoftwareRenderer,
    });
    this.stageGeometry = new CircleGeometry(9.6, 64);
    this.stageGeometry.rotateX(-Math.PI / 2);
    this.stageMesh = new Mesh(this.stageGeometry, this.materialSet.materials.stage);
    this.stageMesh.position.y = 0;
    this.stageMesh.receiveShadow = true;
    this.stageMesh.castShadow = false;
    this.scene.add(this.stageMesh);

    this.bloomStrengthUniform.value = this.currentPalette.bloomStrength;
    this.bloomThresholdUniform.value = this.currentPalette.bloomThreshold;

    this.syncViewportSize();
    this.resizeObserver = new ResizeObserver(() => {
      if (!this.exportRestoreState) {
        this.syncViewportSize();
      }
    });
    this.resizeObserver.observe(this.container);

    this.startAnimationLoop();
  }

  public static async create(
    container: HTMLElement,
    initialPaletteId: PaletteId = 'pastel-studio',
  ): Promise<SceneShell> {
    let renderer = new WebGPURenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });

    try {
      await renderer.init();
    } catch (webgpuErr) {
      console.warn(
        '[SceneShell] WebGPU init failed, falling back to WebGL 2 backend:',
        webgpuErr,
      );
      try {
        await renderer.dispose();
      } catch {
        // Ignore cleanup failures from partially initialized backend
      }
      renderer = new WebGPURenderer({
        antialias: true,
        alpha: false,
        forceWebGL: true,
      });
      await renderer.init();
    }

    const backendObj = renderer.backend as { isWebGPUBackend?: boolean } | undefined;
    const backendType: RendererBackendType = backendObj?.isWebGPUBackend
      ? 'webgpu'
      : 'webgl2';
    const isSoftwareRenderer = detectSoftwareWebGLRenderer(renderer, backendType);

    if (backendType === 'webgl2' && isSoftwareRenderer) {
      try {
        await renderer.dispose();
      } catch {
        // Ignore cleanup failures before non-MSAA software fallback
      }
      renderer = new WebGPURenderer({
        antialias: false,
        alpha: false,
        forceWebGL: true,
      });
      await renderer.init();
    }

    return new SceneShell(
      container,
      renderer,
      backendType,
      isSoftwareRenderer,
      initialPaletteId,
    );
  }

  public get canvas(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  public requestRender(): void {
    this.needsRender = true;
  }

  public frameSubject(mode: 'sandbox' | 'rig'): void {
    if (mode === 'sandbox') {
      this.camera.position.set(5.2, 11.8, 15.4);
      this.controls.target.set(0.0, -0.35, 0.45);
    } else {
      this.camera.position.set(5.0, 5.8, 7.8);
      this.controls.target.set(0.0, 0.55, 0.0);
    }
    this.controls.update();
    this.requestRender();
    this.renderCurrentFrame();
  }

  public getQualityMode(): QualityMode {
    return this.qualityMode;
  }

  public getPipelineTier(): PipelineTier {
    return this.pipelineTier;
  }

  public getPalette(): PaletteDefinition {
    return this.currentPalette;
  }

  public getMaterialSet(): StudioMaterialSet {
    return this.materialSet;
  }

  public getIsPlaying(): boolean {
    return this.isPlaying;
  }

  public getLoopDurationSec(): LoopDurationSec {
    return this.loopDurationSec;
  }

  public getNormalizedTime(): number {
    return this.normalizedTime;
  }

  public getKeyLightAngleDeg(): number {
    return this.keyLightAngleDeg;
  }

  public getExposureMultiplier(): number {
    return this.exposureMultiplier;
  }

  public onTimeChange(listener: (t: number) => void): () => void {
    this.timeListeners.add(listener);
    return () => {
      this.timeListeners.delete(listener);
    };
  }

  public onStateChange(listener: () => void): () => void {
    this.stateListeners.add(listener);
    return () => {
      this.stateListeners.delete(listener);
    };
  }

  private emitTime(t: number): void {
    for (const listener of this.timeListeners) {
      listener(t);
    }
  }

  private emitState(): void {
    for (const listener of this.stateListeners) {
      listener();
    }
  }

  public setLoopModule(module: LoopModule): void {
    if (this.loopModule) {
      this.scene.remove(this.loopModule.root);
      this.loopModule.dispose();
    }
    this.loopModule = module;
    this.scene.add(module.root);
    module.applyPalette(this.currentPalette, this.materialSet);
    module.update(this.normalizedTime);
    this.renderCurrentFrame();
  }

  public setPalette(paletteId: PaletteId): void {
    const nextPalette = STARTER_PALETTES[paletteId];
    const nextMaterials = createStudioMaterialSet(nextPalette, {
      allowTransmission: !this.isSoftwareRenderer,
    });
    const oldMaterials = this.materialSet;

    this.currentPalette = nextPalette;
    this.materialSet = nextMaterials;

    this.scene.background = new Color(nextPalette.backdrop);
    this.scene.environmentIntensity = nextPalette.envIntensity;

    this.keyLight.color.set(nextPalette.keyLightColor);
    this.keyLight.intensity = nextPalette.keyLightIntensity;
    this.fillLight.color.set(nextPalette.fillLightColor);
    this.fillLight.groundColor.set(nextPalette.stageTint);
    this.fillLight.intensity = nextPalette.fillLightIntensity;
    this.rimLight.color.set(nextPalette.rimLightColor);
    this.rimLight.intensity = nextPalette.rimLightIntensity;

    this.bloomStrengthUniform.value = nextPalette.bloomStrength;
    this.bloomThresholdUniform.value = nextPalette.bloomThreshold;
    this.renderer.toneMappingExposure =
      nextPalette.exposure * this.exposureMultiplier;

    this.stageMesh.material = nextMaterials.materials.stage;

    if (this.loopModule) {
      this.loopModule.applyPalette(nextPalette, nextMaterials);
    }

    oldMaterials.dispose();
    this.renderCurrentFrame();
    this.emitState();
  }

  public setKeyLightAngle(degrees: number): void {
    this.keyLightAngleDeg = ((degrees % 360) + 360) % 360;
    this.updateKeyLightPosition();
    this.renderCurrentFrame();
  }

  public setExposureMultiplier(multiplier: number): void {
    this.exposureMultiplier = Math.max(0.5, Math.min(1.6, multiplier));
    this.renderer.toneMappingExposure =
      this.currentPalette.exposure * this.exposureMultiplier;
    this.renderCurrentFrame();
  }

  public setLoopDuration(durationSec: LoopDurationSec): void {
    this.loopDurationSec = durationSec;
    this.lastTickMs = null;
    this.emitState();
  }

  public setNormalizedTime(t: number): void {
    this.normalizedTime = ((t % 1) + 1) % 1;
    this.loopModule?.update(this.normalizedTime);
    this.renderCurrentFrame();
    this.emitTime(this.normalizedTime);
  }

  public play(): void {
    if (this.isPlaying) return;
    this.isPlaying = true;
    this.lastTickMs = null;
    this.emitState();
  }

  public pause(): void {
    if (!this.isPlaying) return;
    this.isPlaying = false;
    this.lastTickMs = null;
    this.emitState();
  }

  public togglePlay(): boolean {
    if (this.isPlaying) {
      this.pause();
    } else {
      this.play();
    }
    return this.isPlaying;
  }

  public setQualityMode(mode: QualityMode): void {
    if (this.qualityMode === mode) return;
    this.qualityMode = mode;

    const targetShadowSize = mode === 'export' ? 2048 : 1024;
    this.updateShadowMapSize(targetShadowSize);

    if (mode === 'export') {
      this.ensureRenderPipeline('full-cinema');
    } else {
      this.pipelineTier = 'direct';
    }

    this.renderCurrentFrame();
    this.emitState();
  }

  public async beginExportSession(
    width: number,
    height: number,
    qualityPreset: ExportQualityPreset = this.isSoftwareRenderer
      ? 'fast'
      : 'cinema',
  ): Promise<void> {
    if (this.exportRestoreState) {
      throw new Error('An export session is already active.');
    }

    this.exportRestoreState = {
      wasPlaying: this.isPlaying,
      qualityMode: this.qualityMode,
      pixelRatio: this.renderer.getPixelRatio(),
      width: this.viewportSize.x,
      height: this.viewportSize.y,
      aspect: this.camera.aspect,
    };

    this.pause();
    this.controls.enabled = false;

    this.setQualityMode(qualityPreset === 'cinema' ? 'export' : 'preview');
    if (qualityPreset === 'fast' && this.isSoftwareRenderer) {
      this.updateShadowMapSize(512);
    }
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();

    // Warm up render target and shader compilation before frame 0 capture
    this.renderDeterministicFrame(0);
    await Promise.resolve();
  }

  public renderDeterministicFrame(t: number): void {
    const phase = ((t % 1) + 1) % 1;
    this.normalizedTime = phase;
    this.loopModule?.update(phase);
    this.focusDistanceUniform.value = this.camera.position.distanceTo(
      this.controls.target,
    );
    this.renderCurrentFrame();
  }

  public endExportSession(): void {
    const restore = this.exportRestoreState;
    if (!restore) return;
    this.exportRestoreState = null;

    this.renderer.setPixelRatio(restore.pixelRatio);
    this.renderer.setSize(restore.width, restore.height, false);
    this.camera.aspect = restore.aspect;
    this.camera.updateProjectionMatrix();

    this.setQualityMode(restore.qualityMode);
    this.updateShadowMapSize(restore.qualityMode === 'export' ? 2048 : 1024);
    this.controls.enabled = true;
    this.renderCurrentFrame();

    if (restore.wasPlaying) {
      this.play();
    }
  }

  private updateKeyLightPosition(): void {
    const rad = (this.keyLightAngleDeg * Math.PI) / 180;
    const radius = 8.8;
    this.keyLight.position.set(
      Math.cos(rad) * radius,
      5.4,
      Math.sin(rad) * radius,
    );
  }

  private updateShadowMapSize(size: number): void {
    if (
      this.keyLight.shadow.mapSize.x === size &&
      this.keyLight.shadow.mapSize.y === size
    ) {
      return;
    }
    this.keyLight.shadow.mapSize.set(size, size);
    if (this.keyLight.shadow.map) {
      this.keyLight.shadow.map.dispose();
      this.keyLight.shadow.map = null;
    }
    this.keyLight.shadow.needsUpdate = true;
  }

  private syncViewportSize(): void {
    const rect = this.container.getBoundingClientRect();
    const width = Math.max(1, Math.floor(rect.width));
    const height = Math.max(1, Math.floor(rect.height));
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);

    this.viewportSize.set(width, height);
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.needsRender = true;
  }

  private disposeRenderPipeline(): void {
    for (const item of this.pipelineDisposables) {
      item.dispose();
    }
    this.pipelineDisposables = [];
    this.renderPipeline = null;
  }

  private ensureRenderPipeline(tier: 'full-cinema' | 'bloom-only'): void {
    if (this.renderPipeline && this.pipelineTier === tier) {
      return;
    }
    this.disposeRenderPipeline();

    const pipeline = new RenderPipeline(this.renderer);
    pipeline.outputColorTransform = true;

    const scenePass = pass(this.scene, this.camera);
    this.pipelineDisposables.push(scenePass, pipeline);

    if (tier === 'full-cinema') {
      scenePass.setMRT(mrt({ output, normal: normalView, emissive }));

      const scenePassColor = scenePass.getTextureNode('output');
      const scenePassDepth = scenePass.getTextureNode('depth');
      const scenePassNormal = scenePass.getTextureNode('normal');
      const scenePassEmissive = scenePass.getTextureNode('emissive');
      const scenePassViewZ = scenePass.getViewZNode();

      const aoPass = ssao(scenePassDepth, scenePassNormal, this.camera);
      aoPass.resolutionScale = 0.5;
      aoPass.radius.value = 0.62;
      aoPass.intensity.value = 1.35;
      aoPass.samples.value = 10;
      aoPass.bias.value = 0.015;

      const aoLit = vec4(scenePassColor.rgb.mul(aoPass), scenePassColor.a);
      const dofPass = dof(
        aoLit,
        scenePassViewZ,
        this.focusDistanceUniform,
        this.focalLengthUniform,
        this.bokehScaleUniform,
      );
      const bloomPass = bloom(
        scenePassEmissive,
        this.bloomStrengthUniform,
        0.45,
        this.bloomThresholdUniform,
      );

      this.pipelineDisposables.push(aoPass, dofPass, bloomPass);

      const dofColor = dofPass as unknown as Node<'vec4'>;
      const litWithBloom = vec4(
        dofColor.rgb.add(bloomPass.rgb),
        scenePassColor.a,
      );
      const dist = screenUV.sub(vec2(0.5, 0.5)).length();
      const vig = smoothstep(0.88, 0.3, dist).mul(0.09).add(0.91);
      const vignetted = vec4(litWithBloom.rgb.mul(vig), litWithBloom.a);

      pipeline.outputNode = film(vignetted, float(0.015));
    } else {
      const scenePassColor = scenePass.getTextureNode('output');
      const bloomPass = bloom(
        scenePassColor,
        this.bloomStrengthUniform,
        0.4,
        this.bloomThresholdUniform,
      );
      this.pipelineDisposables.push(bloomPass);

      const combined = vec4(
        scenePassColor.rgb.add(bloomPass.rgb),
        scenePassColor.a,
      );
      const dist = screenUV.sub(vec2(0.5, 0.5)).length();
      const vig = smoothstep(0.88, 0.3, dist).mul(0.08).add(0.92);
      pipeline.outputNode = vec4(combined.rgb.mul(vig), combined.a);
    }

    pipeline.needsUpdate = true;
    this.renderPipeline = pipeline;
    this.pipelineTier = tier;
  }

  private renderCurrentFrame(): void {
    if (this.isDisposed) return;
    this.needsRender = false;

    this.focusDistanceUniform.value = this.camera.position.distanceTo(
      this.controls.target,
    );

    if (this.qualityMode === 'export' && this.pipelineTier !== 'direct') {
      if (!this.renderPipeline) {
        this.ensureRenderPipeline('full-cinema');
      }
      if (this.renderPipeline) {
        try {
          this.renderPipeline.render();
          return;
        } catch (err) {
          const failedTier = this.pipelineTier;
          console.warn(
            `[SceneShell] RenderPipeline tier "${failedTier}" failed, falling back:`,
            err,
          );
          if (failedTier === 'full-cinema') {
            try {
              this.ensureRenderPipeline('bloom-only');
              this.renderPipeline?.render();
              this.emitState();
              return;
            } catch (tier2Err) {
              console.warn(
                '[SceneShell] RenderPipeline tier "bloom-only" failed, falling back to direct render:',
                tier2Err,
              );
            }
          }
          this.disposeRenderPipeline();
          this.pipelineTier = 'direct';
          this.emitState();
        }
      }
    }

    this.renderer.render(this.scene, this.camera);
  }

  private startAnimationLoop(): void {
    const tick = (nowMs: number): void => {
      if (this.isDisposed) return;

      const controlsChanged = this.controls.update();

      if (this.isPlaying && !this.exportRestoreState) {
        if (this.lastTickMs !== null) {
          const dtSec = Math.min(0.1, Math.max(0, (nowMs - this.lastTickMs) / 1000));
          this.normalizedTime =
            (this.normalizedTime + dtSec / this.loopDurationSec) % 1;
          this.loopModule?.update(this.normalizedTime);
          this.emitTime(this.normalizedTime);
        } else {
          this.loopModule?.update(this.normalizedTime);
        }
        this.lastTickMs = nowMs;
        this.renderCurrentFrame();
      } else if (!this.exportRestoreState && (controlsChanged || this.needsRender)) {
        this.renderCurrentFrame();
      }

      this.rafId = requestAnimationFrame(tick);
    };

    this.rafId = requestAnimationFrame(tick);
  }

  public dispose(): void {
    if (this.isDisposed) return;
    this.isDisposed = true;

    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }

    this.resizeObserver.disconnect();
    this.controls.dispose();
    this.disposeRenderPipeline();

    if (this.loopModule) {
      this.scene.remove(this.loopModule.root);
      this.loopModule.dispose();
      this.loopModule = null;
    }

    this.stageGeometry.dispose();
    this.materialSet.dispose();
    this.envHandle.dispose();
    this.renderer.dispose();
  }
}
