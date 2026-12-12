import {
  BufferAttribute,
  BufferGeometry,
  ExtrudeGeometry,
  Group,
  LatheGeometry,
  Mesh,
  Path,
  Shape,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  Vector3,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { MeshPhysicalNodeMaterial } from 'three/webgpu';
import { createStudioMaterial } from './TSLMaterials.ts';
import type {
  EmitterParams,
  GearParams,
  MaterialConfig,
  MaterialOverride,
  MaterialRole,
  PaletteDefinition,
  PartNode,
  PartType,
  PlacementToolId,
  PortalParams,
  SocketDefinition,
  SocketKind,
  StudioMaterialOptions,
  StudioMaterialSet,
  TrackParams,
} from '../core/types.ts';

const TAU = Math.PI * 2;

export const GEAR_MODULE = 1 / 12;
export const TRACK_MARBLE_Y = 0.26;
export const SANDBOX_MARBLE_RADIUS = 0.115;

export interface WorldSocket {
  readonly nodeId: string;
  readonly socketId: string;
  readonly kind: SocketKind;
  readonly worldPosition: Vector3;
  readonly worldDirection: Vector3;
}

export interface PathSample {
  position: Vector3;
  tangent: Vector3;
}

export interface PartInstance {
  readonly nodeId: string;
  readonly type: PartType;
  readonly root: Group;
  getWorldSockets(): WorldSocket[];
  update(t: number): void;
  applyPalette(
    palette: PaletteDefinition,
    materialSet: StudioMaterialSet,
    options?: StudioMaterialOptions,
  ): void;
  updateFromNode(
    node: PartNode,
    palette: PaletteDefinition,
    materialSet: StudioMaterialSet,
    options?: StudioMaterialOptions,
  ): void;
  sampleLocalPath?(u: number, reverse?: boolean): PathSample;
  setMeshedKinematics?(
    direction: 1 | -1,
    rpmHarmonic: number,
    phaseOffsetRad: number,
  ): void;
  dispose(): void;
}

export interface PartCatalogEntry {
  readonly toolId: PlacementToolId;
  readonly label: string;
  readonly shortLabel: string;
  readonly partType?: PartType;
}

export const PART_CATALOG: readonly PartCatalogEntry[] = [
  { toolId: 'select', label: 'Select', shortLabel: 'Select' },
  { toolId: 'gear-12', label: 'Gear 12T', shortLabel: 'Gear 12T', partType: 'gear' },
  { toolId: 'gear-8', label: 'Gear 8T', shortLabel: 'Gear 8T', partType: 'gear' },
  { toolId: 'gear-16', label: 'Gear 16T', shortLabel: 'Gear 16T', partType: 'gear' },
  { toolId: 'track-straight', label: 'Straight Track', shortLabel: 'Straight', partType: 'track' },
  { toolId: 'track-curve', label: 'Curve 90°', shortLabel: 'Curve', partType: 'track' },
  { toolId: 'track-ramp', label: 'Arch Ramp', shortLabel: 'Ramp', partType: 'track' },
  { toolId: 'emitter', label: 'Marble Emitter', shortLabel: 'Emitter', partType: 'emitter' },
  { toolId: 'portal-entry', label: 'Portal Entry', shortLabel: 'Portal In', partType: 'portal' },
  { toolId: 'portal-exit', label: 'Portal Exit', shortLabel: 'Portal Out', partType: 'portal' },
];

export function createNodeFromTool(
  id: string,
  toolId: Exclude<PlacementToolId, 'select'>,
  gx: number,
  gz: number,
  rotationSteps: 0 | 1 | 2 | 3 = 0,
): PartNode {
  switch (toolId) {
    case 'gear-12':
      return {
        id,
        type: 'gear',
        gridPosition: [gx, 0, gz],
        rotationSteps,
        material: { role: 'primary' },
        params: { teeth: 12, rpmHarmonic: 2, direction: 1 },
      };
    case 'gear-8':
      return {
        id,
        type: 'gear',
        gridPosition: [gx, 0, gz],
        rotationSteps,
        material: { role: 'secondary' },
        params: { teeth: 8, rpmHarmonic: 3, direction: -1 },
      };
    case 'gear-16':
      return {
        id,
        type: 'gear',
        gridPosition: [gx, 0, gz],
        rotationSteps,
        material: { role: 'accent' },
        params: { teeth: 16, rpmHarmonic: 1, direction: 1 },
      };
    case 'track-straight':
      return {
        id,
        type: 'track',
        gridPosition: [gx, 0, gz],
        rotationSteps,
        material: { role: 'primary' },
        params: { variant: 'straight' },
      };
    case 'track-curve':
      return {
        id,
        type: 'track',
        gridPosition: [gx, 0, gz],
        rotationSteps,
        material: { role: 'primary' },
        params: { variant: 'curve' },
      };
    case 'track-ramp':
      return {
        id,
        type: 'track',
        gridPosition: [gx, 0, gz],
        rotationSteps,
        material: { role: 'secondary' },
        params: { variant: 'ramp' },
      };
    case 'emitter':
      return {
        id,
        type: 'emitter',
        gridPosition: [gx, 0, gz],
        rotationSteps,
        material: { role: 'secondary' },
        params: { marbleCount: 4, speedHarmonic: 1 },
      };
    case 'portal-entry':
      return {
        id,
        type: 'portal',
        gridPosition: [gx, 0, gz],
        rotationSteps,
        material: { role: 'primary' },
        params: { role: 'entry', channelId: 'alpha' },
      };
    case 'portal-exit':
      return {
        id,
        type: 'portal',
        gridPosition: [gx, 0, gz],
        rotationSteps,
        material: { role: 'primary' },
        params: { role: 'exit', channelId: 'alpha' },
      };
  }
}

function tagNodeMeshes(root: Group, nodeId: string): void {
  root.traverse((obj) => {
    obj.userData.nodeId = nodeId;
  });
}

function hasCustomOverride(override: MaterialOverride): boolean {
  return (
    override.color !== undefined ||
    override.roughness !== undefined ||
    override.metalness !== undefined ||
    override.clearcoat !== undefined ||
    override.finish !== undefined
  );
}

function resolveMaterialForNode(
  override: MaterialOverride,
  defaultRole: 'primary' | 'secondary' | 'accent' | 'glass',
  palette: PaletteDefinition,
  materialSet: StudioMaterialSet,
  ownedMaterials: MeshPhysicalNodeMaterial[],
  options?: StudioMaterialOptions,
): MeshPhysicalNodeMaterial {
  const role = (override.role && override.role !== 'stage'
    ? override.role
    : defaultRole) as Exclude<MaterialRole, 'stage'>;

  if (!hasCustomOverride(override)) {
    return materialSet.materials[role];
  }

  const base = palette.materials[role];
  const merged: MaterialConfig = {
    ...base,
    color: override.color ?? base.color,
    secondaryColor: override.color ? undefined : base.secondaryColor,
    roughness: override.roughness ?? base.roughness,
    metalness: override.metalness ?? base.metalness,
    clearcoat: override.clearcoat ?? base.clearcoat,
    finish: override.finish ?? base.finish,
  };
  const customMat = createStudioMaterial(merged, options);
  ownedMaterials.push(customMat);
  return customMat;
}

function disposeOwnedMaterials(list: MeshPhysicalNodeMaterial[]): void {
  for (const mat of list) {
    mat.dispose();
  }
  list.length = 0;
}

function computeWorldSockets(
  node: PartNode,
  defs: readonly SocketDefinition[],
): WorldSocket[] {
  const angle = node.rotationSteps * (Math.PI / 2);
  const cosA = Math.cos(angle);
  const sinA = Math.sin(angle);
  const [gx, gy, gz] = node.gridPosition;

  return defs.map((def) => {
    const [lx, ly, lz] = def.localPosition;
    const [dx, dy, dz] = def.localDirection;

    const wx = gx + lx * cosA + lz * sinA;
    const wy = gy + ly;
    const wz = gz - lx * sinA + lz * cosA;

    const wdx = dx * cosA + dz * sinA;
    const wdy = dy;
    const wdz = -dx * sinA + dz * cosA;

    return {
      nodeId: node.id,
      socketId: def.id,
      kind: def.kind,
      worldPosition: new Vector3(wx, wy, wz),
      worldDirection: new Vector3(wdx, wdy, wdz).normalize(),
    };
  });
}

/* --- Shared Procedural Geometry Builders (100% Beveled) --- */

function createChamferedDiscGeometry(
  radius: number,
  height: number,
  chamfer: number,
): LatheGeometry {
  const c = Math.min(chamfer, radius * 0.4, height * 0.4);
  const pts: Vector2[] = [
    new Vector2(0.0001, 0),
    new Vector2(radius - c, 0),
    new Vector2(radius, c),
    new Vector2(radius, height - c),
    new Vector2(radius - c, height),
    new Vector2(0.0001, height),
  ];
  const geo = new LatheGeometry(pts, 40);
  geo.computeVertexNormals();
  return geo;
}

function createSandboxGearGeometry(teeth: 8 | 12 | 16): ExtrudeGeometry {
  const pitchRadius = (teeth * GEAR_MODULE) / 2;
  const addendum = GEAR_MODULE * 0.72;
  const dedendum = GEAR_MODULE * 0.96;
  const bevelSize = 0.014;
  const outerRadius = Math.max(pitchRadius + addendum - bevelSize * 0.65, 0.14);
  const rootRadius = Math.max(pitchRadius - dedendum - bevelSize * 0.25, 0.12);
  const boreRadius = Math.min(0.11, rootRadius * 0.48);

  const step = TAU / teeth;
  const toothHalfPitch = step * 0.21;
  const flankSlope = step * 0.08;
  const tipHalf = Math.max(toothHalfPitch - flankSlope, step * 0.06);

  const shape = new Shape();
  for (let i = 0; i < teeth; i++) {
    const centerAngle = i * step;
    const a0 = centerAngle - toothHalfPitch - flankSlope;
    const a1 = centerAngle - tipHalf;
    const a2 = centerAngle + tipHalf;
    const a3 = centerAngle + toothHalfPitch + flankSlope;
    const nextValley = (i + 1) * step - toothHalfPitch - flankSlope;

    const p0x = Math.cos(a0) * rootRadius;
    const p0y = Math.sin(a0) * rootRadius;
    if (i === 0) {
      shape.moveTo(p0x, p0y);
    } else {
      shape.lineTo(p0x, p0y);
    }
    shape.lineTo(Math.cos(a1) * outerRadius, Math.sin(a1) * outerRadius);
    shape.absarc(0, 0, outerRadius, a1, a2, false);
    shape.lineTo(Math.cos(a3) * rootRadius, Math.sin(a3) * rootRadius);
    shape.absarc(0, 0, rootRadius, a3, nextValley, false);
  }
  shape.closePath();

  const bore = new Path();
  bore.absarc(0, 0, boreRadius, 0, TAU, true);
  shape.holes.push(bore);

  const geo = new ExtrudeGeometry(shape, {
    depth: 0.11,
    bevelEnabled: true,
    bevelThickness: 0.024,
    bevelSize,
    bevelSegments: 4,
    curveSegments: 6,
  });
  geo.rotateX(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Beveled U-channel cross-section in local (right, up) coordinates relative to marble center Y = 0.
 * Marble radius = 0.115 sits comfortably in a smooth circular groove bottom at up = -0.115.
 */
function buildTrackCrossSectionProfile(): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  const outerHalf = 0.25;
  const innerHalf = 0.132;
  const baseUp = -0.24; // world y = 0.26 - 0.24 = 0.02
  const rimUp = 0.02;   // world y = 0.28
  const bevel = 0.024;

  // Outer perimeter (counter-clockwise)
  pts.push([outerHalf - bevel, baseUp]);
  pts.push([outerHalf, baseUp + bevel]);
  pts.push([outerHalf, rimUp - bevel]);
  pts.push([outerHalf - bevel, rimUp]);
  pts.push([innerHalf + 0.012, rimUp]);

  // Smooth circular U-groove bottom around (0, 0) with radius innerHalf
  const grooveSteps = 12;
  for (let i = 0; i <= grooveSteps; i++) {
    const theta = (i / grooveSteps) * Math.PI;
    const r = Math.cos(theta) * innerHalf;
    const u = -Math.sin(theta) * innerHalf;
    pts.push([r, u]);
  }

  pts.push([-innerHalf - 0.012, rimUp]);
  pts.push([-outerHalf + bevel, rimUp]);
  pts.push([-outerHalf, rimUp - bevel]);
  pts.push([-outerHalf, baseUp + bevel]);
  pts.push([-outerHalf + bevel, baseUp]);

  return pts;
}

const TRACK_PROFILE = buildTrackCrossSectionProfile();

function createSweptTrackGeometry(
  profile: readonly (readonly [number, number])[],
  segments: number,
  evalFrame: (u: number) => { pos: Vector3; right: Vector3; up: Vector3 },
): BufferGeometry {
  const ringCount = profile.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let s = 0; s <= segments; s++) {
    const u = s / segments;
    const { pos, right, up } = evalFrame(u);

    for (let p = 0; p < ringCount; p++) {
      const [rx, ry] = profile[p];
      const vx = pos.x + right.x * rx + up.x * ry;
      const vy = pos.y + right.y * rx + up.y * ry;
      const vz = pos.z + right.z * rx + up.z * ry;
      positions.push(vx, vy, vz);
      uvs.push(p / ringCount, u);
    }
  }

  for (let s = 0; s < segments; s++) {
    const rowA = s * ringCount;
    const rowB = (s + 1) * ringCount;
    for (let p = 0; p < ringCount; p++) {
      const nextP = (p + 1) % ringCount;
      const a = rowA + p;
      const b = rowA + nextP;
      const c = rowB + nextP;
      const d = rowB + p;
      indices.push(a, d, b);
      indices.push(b, d, c);
    }
  }

  // Cap start and end faces cleanly
  const addCap = (ringStartIndex: number, centerPos: Vector3, flip: boolean): void => {
    const centerIdx = positions.length / 3;
    positions.push(centerPos.x, centerPos.y, centerPos.z);
    uvs.push(0.5, flip ? 0 : 1);

    for (let p = 0; p < ringCount; p++) {
      const nextP = (p + 1) % ringCount;
      const v1 = ringStartIndex + p;
      const v2 = ringStartIndex + nextP;
      if (flip) {
        indices.push(centerIdx, v1, v2);
      } else {
        indices.push(centerIdx, v2, v1);
      }
    }
  };

  const startFrame = evalFrame(0);
  const endFrame = evalFrame(1);
  addCap(0, startFrame.pos.clone().addScaledVector(startFrame.up, -0.11), true);
  addCap(
    segments * ringCount,
    endFrame.pos.clone().addScaledVector(endFrame.up, -0.11),
    false,
  );

  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/* --- Part 1: GearPart --- */

const GEAR_SOCKETS: readonly SocketDefinition[] = [
  { id: 'mesh-n', kind: 'gear-mesh', localPosition: [0, 0.22, -0.5], localDirection: [0, 0, -1] },
  { id: 'mesh-s', kind: 'gear-mesh', localPosition: [0, 0.22, 0.5], localDirection: [0, 0, 1] },
  { id: 'mesh-e', kind: 'gear-mesh', localPosition: [0.5, 0.22, 0], localDirection: [1, 0, 0] },
  { id: 'mesh-w', kind: 'gear-mesh', localPosition: [-0.5, 0.22, 0], localDirection: [-1, 0, 0] },
];

class GearPartInstance implements PartInstance {
  public readonly nodeId: string;
  public readonly type = 'gear' as const;
  public readonly root = new Group();

  private node: PartNode;
  private readonly geometries: BufferGeometry[] = [];
  private readonly ownedMaterials: MeshPhysicalNodeMaterial[] = [];

  private readonly basePlateMesh: Mesh;
  private readonly gearWheelGroup = new Group();
  private readonly gearMesh: Mesh;
  private readonly hubMesh: Mesh;
  private readonly indicatorBeadMesh: Mesh;

  private activeDirection: 1 | -1;
  private activeHarmonic: number;
  private phaseOffsetRad = 0;

  constructor(
    node: PartNode,
    palette: PaletteDefinition,
    materialSet: StudioMaterialSet,
    options?: StudioMaterialOptions,
  ) {
    this.nodeId = node.id;
    this.node = node;
    const params = node.params as GearParams;
    this.activeDirection = params.direction;
    this.activeHarmonic = params.rpmHarmonic;

    const baseGeo = createChamferedDiscGeometry(0.29, 0.1, 0.025);
    const gearGeo = createSandboxGearGeometry(params.teeth);
    const hubGeo = createChamferedDiscGeometry(0.14, 0.17, 0.025);
    const beadGeo = new SphereGeometry(0.036, 20, 16);
    this.geometries.push(baseGeo, gearGeo, hubGeo, beadGeo);

    this.basePlateMesh = new Mesh(baseGeo, materialSet.materials.secondary);
    this.basePlateMesh.castShadow = true;
    this.basePlateMesh.receiveShadow = true;

    this.gearWheelGroup.position.y = 0.125;
    this.gearMesh = new Mesh(gearGeo, materialSet.materials.primary);
    this.gearMesh.castShadow = true;
    this.gearMesh.receiveShadow = true;

    this.hubMesh = new Mesh(hubGeo, materialSet.materials.accent);
    this.hubMesh.position.y = 0.02;
    this.hubMesh.castShadow = true;
    this.hubMesh.receiveShadow = true;

    const pitchRadius = (params.teeth * GEAR_MODULE) / 2;
    this.indicatorBeadMesh = new Mesh(beadGeo, materialSet.materials.accent);
    this.indicatorBeadMesh.position.set(pitchRadius * 0.56, 0.16, 0);
    this.indicatorBeadMesh.castShadow = true;
    this.indicatorBeadMesh.receiveShadow = true;

    this.gearWheelGroup.add(this.gearMesh, this.hubMesh, this.indicatorBeadMesh);
    this.root.add(this.basePlateMesh, this.gearWheelGroup);
    tagNodeMeshes(this.root, this.nodeId);

    this.applyNodeTransform();
    this.applyPalette(palette, materialSet, options);
    this.update(0);
  }

  private applyNodeTransform(): void {
    const [gx, gy, gz] = this.node.gridPosition;
    this.root.position.set(gx, gy, gz);
    this.root.rotation.set(0, this.node.rotationSteps * (Math.PI / 2), 0);
  }

  public getWorldSockets(): WorldSocket[] {
    return computeWorldSockets(this.node, GEAR_SOCKETS);
  }

  public setMeshedKinematics(
    direction: 1 | -1,
    rpmHarmonic: number,
    phaseOffsetRad: number,
  ): void {
    this.activeDirection = direction;
    this.activeHarmonic = rpmHarmonic;
    this.phaseOffsetRad = phaseOffsetRad;
  }

  public update(t: number): void {
    const phase = ((t % 1) + 1) % 1;
    this.gearWheelGroup.rotation.y =
      this.activeDirection * this.activeHarmonic * phase * TAU +
      this.phaseOffsetRad;
  }

  public applyPalette(
    palette: PaletteDefinition,
    materialSet: StudioMaterialSet,
    options?: StudioMaterialOptions,
  ): void {
    disposeOwnedMaterials(this.ownedMaterials);
    const primaryMat = resolveMaterialForNode(
      this.node.material,
      'primary',
      palette,
      materialSet,
      this.ownedMaterials,
      options,
    );
    this.gearMesh.material = primaryMat;
    this.basePlateMesh.material = materialSet.materials.secondary;
    this.hubMesh.material = materialSet.materials.accent;
    this.indicatorBeadMesh.material = materialSet.materials.accent;
  }

  public updateFromNode(
    node: PartNode,
    palette: PaletteDefinition,
    materialSet: StudioMaterialSet,
    options?: StudioMaterialOptions,
  ): void {
    const prevTeeth = (this.node.params as GearParams).teeth;
    const nextParams = node.params as GearParams;
    this.node = node;
    this.activeDirection = nextParams.direction;
    this.activeHarmonic = nextParams.rpmHarmonic;

    if (prevTeeth !== nextParams.teeth) {
      const nextGearGeo = createSandboxGearGeometry(nextParams.teeth);
      this.gearMesh.geometry.dispose();
      const idx = this.geometries.indexOf(this.gearMesh.geometry);
      if (idx >= 0) this.geometries[idx] = nextGearGeo;
      this.gearMesh.geometry = nextGearGeo;

      const pitchRadius = (nextParams.teeth * GEAR_MODULE) / 2;
      this.indicatorBeadMesh.position.x = pitchRadius * 0.56;
    }

    this.applyNodeTransform();
    this.applyPalette(palette, materialSet, options);
  }

  public dispose(): void {
    disposeOwnedMaterials(this.ownedMaterials);
    for (const geo of this.geometries) {
      geo.dispose();
    }
    this.geometries.length = 0;
  }
}

/* --- Part 2: TrackSegmentPart (straight | curve | ramp) --- */

const STRAIGHT_SOCKETS: readonly SocketDefinition[] = [
  { id: 'port-a', kind: 'track-port', localPosition: [0, TRACK_MARBLE_Y, -0.5], localDirection: [0, 0, -1] },
  { id: 'port-b', kind: 'track-port', localPosition: [0, TRACK_MARBLE_Y, 0.5], localDirection: [0, 0, 1] },
];

const CURVE_SOCKETS: readonly SocketDefinition[] = [
  { id: 'port-a', kind: 'track-port', localPosition: [0, TRACK_MARBLE_Y, -0.5], localDirection: [0, 0, -1] },
  { id: 'port-b', kind: 'track-port', localPosition: [0.5, TRACK_MARBLE_Y, 0], localDirection: [1, 0, 0] },
];

const RAMP_SOCKETS: readonly SocketDefinition[] = [
  { id: 'in', kind: 'track-in', localPosition: [0, TRACK_MARBLE_Y, -0.5], localDirection: [0, 0, -1] },
  { id: 'out', kind: 'track-out', localPosition: [0, TRACK_MARBLE_Y, 0.5], localDirection: [0, 0, 1] },
];

class TrackSegmentPartInstance implements PartInstance {
  public readonly nodeId: string;
  public readonly type = 'track' as const;
  public readonly root = new Group();

  private node: PartNode;
  private readonly geometries: BufferGeometry[] = [];
  private readonly ownedMaterials: MeshPhysicalNodeMaterial[] = [];
  private readonly bodyMesh: Mesh;
  private readonly accentMeshes: Mesh[] = [];

  constructor(
    node: PartNode,
    palette: PaletteDefinition,
    materialSet: StudioMaterialSet,
    options?: StudioMaterialOptions,
  ) {
    this.nodeId = node.id;
    this.node = node;

    const variant = (node.params as TrackParams).variant;
    const bodyGeo = this.createBodyGeometry(variant);
    this.geometries.push(bodyGeo);

    this.bodyMesh = new Mesh(bodyGeo, materialSet.materials.primary);
    this.bodyMesh.castShadow = true;
    this.bodyMesh.receiveShadow = true;
    this.root.add(this.bodyMesh);

    this.addTrimAccents(variant, materialSet);
    tagNodeMeshes(this.root, this.nodeId);

    this.applyNodeTransform();
    this.applyPalette(palette, materialSet, options);
  }

  private createBodyGeometry(variant: TrackParams['variant']): BufferGeometry {
    if (variant === 'straight') {
      return createSweptTrackGeometry(TRACK_PROFILE, 6, (u) => ({
        pos: new Vector3(0, TRACK_MARBLE_Y, -0.5 + u),
        right: new Vector3(-1, 0, 0),
        up: new Vector3(0, 1, 0),
      }));
    }

    if (variant === 'curve') {
      // 90-degree arc centered at (+0.5, 0, -0.5), radius 0.50:
      // u=0 -> (0, y, -0.5) [port-a], u=1 -> (+0.5, y, 0) [port-b]
      return createSweptTrackGeometry(TRACK_PROFILE, 20, (u) => {
        const angle = Math.PI - u * (Math.PI / 2);
        const cx = 0.5 + 0.5 * Math.cos(angle);
        const cz = -0.5 + 0.5 * Math.sin(angle);
        const radialOut = new Vector3(Math.cos(angle), 0, Math.sin(angle)).normalize();
        return {
          pos: new Vector3(cx, TRACK_MARBLE_Y, cz),
          right: radialOut,
          up: new Vector3(0, 1, 0),
        };
      });
    }

    // Arch ramp: C1 continuous flush entry/exit at TRACK_MARBLE_Y with sculpted crest
    return createSweptTrackGeometry(TRACK_PROFILE, 24, (u) => {
      const arch = 0.5 - 0.5 * Math.cos(u * TAU);
      const y = TRACK_MARBLE_Y + arch * 0.14;
      const dydz = Math.PI * Math.sin(u * TAU) * 0.14;
      const tangent = new Vector3(0, dydz, 1).normalize();
      const right = new Vector3(-1, 0, 0);
      const up = new Vector3().crossVectors(right, tangent).normalize();
      return {
        pos: new Vector3(0, y, -0.5 + u),
        right,
        up,
      };
    });
  }

  private addTrimAccents(
    variant: TrackParams['variant'],
    materialSet: StudioMaterialSet,
  ): void {
    const railGeo = new RoundedBoxGeometry(0.032, 0.038, variant === 'straight' ? 0.88 : 0.94, 2, 0.01);
    if (variant === 'straight') {
      this.geometries.push(railGeo);
      for (const sx of [-0.21, 0.21]) {
        const rail = new Mesh(railGeo, materialSet.materials.accent);
        rail.position.set(sx, TRACK_MARBLE_Y + 0.03, 0);
        rail.castShadow = true;
        rail.receiveShadow = true;
        this.accentMeshes.push(rail);
        this.root.add(rail);
      }
      return;
    }

    if (variant === 'curve') {
      railGeo.dispose();
      const arcRail = new RoundedBoxGeometry(0.04, 0.045, 0.14, 2, 0.012);
      this.geometries.push(arcRail);
      for (let i = 1; i <= 4; i++) {
        const u = i / 5;
        const angle = Math.PI - u * (Math.PI / 2);
        const r = 0.71;
        const px = 0.5 + r * Math.cos(angle);
        const pz = -0.5 + r * Math.sin(angle);
        const stud = new Mesh(arcRail, materialSet.materials.accent);
        stud.position.set(px, TRACK_MARBLE_Y + 0.025, pz);
        stud.rotation.y = -angle;
        stud.castShadow = true;
        stud.receiveShadow = true;
        this.accentMeshes.push(stud);
        this.root.add(stud);
      }
      return;
    }

    // Ramp sculpted support pillars under crest
    railGeo.dispose();
    const pillarGeo = new RoundedBoxGeometry(0.42, 0.15, 0.08, 3, 0.02);
    this.geometries.push(pillarGeo);
    for (const pz of [-0.18, 0, 0.18]) {
      const hOffset = pz === 0 ? 0.09 : 0.06;
      const pillar = new Mesh(pillarGeo, materialSet.materials.accent);
      pillar.position.set(0, hOffset, pz);
      pillar.castShadow = true;
      pillar.receiveShadow = true;
      this.accentMeshes.push(pillar);
      this.root.add(pillar);
    }
  }

  private applyNodeTransform(): void {
    const [gx, gy, gz] = this.node.gridPosition;
    this.root.position.set(gx, gy, gz);
    this.root.rotation.set(0, this.node.rotationSteps * (Math.PI / 2), 0);
  }

  public getWorldSockets(): WorldSocket[] {
    const variant = (this.node.params as TrackParams).variant;
    if (variant === 'straight') return computeWorldSockets(this.node, STRAIGHT_SOCKETS);
    if (variant === 'curve') return computeWorldSockets(this.node, CURVE_SOCKETS);
    return computeWorldSockets(this.node, RAMP_SOCKETS);
  }

  public sampleLocalPath(u: number, reverse = false): PathSample {
    const variant = (this.node.params as TrackParams).variant;
    const s = reverse ? 1 - u : u;

    if (variant === 'straight') {
      return {
        position: new Vector3(0, TRACK_MARBLE_Y, -0.5 + s),
        tangent: new Vector3(0, 0, reverse ? -1 : 1),
      };
    }

    if (variant === 'curve') {
      const angle = Math.PI - s * (Math.PI / 2);
      const pos = new Vector3(
        0.5 + 0.5 * Math.cos(angle),
        TRACK_MARBLE_Y,
        -0.5 + 0.5 * Math.sin(angle),
      );
      const dirSign = reverse ? -1 : 1;
      // d/ds [0.5*cos(PI - s*PI/2), 0.5*sin(PI - s*PI/2)] = [+sin(angle), -cos(angle)] * (PI/2)
      const tangent = new Vector3(
        Math.sin(angle) * dirSign,
        0,
        -Math.cos(angle) * dirSign,
      ).normalize();
      return { position: pos, tangent };
    }

    const arch = 0.5 - 0.5 * Math.cos(s * TAU);
    const y = TRACK_MARBLE_Y + arch * 0.14;
    const dydz = Math.PI * Math.sin(s * TAU) * 0.14;
    const dirSign = reverse ? -1 : 1;
    const tangent = new Vector3(0, dydz * dirSign, dirSign).normalize();
    return {
      position: new Vector3(0, y, -0.5 + s),
      tangent,
    };
  }

  public update(_t: number): void {
    // Static beveled track body
  }

  public applyPalette(
    palette: PaletteDefinition,
    materialSet: StudioMaterialSet,
    options?: StudioMaterialOptions,
  ): void {
    disposeOwnedMaterials(this.ownedMaterials);
    const bodyMat = resolveMaterialForNode(
      this.node.material,
      'primary',
      palette,
      materialSet,
      this.ownedMaterials,
      options,
    );
    this.bodyMesh.material = bodyMat;
    for (const mesh of this.accentMeshes) {
      mesh.material = materialSet.materials.accent;
    }
  }

  public updateFromNode(
    node: PartNode,
    palette: PaletteDefinition,
    materialSet: StudioMaterialSet,
    options?: StudioMaterialOptions,
  ): void {
    this.node = node;
    this.applyNodeTransform();
    this.applyPalette(palette, materialSet, options);
  }

  public dispose(): void {
    disposeOwnedMaterials(this.ownedMaterials);
    for (const geo of this.geometries) {
      geo.dispose();
    }
    this.geometries.length = 0;
  }
}

/* --- Part 3: MarbleEmitterPart --- */

const EMITTER_SOCKETS: readonly SocketDefinition[] = [
  { id: 'out', kind: 'track-out', localPosition: [0, TRACK_MARBLE_Y, 0.5], localDirection: [0, 0, 1] },
];

class MarbleEmitterPartInstance implements PartInstance {
  public readonly nodeId: string;
  public readonly type = 'emitter' as const;
  public readonly root = new Group();

  private node: PartNode;
  private readonly geometries: BufferGeometry[] = [];
  private readonly ownedMaterials: MeshPhysicalNodeMaterial[] = [];

  private readonly housingMesh: Mesh;
  private readonly hopperRingMesh: Mesh;
  private readonly nozzleRingMesh: Mesh;
  private readonly chuteMesh: Mesh;
  private readonly indicatorMarbleMesh: Mesh;

  constructor(
    node: PartNode,
    palette: PaletteDefinition,
    materialSet: StudioMaterialSet,
    options?: StudioMaterialOptions,
  ) {
    this.nodeId = node.id;
    this.node = node;

    const housingGeo = new RoundedBoxGeometry(0.7, 0.44, 0.68, 4, 0.085);
    const hopperGeo = new TorusGeometry(0.2, 0.032, 18, 48);
    hopperGeo.rotateX(Math.PI / 2);
    const nozzleGeo = new TorusGeometry(0.155, 0.034, 18, 48);
    const chuteGeo = createSweptTrackGeometry(TRACK_PROFILE, 3, (u) => ({
      pos: new Vector3(0, TRACK_MARBLE_Y, 0.22 + u * 0.28),
      right: new Vector3(-1, 0, 0),
      up: new Vector3(0, 1, 0),
    }));
    const indicatorGeo = new SphereGeometry(0.105, 24, 18);

    this.geometries.push(housingGeo, hopperGeo, nozzleGeo, chuteGeo, indicatorGeo);

    this.housingMesh = new Mesh(housingGeo, materialSet.materials.secondary);
    this.housingMesh.position.set(0, 0.22, -0.06);
    this.housingMesh.castShadow = true;
    this.housingMesh.receiveShadow = true;

    this.hopperRingMesh = new Mesh(hopperGeo, materialSet.materials.accent);
    this.hopperRingMesh.position.set(0, 0.45, -0.06);
    this.hopperRingMesh.castShadow = true;
    this.hopperRingMesh.receiveShadow = true;

    this.nozzleRingMesh = new Mesh(nozzleGeo, materialSet.materials.accent);
    this.nozzleRingMesh.position.set(0, TRACK_MARBLE_Y, 0.28);
    this.nozzleRingMesh.castShadow = true;
    this.nozzleRingMesh.receiveShadow = true;

    this.chuteMesh = new Mesh(chuteGeo, materialSet.materials.primary);
    this.chuteMesh.castShadow = true;
    this.chuteMesh.receiveShadow = true;

    this.indicatorMarbleMesh = new Mesh(indicatorGeo, materialSet.materials.glass);
    this.indicatorMarbleMesh.position.set(0, 0.51, -0.06);
    this.indicatorMarbleMesh.castShadow = true;
    this.indicatorMarbleMesh.receiveShadow = true;

    this.root.add(
      this.housingMesh,
      this.hopperRingMesh,
      this.nozzleRingMesh,
      this.chuteMesh,
      this.indicatorMarbleMesh,
    );
    tagNodeMeshes(this.root, this.nodeId);

    this.applyNodeTransform();
    this.applyPalette(palette, materialSet, options);
    this.update(0);
  }

  private applyNodeTransform(): void {
    const [gx, gy, gz] = this.node.gridPosition;
    this.root.position.set(gx, gy, gz);
    this.root.rotation.set(0, this.node.rotationSteps * (Math.PI / 2), 0);
  }

  public getWorldSockets(): WorldSocket[] {
    return computeWorldSockets(this.node, EMITTER_SOCKETS);
  }

  public sampleLocalPath(u: number): PathSample {
    return {
      position: new Vector3(0, TRACK_MARBLE_Y, 0.14 + u * 0.36),
      tangent: new Vector3(0, 0, 1),
    };
  }

  public update(t: number): void {
    const params = this.node.params as EmitterParams;
    const count = Math.max(1, params.marbleCount);
    const phase = ((t % 1) + 1) % 1;
    const beat = 0.5 - 0.5 * Math.cos(phase * count * TAU);
    this.indicatorMarbleMesh.position.y = 0.49 + beat * 0.07;
    this.nozzleRingMesh.scale.setScalar(1 + beat * 0.06);
  }

  public applyPalette(
    palette: PaletteDefinition,
    materialSet: StudioMaterialSet,
    options?: StudioMaterialOptions,
  ): void {
    disposeOwnedMaterials(this.ownedMaterials);
    const housingMat = resolveMaterialForNode(
      this.node.material,
      'secondary',
      palette,
      materialSet,
      this.ownedMaterials,
      options,
    );
    this.housingMesh.material = housingMat;
    this.hopperRingMesh.material = materialSet.materials.accent;
    this.nozzleRingMesh.material = materialSet.materials.accent;
    this.chuteMesh.material = materialSet.materials.primary;
    this.indicatorMarbleMesh.material = materialSet.materials.glass;
  }

  public updateFromNode(
    node: PartNode,
    palette: PaletteDefinition,
    materialSet: StudioMaterialSet,
    options?: StudioMaterialOptions,
  ): void {
    this.node = node;
    this.applyNodeTransform();
    this.applyPalette(palette, materialSet, options);
  }

  public dispose(): void {
    disposeOwnedMaterials(this.ownedMaterials);
    for (const geo of this.geometries) {
      geo.dispose();
    }
    this.geometries.length = 0;
  }
}

/* --- Part 4: PortalPart (entry | exit) --- */

const PORTAL_ENTRY_SOCKETS: readonly SocketDefinition[] = [
  { id: 'in', kind: 'track-in', localPosition: [0, TRACK_MARBLE_Y, -0.5], localDirection: [0, 0, -1] },
  { id: 'link', kind: 'portal-link', localPosition: [0, 0.34, 0], localDirection: [0, 0, 1] },
];

const PORTAL_EXIT_SOCKETS: readonly SocketDefinition[] = [
  { id: 'out', kind: 'track-out', localPosition: [0, TRACK_MARBLE_Y, 0.5], localDirection: [0, 0, 1] },
  { id: 'link', kind: 'portal-link', localPosition: [0, 0.34, 0], localDirection: [0, 0, -1] },
];

class PortalPartInstance implements PartInstance {
  public readonly nodeId: string;
  public readonly type = 'portal' as const;
  public readonly root = new Group();

  private node: PartNode;
  private readonly geometries: BufferGeometry[] = [];
  private readonly ownedMaterials: MeshPhysicalNodeMaterial[] = [];

  private readonly padMesh: Mesh;
  private readonly bedMesh: Mesh;
  private readonly archMesh: Mesh;
  private readonly haloMesh: Mesh;
  private readonly spinnerMesh: Mesh;
  private haloMaterial: MeshPhysicalNodeMaterial | null = null;

  constructor(
    node: PartNode,
    palette: PaletteDefinition,
    materialSet: StudioMaterialSet,
    options?: StudioMaterialOptions,
  ) {
    this.nodeId = node.id;
    this.node = node;

    const params = node.params as PortalParams;
    const isEntry = params.role === 'entry';

    const padGeo = new RoundedBoxGeometry(0.76, 0.14, 0.76, 3, 0.04);
    const bedGeo = createSweptTrackGeometry(TRACK_PROFILE, 4, (u) => ({
      pos: new Vector3(0, TRACK_MARBLE_Y, isEntry ? -0.5 + u * 0.5 : u * 0.5),
      right: new Vector3(-1, 0, 0),
      up: new Vector3(0, 1, 0),
    }));
    const archGeo = new TorusGeometry(0.28, 0.052, 20, 56);
    const haloGeo = new TorusGeometry(0.205, 0.02, 16, 48);
    const spinnerGeo = new TorusGeometry(0.35, 0.016, 12, 48);

    this.geometries.push(padGeo, bedGeo, archGeo, haloGeo, spinnerGeo);

    this.padMesh = new Mesh(padGeo, materialSet.materials.secondary);
    this.padMesh.position.set(0, 0.07, 0);
    this.padMesh.castShadow = true;
    this.padMesh.receiveShadow = true;

    this.bedMesh = new Mesh(bedGeo, materialSet.materials.primary);
    this.bedMesh.castShadow = true;
    this.bedMesh.receiveShadow = true;

    this.archMesh = new Mesh(archGeo, materialSet.materials.primary);
    this.archMesh.position.set(0, 0.34, 0);
    this.archMesh.castShadow = true;
    this.archMesh.receiveShadow = true;

    this.haloMesh = new Mesh(haloGeo, materialSet.materials.accent);
    this.haloMesh.position.set(0, 0.34, 0);

    this.spinnerMesh = new Mesh(spinnerGeo, materialSet.materials.accent);
    this.spinnerMesh.position.set(0, 0.34, 0);
    this.spinnerMesh.castShadow = true;

    this.root.add(
      this.padMesh,
      this.bedMesh,
      this.archMesh,
      this.haloMesh,
      this.spinnerMesh,
    );
    tagNodeMeshes(this.root, this.nodeId);

    this.applyNodeTransform();
    this.applyPalette(palette, materialSet, options);
    this.update(0);
  }

  private applyNodeTransform(): void {
    const [gx, gy, gz] = this.node.gridPosition;
    this.root.position.set(gx, gy, gz);
    this.root.rotation.set(0, this.node.rotationSteps * (Math.PI / 2), 0);
  }

  public getWorldSockets(): WorldSocket[] {
    const role = (this.node.params as PortalParams).role;
    return computeWorldSockets(
      this.node,
      role === 'entry' ? PORTAL_ENTRY_SOCKETS : PORTAL_EXIT_SOCKETS,
    );
  }

  public sampleLocalPath(u: number): PathSample {
    const isEntry = (this.node.params as PortalParams).role === 'entry';
    const z = isEntry ? -0.5 + u * 0.5 : u * 0.5;
    const y = isEntry ? TRACK_MARBLE_Y + u * 0.05 : TRACK_MARBLE_Y + (1 - u) * 0.05;
    return {
      position: new Vector3(0, y, z),
      tangent: new Vector3(0, 0, 1),
    };
  }

  public update(t: number): void {
    const phase = ((t % 1) + 1) % 1;
    const isEntry = (this.node.params as PortalParams).role === 'entry';
    this.spinnerMesh.rotation.z = (isEntry ? 1 : -1) * phase * TAU;
    const pulse = 1 + Math.sin(phase * TAU * 2) * 0.04;
    this.haloMesh.scale.setScalar(pulse);
  }

  public applyPalette(
    palette: PaletteDefinition,
    materialSet: StudioMaterialSet,
    options?: StudioMaterialOptions,
  ): void {
    disposeOwnedMaterials(this.ownedMaterials);
    if (this.haloMaterial) {
      this.haloMaterial.dispose();
      this.haloMaterial = null;
    }

    const archMat = resolveMaterialForNode(
      this.node.material,
      'primary',
      palette,
      materialSet,
      this.ownedMaterials,
      options,
    );
    this.archMesh.material = archMat;
    this.bedMesh.material = archMat;
    this.padMesh.material = materialSet.materials.secondary;
    this.spinnerMesh.material = materialSet.materials.accent;

    const channel = (this.node.params as PortalParams).channelId;
    const glowColor = channel === 'alpha' ? '#F59E0B' : '#38BDF8';
    this.haloMaterial = createStudioMaterial(
      {
        color: glowColor,
        finish: 'ceramic',
        roughness: 0.2,
        metalness: 0.1,
        clearcoat: 0.8,
        clearcoatRoughness: 0.1,
        emissive: glowColor,
        emissiveIntensity: 1.35,
        microRoughnessScale: 8.0,
        microRoughnessAmount: 0.02,
      },
      options,
    );
    this.haloMesh.material = this.haloMaterial;
  }

  public updateFromNode(
    node: PartNode,
    palette: PaletteDefinition,
    materialSet: StudioMaterialSet,
    options?: StudioMaterialOptions,
  ): void {
    this.node = node;
    this.applyNodeTransform();
    this.applyPalette(palette, materialSet, options);
  }

  public dispose(): void {
    disposeOwnedMaterials(this.ownedMaterials);
    if (this.haloMaterial) {
      this.haloMaterial.dispose();
      this.haloMaterial = null;
    }
    for (const geo of this.geometries) {
      geo.dispose();
    }
    this.geometries.length = 0;
  }
}

/* --- Factory --- */

export function createPartInstance(
  node: PartNode,
  palette: PaletteDefinition,
  materialSet: StudioMaterialSet,
  options?: StudioMaterialOptions,
): PartInstance {
  switch (node.type) {
    case 'gear':
      return new GearPartInstance(node, palette, materialSet, options);
    case 'track':
      return new TrackSegmentPartInstance(node, palette, materialSet, options);
    case 'emitter':
      return new MarbleEmitterPartInstance(node, palette, materialSet, options);
    case 'portal':
      return new PortalPartInstance(node, palette, materialSet, options);
  }
}
