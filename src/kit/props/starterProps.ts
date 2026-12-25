import {
  createBevelBox,
  createConePart,
  createCylinderPart,
  createLathePart,
  createSpherePart,
  createTaperedBox,
  createTorusPart,
  groundToY0,
  placeAt,
} from '../../core/geometryKit';
import type { PropBlueprint } from '../../core/types';

function makeToyCrate(): PropBlueprint {
  return {
    id: 'toy-crate',
    name: 'Toy Crate',
    description: 'Cheerful pine crate with coral straps, sun-yellow latch, and navy handles.',
    mode: 'merged',
    subParts: [
      {
        name: 'CoreBox',
        materialId: 'warm_pine',
        geometry: groundToY0(createBevelBox(1.05, 0.72, 0.78, 0.035)),
      },
      {
        name: 'Lid',
        materialId: 'coral_paint',
        geometry: placeAt(createBevelBox(1.12, 0.11, 0.85, 0.03), 0, 0.74, 0),
      },
      {
        name: 'StrapLeft',
        materialId: 'teal_paint',
        geometry: placeAt(createBevelBox(0.09, 0.79, 0.87, 0.015), -0.32, 0.415, 0),
      },
      {
        name: 'StrapRight',
        materialId: 'teal_paint',
        geometry: placeAt(createBevelBox(0.09, 0.79, 0.87, 0.015), 0.32, 0.415, 0),
      },
      {
        name: 'LatchFront',
        materialId: 'sun_yellow',
        geometry: placeAt(createBevelBox(0.18, 0.14, 0.05, 0.012), 0, 0.65, 0.41),
      },
      {
        name: 'KnobTop',
        materialId: 'navy_iron',
        geometry: placeAt(createSpherePart(0.055, 10, 8), 0, 0.82, 0),
      },
    ],
  };
}

function makeStripedBarrel(): PropBlueprint {
  return {
    id: 'striped-barrel',
    name: 'Striped Barrel',
    description: 'Teal & cream lathe-turned toy barrel with golden rings.',
    mode: 'merged',
    subParts: [
      {
        name: 'Body',
        materialId: 'teal_paint',
        geometry: groundToY0(
          createLathePart(
            [
              [0.01, 0],
              [0.31, 0],
              [0.37, 0.25],
              [0.39, 0.52],
              [0.37, 0.79],
              [0.31, 1.04],
              [0.01, 1.04],
            ],
            18,
          ),
        ),
      },
      {
        name: 'StripeCream',
        materialId: 'cream_paint',
        geometry: placeAt(createCylinderPart(0.394, 0.394, 0.22, 18), 0, 0.52, 0),
      },
      {
        name: 'TopRing',
        materialId: 'sun_yellow',
        geometry: placeAt(createTorusPart(0.34, 0.025, 8, 20), 0, 0.86, 0, Math.PI / 2, 0, 0),
      },
      {
        name: 'BottomRing',
        materialId: 'sun_yellow',
        geometry: placeAt(createTorusPart(0.34, 0.025, 8, 20), 0, 0.18, 0, Math.PI / 2, 0, 0),
      },
      {
        name: 'Cap',
        materialId: 'coral_paint',
        geometry: placeAt(createCylinderPart(0.06, 0.065, 0.06, 12), 0.11, 1.06, 0),
      },
    ],
  };
}

function makeToyArchBarrier(): PropBlueprint {
  return {
    id: 'toy-arch-barrier',
    name: 'Workshop Arch',
    description: 'Bright tapered pedestal posts supporting a rounded cream-and-sky crossbar.',
    mode: 'merged',
    subParts: [
      {
        name: 'PostLeft',
        materialId: 'sky_blue',
        geometry: groundToY0(placeAt(createTaperedBox(0.34, 0.34, 0.24, 0.24, 0.86), -0.62, 0, 0)),
      },
      {
        name: 'PostRight',
        materialId: 'sky_blue',
        geometry: groundToY0(placeAt(createTaperedBox(0.34, 0.34, 0.24, 0.24, 0.86), 0.62, 0, 0)),
      },
      {
        name: 'BeamMain',
        materialId: 'cream_paint',
        geometry: placeAt(createBevelBox(1.58, 0.24, 0.24, 0.03), 0, 0.8, 0),
      },
      {
        name: 'AccentCenter',
        materialId: 'coral_paint',
        geometry: placeAt(createBevelBox(0.46, 0.26, 0.26, 0.02), 0, 0.8, 0),
      },
      {
        name: 'FinialLeft',
        materialId: 'sun_yellow',
        geometry: placeAt(createSpherePart(0.085, 10, 8), -0.62, 0.99, 0),
      },
      {
        name: 'FinialRight',
        materialId: 'sun_yellow',
        geometry: placeAt(createSpherePart(0.085, 10, 8), 0.62, 0.99, 0),
      },
    ],
  };
}

