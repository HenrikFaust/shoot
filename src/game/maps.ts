export interface MapTheme {
  sky: number;
  ground: number;
  floorA: string;
  floorB: string;
  wall: [h: number, s: number, l: number];
  crate: number;
  tree: 'palm' | 'tree' | 'pine' | 'jungle';
  containers: number[];
  /** what surrounds the floating island */
  outside?: 'water' | 'space' | 'canyon' | 'stadium' | 'ice';
  water?: number;
  /** cliff colour of the island sides */
  cliff?: number;
  /** two greens for the grass clumps (light, dark) */
  bush?: [number, number];
}

export interface MapDef {
  id: string;
  name: string;
  desc: string;
  /** CSS gradient for the menu card */
  preview: string;
  theme: MapTheme;
  /**
   * Left half of the arena, mirrored automatically for the red side.
   * # wall · c crate · k container · b barrel · p tree/palm · h bush · j jump pad · A blue spawn
   */
  half: string[];
  /** id of the map whose scenery and building style this one borrows (Clash arenas) */
  decor?: string;
}

export const MAPS: MapDef[] = [
  {
    id: 'sandsturm',
    name: 'Dune',
    desc: 'Desert town · narrow alleys, palms, sandstone',
    preview: 'linear-gradient(135deg, #f4c97a, #c98b3c)',
    theme: {
      sky: 0xbfe3ff, ground: 0xf0cf8a, floorA: '#f6dca6', floorB: '#ecca8c',
      wall: [0.09, 0.5, 0.74], crate: 0xc98a4b, tree: 'palm', containers: [0xb5651d], outside: 'water', water: 0x3fb8d8, cliff: 0xc99a5b, bush: [0x9cc94a, 0x5f8a2a],
    },
    half: [
      '##################',
      '#AA......#........',
      '#A.......#..p.....',
      '#.....hh.#........',
      '#..c.....####..c..',
      '######......j#....',
      '#....#.......#....',
      '#.p..#..cc...#..b.',
      '#....#.......#.hh.',
      '#....###..####....',
      '#....hh...........',
      '#A..j......c......',
      '#A.........c......',
      '#....hh...........',
      '#....###..####....',
      '#....#.......#.hh.',
      '#.p..#..cc...#..b.',
      '#....#.......#....',
      '######......j#....',
      '#..c.....####..c..',
      '#.....hh.#........',
      '#A.......#..p.....',
      '#AA......#........',
      '##################',
    ],
  },
  {
    id: 'hafen',
    name: 'Cargo',
    desc: 'Harbour · colourful containers by the sea',
    preview: 'linear-gradient(135deg, #4aa3df, #c0392b 70%, #f39c12)',
    theme: {
      sky: 0xbfe3ff, ground: 0x3fa7e6, floorA: '#d3d9e0', floorB: '#c4cbd4',
      wall: [0.58, 0.1, 0.62], crate: 0xc98a4b, tree: 'tree',
      containers: [0xff5a4e, 0x3d8bff, 0xffa53b, 0x3fcf6e, 0xffd23f, 0xa66cff], outside: 'water', water: 0x2f8fd8, cliff: 0x8a95a5,
    },
    half: [
      '##################',
      '#A....kkk.........',
      '#A....kkk....kk...',
      '#..hh.........kk..',
      '#..b.....kk.......',
      '#........kk.j.b...',
      '#.kkk.............',
      '#.kkk....c...kkk..',
      '#.........c..kkkh.',
      '#....kk...........',
      '#....kk.....kk....',
      '#A..........kk....',
      '#A.j....hh........',
      '#....kk.....kk....',
      '#....kk.....kk....',
      '#.........c....hh.',
      '#.kkk....c...kkk..',
      '#.kkk........kkk..',
      '#........kk.j.....',
      '#..b.....kk...b...',
      '#..hh.........kk..',
      '#A....kkk....kk...',
      '#A....kkk.........',
      '##################',
    ],
  },
  {
    id: 'altstadt',
    name: 'Palermo',
    desc: 'Old town · brick, squares, backyards',
    preview: 'linear-gradient(135deg, #b5523b, #6b8e4e)',
    theme: {
      sky: 0xbfe3ff, ground: 0x6cc24a, floorA: '#d6cbbb', floorB: '#c8bcab',
      wall: [0.03, 0.55, 0.58], crate: 0xc98a4b, tree: 'tree', containers: [0x7f8c8d], outside: 'water', water: 0x3aa0d0, cliff: 0x9a7a52,
    },
    half: [
      '##################',
      '#A..#.....#.......',
      '#A..#.....#..c....',
      '#...#..b..#.......',
      '#...###.###...###.',
      '#....hh.......#...',
      '#..c.........j#...',
      '###...####....#...',
      '#.....#..#........',
      '#.....#..#.hh.b...',
      '#..p.....#........',
      '#A.......####.....',
      '#A.j.hh...........',
      '#..p..........##..',
      '#.....#..#.hh.##..',
      '#.....#..#........',
      '###...####....#...',
      '#..c.........j#...',
      '#....hh.......#...',
      '#...###.###...###.',
      '#...#..b..#.......',
      '#A..#.....#..c....',
      '#A..#.....#.......',
      '##################',
    ],
  },
];

