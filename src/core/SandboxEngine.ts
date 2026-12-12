import {
  ExtrudeGeometry,
  Group,
  InstancedMesh,
  LatheGeometry,
  Mesh,
  Object3D,
  Path,
  Plane,
  Raycaster,
  Shape,
  SphereGeometry,
  Vector2,
  Vector3,
} from 'three';
import type { BufferGeometry, Camera } from 'three';
import { cloneContraptionGraph } from '../demos/StarterDemos.ts';
import {
  createNodeFromTool,
  createPartInstance,
  SANDBOX_MARBLE_RADIUS,
  type PartInstance,
  type WorldSocket,
} from '../parts/PartRegistry.ts';
import type {
  ContraptionGraph,
  EmitterParams,
  GearParams,
  LoopModule,
  MaterialOverride,
  PaletteDefinition,
  PartNode,
  PlacementToolId,
  PortalParams,
  SocketConnection,
  StudioMaterialOptions,
  StudioMaterialSet,
} from './types.ts';

const MAX_HISTORY = 30;
const HALF_GRID = 2; // 5x5 grid: cells [-2, -1, 0, 1, 2]
const DECK_HEIGHT = 0.28;

function gcd(a: number, b: number): number {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return Math.max(1, x);
}

function lcm(a: number, b: number): number {
  return Math.round((Math.abs(a) * Math.abs(b)) / gcd(a, b));
}

interface PathSegment {
  nodeId: string;
  instance: PartInstance;
  reverse: boolean;
  isPortalEntry: boolean;
  isPortalExit: boolean;
  startDist: number;
  length: number;
}

interface MarbleStream {
  segments: PathSegment[];
  totalLength: number;
  isClosedLoop: boolean;
  speedHarmonic: number;
  marbles: Mesh[];
}

