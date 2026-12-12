import {
  ExtrudeGeometry,
  Group,
  InstancedMesh,
  LatheGeometry,
  Mesh,
  Object3D,
  Path,
  Shape,
  SphereGeometry,
  TorusGeometry,
  Vector2,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { BufferGeometry } from 'three';
import type {
  LoopModule,
  PaletteDefinition,
  StudioMaterialSet,
} from '../core/types.ts';

const TAU = Math.PI * 2;

function createRoundedSquareShape(halfSize: number, cornerRadius: number): Shape {
  const s = new Shape();
  const r = Math.min(cornerRadius, halfSize * 0.9);
  const inner = halfSize - r;

  s.moveTo(-inner, -halfSize);
  s.lineTo(inner, -halfSize);
  s.absarc(inner, -inner, r, -Math.PI / 2, 0, false);
  s.lineTo(halfSize, inner);
  s.absarc(inner, inner, r, 0, Math.PI / 2, false);
  s.lineTo(-inner, halfSize);
  s.absarc(-inner, inner, r, Math.PI / 2, Math.PI, false);
  s.lineTo(-halfSize, -inner);
  s.absarc(-inner, -inner, r, Math.PI, (Math.PI * 3) / 2, false);

  return s;
}

function createBeveledGearGeometry(
  teeth: number,
  moduleSize: number,
  thickness: number,
  boreRadius: number,
  bevelSize: number,
): ExtrudeGeometry {
  const pitchRadius = (teeth * moduleSize) / 2;
  const addendum = moduleSize * 0.78;
  const dedendum = moduleSize * 1.02;
  const outerRadius = Math.max(pitchRadius + addendum - bevelSize * 0.8, 0.14);
  const rootRadius = Math.max(pitchRadius - dedendum - bevelSize * 0.35, boreRadius + 0.06);

  const step = TAU / teeth;
  const toothHalfPitch = step * 0.22;
  const flankSlope = step * 0.08;
  const tipHalf = Math.max(toothHalfPitch - flankSlope, step * 0.07);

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

  if (boreRadius > 0.02) {
    const bore = new Path();
    bore.absarc(0, 0, boreRadius, 0, TAU, true);
    shape.holes.push(bore);
  }

  const geometry = new ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: 0.036,
    bevelSize,
    bevelSegments: 4,
    curveSegments: 8,
  });
  geometry.rotateX(-Math.PI / 2);
  geometry.computeVertexNormals();
  return geometry;
}

function createGroovedTrackRingGeometry(
  trackRadius: number,
  grooveRadius: number,
  baseY: number,
  topY: number,
): LatheGeometry {
  const outerR = trackRadius + grooveRadius + 0.095;
  const innerR = trackRadius - grooveRadius - 0.095;
  const bevel = 0.032;

  const pts: Vector2[] = [
    new Vector2(outerR - bevel, baseY),
    new Vector2(outerR, baseY + bevel),
    new Vector2(outerR, topY - bevel),
    new Vector2(outerR - bevel, topY),
    new Vector2(trackRadius + grooveRadius + 0.02, topY),
  ];

  // Smooth semi-circular U-channel for rolling marbles
  const channelCenterY = topY - 0.015;
  const channelSteps = 14;
  for (let i = 0; i <= channelSteps; i++) {
    const theta = (i / channelSteps) * Math.PI;
    const r = trackRadius + Math.cos(theta) * grooveRadius;
    const y = channelCenterY - Math.sin(theta) * grooveRadius;
    pts.push(new Vector2(r, y));
  }

  pts.push(
    new Vector2(trackRadius - grooveRadius - 0.02, topY),
    new Vector2(innerR + bevel, topY),
    new Vector2(innerR, topY - bevel),
    new Vector2(innerR, baseY + bevel),
    new Vector2(innerR + bevel, baseY),
    new Vector2(outerR - bevel, baseY),
  );

  const geometry = new LatheGeometry(pts, 72);
  geometry.computeVertexNormals();
  return geometry;
}

function createChamferedColumnGeometry(
  radius: number,
  height: number,
  chamfer: number,
): LatheGeometry {
  const c = Math.min(chamfer, radius * 0.45, height * 0.35);
  const pts: Vector2[] = [
    new Vector2(0.0001, 0),
    new Vector2(radius - c, 0),
    new Vector2(radius, c),
    new Vector2(radius, height - c),
    new Vector2(radius - c * 1.15, height),
    new Vector2(0.0001, height),
  ];
  const geometry = new LatheGeometry(pts, 48);
  geometry.computeVertexNormals();
  return geometry;
}

