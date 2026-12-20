import type { MaterialPalette } from '../core/types';

/**
 * Starter neutral material palette demonstrating the universal glTF 2.0 workflow
 * (Albedo + OpenGL Normal +Y + ORM + optional Emissive).
 * Replace or extend this file for your new kit.
 */
export const STARTER_PALETTE: MaterialPalette = {
  olive_metal: {
    id: 'olive_metal',
    label: 'Painted Metal (Olive)',
    color: '#6b7556',
    style: 'painted_metal',
    roughness: 0.56,
    metalness: 0.25,
    normalStrength: 0.55,
  },
  steel: {
    id: 'steel',
    label: 'Brushed Steel',
    color: '#9aa4b2',
    style: 'brushed_steel',
    roughness: 0.34,
    metalness: 0.9,
    normalStrength: 0.4,
  },
  dark_rubber: {
    id: 'dark_rubber',
    label: 'Matte Rubber / Trim',
    color: '#2b2f36',
    style: 'rubber',
    roughness: 0.9,
    metalness: 0.02,
    normalStrength: 0.65,
  },
  hazard_yellow: {
    id: 'hazard_yellow',
    label: 'Hazard Paint',
    color: '#d9a430',
    style: 'painted_metal',
    roughness: 0.48,
    metalness: 0.12,
    normalStrength: 0.35,
  },
  crate_wood: {
    id: 'crate_wood',
    label: 'Crate Wood',
    color: '#946e48',
    style: 'wood',
    roughness: 0.82,
    metalness: 0.0,
    normalStrength: 0.5,
  },
  beacon_amber: {
    id: 'beacon_amber',
    label: 'Amber Beacon Lens',
    color: '#ff9d2e',
    style: 'emissive',
    roughness: 0.18,
    metalness: 0.05,
    emissive: '#ff8a1f',
    normalStrength: 0.2,
  },
  concrete: {
    id: 'concrete',
    label: 'Concrete',
    color: '#8f9396',
    style: 'concrete',
    roughness: 0.92,
    metalness: 0.0,
    normalStrength: 0.6,
  },
};
