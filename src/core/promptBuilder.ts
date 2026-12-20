import type { PackedTab } from './atlasPacker';
import type { MaterialPalette, TabKitDefinition } from './types';

export interface GeneratedPrompts {
  albedo: string;
  normal: string;
  depth: string;
  roughness: string;
  metalness: string;
  ao: string;
  orm: string;
  emissive: string;
}

function summarizeMaterials(palette: MaterialPalette): string {
  return Object.values(palette)
    .map(
      (m) =>
        `- ${m.label} (${m.id}): base ${m.color}, style=${m.style}, roughness=${m.roughness.toFixed(2)}, metalness=${m.metalness.toFixed(2)}${m.emissive ? `, emissive=${m.emissive}` : ''}`,
    )
    .join('\n');
}

/**
 * Generates NB3-friendly, single-purpose grayscale/color prompts.
 * The studio app automatically packs AO + Roughness + Metalness into a
 * glTF 2.0 ORM texture and can fold Depth/Height into Normal (+Y) + crevice AO.
 */
export function buildTexturePrompts(tab: TabKitDefinition, layout: PackedTab): GeneratedPrompts {
  const size = layout.atlasSize;
  const wm = layout.watermark;
  const wmLine =
    wm.w > 0
      ? `Leave the bottom-right ${wm.w}x${wm.h}px reserved safe zone completely flat and empty (zero text, watermarks, or details).`
      : 'No watermark or text anywhere on the sheet.';
  const styleHint = tab.stylePromptHint ? `\nArt direction: ${tab.stylePromptHint}` : '';
  const materials = summarizeMaterials(tab.palette);
  const assetList = tab.props.map((p) => p.name).join(', ');

  return {
    albedo: [
      `Use the provided ${size}x${size} UV atlas reference for "${tab.title}" (${assetList}).`,
      `Keep every UV island in its exact pixel position, shape, and boundary margin on background #14171d.`,
      wmLine,
      `Output a flat, orthographic, unlit PBR Albedo / Base Color texture (NO baked directional shadows, NO cast lighting, NO perspective).`,
      styleHint,
      `Materials:`,
      materials,
    ]
      .filter(Boolean)
      .join('\n'),

    normal: [
      `Generate a pixel-aligned ${size}x${size} tangent-space Normal Map (OpenGL +Y green channel up) matching the exact UV islands of "${tab.title}".`,
      `Flat neutral background MUST be rgb(128, 128, 255).`,
      wmLine,
      `Add crisp panel seams, edge bevels, surface grain, fabric weave, rivets, and fine relief appropriate to each material.`,
      `Do NOT add perspective, lighting gradients, or colored albedo.`,
      `Materials:`,
      materials,
    ].join('\n'),

    depth: [
      `Generate a pixel-aligned ${size}x${size} grayscale Height / Depth Map matching the exact UV islands of "${tab.title}".`,
      `Neutral mid-gray background #808080. Brighter values = raised bevels, trim, rivets, ribs; darker values = recessed seams, grooves, vents.`,
      wmLine,
      `Strictly pure grayscale orthographic height map — NO lighting, NO shadows, NO color.`,
      `Materials:`,
      materials,
    ].join('\n'),

    roughness: [
      `Generate a pixel-aligned ${size}x${size} grayscale linear Roughness Map matching the exact UV islands of "${tab.title}".`,
      `Black (#000000) = mirror glossy, mid-gray (#808080) = satin/painted, bright white (#e0e0e0) = matte rubber/concrete/fabric/wood.`,
      `Flat neutral background: #d0d0d0.`,
      wmLine,
      `Strictly pure grayscale — NO color, NO baked lighting.`,
      `Materials:`,
      materials,
    ].join('\n'),

    metalness: [
      `Generate a pixel-aligned ${size}x${size} grayscale Metalness Mask matching the exact UV islands of "${tab.title}".`,
      `Pure white (#ffffff) = bare conductive metals (steel, iron, chrome, brass). Pure black (#000000) = all non-metals (wood, rubber, fabric, concrete, glass, heavy paint).`,
      `Flat background: #000000.`,
      wmLine,
      `Strictly crisp black/white grayscale mask — NO gradients except subtle scratched metal wear.`,
      `Materials:`,
      materials,
    ].join('\n'),

    ao: [
      `Generate a pixel-aligned ${size}x${size} grayscale Ambient Occlusion (AO) Map matching the exact UV islands of "${tab.title}".`,
      `White (#ffffff) = fully open exposed surfaces. Darker grays = subtle crevices, seams, recessed edges, and joints.`,
      `Flat background: #ffffff.`,
      wmLine,
      `Strictly pure grayscale AO — NO directional shadows, NO color.`,
      `Materials:`,
      materials,
    ].join('\n'),

    orm: [
      `Generate a pixel-aligned ${size}x${size} linear ORM packed PBR map matching the exact UV islands of "${tab.title}".`,
      `(Tip: If your image generator struggles with packed RGB maps, generate separate AO, Roughness, and Metalness grayscale maps instead — this studio packs them automatically.)`,
      `Channel packing: R=Ambient Occlusion, G=Roughness, B=Metalness. Background: rgb(255, 210, 0).`,
      wmLine,
      `Materials:`,
      materials,
    ].join('\n'),

    emissive: [
      `Generate a pixel-aligned ${size}x${size} Emissive Map matching the exact UV islands of "${tab.title}".`,
      `Background and all non-glowing parts MUST be pure black (#000000).`,
      wmLine,
      `Paint only glowing lenses, beacons, LEDs, screens, or embers with clean saturated light cores.`,
      `Materials:`,
      materials,
    ].join('\n'),
  };
}