function makeSpinningLighthouse(): PropBlueprint {
  return {
    id: 'spinning-lighthouse',
    name: 'Spinning Lighthouse',
    description: 'Nested rig example: Tower -> LanternRoom -> BeaconSpin with exported glTF AnimationClip.',
    mode: 'rigged',
    subParts: [
      {
        name: 'BaseDeck',
        materialId: 'navy_iron',
        pivot: 'Tower',
        geometry: groundToY0(createCylinderPart(0.56, 0.64, 0.16, 16)),
      },
      {
        name: 'LowerStripe',
        materialId: 'coral_paint',
        pivot: 'Tower',
        geometry: placeAt(createCylinderPart(0.46, 0.52, 0.52, 16), 0, 0.42, 0),
      },
      {
        name: 'MidStripe',
        materialId: 'cream_paint',
        pivot: 'Tower',
        geometry: placeAt(createCylinderPart(0.4, 0.46, 0.5, 16), 0, 0.93, 0),
      },
      {
        name: 'UpperStripe',
        materialId: 'coral_paint',
        pivot: 'Tower',
        geometry: placeAt(createCylinderPart(0.35, 0.4, 0.42, 16), 0, 1.39, 0),
      },
      {
        name: 'LanternGallery',
        materialId: 'teal_paint',
        pivot: 'LanternRoom',
        parentPivot: 'Tower',
        pivotOrigin: [0, 1.64, 0],
        geometry: placeAt(createCylinderPart(0.42, 0.36, 0.1, 16), 0, 1.65, 0),
      },
      {
        name: 'RoofCone',
        materialId: 'navy_iron',
        pivot: 'LanternRoom',
        parentPivot: 'Tower',
        pivotOrigin: [0, 1.64, 0],
        geometry: placeAt(createConePart(0.36, 0.36, 16), 0, 2.26, 0),
      },
      {
        name: 'BeaconCore',
        materialId: 'navy_iron',
        pivot: 'BeaconSpin',
        parentPivot: 'LanternRoom',
        pivotOrigin: [0, 1.9, 0],
        geometry: placeAt(createCylinderPart(0.14, 0.14, 0.3, 12), 0, 1.9, 0),
      },
      {
        name: 'BeaconLensA',
        materialId: 'beacon_glow',
        pivot: 'BeaconSpin',
        parentPivot: 'LanternRoom',
        pivotOrigin: [0, 1.9, 0],
        geometry: placeAt(createCylinderPart(0.12, 0.12, 0.08, 12), 0, 1.9, 0.16, Math.PI / 2, 0, 0),
      },
      {
        name: 'BeaconLensB',
        materialId: 'beacon_glow',
        pivot: 'BeaconSpin',
        parentPivot: 'LanternRoom',
        pivotOrigin: [0, 1.9, 0],
        geometry: placeAt(createCylinderPart(0.12, 0.12, 0.08, 12), 0, 1.9, -0.16, Math.PI / 2, 0, 0),
      },
    ],
    animations: [
      {
        name: 'BeaconSpinLoop',
        duration: 4,
        tracks: [
          {
            pivot: 'BeaconSpin',
            property: 'rotation.y',
            times: [0, 1, 2, 3, 4],
            values: [0, Math.PI * 0.5, Math.PI, Math.PI * 1.5, Math.PI * 2],
          },
        ],
      },
    ],
    onAnimate: (root, delta) => {
      const spinner = root.getObjectByName('BeaconSpin');
      if (spinner) spinner.rotation.y += delta * 1.57;
    },
  };
}

export const STARTER_PROPS: PropBlueprint[] = [
  makeToyCrate(),
  makeStripedBarrel(),
  makeToyArchBarrier(),
  makeSpinningLighthouse(),
];