export const MORE_MAPS: MapDef[] = [
  {
    id: 'frost',
    name: 'Frost',
    desc: 'Snow base · bunkers, pines, ice',
    preview: 'linear-gradient(135deg, #e8f4ff, #7fb8e0)',
    theme: {
      sky: 0xd6ecff, ground: 0xf4f8ff, floorA: '#eef3f9', floorB: '#e1e9f3',
      wall: [0.58, 0.28, 0.8], crate: 0x8a6a45, tree: 'pine', containers: [0x5d6a86, 0x7d889e, 0x2e6fb5],
      outside: 'ice', water: 0x4fa6dc, cliff: 0xc9dff0, bush: [0xf2f8ff, 0x9fc4e0],
    },
    half: [
      '##################',
      '#AA......k........',
      '#A.......k...hh...',
      '#..cc....k........',
      '#........kkkk..c..',
      '#####.........b...',
      '#...#..hh....j....',
      '#.p.#......###....',
      '#...#......#......',
      '#..........#..cc..',
      '#....cc...........',
      '#A..j.........hh..',
      '#A................',
      '#....cc...........',
      '#..........#..cc..',
      '#...#......#......',
      '#.p.#......###....',
      '#...#..hh....j....',
      '#####.........b...',
      '#........kkkk..c..',
      '#..cc....k........',
      '#A.......k...hh...',
      '#AA......k........',
      '##################',
    ],
  },
  {
    id: 'tempel',
    name: 'Temple',
    desc: 'Jungle · ruins, bushes, waterfalls',
    preview: 'linear-gradient(135deg, #3fae49, #7c8a6a 70%, #2f9a8a)',
    theme: {
      sky: 0xc6ecd0, ground: 0x4f9a3a, floorA: '#a9b894', floorB: '#9bab86',
      wall: [0.22, 0.2, 0.55], crate: 0x8b5a2b, tree: 'jungle', containers: [0x7c8a6a, 0x6b7a5a, 0x8f9a78],
      outside: 'water', water: 0x2f9a8a, cliff: 0x6b5a3a, bush: [0x4fdc5a, 0x1f8a3a],
    },
    half: [
      '##################',
      '#AA...h...p.......',
      '#A....h....hh.....',
      '#.......###....p..',
      '#..p....#.........',
      '#.......#..k..k...',
      '#hh..........j...h',
      '#hh....kkk.......h',
      '#......k.k...c....',
      '#..p...........#..',
      '#..........hh..#..',
      '#A..j..........#..',
      '#A...........b....',
      '#..........hh..#..',
      '#..p...........#..',
      '#......k.k...c....',
      '#hh....kkk.......h',
      '#hh..........j...h',
      '#.......#..k..k...',
      '#..p....#.........',
      '#.......###....p..',
      '#A....h....hh.....',
      '#AA...h...p.......',
      '##################',
    ],
  },
  {
    id: 'orbit',
    name: 'Orbit',
    desc: 'Space station · floating above Earth',
    preview: 'linear-gradient(135deg, #0b1026, #3d8bff 70%, #ff8a1f)',
    theme: {
      sky: 0x0b1026, ground: 0x2a3245, floorA: '#cdd5e2', floorB: '#bfc8d6',
      wall: [0.6, 0.14, 0.78], crate: 0x5d6a86, tree: 'tree', containers: [0x3d8bff, 0xff8a1f, 0xe1e6ee],
      outside: 'space', cliff: 0x5d6a86,
    },
    half: [
      '##################',
      '#AA.....#.........',
      '#A......#...kk....',
      '#.......#...kk....',
      '#...b.......kk....',
      '#####...######....',
      '#.........#..j....',
      '#..kk.....#...c...',
      '#..kk.........c...',
      '#.......kk........',
      '#.......kk....###.',
      '#A..j.............',
      '#A................',
      '#.......kk....###.',
      '#.......kk........',
      '#..kk.........c...',
      '#..kk.....#...c...',
      '#.........#..j....',
      '#####...######....',
      '#...b.......kk....',
      '#.......#...kk....',
      '#A......#...kk....',
      '#AA.....#.........',
      '##################',
    ],
  },
  {
    id: 'schrott',
    name: 'Scrapyard',
    desc: 'Junkyard · rust, barrels, containers',
    preview: 'linear-gradient(135deg, #b39a7a, #9c4a2a 70%, #4a5a6a)',
    theme: {
      sky: 0xf0dcc0, ground: 0x9a8060, floorA: '#b8a080', floorB: '#ab9373',
      wall: [0.07, 0.38, 0.45], crate: 0x7a5a3a, tree: 'tree', containers: [0x9c4a2a, 0x6b6f4a, 0x4a5a6a, 0x8a3a3a],
      outside: 'canyon', cliff: 0x7a5a3a, bush: [0xa8b048, 0x6b6f2a],
    },
    half: [
      '##################',
      '#AA..b....kk......',
      '#A........kk..cc..',
      '#...cc...........b',
      '#...cc..kk........',
      '#.......kk...kkk..',
      '#..b.........j....',
      '#........c....b...',
      '#.kkk....c........',
      '#.kkk.......kk....',
      '#...........kk..c.',
      '#A..j.............',
      '#A.......b........',
      '#...........kk..c.',
      '#.kkk.......kk....',
      '#.kkk....c........',
      '#........c....b...',
      '#..b.........j....',
      '#.......kk...kkk..',
      '#...cc..kk........',
      '#...cc...........b',
      '#A........kk..cc..',
      '#AA..b....kk......',
      '##################',
    ],
  },
  {
    id: 'arena',
    name: 'Arena',
    desc: 'Stadium · open pitch, stands full of fans',
    preview: 'linear-gradient(135deg, #3fae49, #ffffff 60%, #ffd23f)',
    theme: {
      sky: 0xbfe3ff, ground: 0x3fae49, floorA: '#6cc24a', floorB: '#62b84a',
      wall: [0, 0, 0.94], crate: 0xc98a4b, tree: 'tree', containers: [0xffd23f, 0x3d8bff],
      outside: 'stadium', cliff: 0xd0d6e0,
    },
    half: [
      '##################',
      '#AA...............',
      '#A.......c........',
      '#....h.......k....',
      '#..c.........k....',
      '#.......cc........',
      '#..k.........jc...',
      '#..k....h.........',
      '#.........k.......',
      '#....c....k....h..',
      '#.................',
      '#A..j...cc........',
      '#A......cc........',
      '#.................',
      '#....c....k....h..',
      '#.........k.......',
      '#..k....h.........',
      '#..k.........jc...',
      '#.......cc........',
      '#..c.........k....',
      '#....h.......k....',
      '#A.......c........',
      '#AA...............',
      '##################',
    ],
  },
];
MAPS.push(...MORE_MAPS);