function createRoundedSquareOutlineGeometry(
  outerHalf: number,
  outerRadius: number,
  innerHalf: number | null,
  innerRadius: number,
  depth: number,
  bevelSize: number,
  bevelThickness: number,
): ExtrudeGeometry {
  const s = new Shape();
  const r = Math.min(outerRadius, outerHalf * 0.9);
  const inner = outerHalf - r;

  s.moveTo(-inner, -outerHalf);
  s.lineTo(inner, -outerHalf);
  s.absarc(inner, -inner, r, -Math.PI / 2, 0, false);
  s.lineTo(outerHalf, inner);
  s.absarc(inner, inner, r, 0, Math.PI / 2, false);
  s.lineTo(-inner, outerHalf);
  s.absarc(-inner, inner, r, Math.PI / 2, Math.PI, false);
  s.lineTo(-outerHalf, -inner);
  s.absarc(-inner, -inner, r, Math.PI, (Math.PI * 3) / 2, false);

  if (innerHalf !== null) {
    const hole = new Path();
    const hr = Math.min(innerRadius, innerHalf * 0.9);
    const hi = innerHalf - hr;
    hole.moveTo(-hi, -innerHalf);
    hole.absarc(-hi, -hi, hr, (Math.PI * 3) / 2, Math.PI, true);
    hole.lineTo(-innerHalf, hi);
    hole.absarc(-hi, hi, hr, Math.PI, Math.PI / 2, true);
    hole.lineTo(hi, innerHalf);
    hole.absarc(hi, hi, hr, Math.PI / 2, 0, true);
    hole.lineTo(innerHalf, -hi);
    hole.absarc(hi, -hi, hr, 0, -Math.PI / 2, true);
    hole.closePath();
    s.holes.push(hole);
  }

  const geo = new ExtrudeGeometry(s, {
    depth,
    bevelEnabled: true,
    bevelThickness,
    bevelSize,
    bevelSegments: 4,
    curveSegments: 12,
  });
  geo.rotateX(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

function createSocketPadRingGeometry(): LatheGeometry {
  const pts: Vector2[] = [
    new Vector2(0.11, 0),
    new Vector2(0.19, 0),
    new Vector2(0.2, 0.01),
    new Vector2(0.185, 0.02),
    new Vector2(0.125, 0.02),
    new Vector2(0.11, 0.01),
    new Vector2(0.11, 0),
  ];
  const geo = new LatheGeometry(pts, 28);
  geo.computeVertexNormals();
  return geo;
}

interface SocketMatchResult {
  matched: boolean;
  isGear: boolean;
  aToB: boolean;
  bToA: boolean;
}

function matchSockets(a: WorldSocket, b: WorldSocket): SocketMatchResult {
  if (a.nodeId === b.nodeId) {
    return { matched: false, isGear: false, aToB: false, bToA: false };
  }
  if (a.worldPosition.distanceTo(b.worldPosition) > 0.09) {
    return { matched: false, isGear: false, aToB: false, bToA: false };
  }
  if (a.worldDirection.dot(b.worldDirection) > -0.88) {
    return { matched: false, isGear: false, aToB: false, bToA: false };
  }

  if (a.kind === 'gear-mesh' && b.kind === 'gear-mesh') {
    return { matched: true, isGear: true, aToB: true, bToA: true };
  }

  const aToB =
    (a.kind === 'track-out' || a.kind === 'track-port') &&
    (b.kind === 'track-in' || b.kind === 'track-port');
  const bToA =
    (b.kind === 'track-out' || b.kind === 'track-port') &&
    (a.kind === 'track-in' || a.kind === 'track-port');

  return {
    matched: aToB || bToA,
    isGear: false,
    aToB,
    bToA,
  };
}

export class SandboxEngine implements LoopModule {
  public readonly id = 'sandbox-engine';
  public readonly name = 'Procedural Kinetic Sandbox';
  public readonly root = new Group();

  private graph: ContraptionGraph;
  private palette: PaletteDefinition;
  private materialSet: StudioMaterialSet;
  private readonly materialOptions: StudioMaterialOptions;

  private readonly deckGeometries: BufferGeometry[] = [];
  private readonly deckMesh: Mesh;
  private readonly deckRimMesh: Mesh;
  private readonly socketPadsMesh: InstancedMesh;
  private readonly selectionFrameMesh: Mesh;
  private readonly hoverFrameMesh: Mesh;

  private readonly partsGroup = new Group();
  private readonly marblesGroup = new Group();
  private readonly marbleGeo: SphereGeometry;

  private readonly instances = new Map<string, PartInstance>();
  private readonly streams: MarbleStream[] = [];
  private readonly undoStack: ContraptionGraph[] = [];
  private readonly redoStack: ContraptionGraph[] = [];

  private selectedNodeId: string | null = null;
  private activeTool: PlacementToolId = 'select';
  private nextIdCounter = 1;
  private currentPhase = 0;

  private readonly raycaster = new Raycaster();
  private readonly gridPlane = new Plane(new Vector3(0, 1, 0), -DECK_HEIGHT);
  private readonly changeListeners = new Set<() => void>();

  private activeCamera: Camera | null = null;
  private pointerCleanup: (() => void) | null = null;

  constructor(
    initialGraph: ContraptionGraph,
    palette: PaletteDefinition,
    materialSet: StudioMaterialSet,
    materialOptions: StudioMaterialOptions = {},
  ) {
    this.root.name = 'SandboxEngine';
    this.root.position.y = DECK_HEIGHT;
    this.graph = cloneContraptionGraph(initialGraph);
    this.palette = palette;
    this.materialSet = materialSet;
    this.materialOptions = materialOptions;

    // 1. Chamfered 5x5 Studio Plinth Deck (bottom flush at world y=0, top flush at local y=0 / world y=DECK_HEIGHT)
    const deckGeo = createRoundedSquareOutlineGeometry(
      2.66,
      0.34,
      null,
      0,
      0.17,
      0.055,
      0.055,
    );
    deckGeo.translate(0, -0.225, 0);
    this.deckGeometries.push(deckGeo);

    this.deckMesh = new Mesh(deckGeo, materialSet.materials.secondary);
    this.deckMesh.castShadow = true;
    this.deckMesh.receiveShadow = true;
    this.root.add(this.deckMesh);

    // Outer recessed brushed-metal bezel frame around the 5x5 grid
    const rimGeo = createRoundedSquareOutlineGeometry(
      2.62,
      0.3,
      2.48,
      0.2,
      0.018,
      0.012,
      0.012,
    );
    rimGeo.translate(0, -0.008, 0);
    this.deckGeometries.push(rimGeo);

    this.deckRimMesh = new Mesh(rimGeo, materialSet.materials.accent);
    this.deckRimMesh.castShadow = true;
    this.deckRimMesh.receiveShadow = true;
    this.root.add(this.deckRimMesh);

    // 25 beveled circular grid cell socket indicators
    const padGeo = createSocketPadRingGeometry();
    this.deckGeometries.push(padGeo);
    this.socketPadsMesh = new InstancedMesh(
      padGeo,
      materialSet.materials.primary,
      25,
    );
    this.socketPadsMesh.receiveShadow = true;
    const dummy = new Object3D();
    let idx = 0;
    for (let gx = -HALF_GRID; gx <= HALF_GRID; gx++) {
      for (let gz = -HALF_GRID; gz <= HALF_GRID; gz++) {
        dummy.position.set(gx, 0.003, gz);
        dummy.updateMatrix();
        this.socketPadsMesh.setMatrixAt(idx++, dummy.matrix);
      }
    }
    this.socketPadsMesh.instanceMatrix.needsUpdate = true;
    this.root.add(this.socketPadsMesh);

    // Selection & hover cell indicator frames
    const frameGeo = createRoundedSquareOutlineGeometry(
      0.47,
      0.09,
      0.4,
      0.05,
      0.016,
      0.01,
      0.01,
    );
    this.deckGeometries.push(frameGeo);

    this.selectionFrameMesh = new Mesh(frameGeo, materialSet.materials.accent);
    this.selectionFrameMesh.position.y = 0.014;
    this.selectionFrameMesh.visible = false;

    this.hoverFrameMesh = new Mesh(frameGeo, materialSet.materials.primary);
    this.hoverFrameMesh.position.y = 0.012;
    this.hoverFrameMesh.visible = false;

    this.marbleGeo = new SphereGeometry(SANDBOX_MARBLE_RADIUS, 28, 20);
    this.deckGeometries.push(this.marbleGeo);

    this.root.add(
      this.selectionFrameMesh,
      this.hoverFrameMesh,
      this.partsGroup,
      this.marblesGroup,
    );

    this.rebuildAllInstances();
  }

  public onChange(listener: () => void): () => void {
    this.changeListeners.add(listener);
    return () => {
      this.changeListeners.delete(listener);
    };
  }

  private emitChange(): void {
    for (const listener of this.changeListeners) {
      listener();
    }
  }

  public getGraph(): ContraptionGraph {
    return this.graph;
  }

  public getSelectedNodeId(): string | null {
    return this.selectedNodeId;
  }

  public getSelectedNode(): PartNode | null {
    if (!this.selectedNodeId) return null;
    return this.graph.nodes.find((n) => n.id === this.selectedNodeId) ?? null;
  }

  public getActiveTool(): PlacementToolId {
    return this.activeTool;
  }

  public setActiveTool(tool: PlacementToolId): void {
    this.activeTool = tool;
    if (tool === 'select') {
      this.hoverFrameMesh.visible = false;
    }
    this.emitChange();
  }

  public canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  public canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  private pushUndoSnapshot(): void {
    this.undoStack.push(cloneContraptionGraph(this.graph));
    if (this.undoStack.length > MAX_HISTORY) {
      this.undoStack.shift();
    }
    this.redoStack.length = 0;
  }

  public loadGraph(
    nextGraph: ContraptionGraph,
    options?: { resetHistory?: boolean },
  ): void {
    if (options?.resetHistory) {
      this.undoStack.length = 0;
      this.redoStack.length = 0;
    } else {
      this.pushUndoSnapshot();
    }
    this.graph = cloneContraptionGraph(nextGraph);
    this.selectedNodeId = null;
    this.rebuildAllInstances();
    this.emitChange();
  }

  public undo(): boolean {
    const prev = this.undoStack.pop();
    if (!prev) return false;
    this.redoStack.push(cloneContraptionGraph(this.graph));
    this.graph = prev;
    if (
      this.selectedNodeId &&
      !this.graph.nodes.some((n) => n.id === this.selectedNodeId)
    ) {
      this.selectedNodeId = null;
    }
    this.rebuildAllInstances();
    this.emitChange();
    return true;
  }

  public redo(): boolean {
    const next = this.redoStack.pop();
    if (!next) return false;
    this.undoStack.push(cloneContraptionGraph(this.graph));
    this.graph = next;
    if (
      this.selectedNodeId &&
      !this.graph.nodes.some((n) => n.id === this.selectedNodeId)
    ) {
      this.selectedNodeId = null;
    }
    this.rebuildAllInstances();
    this.emitChange();
    return true;
  }

  public selectPart(nodeId: string | null): void {
    this.selectedNodeId = nodeId;
    this.syncSelectionVisual();
    this.emitChange();
  }

  private syncSelectionVisual(): void {
    const node = this.getSelectedNode();
    if (!node) {
      this.selectionFrameMesh.visible = false;
      return;
    }
    this.selectionFrameMesh.position.set(
      node.gridPosition[0],
      0.014,
      node.gridPosition[2],
    );
    this.selectionFrameMesh.visible = true;
  }

  public getNodeAtCell(gx: number, gz: number): PartNode | null {
    return (
      this.graph.nodes.find(
        (n) => n.gridPosition[0] === gx && n.gridPosition[2] === gz,
      ) ?? null
    );
  }

  public addPartAtCell(
    toolId: Exclude<PlacementToolId, 'select'>,
    gx: number,
    gz: number,
  ): PartNode | null {
    if (
      gx < -HALF_GRID ||
      gx > HALF_GRID ||
      gz < -HALF_GRID ||
      gz > HALF_GRID
    ) {
      return null;
    }

    const existing = this.getNodeAtCell(gx, gz);
    if (existing) {
      this.selectPart(existing.id);
      return existing;
    }

    this.pushUndoSnapshot();
    const id = `u-${Date.now().toString(36)}-${this.nextIdCounter++}`;
    const node = createNodeFromTool(id, toolId, gx, gz, 0);
    this.graph.nodes.push(node);

    const instance = createPartInstance(
      node,
      this.palette,
      this.materialSet,
      this.materialOptions,
    );
    this.instances.set(node.id, instance);
    this.partsGroup.add(instance.root);

    this.selectedNodeId = node.id;
    this.hoverFrameMesh.visible = false;
    this.rebuildConnectionsAndPaths();
    this.syncSelectionVisual();
    this.update(this.currentPhase);
    this.emitChange();
    return node;
  }

  public rotatePart(nodeId: string): boolean {
    const node = this.graph.nodes.find((n) => n.id === nodeId);
    const instance = this.instances.get(nodeId);
    if (!node || !instance) return false;

    this.pushUndoSnapshot();
    node.rotationSteps = ((node.rotationSteps + 1) % 4) as 0 | 1 | 2 | 3;
    instance.updateFromNode(
      node,
      this.palette,
      this.materialSet,
      this.materialOptions,
    );
    this.rebuildConnectionsAndPaths();
    this.update(this.currentPhase);
    this.emitChange();
    return true;
  }

  public removePart(nodeId: string): boolean {
    const idx = this.graph.nodes.findIndex((n) => n.id === nodeId);
    if (idx < 0) return false;

    this.pushUndoSnapshot();
    this.graph.nodes.splice(idx, 1);

    const instance = this.instances.get(nodeId);
    if (instance) {
      this.partsGroup.remove(instance.root);
      instance.dispose();
      this.instances.delete(nodeId);
    }

    if (this.selectedNodeId === nodeId) {
      this.selectedNodeId = null;
    }

    this.rebuildConnectionsAndPaths();
    this.syncSelectionVisual();
    this.update(this.currentPhase);
    this.emitChange();
    return true;
  }

  public updatePartMaterial(
    nodeId: string,
    patch: Partial<MaterialOverride>,
    recordHistory = true,
  ): boolean {
    const node = this.graph.nodes.find((n) => n.id === nodeId);
    const instance = this.instances.get(nodeId);
    if (!node || !instance) return false;

    if (recordHistory) {
      this.pushUndoSnapshot();
    }
    node.material = { ...node.material, ...patch };
    instance.updateFromNode(
      node,
      this.palette,
      this.materialSet,
      this.materialOptions,
    );
    this.emitChange();
    return true;
  }

  public resetPartMaterial(nodeId: string): boolean {
    const node = this.graph.nodes.find((n) => n.id === nodeId);
    const instance = this.instances.get(nodeId);
    if (!node || !instance) return false;

    this.pushUndoSnapshot();
    node.material = { role: node.material.role ?? 'primary' };
    instance.updateFromNode(
      node,
      this.palette,
      this.materialSet,
      this.materialOptions,
    );
    this.emitChange();
    return true;
  }

  public updatePartParams(
    nodeId: string,
    patch: Partial<GearParams> | Partial<EmitterParams> | Partial<PortalParams>,
  ): boolean {
    const node = this.graph.nodes.find((n) => n.id === nodeId);
    const instance = this.instances.get(nodeId);
    if (!node || !instance) return false;

    this.pushUndoSnapshot();
    node.params = { ...node.params, ...patch } as PartNode['params'];
    instance.updateFromNode(
      node,
      this.palette,
      this.materialSet,
      this.materialOptions,
    );
    this.rebuildConnectionsAndPaths();
    this.update(this.currentPhase);
    this.emitChange();
    return true;
  }

  private clearAllInstances(): void {
    for (const instance of this.instances.values()) {
      this.partsGroup.remove(instance.root);
      instance.dispose();
    }
    this.instances.clear();
  }

  private clearMarbleStreams(): void {
    for (const stream of this.streams) {
      for (const marble of stream.marbles) {
        this.marblesGroup.remove(marble);
      }
    }
    this.streams.length = 0;
  }

  private rebuildAllInstances(): void {
    this.clearAllInstances();
    for (const node of this.graph.nodes) {
      const instance = createPartInstance(
        node,
        this.palette,
        this.materialSet,
        this.materialOptions,
      );
      this.instances.set(node.id, instance);
      this.partsGroup.add(instance.root);
    }
    this.rebuildConnectionsAndPaths();
    this.syncSelectionVisual();
    this.update(this.currentPhase);
  }

  private rebuildConnectionsAndPaths(): void {
    const connections: SocketConnection[] = [];
    const allSockets: WorldSocket[] = [];
    for (const inst of this.instances.values()) {
      allSockets.push(...inst.getWorldSockets());
    }

    // 1. Discover physical socket connections
    const trackNextMap = new Map<string, WorldSocket[]>();
    const gearNeighbors = new Map<string, string[]>();

    for (let i = 0; i < allSockets.length; i++) {
      const a = allSockets[i];
      for (let j = i + 1; j < allSockets.length; j++) {
        const b = allSockets[j];
        const match = matchSockets(a, b);
        if (!match.matched) continue;

        if (match.isGear) {
          connections.push({
            id: `c-${a.nodeId}-${a.socketId}-${b.nodeId}-${b.socketId}`,
            fromNodeId: a.nodeId,
            fromSocketId: a.socketId,
            toNodeId: b.nodeId,
            toSocketId: b.socketId,
          });

          const listA = gearNeighbors.get(a.nodeId) ?? [];
          if (!listA.includes(b.nodeId)) listA.push(b.nodeId);
          gearNeighbors.set(a.nodeId, listA);

          const listB = gearNeighbors.get(b.nodeId) ?? [];
          if (!listB.includes(a.nodeId)) listB.push(a.nodeId);
          gearNeighbors.set(b.nodeId, listB);
        } else {
          const fromSock = match.aToB ? a : b;
          const toSock = match.aToB ? b : a;
          connections.push({
            id: `c-${fromSock.nodeId}-${fromSock.socketId}-${toSock.nodeId}-${toSock.socketId}`,
            fromNodeId: fromSock.nodeId,
            fromSocketId: fromSock.socketId,
            toNodeId: toSock.nodeId,
            toSocketId: toSock.socketId,
          });

          if (match.aToB) {
            const listA = trackNextMap.get(`${a.nodeId}:${a.socketId}`) ?? [];
            listA.push(b);
            trackNextMap.set(`${a.nodeId}:${a.socketId}`, listA);
          }
          if (match.bToA) {
            const listB = trackNextMap.get(`${b.nodeId}:${b.socketId}`) ?? [];
            listB.push(a);
            trackNextMap.set(`${b.nodeId}:${b.socketId}`, listB);
          }
        }
      }
    }

    // 2. Link Portal Entry -> Portal Exit per channel
    const portalExitsByChannel = new Map<string, PartNode[]>();
    for (const node of this.graph.nodes) {
      if (node.type === 'portal') {
        const p = node.params as PortalParams;
        if (p.role === 'exit') {
          const list = portalExitsByChannel.get(p.channelId) ?? [];
          list.push(node);
          portalExitsByChannel.set(p.channelId, list);
        }
      }
    }
    const portalWarpMap = new Map<string, PartNode>();
    for (const node of this.graph.nodes) {
      if (node.type === 'portal') {
        const p = node.params as PortalParams;
        if (p.role === 'entry') {
          const exits = portalExitsByChannel.get(p.channelId);
          if (exits && exits.length > 0) {
            portalWarpMap.set(node.id, exits[0]);
            connections.push({
              id: `p-${node.id}-${exits[0].id}`,
              fromNodeId: node.id,
              fromSocketId: 'link',
              toNodeId: exits[0].id,
              toSocketId: 'link',
            });
          }
        }
      }
    }

    this.graph.connections = connections;

    // 3. BFS gear meshing with tooth-ratio speeds and valley phase offsets
    this.solveMeshedGears(gearNeighbors);

    // 4. Deterministic marble path chains starting at every Emitter
    this.buildMarbleStreams(trackNextMap, portalWarpMap);
  }

  private solveMeshedGears(gearNeighbors: Map<string, string[]>): void {
    const visited = new Set<string>();
    const nodeById = new Map(this.graph.nodes.map((n) => [n.id, n]));

    for (const rootNode of this.graph.nodes) {
      if (rootNode.type !== 'gear' || visited.has(rootNode.id)) continue;

      // 1. Collect connected gear component to compute LCM teeth per loop
      const componentIds: string[] = [rootNode.id];
      const componentSeen = new Set<string>([rootNode.id]);
      let componentTeethLcm: number = (rootNode.params as GearParams).teeth;

      for (let idx = 0; idx < componentIds.length; idx++) {
        const cid = componentIds[idx];
        for (const nid of gearNeighbors.get(cid) ?? []) {
          if (componentSeen.has(nid)) continue;
          const neighbor = nodeById.get(nid);
          if (!neighbor || neighbor.type !== 'gear') continue;
          componentSeen.add(nid);
          componentIds.push(nid);
          componentTeethLcm = lcm(
            componentTeethLcm,
            (neighbor.params as GearParams).teeth,
          );
        }
      }

      const rootParams = rootNode.params as GearParams;
      const desiredTeethTravel = Math.max(
        1,
        Math.round(rootParams.rpmHarmonic) * rootParams.teeth,
      );
      const teethPerLoop = Math.max(
        componentTeethLcm,
        Math.ceil(desiredTeethTravel / componentTeethLcm) * componentTeethLcm,
      );

      // 2. BFS gear meshing with integer harmonics & world valley offsets
      const rootWorldOffset = rootNode.rotationSteps * (Math.PI / 2);
      const rootHarmonic = teethPerLoop / rootParams.teeth;
      const rootInst = this.instances.get(rootNode.id);

      const stateMap = new Map<
        string,
        { dir: 1 | -1; harmonic: number; worldOffset: number; teeth: number }
      >();

      visited.add(rootNode.id);
      stateMap.set(rootNode.id, {
        dir: rootParams.direction,
        harmonic: rootHarmonic,
        worldOffset: rootWorldOffset,
        teeth: rootParams.teeth,
      });
      rootInst?.setMeshedKinematics?.(
        rootParams.direction,
        rootHarmonic,
        rootWorldOffset - rootNode.rotationSteps * (Math.PI / 2),
      );

      const queue: string[] = [rootNode.id];
      while (queue.length > 0) {
        const currId = queue.shift()!;
        const currNode = nodeById.get(currId)!;
        const currState = stateMap.get(currId)!;

        for (const nextId of gearNeighbors.get(currId) ?? []) {
          if (visited.has(nextId)) continue;
          const nextNode = nodeById.get(nextId);
          const nextInst = this.instances.get(nextId);
          if (!nextNode || nextNode.type !== 'gear' || !nextInst?.setMeshedKinematics) {
            continue;
          }

          visited.add(nextId);
          const nextParams = nextNode.params as GearParams;
          const nextDir = (currState.dir === 1 ? -1 : 1) as 1 | -1;
          const nextHarmonic = teethPerLoop / nextParams.teeth;

          const dx = nextNode.gridPosition[0] - currNode.gridPosition[0];
          const dz = nextNode.gridPosition[2] - currNode.gridPosition[2];
          const dirAB = Math.atan2(-dz, dx);
          const dirBA = dirAB + Math.PI;
          const nextWorldOffset =
            dirBA +
            Math.PI / nextParams.teeth -
            (currState.teeth / nextParams.teeth) * (currState.worldOffset - dirAB);

          stateMap.set(nextId, {
            dir: nextDir,
            harmonic: nextHarmonic,
            worldOffset: nextWorldOffset,
            teeth: nextParams.teeth,
          });
          nextInst.setMeshedKinematics(
            nextDir,
            nextHarmonic,
            nextWorldOffset - nextNode.rotationSteps * (Math.PI / 2),
          );
          queue.push(nextId);
        }
      }
    }
  }

  private buildMarbleStreams(
    trackNextMap: Map<string, WorldSocket[]>,
    portalWarpMap: Map<string, PartNode>,
  ): void {
    this.clearMarbleStreams();
    const nodeById = new Map(this.graph.nodes.map((n) => [n.id, n]));

    for (const emitterNode of this.graph.nodes) {
      if (emitterNode.type !== 'emitter') continue;
      const emitterInst = this.instances.get(emitterNode.id);
      if (!emitterInst) continue;

      const emitterParams = emitterNode.params as EmitterParams;
      const segments: PathSegment[] = [];
      const visitedSegments = new Set<string>();
      let distAcc = 0;

      // Start with emitter exit chute
      segments.push({
        nodeId: emitterNode.id,
        instance: emitterInst,
        reverse: false,
        isPortalEntry: false,
        isPortalExit: false,
        startDist: distAcc,
        length: 0.36,
      });
      distAcc += 0.36;

      let currNode: PartNode = emitterNode;
      let exitSocketId = 'out';
      let isClosedLoop = false;

      for (let step = 0; step < 36; step++) {
        const candidates = trackNextMap.get(`${currNode.id}:${exitSocketId}`);
        if (!candidates || candidates.length === 0) break;

        const entrySocket = candidates[0];
        const nextNode = nodeById.get(entrySocket.nodeId);
        const nextInst = this.instances.get(entrySocket.nodeId);
        if (!nextNode || !nextInst) break;

        if (nextNode.id === emitterNode.id) {
          isClosedLoop = true;
          break;
        }

        if (nextNode.type === 'track') {
          const reverse =
            entrySocket.socketId === 'port-b' || entrySocket.socketId === 'out';
          const segKey = `${nextNode.id}:${reverse ? 'rev' : 'fwd'}`;
          if (visitedSegments.has(segKey)) {
            isClosedLoop = true;
            break;
          }
          visitedSegments.add(segKey);

          const isCurve = (nextNode.params as { variant: string }).variant === 'curve';
          const len = isCurve ? Math.PI * 0.25 : 1.0;
          segments.push({
            nodeId: nextNode.id,
            instance: nextInst,
            reverse,
            isPortalEntry: false,
            isPortalExit: false,
            startDist: distAcc,
            length: len,
          });
          distAcc += len;

          currNode = nextNode;
          if (entrySocket.socketId === 'port-a') exitSocketId = 'port-b';
          else if (entrySocket.socketId === 'port-b') exitSocketId = 'port-a';
          else exitSocketId = 'out';
          continue;
        }

        if (nextNode.type === 'portal') {
          const pParams = nextNode.params as PortalParams;
          if (pParams.role !== 'entry') break;

          const segKey = `${nextNode.id}:entry`;
          if (visitedSegments.has(segKey)) {
            isClosedLoop = true;
            break;
          }
          visitedSegments.add(segKey);

          segments.push({
            nodeId: nextNode.id,
            instance: nextInst,
            reverse: false,
            isPortalEntry: true,
            isPortalExit: false,
            startDist: distAcc,
            length: 0.5,
          });
          distAcc += 0.5;

          const exitPortal = portalWarpMap.get(nextNode.id);
          if (!exitPortal) break;
          const exitInst = this.instances.get(exitPortal.id);
          if (!exitInst) break;

          segments.push({
            nodeId: exitPortal.id,
            instance: exitInst,
            reverse: false,
            isPortalEntry: false,
            isPortalExit: true,
            startDist: distAcc,
            length: 0.5,
          });
          distAcc += 0.5;

          currNode = exitPortal;
          exitSocketId = 'out';
          continue;
        }

        break;
      }

      const marbleCount = Math.max(1, Math.min(12, emitterParams.marbleCount));
      const marbles: Mesh[] = [];
      for (let i = 0; i < marbleCount; i++) {
        const mat =
          i % 2 === 0
            ? this.materialSet.materials.secondary
            : this.materialSet.materials.glass;
        const m = new Mesh(this.marbleGeo, mat);
        m.castShadow = true;
        m.receiveShadow = true;
        marbles.push(m);
        this.marblesGroup.add(m);
      }

      this.streams.push({
        segments,
        totalLength: Math.max(0.01, distAcc),
        isClosedLoop,
        speedHarmonic: Math.max(1, emitterParams.speedHarmonic),
        marbles,
      });
    }
  }

  public update(t: number): void {
    const phase = ((t % 1) + 1) % 1;
    this.currentPhase = phase;

    for (const inst of this.instances.values()) {
      inst.update(phase);
    }

    // Evaluate deterministic marble positions along all streams
    const localPos = new Vector3();
    const localTan = new Vector3();

    for (const stream of this.streams) {
      const count = stream.marbles.length;
      for (let i = 0; i < count; i++) {
        const marble = stream.marbles[i];
        const u = ((phase * stream.speedHarmonic + i / count) % 1 + 1) % 1;
        const d = u * stream.totalLength;

        let activeSeg = stream.segments[stream.segments.length - 1];
        for (const seg of stream.segments) {
          if (d >= seg.startDist && d <= seg.startDist + seg.length) {
            activeSeg = seg;
            break;
          }
        }

        const localU = Math.max(
          0,
          Math.min(1, (d - activeSeg.startDist) / activeSeg.length),
        );
        const sample = activeSeg.instance.sampleLocalPath?.(
          localU,
          activeSeg.reverse,
        );
        if (!sample) continue;

        const rotY = activeSeg.instance.root.rotation.y;
        const cosY = Math.cos(rotY);
        const sinY = Math.sin(rotY);

        localPos.copy(sample.position);
        const wx =
          activeSeg.instance.root.position.x +
          localPos.x * cosY +
          localPos.z * sinY;
        const wy = activeSeg.instance.root.position.y + localPos.y;
        const wz =
          activeSeg.instance.root.position.z -
          localPos.x * sinY +
          localPos.z * cosY;
        marble.position.set(wx, wy, wz);

        localTan.copy(sample.tangent);
        const tx = localTan.x * cosY + localTan.z * sinY;
        const tz = -localTan.x * sinY + localTan.z * cosY;
        marble.rotation.y = Math.atan2(tx, tz);
        marble.rotation.x = d / SANDBOX_MARBLE_RADIUS;

        // Smooth scale transition into/out of portals and open track boundaries
        let scale = 1.0;
        if (activeSeg.isPortalEntry) {
          scale = Math.max(0.05, 1 - Math.pow(localU, 2.2));
        } else if (activeSeg.isPortalExit) {
          scale = Math.max(0.05, Math.pow(localU, 0.55));
        } else if (!stream.isClosedLoop) {
          if (u < 0.04) scale = Math.max(0.1, u / 0.04);
          else if (u > 0.94) scale = Math.max(0.1, (1 - u) / 0.06);
        }
        marble.scale.setScalar(scale);
      }
    }
  }

  public applyPalette(
    palette: PaletteDefinition,
    materialSet: StudioMaterialSet,
  ): void {
    this.palette = palette;
    this.materialSet = materialSet;
    this.graph.paletteId = palette.id;

    this.deckMesh.material = materialSet.materials.secondary;
    this.deckRimMesh.material = materialSet.materials.accent;
    this.socketPadsMesh.material = materialSet.materials.primary;
    this.selectionFrameMesh.material = materialSet.materials.accent;
    this.hoverFrameMesh.material = materialSet.materials.primary;

    for (const inst of this.instances.values()) {
      inst.applyPalette(palette, materialSet, this.materialOptions);
    }

    for (const stream of this.streams) {
      stream.marbles.forEach((m, index) => {
        m.material =
          index % 2 === 0
            ? materialSet.materials.secondary
            : materialSet.materials.glass;
      });
    }
  }

  public attachPointerEvents(domElement: HTMLElement, camera: Camera): void {
    this.detachPointerEvents();
    this.activeCamera = camera;

    let downActive = false;
    let downId: number | null = null;
    let downX = 0;
    let downY = 0;
    let maxDragDist = 0;

    const getNdc = (clientX: number, clientY: number): Vector2 => {
      const rect = domElement.getBoundingClientRect();
      return new Vector2(
        ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1,
        -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1,
      );
    };

    const raycastGridCell = (
      clientX: number,
      clientY: number,
    ): [number, number] | null => {
      if (!this.activeCamera) return null;
      this.raycaster.setFromCamera(getNdc(clientX, clientY), this.activeCamera);
      const hit = new Vector3();
      if (!this.raycaster.ray.intersectPlane(this.gridPlane, hit)) {
        return null;
      }
      const gx = Math.round(hit.x);
      const gz = Math.round(hit.z);
      if (
        gx < -HALF_GRID ||
        gx > HALF_GRID ||
        gz < -HALF_GRID ||
        gz > HALF_GRID
      ) {
        return null;
      }
      return [gx, gz];
    };

    const onPointerDown = (ev: PointerEvent): void => {
      if (!ev.isPrimary) return;
      if (ev.pointerType === 'mouse' && ev.button !== 0) return;
      downActive = true;
      downId = ev.pointerId;
      downX = ev.clientX;
      downY = ev.clientY;
      maxDragDist = 0;
    };

    const onPointerMove = (ev: PointerEvent): void => {
      if (downActive && ev.pointerId === downId) {
        maxDragDist = Math.max(
          maxDragDist,
          Math.hypot(ev.clientX - downX, ev.clientY - downY),
        );
      }
      if (this.activeTool === 'select' || (downActive && maxDragDist > 12)) {
        this.hoverFrameMesh.visible = false;
        return;
      }
      const cell = raycastGridCell(ev.clientX, ev.clientY);
      if (!cell || this.getNodeAtCell(cell[0], cell[1])) {
        this.hoverFrameMesh.visible = false;
        return;
      }
      this.hoverFrameMesh.position.set(cell[0], 0.012, cell[1]);
      this.hoverFrameMesh.visible = true;
    };

    const onPointerUp = (ev: PointerEvent): void => {
      if (!downActive || ev.pointerId !== downId) return;
      downActive = false;
      downId = null;

      const dist = Math.max(
        maxDragDist,
        Math.hypot(ev.clientX - downX, ev.clientY - downY),
      );
      if (dist > 12 || !this.activeCamera) return;

      this.raycaster.setFromCamera(
        getNdc(ev.clientX, ev.clientY),
        this.activeCamera,
      );
      const partHits = this.raycaster.intersectObjects(
        this.partsGroup.children,
        true,
      );
      if (partHits.length > 0) {
        const hitNodeId = partHits[0].object.userData.nodeId as
          | string
          | undefined;
        if (hitNodeId) {
          this.selectPart(hitNodeId);
          return;
        }
      }

      const cell = raycastGridCell(ev.clientX, ev.clientY);
      if (!cell) {
        this.selectPart(null);
        return;
      }

      if (this.activeTool !== 'select') {
        this.addPartAtCell(this.activeTool, cell[0], cell[1]);
      } else {
        this.selectPart(null);
      }
    };

    const onPointerCancel = (ev: PointerEvent): void => {
      if (downActive && ev.pointerId === downId) {
        downActive = false;
        downId = null;
      }
      this.hoverFrameMesh.visible = false;
    };

    domElement.addEventListener('pointerdown', onPointerDown);
    domElement.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);

    this.pointerCleanup = () => {
      domElement.removeEventListener('pointerdown', onPointerDown);
      domElement.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
    };
  }

  public detachPointerEvents(): void {
    this.pointerCleanup?.();
    this.pointerCleanup = null;
    this.activeCamera = null;
  }

  public dispose(): void {
    this.detachPointerEvents();
    this.clearAllInstances();
    this.clearMarbleStreams();
    for (const geo of this.deckGeometries) {
      geo.dispose();
    }
    this.deckGeometries.length = 0;
  }
}
