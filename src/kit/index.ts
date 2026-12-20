import type { KitDefinition } from '../core/types';
import { STUDIO_CONFIG } from './kit.config';
import { STARTER_PALETTE } from './palette';
import { STARTER_PROPS } from './props/starterProps';

export { STUDIO_CONFIG };

export const REGISTERED_KITS: KitDefinition[] = [
  {
    id: 'starter-kit',
    title: 'Starter Sample Kit',
    description: 'Minimal example showing merged static props, rigged rotating pivots, and glTF 2.0 PBR.',
    tabs: [
      {
        id: 'starter_props',
        title: 'Starter Props',
        subtitle: '3 static + 1 rigged asset',
        badge: 'Demo',
        atlasPreset: 'auto-grid',
        stylePromptHint: 'Clean stylized game-ready hard-surface industrial props with subtle edge wear.',
        palette: STARTER_PALETTE,
        props: STARTER_PROPS,
      },
    ],
  },
];
