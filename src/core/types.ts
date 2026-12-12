import type { Object3D } from 'three';
import type {
  MeshPhysicalNodeMaterial,
  MeshStandardNodeMaterial,
} from 'three/webgpu';

export type QualityMode = 'preview' | 'export';

export type PipelineTier = 'full-cinema' | 'bloom-only' | 'direct';

export type RendererBackendType = 'webgpu' | 'webgl2';

export type PaletteId =
  | 'pastel-studio'
  | 'terracotta-copper'
  | 'dark-industrial'
  | 'mint-ceramic';

export type MaterialRole = 'primary' | 'secondary' | 'accent' | 'glass' | 'stage';

export type MaterialFinish =
  | 'matte-plastic'
  | 'ceramic'
  | 'brushed-metal'
  | 'frosted-glass'
  | 'satin-brass'
  | 'terrazzo-stone';

export interface MaterialConfig {
  color: string;
  secondaryColor?: string;
  finish: MaterialFinish;
  roughness: number;
  metalness: number;
  clearcoat: number;
  clearcoatRoughness: number;
  sheen?: number;
  sheenRoughness?: number;
  speckleColor?: string;
  speckleScale?: number;
  iridescence?: number;
  transmission?: number;
  ior?: number;
  thickness?: number;
  emissive?: string;
  emissiveIntensity?: number;
  microRoughnessScale: number;
  microRoughnessAmount: number;
}

export interface PaletteDefinition {
  id: PaletteId;
  name: string;
  finishVibe: string;
  backdrop: string;
  stageTint: string;
  keyLightColor: string;
  keyLightIntensity: number;
  fillLightColor: string;
  fillLightIntensity: number;
  rimLightColor: string;
  rimLightIntensity: number;
  envIntensity: number;
  bloomStrength: number;
  bloomThreshold: number;
  exposure: number;
  uiTheme: 'light' | 'dark';
  materials: Record<MaterialRole, MaterialConfig>;
}

export interface StudioMaterialSet {
  readonly paletteId: PaletteId;
  readonly materials: {
    primary: MeshPhysicalNodeMaterial;
    secondary: MeshPhysicalNodeMaterial;
    accent: MeshPhysicalNodeMaterial;
    glass: MeshPhysicalNodeMaterial;
    stage: MeshStandardNodeMaterial;
  };
  dispose(): void;
}

export interface LoopModule {
  readonly id: string;
  readonly name: string;
  readonly root: Object3D;
  /**
   * Pure deterministic evaluation for normalized loop phase t ∈ [0, 1).
   * Must satisfy f(0) === f(1) with zero drift across calls.
   */
  update(t: number): void;
  applyPalette(palette: PaletteDefinition, materialSet: StudioMaterialSet): void;
  dispose(): void;
}

export type ExportResolution = '720p' | '1080p';

export type LoopDurationSec = 3 | 6 | 10;

export type ExportFps = 30 | 60;

export type ExportQualityPreset = 'cinema' | 'fast';

export interface StudioMaterialOptions {
  allowTransmission?: boolean;
}

export interface ExportConfig {
  width: number;
  height: number;
  fps: ExportFps;
  durationSec: LoopDurationSec;
  repeatCount: number;
  bitrate?: number;
  qualityPreset?: ExportQualityPreset;
}

export interface ExportProgress {
  phase: 'preparing' | 'rendering' | 'finalizing' | 'done' | 'cancelled' | 'error';
  currentFrame: number;
  totalFrames: number;
  percent: number;
  elapsedMs: number;
  estimatedRemainingMs: number;
  encodeQueueSize: number;
  codec: string;
  lastRenderMs?: number;
  lastCaptureMs?: number;
  lastEncodeMs?: number;
}

export interface ExportResult {
  blob: Blob;
  buffer: ArrayBuffer;
  width: number;
  height: number;
  fps: number;
  totalFrames: number;
  durationSec: number;
  codec: string;
  byteLength: number;
  elapsedMs: number;
}

export interface ExportRenderTarget {
  readonly canvas: HTMLCanvasElement;
  beginExportSession(
    width: number,
    height: number,
    qualityPreset?: ExportQualityPreset,
  ): Promise<void>;
  renderDeterministicFrame(t: number): void;
  endExportSession(): void;
}

/* --- Thread 2: ContraptionGraph JSON Schema --- */

export type PartType = 'gear' | 'track' | 'emitter' | 'portal';

export type TrackVariant = 'straight' | 'curve' | 'ramp';

export type PortalRole = 'entry' | 'exit';

export type PortalChannelId = 'alpha' | 'beta';

export type SocketKind =
  | 'gear-mesh'
  | 'track-port'
  | 'track-in'
  | 'track-out'
  | 'portal-link';

export interface SocketDefinition {
  readonly id: string;
  readonly kind: SocketKind;
  readonly localPosition: readonly [number, number, number];
  readonly localDirection: readonly [number, number, number];
}

export interface MaterialOverride {
  role?: MaterialRole;
  color?: string;
  roughness?: number;
  metalness?: number;
  clearcoat?: number;
  finish?: MaterialFinish;
}

export interface GearParams {
  teeth: 8 | 12 | 16;
  rpmHarmonic: number;
  direction: 1 | -1;
}

export interface TrackParams {
  variant: TrackVariant;
}

export interface EmitterParams {
  marbleCount: number;
  speedHarmonic: number;
}

export interface PortalParams {
  role: PortalRole;
  channelId: PortalChannelId;
}

export type PartParams =
  | GearParams
  | TrackParams
  | EmitterParams
  | PortalParams;

export interface PartNode {
  id: string;
  type: PartType;
  gridPosition: [number, number, number];
  rotationSteps: 0 | 1 | 2 | 3;
  material: MaterialOverride;
  params: PartParams;
}

export interface SocketConnection {
  id: string;
  fromNodeId: string;
  fromSocketId: string;
  toNodeId: string;
  toSocketId: string;
}

export interface AudioTrigger {
  id: string;
  nodeId: string;
  phase: number;
  kind: 'click' | 'clack' | 'roll' | 'portal-whoosh' | 'thud';
  intensity: number;
}

export interface ContraptionGraph {
  version: 1;
  id: string;
  name: string;
  description?: string;
  paletteId: PaletteId;
  durationSec: LoopDurationSec;
  gridSize: number;
  nodes: PartNode[];
  connections: SocketConnection[];
  audioTriggers?: AudioTrigger[];
}

export type PlacementToolId =
  | 'select'
  | 'gear-12'
  | 'gear-8'
  | 'gear-16'
  | 'track-straight'
  | 'track-curve'
  | 'track-ramp'
  | 'emitter'
  | 'portal-entry'
  | 'portal-exit';

