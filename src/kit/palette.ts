import type { MaterialPalette } from '../core/types';

/**
 * Cheerful Sunny Toy Workshop starter palette (universal glTF 2.0 PBR).
 * Replace or extend this file for your own kit.
 */
export const STARTER_PALETTE: MaterialPalette = {
  warm_pine: {
    id: 'warm_pine',
    label: 'Warm Pine Wood',
    color: '#e5a965',
    style: 'wood',
    roughness: 0.72,
    metalness: 0.0,
    normalStrength: 0.48,
  },
  coral_paint: {
    id: 'coral_paint',
    label: 'Coral Toy Paint',
    color: '#ff6b5e',
    style: 'painted_metal',
    roughness: 0.42,
    metalness: 0.08,
    normalStrength: 0.35,
  },
  teal_paint: {
    id: 'teal_paint',
    label: 'Teal Toy Paint',
    color: '#17bfa6',
    style: 'painted_metal',
    roughness: 0.42,
    metalness: 0.08,
    normalStrength: 0.35,
  },
  sun_yellow: {
    id: 'sun_yellow',
    label: 'Sun Yellow Paint',
    color: '#ffc93c',
    style: 'plastic',
    roughness: 0.34,
    metalness: 0.02,
    normalStrength: 0.25,
  },
  cream_paint: {
    id: 'cream_paint',
    label: 'Cream Painted Trim',
    color: '#fff4dc',
    style: 'plastic',
    roughness: 0.48,
    metalness: 0.0,
    normalStrength: 0.25,
  },
  sky_blue: {
    id: 'sky_blue',
    label: 'Sky Blue Paint',
    color: '#4ea8ff',
    style: 'painted_metal',
    roughness: 0.4,
    metalness: 0.1,
    normalStrength: 0.35,
  },
  navy_iron: {
    id: 'navy_iron',
    label: 'Navy Steel',
    color: '#2e3c6b',
    style: 'brushed_steel',
    roughness: 0.32,
    metalness: 0.85,
    normalStrength: 0.4,
  },
  beacon_glow: {
    id: 'beacon_glow',
    label: 'Lighthouse Sun Glow',
    color: '#ffe169',
    style: 'emissive',
    roughness: 0.18,
    metalness: 0.0,
    emissive: '#ffd140',
    normalStrength: 0.2,
  },
};
