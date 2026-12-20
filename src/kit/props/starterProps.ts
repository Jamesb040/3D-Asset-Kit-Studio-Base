import {
  createBevelBox,
  createCylinderPart,
  createExtrudePolygon,
  createLathePart,
  groundToY0,
  placeAt,
} from '../../core/geometryKit';
import type { PropBlueprint } from '../../core/types';

function makeSupplyCrate(): PropBlueprint {
  return {
    id: 'supply-crate',
    name: 'Supply Crate',
    description: 'Static merged crate with reinforced frame slats and steel latches.',
    mode: 'merged',
    subParts: [
      {
        name: 'CoreBox',
        materialId: 'crate_wood',
        geometry: groundToY0(createBevelBox(1.1, 0.72, 0.78, 0.025)),
      },
      {
        name: 'Lid',
        materialId: 'olive_metal',
        geometry: placeAt(createBevelBox(1.16, 0.1, 0.84, 0.02), 0, 0.74, 0),
      },
      {
        name: 'StrapLeft',
        materialId: 'steel',
        geometry: placeAt(createBevelBox(0.08, 0.78, 0.82, 0.01), -0.34, 0.4, 0),
      },
      {
        name: 'StrapRight',
        materialId: 'steel',
        geometry: placeAt(createBevelBox(0.08, 0.78, 0.82, 0.01), 0.34, 0.4, 0),
      },
      {
        name: 'LatchFront',
        materialId: 'hazard_yellow',
        geometry: placeAt(createBevelBox(0.14, 0.12, 0.04, 0.008), 0, 0.66, 0.41),
      },
    ],
  };
}

function makeFuelDrum(): PropBlueprint {
  return {
    id: 'fuel-drum',
    name: 'Fuel Drum',
    description: 'Lathe-turned drum with rolled ribs and steel cap.',
    mode: 'merged',
    subParts: [
      {
        name: 'Body',
        materialId: 'olive_metal',
        geometry: groundToY0(
          createLathePart(
            [
              [0.01, 0],
              [0.32, 0],
              [0.34, 0.05],
              [0.34, 0.34],
              [0.36, 0.37],
              [0.34, 0.4],
              [0.34, 0.66],
              [0.36, 0.69],
              [0.34, 0.72],
              [0.34, 1.0],
              [0.32, 1.05],
              [0.01, 1.05],
            ],
            18,
          ),
        ),
      },
      {
        name: 'HazardBand',
        materialId: 'hazard_yellow',
        geometry: placeAt(createCylinderPart(0.346, 0.346, 0.16, 18), 0, 0.53, 0),
      },
      {
        name: 'FillerCap',
        materialId: 'steel',
        geometry: placeAt(createCylinderPart(0.055, 0.06, 0.05, 10), 0.14, 1.07, 0),
      },
      {
        name: 'VentCap',
        materialId: 'dark_rubber',
        geometry: placeAt(createCylinderPart(0.035, 0.035, 0.04, 8), -0.14, 1.065, 0),
      },
    ],
  };
}

function makeJerseyBarrier(): PropBlueprint {
  const profile: Array<[number, number]> = [
    [-0.32, 0],
    [0.32, 0],
    [0.3, 0.12],
    [0.18, 0.36],
    [0.11, 0.92],
    [-0.11, 0.92],
    [-0.18, 0.36],
    [-0.3, 0.12],
  ];
  return {
    id: 'jersey-barrier',
    name: 'Concrete Barrier',
    description: 'Extruded jersey barrier with rubber feet and warning stripes.',
    mode: 'merged',
    subParts: [
      {
        name: 'MainBody',
        materialId: 'concrete',
        geometry: groundToY0(placeAt(createExtrudePolygon(profile, 2.0, 0.02), 0, 0, 0, 0, Math.PI / 2, 0)),
      },
      {
        name: 'TopStrip',
        materialId: 'hazard_yellow',
        geometry: placeAt(createBevelBox(1.88, 0.12, 0.25, 0.01), 0, 0.86, 0),
      },
      {
        name: 'FootLeft',
        materialId: 'dark_rubber',
        geometry: placeAt(createBevelBox(0.24, 0.08, 0.68, 0.01), -0.72, 0.04, 0),
      },
      {
        name: 'FootRight',
        materialId: 'dark_rubber',
        geometry: placeAt(createBevelBox(0.24, 0.08, 0.68, 0.01), 0.72, 0.04, 0),
      },
    ],
  };
}

function makeRotatingBeacon(): PropBlueprint {
  return {
    id: 'rotating-beacon',
    name: 'Signal Beacon',
    description: 'Rigged asset example: rotating Rotor pivot with glowing emissive lens.',
    mode: 'rigged',
    subParts: [
      {
        name: 'BasePlinth',
        materialId: 'dark_rubber',
        pivot: 'Base',
        geometry: groundToY0(createCylinderPart(0.32, 0.4, 0.16, 12)),
      },
      {
        name: 'StandPost',
        materialId: 'steel',
        pivot: 'Base',
        geometry: placeAt(createCylinderPart(0.09, 0.11, 1.05, 12), 0, 0.68, 0),
      },
      {
        name: 'RotorHousing',
        materialId: 'olive_metal',
        pivot: 'Rotor',
        pivotOrigin: [0, 1.24, 0],
        geometry: placeAt(createBevelBox(0.34, 0.24, 0.34, 0.02), 0, 1.32, 0),
      },
      {
        name: 'RotorLensA',
        materialId: 'beacon_amber',
        pivot: 'Rotor',
        pivotOrigin: [0, 1.24, 0],
        geometry: placeAt(createCylinderPart(0.11, 0.11, 0.06, 12), 0, 1.32, 0.18, Math.PI / 2, 0, 0),
      },
      {
        name: 'RotorLensB',
        materialId: 'beacon_amber',
        pivot: 'Rotor',
        pivotOrigin: [0, 1.24, 0],
        geometry: placeAt(createCylinderPart(0.11, 0.11, 0.06, 12), 0, 1.32, -0.18, Math.PI / 2, 0, 0),
      },
    ],
    onAnimate: (root, delta) => {
      const rotor = root.getObjectByName('Rotor');
      if (rotor) rotor.rotation.y += delta * 2.1;
    },
  };
}

export const STARTER_PROPS: PropBlueprint[] = [
  makeSupplyCrate(),
  makeFuelDrum(),
  makeJerseyBarrier(),
  makeRotatingBeacon(),
];
