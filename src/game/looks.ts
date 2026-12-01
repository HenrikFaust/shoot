/** Everything the wardrobe can change about a character. Team colour stays on the shirt. */
export type HatStyle =
  | 'none' | 'helmet' | 'cap' | 'beanie' | 'hair' | 'hairLong' | 'mohawk' | 'headband'
  | 'ninja' | 'astronaut' | 'pirate' | 'robot' | 'chef' | 'knight';
export type FaceStyle = 'smile' | 'grin' | 'serious' | 'cool' | 'surprised' | 'ninja' | 'robot' | 'pirate';
export type Accessory = 'none' | 'backpack' | 'scarf' | 'cape';

export interface Look {
  skin: number;
  hat: HatStyle;
  hatColor: number;
  face: FaceStyle;
  accessory: Accessory;
  pants: number;
  /** id of a star costume, overrides parts while worn */
  costume: string | null;
}

export interface Option<T> {
  id: T;
  name: string;
}

export const SKIN_TONES = [0xffe0bd, 0xffd7a8, 0xf5c897, 0xe0a370, 0xc68642, 0x8d5524, 0x5c3a21, 0xffcc4d];
export const HAIR_COLORS = [0x2b1d14, 0x5a3a22, 0xa0522d, 0xd9a441, 0xf2e6c9, 0x1b1b1b, 0xe0457b, 0x3d8bff, 0x3fcf6e, 0xff8a1f];
export const PANTS_COLORS = [0, 0x2a2f45, 0x1b1b1b, 0x4a5a2a, 0x5a3a22, 0xd9d0c0, 0x3d6ab0];

export const HATS: Option<HatStyle>[] = [
  { id: 'helmet', name: 'Helm' }, { id: 'cap', name: 'Kappe' }, { id: 'beanie', name: 'Mütze' },
  { id: 'hair', name: 'Kurze Haare' }, { id: 'hairLong', name: 'Lange Haare' }, { id: 'mohawk', name: 'Irokese' },
  { id: 'headband', name: 'Stirnband' }, { id: 'none', name: 'Glatze' },
];
export const FACES: Option<FaceStyle>[] = [
  { id: 'smile', name: 'Lächeln' }, { id: 'grin', name: 'Grinsen' }, { id: 'serious', name: 'Ernst' },
  { id: 'cool', name: 'Sonnenbrille' }, { id: 'surprised', name: 'Überrascht' },
];
export const ACCESSORIES: Option<Accessory>[] = [
  { id: 'none', name: 'Nichts' }, { id: 'backpack', name: 'Rucksack' }, { id: 'scarf', name: 'Schal' }, { id: 'cape', name: 'Umhang' },
];

export interface Costume {
  id: string;
  name: string;
  /** total campaign stars needed */
  stars: number;
  hat: HatStyle;
  face: FaceStyle;
  accessory?: Accessory;
  skin?: number;
  /** shirt colour instead of the team colour (team colour moves to the stripe) */
  torso?: number;
  pants?: number;
}

export const COSTUMES: Costume[] = [
  { id: 'ninja', name: 'Ninja', stars: 3, hat: 'ninja', face: 'ninja', torso: 0x22252e, pants: 0x15171d },
  { id: 'pirate', name: 'Pirat', stars: 6, hat: 'pirate', face: 'pirate', accessory: 'none', torso: 0xf2ece0, pants: 0x2a2f45 },
  { id: 'chef', name: 'Koch', stars: 9, hat: 'chef', face: 'grin', torso: 0xffffff, pants: 0x2a2f45 },
  { id: 'robot', name: 'Roboter', stars: 12, hat: 'robot', face: 'robot', skin: 0x9aa5b5, torso: 0x7d889e, pants: 0x5d6a86 },
  { id: 'astronaut', name: 'Astronaut', stars: 16, hat: 'astronaut', face: 'smile', accessory: 'backpack', torso: 0xf1f4f8, pants: 0xe1e6ee },
  { id: 'knight', name: 'Ritter', stars: 20, hat: 'knight', face: 'serious', accessory: 'cape', torso: 0xb9c3d4, pants: 0x7d889e },
];

export const DEFAULT_LOOK: Look = {
  skin: 0xf5c897, hat: 'helmet', hatColor: 0x2b1d14, face: 'smile', accessory: 'none', pants: 0, costume: null,
};

const pick = <T,>(a: readonly T[]) => a[(Math.random() * a.length) | 0];

/** Random everyday look for bots. */
export function randomLook(): Look {
  return {
    skin: pick(SKIN_TONES),
    hat: pick(['helmet', 'helmet', 'cap', 'beanie', 'hair', 'hairLong', 'mohawk', 'headband'] as const),
    hatColor: pick(HAIR_COLORS.slice(0, 6)),
    face: pick(['smile', 'smile', 'grin', 'serious', 'cool'] as const),
    accessory: pick(['none', 'none', 'none', 'backpack', 'scarf'] as const),
    pants: 0,
    costume: null,
  };
}

/** The parts actually drawn once a costume is applied. */
export function resolveLook(look: Look): Look & { torso?: number } {
  const c = COSTUMES.find((x) => x.id === look.costume);
  if (!c) return look;
  return {
    ...look,
    hat: c.hat,
    face: c.face,
    accessory: c.accessory ?? look.accessory,
    skin: c.skin ?? look.skin,
    pants: c.pants ?? look.pants,
    torso: c.torso,
  };
}