function createDomedCapGeometry(radius: number, height: number): LatheGeometry {
  const pts: Vector2[] = [
    new Vector2(0.0001, 0),
    new Vector2(radius * 0.92, 0),
    new Vector2(radius, height * 0.25),
  ];
  const domeSteps = 10;
  for (let i = 1; i <= domeSteps; i++) {
    const t = i / domeSteps;
    const angle = t * (Math.PI * 0.5);
    const r = Math.max(0.0001, Math.cos(angle) * radius);
    const y = height * 0.25 + Math.sin(angle) * (height * 0.75);
    pts.push(new Vector2(r, y));
  }
  const geometry = new LatheGeometry(pts, 44);
  geometry.computeVertexNormals();
  return geometry;
}

export class TestKineticRig implements LoopModule {
  public readonly id = 'test-kinetic-rig';
  public readonly name = 'Harmonic Gear & Marble Chronometer';
  public readonly root = new Group();

  private readonly geometries: BufferGeometry[] = [];
  private readonly plinthMesh: Mesh;
  private readonly trimRingMesh: Mesh;
  private readonly trackRingMesh: Mesh;
  private readonly flutedRibsMesh: InstancedMesh;
  private readonly primaryGearGroup = new Group();
  private readonly primaryGearMesh: Mesh;
  private readonly primaryHubMesh: Mesh;
  private readonly secondaryGearGroup = new Group();
  private readonly secondaryGearMesh: Mesh;
  private readonly secondaryHubMesh: Mesh;
  private readonly secondaryOrbMesh: Mesh;
  private readonly pistonGroup = new Group();
  private readonly pistonBodyMesh: Mesh;
  private readonly pistonJewelMesh: Mesh;
  private readonly gimbalGroup = new Group();
  private readonly gimbalRingMesh: Mesh;
  private readonly gimbalNodes: Mesh[] = [];
  private readonly coreOrbMesh: Mesh;
  private readonly marbles: Mesh[] = [];

  private readonly trackRadius = 1.54;
  private readonly marbleRadius = 0.132;
  private readonly marbleCenterY = 0.462;
  private readonly pistonBaseY = 0.38;
  private readonly primaryGearX = -0.32;
  private readonly secondaryGearX: number;
  private readonly secondaryPhaseOffset = Math.PI / 8;

