export interface MapTheme {
  sky: number;
  ground: number;
  floorA: string;
  floorB: string;
  wall: [h: number, s: number, l: number];
  crate: number;
  tree: 'palm' | 'tree';
  containers: number[];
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
}

export const MAPS: MapDef[] = [
  {
    id: 'sandsturm',
    name: 'Dune',
    desc: 'Wüstenstadt · enge Gassen, Palmen, Sandstein',
    preview: 'linear-gradient(135deg, #f4c97a, #c98b3c)',
    theme: {
      sky: 0xbfe3ff, ground: 0xf0cf8a, floorA: '#f6dca6', floorB: '#ecca8c',
      wall: [0.09, 0.5, 0.74], crate: 0xc98a4b, tree: 'palm', containers: [0xb5651d],
    },
    half: [
      '##################',
      '#AA......#........',
      '#A.......#..p.....',
      '#.....hh.#........',
      '#..c.....####..c..',
      '######.......#....',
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
      '######.......#....',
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
    desc: 'Hafen · bunte Container am Wasser',
    preview: 'linear-gradient(135deg, #4aa3df, #c0392b 70%, #f39c12)',
    theme: {
      sky: 0xbfe3ff, ground: 0x3fa7e6, floorA: '#d3d9e0', floorB: '#c4cbd4',
      wall: [0.58, 0.1, 0.62], crate: 0xc98a4b, tree: 'tree',
      containers: [0xff5a4e, 0x3d8bff, 0xffa53b, 0x3fcf6e, 0xffd23f, 0xa66cff],
    },
    half: [
      '##################',
      '#A....kkk.........',
      '#A....kkk....kk...',
      '#..hh.........kk..',
      '#..b.....kk.......',
      '#........kk...b...',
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
      '#........kk.......',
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
    desc: 'Altstadt · Backstein, Plätze, Hinterhöfe',
    preview: 'linear-gradient(135deg, #b5523b, #6b8e4e)',
    theme: {
      sky: 0xbfe3ff, ground: 0x6cc24a, floorA: '#d6cbbb', floorB: '#c8bcab',
      wall: [0.03, 0.55, 0.58], crate: 0xc98a4b, tree: 'tree', containers: [0x7f8c8d],
    },
    half: [
      '##################',
      '#A..#.....#.......',
      '#A..#.....#..c....',
      '#...#..b..#.......',
      '#...###.###...###.',
      '#....hh.......#...',
      '#..c..........#...',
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
      '#..c..........#...',
      '#....hh.......#...',
      '#...###.###...###.',
      '#...#..b..#.......',
      '#A..#.....#..c....',
      '#A..#.....#.......',
      '##################',
    ],
  },
];

/** Small test range for trying out weapons (not in the map list). */
export const RANGE_MAP: MapDef = {
  id: 'range',
  name: 'Schießstand',
  desc: 'Probeschießen',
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

export const mapById = (id: string): MapDef => (id === 'range' ? RANGE_MAP : MAPS.find((m) => m.id === id) ?? MAPS[0]);
