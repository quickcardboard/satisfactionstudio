import {
  clamp,
  color,
  float,
  length,
  mix,
  mx_noise_float,
  positionLocal,
  positionWorld,
  smoothstep,
  vec3,
} from 'three/tsl';
import {
  MeshPhysicalNodeMaterial,
  MeshStandardNodeMaterial,
} from 'three/webgpu';
import type {
  MaterialConfig,
  PaletteDefinition,
  PaletteId,
  StudioMaterialOptions,
  StudioMaterialSet,
} from '../core/types.ts';

export const STARTER_PALETTES: Record<PaletteId, PaletteDefinition> = {
  'pastel-studio': {
    id: 'pastel-studio',
    name: 'Pastel Studio',
    finishVibe: 'Velvet clay + satin brass',
    backdrop: '#F3EFEA',
    stageTint: '#ECE5DC',
    keyLightColor: '#FFF7ED',
    keyLightIntensity: 2.85,
    fillLightColor: '#E0F2FE',
    fillLightIntensity: 0.36,
    rimLightColor: '#FFE4D6',
    rimLightIntensity: 0.62,
    envIntensity: 0.74,
    bloomStrength: 0.2,
    bloomThreshold: 0.88,
    exposure: 1.0,
    uiTheme: 'light',
    materials: {
      primary: {
        color: '#FF9E8A',
        secondaryColor: '#EB8672',
        finish: 'matte-plastic',
        roughness: 0.44,
        metalness: 0.02,
        clearcoat: 0.14,
        clearcoatRoughness: 0.36,
        sheen: 0.35,
        sheenRoughness: 0.72,
        microRoughnessScale: 11.0,
        microRoughnessAmount: 0.045,
      },
      secondary: {
        color: '#9AD1D4',
        secondaryColor: '#7CBCC0',
        finish: 'ceramic',
        roughness: 0.25,
        metalness: 0.02,
        clearcoat: 0.58,
        clearcoatRoughness: 0.14,
        sheen: 0.2,
        sheenRoughness: 0.6,
        microRoughnessScale: 7.5,
        microRoughnessAmount: 0.025,
      },
      accent: {
        color: '#E8C547',
        finish: 'satin-brass',
        roughness: 0.21,
        metalness: 0.91,
        clearcoat: 0.25,
        clearcoatRoughness: 0.16,
        emissive: '#FFD97D',
        emissiveIntensity: 0.04,
        microRoughnessScale: 18.0,
        microRoughnessAmount: 0.035,
      },
      glass: {
        color: '#FFFFFF',
        finish: 'frosted-glass',
        roughness: 0.16,
        metalness: 0.0,
        clearcoat: 0.85,
        clearcoatRoughness: 0.08,
        transmission: 0.68,
        ior: 1.48,
        thickness: 0.65,
        microRoughnessScale: 22.0,
        microRoughnessAmount: 0.045,
      },
      stage: {
        color: '#ECE5DC',
        finish: 'matte-plastic',
        roughness: 0.88,
        metalness: 0.0,
        clearcoat: 0.0,
        clearcoatRoughness: 0.6,
        microRoughnessScale: 5.0,
        microRoughnessAmount: 0.03,
      },
    },
  },
  'terracotta-copper': {
    id: 'terracotta-copper',
    name: 'Terracotta & Copper',
    finishVibe: 'Sculpted clay + brushed copper',
    backdrop: '#EDE6DF',
    stageTint: '#E4DBD0',
    keyLightColor: '#FFF4E6',
    keyLightIntensity: 2.95,
    fillLightColor: '#D8E8F2',
    fillLightIntensity: 0.34,
    rimLightColor: '#FFD6BA',
    rimLightIntensity: 0.72,
    envIntensity: 0.82,
    bloomStrength: 0.2,
    bloomThreshold: 0.88,
    exposure: 1.0,
    uiTheme: 'light',
    materials: {
      primary: {
        color: '#E89B87',
        secondaryColor: '#D9826C',
        finish: 'matte-plastic',
        roughness: 0.48,
        metalness: 0.02,
        clearcoat: 0.08,
        clearcoatRoughness: 0.45,
        sheen: 0.42,
        sheenRoughness: 0.72,
        microRoughnessScale: 12.0,
        microRoughnessAmount: 0.05,
      },
      secondary: {
        color: '#185168',
        secondaryColor: '#103D50',
        finish: 'matte-plastic',
        roughness: 0.34,
        metalness: 0.04,
        clearcoat: 0.28,
        clearcoatRoughness: 0.24,
        sheen: 0.3,
        sheenRoughness: 0.65,
        microRoughnessScale: 9.5,
        microRoughnessAmount: 0.035,
      },
      accent: {
        color: '#D97E5D',
        finish: 'brushed-metal',
        roughness: 0.18,
        metalness: 0.94,
        clearcoat: 0.22,
        clearcoatRoughness: 0.14,
        microRoughnessScale: 18.0,
        microRoughnessAmount: 0.035,
      },
      glass: {
        color: '#DDD5CA',
        finish: 'terrazzo-stone',
        speckleColor: '#9E9385',
        speckleScale: 18.0,
        roughness: 0.62,
        metalness: 0.02,
        clearcoat: 0.12,
        clearcoatRoughness: 0.38,
        microRoughnessScale: 14.0,
        microRoughnessAmount: 0.06,
      },
      stage: {
        color: '#E4DBD0',
        finish: 'matte-plastic',
        roughness: 0.88,
        metalness: 0.0,
        clearcoat: 0.0,
        clearcoatRoughness: 0.6,
        microRoughnessScale: 5.0,
        microRoughnessAmount: 0.03,
      },
    },
  },
  'dark-industrial': {
    id: 'dark-industrial',
    name: 'Dark Industrial',
    finishVibe: 'Brushed metal + subtle emissive',
    backdrop: '#14171C',
    stageTint: '#181C23',
    keyLightColor: '#FFF3E0',
    keyLightIntensity: 3.15,
    fillLightColor: '#93C5FD',
    fillLightIntensity: 0.3,
    rimLightColor: '#FDBA74',
    rimLightIntensity: 1.35,
    envIntensity: 0.92,
    bloomStrength: 0.52,
    bloomThreshold: 0.72,
    exposure: 1.06,
    uiTheme: 'dark',
    materials: {
      primary: {
        color: '#2C323D',
        finish: 'brushed-metal',
        roughness: 0.22,
        metalness: 0.9,
        clearcoat: 0.22,
        clearcoatRoughness: 0.2,
        microRoughnessScale: 18.0,
        microRoughnessAmount: 0.045,
      },
      secondary: {
        color: '#4B5563',
        finish: 'brushed-metal',
        roughness: 0.2,
        metalness: 0.93,
        clearcoat: 0.18,
        clearcoatRoughness: 0.18,
        microRoughnessScale: 20.0,
        microRoughnessAmount: 0.04,
      },
      accent: {
        color: '#F59E0B',
        finish: 'brushed-metal',
        roughness: 0.18,
        metalness: 0.86,
        clearcoat: 0.35,
        clearcoatRoughness: 0.14,
        emissive: '#F59E0B',
        emissiveIntensity: 0.85,
        microRoughnessScale: 14.0,
        microRoughnessAmount: 0.03,
      },
      glass: {
        color: '#94A3B8',
        finish: 'frosted-glass',
        roughness: 0.14,
        metalness: 0.05,
        clearcoat: 0.88,
        clearcoatRoughness: 0.07,
        transmission: 0.62,
        ior: 1.52,
        thickness: 0.7,
        microRoughnessScale: 22.0,
        microRoughnessAmount: 0.04,
      },
      stage: {
        color: '#181C23',
        finish: 'matte-plastic',
        roughness: 0.66,
        metalness: 0.12,
        clearcoat: 0.12,
        clearcoatRoughness: 0.45,
        microRoughnessScale: 6.5,
        microRoughnessAmount: 0.04,
      },
    },
  },
  'mint-ceramic': {
    id: 'mint-ceramic',
    name: 'Mint Ceramic & Glass',
    finishVibe: 'High clearcoat + frosted glass',
    backdrop: '#E8F1EE',
    stageTint: '#DDE9E4',
    keyLightColor: '#FFFFFF',
    keyLightIntensity: 2.75,
    fillLightColor: '#D1FAE5',
    fillLightIntensity: 0.4,
    rimLightColor: '#E9D5FF',
    rimLightIntensity: 0.82,
    envIntensity: 0.84,
    bloomStrength: 0.3,
    bloomThreshold: 0.82,
    exposure: 1.0,
    uiTheme: 'light',
    materials: {
      primary: {
        color: '#FFFFFF',
        secondaryColor: '#EAF1EE',
        finish: 'ceramic',
        roughness: 0.14,
        metalness: 0.02,
        clearcoat: 0.92,
        clearcoatRoughness: 0.07,
        microRoughnessScale: 8.5,
        microRoughnessAmount: 0.02,
      },
      secondary: {
        color: '#7FC8A9',
        secondaryColor: '#66B493',
        finish: 'ceramic',
        roughness: 0.18,
        metalness: 0.02,
        clearcoat: 0.86,
        clearcoatRoughness: 0.1,
        microRoughnessScale: 9.0,
        microRoughnessAmount: 0.025,
      },
      accent: {
        color: '#C4B5FD',
        finish: 'ceramic',
        roughness: 0.2,
        metalness: 0.12,
        clearcoat: 0.78,
        clearcoatRoughness: 0.12,
        iridescence: 0.5,
        emissive: '#C4B5FD',
        emissiveIntensity: 0.28,
        microRoughnessScale: 12.0,
        microRoughnessAmount: 0.03,
      },
      glass: {
        color: '#E6DCFF',
        finish: 'frosted-glass',
        roughness: 0.22,
        metalness: 0.0,
        clearcoat: 0.72,
        clearcoatRoughness: 0.11,
        iridescence: 0.35,
        transmission: 0.75,
        ior: 1.46,
        thickness: 0.85,
        microRoughnessScale: 24.0,
        microRoughnessAmount: 0.045,
      },
      stage: {
        color: '#DDE9E4',
        finish: 'ceramic',
        roughness: 0.62,
        metalness: 0.0,
        clearcoat: 0.18,
        clearcoatRoughness: 0.36,
        microRoughnessScale: 5.5,
        microRoughnessAmount: 0.02,
      },
    },
  },
};