  constructor(materialSet: StudioMaterialSet) {
    this.root.name = 'TestKineticRig';

    const mats = materialSet.materials;

    // 1. Chamfered plinth
    const plinthShape = createRoundedSquareShape(2.02, 0.54);
    const plinthGeo = new ExtrudeGeometry(plinthShape, {
      depth: 0.22,
      bevelEnabled: true,
      bevelThickness: 0.065,
      bevelSize: 0.065,
      bevelSegments: 5,
      curveSegments: 14,
    });
    plinthGeo.rotateX(-Math.PI / 2);
    plinthGeo.translate(0, 0.065, 0);
    plinthGeo.computeVertexNormals();
    this.geometries.push(plinthGeo);

    this.plinthMesh = new Mesh(plinthGeo, mats.secondary);
    this.plinthMesh.castShadow = true;
    this.plinthMesh.receiveShadow = true;
    this.root.add(this.plinthMesh);

    // Recessed accent trim torus around plinth top
    const trimGeo = new TorusGeometry(1.92, 0.024, 20, 96);
    trimGeo.rotateX(Math.PI / 2);
    this.geometries.push(trimGeo);
    this.trimRingMesh = new Mesh(trimGeo, mats.accent);
    this.trimRingMesh.position.y = 0.345;
    this.trimRingMesh.castShadow = true;
    this.trimRingMesh.receiveShadow = true;
    this.root.add(this.trimRingMesh);

    // 2. Grooved beveled marble track ring + 48 fluted outer ribs
    const trackGeo = createGroovedTrackRingGeometry(
      this.trackRadius,
      0.145,
      0.3,
      0.49,
    );
    this.geometries.push(trackGeo);
    this.trackRingMesh = new Mesh(trackGeo, mats.primary);
    this.trackRingMesh.castShadow = true;
    this.trackRingMesh.receiveShadow = true;
    this.root.add(this.trackRingMesh);

    const ribCount = 48;
    const ribRadius = 1.805;
    const ribGeo = new RoundedBoxGeometry(0.068, 0.22, 0.175, 3, 0.018);
    this.geometries.push(ribGeo);
    this.flutedRibsMesh = new InstancedMesh(ribGeo, mats.primary, ribCount);
    this.flutedRibsMesh.castShadow = true;
    this.flutedRibsMesh.receiveShadow = true;

    const dummy = new Object3D();
    for (let i = 0; i < ribCount; i++) {
      const a = (i / ribCount) * TAU;
      dummy.position.set(Math.cos(a) * ribRadius, 0.42, Math.sin(a) * ribRadius);
      dummy.rotation.set(0, -a, 0);
      dummy.updateMatrix();
      this.flutedRibsMesh.setMatrixAt(i, dummy.matrix);
    }
    this.flutedRibsMesh.instanceMatrix.needsUpdate = true;
    this.root.add(this.flutedRibsMesh);

    // 3. Harmonically-locked interlocking beveled gears (12 teeth : 8 teeth => +2 turns : -3 turns)
    const gearModule = 0.092;
    const gearBevel = 0.022;
    const pitch1 = (12 * gearModule) / 2;
    const pitch2 = (8 * gearModule) / 2;
    this.secondaryGearX = this.primaryGearX + pitch1 + pitch2;

    const gear1Geo = createBeveledGearGeometry(12, gearModule, 0.14, 0.2, gearBevel);
    const gear2Geo = createBeveledGearGeometry(8, gearModule, 0.14, 0.12, gearBevel);
    const hub1Geo = createChamferedColumnGeometry(0.26, 0.14, 0.032);
    const hub2Geo = createChamferedColumnGeometry(0.18, 0.18, 0.028);
    const crankBeadGeo = new SphereGeometry(0.068, 28, 20);
    this.geometries.push(gear1Geo, gear2Geo, hub1Geo, hub2Geo, crankBeadGeo);

    this.primaryGearGroup.position.set(this.primaryGearX, 0.37, 0);
    this.primaryGearMesh = new Mesh(gear1Geo, mats.primary);
    this.primaryGearMesh.castShadow = true;
    this.primaryGearMesh.receiveShadow = true;
    this.primaryHubMesh = new Mesh(hub1Geo, mats.accent);
    this.primaryHubMesh.position.y = 0.03;
    this.primaryHubMesh.castShadow = true;
    this.primaryHubMesh.receiveShadow = true;
    this.primaryGearGroup.add(this.primaryGearMesh, this.primaryHubMesh);
    this.root.add(this.primaryGearGroup);

    this.secondaryGearGroup.position.set(this.secondaryGearX, 0.37, 0);
    this.secondaryGearMesh = new Mesh(gear2Geo, mats.secondary);
    this.secondaryGearMesh.castShadow = true;
    this.secondaryGearMesh.receiveShadow = true;
    this.secondaryHubMesh = new Mesh(hub2Geo, mats.accent);
    this.secondaryHubMesh.position.y = 0.03;
    this.secondaryHubMesh.castShadow = true;
    this.secondaryHubMesh.receiveShadow = true;
    this.secondaryOrbMesh = new Mesh(crankBeadGeo, mats.glass);
    this.secondaryOrbMesh.position.set(0.16, 0.22, 0);
    this.secondaryOrbMesh.castShadow = true;
    this.secondaryOrbMesh.receiveShadow = true;
    this.secondaryGearGroup.add(
      this.secondaryGearMesh,
      this.secondaryHubMesh,
      this.secondaryOrbMesh,
    );
    this.root.add(this.secondaryGearGroup);

    // 4. Harmonic cam piston inside primary hub with glowing jewel cap
    const pistonBodyGeo = createChamferedColumnGeometry(0.16, 0.36, 0.035);
    const pistonJewelGeo = createDomedCapGeometry(0.13, 0.11);
    this.geometries.push(pistonBodyGeo, pistonJewelGeo);

    this.pistonGroup.position.set(this.primaryGearX, this.pistonBaseY, 0);
    this.pistonBodyMesh = new Mesh(pistonBodyGeo, mats.secondary);
    this.pistonBodyMesh.castShadow = true;
    this.pistonBodyMesh.receiveShadow = true;
    this.pistonJewelMesh = new Mesh(pistonJewelGeo, mats.accent);
    this.pistonJewelMesh.position.y = 0.35;
    this.pistonJewelMesh.castShadow = true;
    this.pistonJewelMesh.receiveShadow = true;
    this.pistonGroup.add(this.pistonBodyMesh, this.pistonJewelMesh);
    this.root.add(this.pistonGroup);

    // 5. Floating precessing gimbal ring + sculpted core orb
    const gimbalGeo = new TorusGeometry(0.78, 0.038, 28, 96);
    gimbalGeo.rotateX(Math.PI / 2);
    const nodeGeo = new SphereGeometry(0.072, 28, 20);
    const coreOrbGeo = new SphereGeometry(0.24, 40, 28);
    this.geometries.push(gimbalGeo, nodeGeo, coreOrbGeo);

    this.gimbalGroup.position.set(0.08, 1.56, 0);
    this.gimbalGroup.rotation.order = 'XZY';
    this.gimbalRingMesh = new Mesh(gimbalGeo, mats.accent);
    this.gimbalRingMesh.castShadow = true;
    this.gimbalRingMesh.receiveShadow = true;
    this.gimbalGroup.add(this.gimbalRingMesh);

    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * TAU;
      const bead = new Mesh(nodeGeo, i === 0 ? mats.primary : mats.accent);
      bead.position.set(Math.cos(a) * 0.78, 0, Math.sin(a) * 0.78);
      bead.castShadow = true;
      bead.receiveShadow = true;
      this.gimbalNodes.push(bead);
      this.gimbalGroup.add(bead);
    }

