import type { QualityProfile, QualityProfileId } from './types';

export const QUALITY_PROFILES: Record<QualityProfileId, QualityProfile> = {
  'low-poly': {
    id: 'low-poly',
    label: 'Low Poly',
    description: 'Crisp faceted silhouettes, fast viewport, mobile/web-ready triangle budgets.',
    flatShadingDefault: true,
    shadows: false,
    shadowMapSize: 1024,
    pixelRatioCap: 1.5,
    toneMappingExposure: 1.06,
    envMapIntensity: 0.78,
    keyLightIntensity: 2.25,
    rimLightIntensity: 0.85,
    defaultExportResolution: 1024,
    maxRecommendedTabTris: 15_000,
    maxRecommendedDrawCalls: 16,
  },
  stylized: {
    id: 'stylized',
    label: 'Stylized',
    description: 'Balanced bevels, soft studio shadows, rich ACES PBR response.',
    flatShadingDefault: false,
    shadows: true,
    shadowMapSize: 1024,
    pixelRatioCap: 2,
    toneMappingExposure: 1.08,
    envMapIntensity: 0.92,
    keyLightIntensity: 2.15,
    rimLightIntensity: 0.78,
    defaultExportResolution: 1024,
    maxRecommendedTabTris: 40_000,
    maxRecommendedDrawCalls: 24,
  },
  'high-poly': {
    id: 'high-poly',
    label: 'High Poly',
    description: 'Hero-detail smoothing, 2K soft shadows, maximum PBR fidelity.',
    flatShadingDefault: false,
    shadows: true,
    shadowMapSize: 2048,
    pixelRatioCap: 2,
    toneMappingExposure: 1.12,
    envMapIntensity: 1.05,
    keyLightIntensity: 2.35,
    rimLightIntensity: 0.9,
    defaultExportResolution: 2048,
    maxRecommendedTabTris: 150_000,
    maxRecommendedDrawCalls: 36,
  },
};

export function getQualityProfile(id: QualityProfileId): QualityProfile {
  return QUALITY_PROFILES[id];
}