export const STARTER_PALETTE_LIST: readonly PaletteDefinition[] = [
  STARTER_PALETTES['pastel-studio'],
  STARTER_PALETTES['terracotta-copper'],
  STARTER_PALETTES['dark-industrial'],
  STARTER_PALETTES['mint-ceramic'],
];

export function createStudioMaterial(
  config: MaterialConfig,
  options?: StudioMaterialOptions,
): MeshPhysicalNodeMaterial {
  const material = new MeshPhysicalNodeMaterial();
  const allowTransmission = options?.allowTransmission ?? true;

  material.color.set(config.color);
  material.roughness = config.roughness;
  material.metalness = config.metalness;
  material.clearcoat = config.clearcoat;
  material.clearcoatRoughness = config.clearcoatRoughness;

  if (config.sheen !== undefined && config.sheen > 0) {
    material.sheen = config.sheen;
    material.sheenRoughness = config.sheenRoughness ?? 0.68;
    material.sheenColor.set(config.color);
  }

  if (config.iridescence !== undefined && config.iridescence > 0) {
    material.iridescence = config.iridescence;
    material.iridescenceIOR = 1.32;
  }

  if (config.transmission !== undefined && config.transmission > 0) {
    if (allowTransmission) {
      material.transmission = config.transmission;
      material.ior = config.ior ?? 1.48;
      material.thickness = config.thickness ?? 0.6;
      material.attenuationColor.set(config.color);
      material.attenuationDistance = 2.4;
    } else {
      material.transparent = true;
      material.opacity = 0.74;
      material.clearcoat = Math.max(config.clearcoat, 0.9);
    }
  }

  const baseColorNode = color(config.color);
  // Subtle grounding gradient: secondaryColor acts as rich lower tone, primary stays clean near top
  const albedoNode = config.secondaryColor
    ? mix(
        color(config.secondaryColor),
        baseColorNode,
        smoothstep(float(-0.45), float(0.75), positionLocal.y),
      )
    : baseColorNode;

  const isAnisotropicMetal =
    config.finish === 'brushed-metal' || config.finish === 'satin-brass';

  if (config.finish === 'terrazzo-stone') {
    const mineralNoise = mx_noise_float(
      positionLocal.mul(float(5.5)),
      float(0.08),
      float(0.0),
    );
    const speckleField = mx_noise_float(
      positionLocal.mul(float(config.speckleScale ?? 18.0)),
      float(1.0),
      float(0.0),
    );
    const speckleMask = smoothstep(float(0.52), float(0.6), speckleField);
    const stoneBase = albedoNode.mul(float(1.0).add(mineralNoise));
    material.colorNode = mix(
      stoneBase,
      color(config.speckleColor ?? '#9E9385'),
      speckleMask,
    );

    const porousRoughness = mx_noise_float(
      positionLocal.mul(float(config.microRoughnessScale)),
      float(config.microRoughnessAmount),
      float(0.0),
    );
    material.roughnessNode = clamp(
      float(config.roughness).add(porousRoughness),
      float(0.25),
      float(0.95),
    );
  } else if (isAnisotropicMetal) {
    const brushCoord = positionLocal.mul(vec3(28.0, 2.4, 28.0));
    const grain = mx_noise_float(brushCoord, float(1.0), float(0.0));
    const roughnessDelta = grain.mul(float(config.microRoughnessAmount));
    material.roughnessNode = clamp(
      float(config.roughness).add(roughnessDelta),
      float(0.06),
      float(0.92),
    );
    material.colorNode = albedoNode.mul(float(1.0).add(grain.mul(float(0.03))));
  } else {
    const microCoord = positionLocal.mul(float(config.microRoughnessScale));
    const microNoise = mx_noise_float(
      microCoord,
      float(config.microRoughnessAmount),
      float(0.0),
    );
    material.roughnessNode = clamp(
      float(config.roughness).add(microNoise),
      float(0.04),
      float(0.96),
    );
    if (config.secondaryColor) {
      material.colorNode = albedoNode;
    }
  }

  if (config.emissive && (config.emissiveIntensity ?? 0) > 0) {
    material.emissive.set(config.emissive);
    material.emissiveIntensity = config.emissiveIntensity ?? 0;
    material.emissiveNode = color(config.emissive).mul(
      float(config.emissiveIntensity ?? 0),
    );
  }

  return material;
}

export function createStageMaterial(
  stageHex: string,
  backdropHex: string,
): MeshStandardNodeMaterial {
  const material = new MeshStandardNodeMaterial();
  material.color.set(stageHex);
  material.roughness = 0.88;
  material.metalness = 0.0;
  material.envMapIntensity = 0.25;

  const radialFade = smoothstep(
    float(2.3),
    float(5.3),
    length(positionWorld.xz),
  );
  material.colorNode = mix(color(stageHex), color(backdropHex), radialFade);

  return material;
}

export function createStudioMaterialSet(
  palette: PaletteDefinition,
  options?: StudioMaterialOptions,
): StudioMaterialSet {
  const materials: StudioMaterialSet['materials'] = {
    primary: createStudioMaterial(palette.materials.primary, options),
    secondary: createStudioMaterial(palette.materials.secondary, options),
    accent: createStudioMaterial(palette.materials.accent, options),
    glass: createStudioMaterial(palette.materials.glass, options),
    stage: createStageMaterial(palette.stageTint, palette.backdrop),
  };

  return {
    paletteId: palette.id,
    materials,
    dispose() {
      for (const material of Object.values(materials)) {
        material.dispose();
      }
    },
  };
}