/** Small test range for trying out weapons (not in the map list). */
export const RANGE_MAP: MapDef = {
  id: 'range',
  name: 'Shooting Range',
  desc: 'Try out weapons',
  preview: 'linear-gradient(135deg, #ff8a1f, #ffd23f)',
  theme: {
    sky: 0xbfe3ff, ground: 0x6cc24a, floorA: '#e9eef5', floorB: '#dde4ee',
    wall: [0.07, 0.85, 0.6], crate: 0xc98a4b, tree: 'tree', containers: [0x3d8bff],
  },
  half: [
    '##########',
    '#........#',
    '#.A......#',
    '#........#',
    '#.A...c...',
    '#.........',
    '#.A.......',
    '#.........',
    '#.A...c...',
    '#........#',
    '#.A......#',
    '##########',
  ],
};

/**
 * Walled concrete yard for Container Clash (not in the map list): only fixed huts and barrels,
 * the containers are dropped in new every round (see modes/yard.ts).
 */
export const YARD_MAP: MapDef = {
  id: 'yard',
  name: 'Container Yard',
  desc: 'Concrete yard by the sea · containers move every round',
  preview: 'linear-gradient(135deg, #8a93a6, #3d8bff)',
  theme: {
    sky: 0xbfe3ff, ground: 0x8a8f9c, floorA: '#9aa1ad', floorB: '#8f96a3',
    wall: [0.1, 0.32, 0.84], crate: 0xc98a4b, tree: 'palm', containers: [0xff7a2f, 0x2f7fe0, 0xffb020],
    outside: 'water', water: 0x2c6fb8, cliff: 0x9aa1ad,
  },
  half: [
    '##############',
    '#....b........',
    '#.##..........',
    '#.##..........',
    '#.............',
    '#.............',
    '#.............',
    '#AA...........',
    '#AA...........',
    '#.............',
    '#.............',
    '#.............',
    '#.##..........',
    '#.##..........',
    '#....b........',
    '##############',
  ],
};

