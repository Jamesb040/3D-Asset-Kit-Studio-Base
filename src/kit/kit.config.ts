import type { StudioConfig } from '../core/types';

/**
 * Single configuration file controlling the entire locked `src/core/` studio.
 * Copy this template folder for a new kit, then edit ONLY files inside `src/kit/`.
 */
export const STUDIO_CONFIG: StudioConfig = {
  title: 'Toy Workshop Studio',
  subtitle: '3D Asset Kit Base',
  version: 'v2.1.0',

  // 'low-poly' | 'stylized' | 'high-poly'
  qualityProfile: 'stylized',

  // 1024 | 2048 | 4096
  atlasSize: 2048,

  // Bottom-right reserved square watermark-free zone (pixels at 2048²; auto-scaled). Set 0 to disable.
  watermarkSize: 256,

  scaleBar: {
    enabled: true,
    heightMeters: 1.7,
    label: '1.7 m',
  },

  defaultExportResolution: 1024,
  defaultExportFormat: 'png',

  video: {
    resolution: '720p', // '720p' | '1080p'
    fps: 60,            // 30 | 60
    secondsPerAsset: 4,
    secondsGroupFinale: 6,
  },

  features: {
    enableVideo: true,
    enableDepth: true,
    enableEmissive: true,
    enablePrompts: true,
    enableRefPack: true,
    enableQualitySwitcher: true,
    sunnyTheme: true,
  },
};