    this.coreOrbMesh = new Mesh(coreOrbGeo, mats.accent);
    this.coreOrbMesh.position.set(0.08, 1.56, 0);
    this.coreOrbMesh.castShadow = true;
    this.coreOrbMesh.receiveShadow = true;
    this.root.add(this.gimbalGroup, this.coreOrbMesh);

    // 6. Six phase-staggered rolling marbles in the circular track channel
    const marbleGeo = new SphereGeometry(this.marbleRadius, 32, 24);
    this.geometries.push(marbleGeo);

    for (let i = 0; i < 6; i++) {
      const mat = i % 2 === 0 ? mats.secondary : mats.glass;
      const marble = new Mesh(marbleGeo, mat);
      marble.castShadow = true;
      marble.receiveShadow = true;
      this.marbles.push(marble);
      this.root.add(marble);
    }

    this.update(0);
  }

  public update(t: number): void {
    const phase = ((t % 1) + 1) % 1;
    const omega = phase * TAU;

    // Interlocking gear harmonic rotation: 12 * (+2) == 8 * (-3)
    this.primaryGearGroup.rotation.y = omega * 2;
    this.secondaryGearGroup.rotation.y = -omega * 3 + this.secondaryPhaseOffset;

    // C-infinity smooth piston lift (2 cycles per loop, strictly <= 1.02y)
    const lift = 0.5 - 0.5 * Math.cos(omega * 2);
    this.pistonGroup.position.y = this.pistonBaseY + lift * 0.18;
    this.pistonGroup.rotation.y = omega;

    // Shallow-tilt gyroscopic halo in XZ plane (lowest Y >= 1.27, clear of piston <= 1.02 at all t)
    this.gimbalGroup.rotation.x = 0.22 * Math.cos(omega);
    this.gimbalGroup.rotation.z = 0.22 * Math.sin(omega);
    this.gimbalGroup.rotation.y = omega;
    const floatOffset = Math.sin(omega * 2) * 0.045;
    this.gimbalGroup.position.y = 1.56 + floatOffset;
    this.coreOrbMesh.position.y = 1.56 - floatOffset * 0.75;
    this.coreOrbMesh.rotation.y = -omega;

    // Phase-staggered marbles seamlessly looping around the track channel
    const marbleCount = this.marbles.length;
    for (let i = 0; i < marbleCount; i++) {
      const angle = omega + (i / marbleCount) * TAU;
      const marble = this.marbles[i];
      marble.position.set(
        Math.cos(angle) * this.trackRadius,
        this.marbleCenterY,
        -Math.sin(angle) * this.trackRadius,
      );
      marble.rotation.y = angle;
      marble.rotation.x = angle * 14;
    }
  }

  public applyPalette(
    _palette: PaletteDefinition,
    materialSet: StudioMaterialSet,
  ): void {
    const mats = materialSet.materials;
    this.plinthMesh.material = mats.secondary;
    this.trimRingMesh.material = mats.accent;
    this.trackRingMesh.material = mats.primary;
    this.flutedRibsMesh.material = mats.primary;
    this.primaryGearMesh.material = mats.primary;
    this.primaryHubMesh.material = mats.accent;
    this.secondaryGearMesh.material = mats.secondary;
    this.secondaryHubMesh.material = mats.accent;
    this.secondaryOrbMesh.material = mats.glass;
    this.pistonBodyMesh.material = mats.secondary;
    this.pistonJewelMesh.material = mats.accent;
    this.gimbalRingMesh.material = mats.accent;
    this.coreOrbMesh.material = mats.accent;

    this.gimbalNodes.forEach((node, index) => {
      node.material = index === 0 ? mats.primary : mats.accent;
    });

    this.marbles.forEach((marble, index) => {
      marble.material = index % 2 === 0 ? mats.secondary : mats.glass;
    });
  }

  public dispose(): void {
    for (const geometry of this.geometries) {
      geometry.dispose();
    }
    this.geometries.length = 0;
  }
}