/** Empty walled arenas for Clash, by team size; rounds fill them with cover. */
const CLASH_HALVES: Record<number, string[]> = {
  1: [
    '############',
    '#...b.......',
    '#...........',
    '#...........',
    '#...........',
    '#AA.........',
    '#AA.........',
    '#...........',
    '#...........',
    '#...........',
    '#...b.......',
    '############',
  ],
  2: YARD_MAP.half,
  3: [
    '################',
    '#....b..........',
    '#.##............',
    '#.##............',
    '#...............',
    '#...............',
    '#...............',
    '#...............',
    '#AA.............',
    '#AA.............',
    '#...............',
    '#...............',
    '#...............',
    '#...............',
    '#.##............',
    '#.##............',
    '#....b..........',
    '################',
  ],
};

/**
 * The Clash arena for a map: its colours, sky and surroundings, an empty yard sized for the
 * team size. Cargo keeps the grey concrete container yard.
 */
export function clashArena(mapId: string, size: number): MapDef {
  const base = mapId === 'hafen' || mapId === 'yard' ? YARD_MAP : mapById(mapId);
  const half = CLASH_HALVES[Math.min(3, Math.max(1, size))];
  return { ...base, id: 'clash', decor: base.id, half };
}

export const mapById = (id: string): MapDef => (id === 'range' ? RANGE_MAP : id === 'yard' ? YARD_MAP : MAPS.find((m) => m.id === id) ?? MAPS[0]);
