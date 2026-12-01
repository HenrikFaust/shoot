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
   * # wall · c crate · k container · b barrel · p tree/palm · A blue spawn
   */
  half: string[];
}

export const MAPS: MapDef[] = [
  {
    id: 'sandsturm',
    name: 'Sandsturm',
    desc: 'Staubige Wüstenstadt mit engen Gassen',
    preview: 'linear-gradient(135deg, #f4c97a, #c98b3c)',
    theme: {
      sky: 0xffd9a0, ground: 0xd9b26f, floorA: '#e8c88c', floorB: '#d9b578',
      wall: [0.09, 0.42, 0.66], crate: 0x9c6b3a, tree: 'palm', containers: [0xb5651d],
    },
    half: [
      '##################',
      '#AA......#........',
      '#A.......#..p.....',
      '#........#........',
      '#..c.....####..c..',
      '######.......#....',
      '#....#.......#....',
      '#.p..#..cc...#..b.',
      '#....#.......#....',
      '#....###..####....',
      '#.................',
      '#A.........c......',
      '#A.........c......',
      '#.................',
      '#....###..####....',
      '#....#.......#....',
      '#.p..#..cc...#..b.',
      '#....#.......#....',
      '######.......#....',
      '#..c.....####..c..',
      '#........#........',
      '#A.......#..p.....',
      '#AA......#........',
      '##################',
    ],
  },
  {
    id: 'hafen',
    name: 'Hafenbecken',
    desc: 'Container-Labyrinth am Wasser',
    preview: 'linear-gradient(135deg, #4aa3df, #c0392b 70%, #f39c12)',
    theme: {
      sky: 0xa8d8ff, ground: 0x2f7fb5, floorA: '#a3abb5', floorB: '#959ea9',
      wall: [0.58, 0.08, 0.42], crate: 0x8a6a45, tree: 'tree',
      containers: [0xc0392b, 0x2e6fb5, 0xe67e22, 0x27ae60, 0xf1c40f, 0x8e44ad],
    },
    half: [
      '##################',
      '#A....kkk.........',
      '#A....kkk....kk...',
      '#.............kk..',
      '#..b.....kk.......',
      '#........kk...b...',
      '#.kkk.............',
      '#.kkk....c...kkk..',
      '#.........c..kkk..',
      '#....kk...........',
      '#....kk.....kk....',
      '#A..........kk....',
      '#A................',
      '#....kk.....kk....',
      '#....kk.....kk....',
      '#.........c.......',
      '#.kkk....c...kkk..',
      '#.kkk........kkk..',
      '#........kk.......',
      '#..b.....kk...b...',
      '#.............kk..',
      '#A....kkk....kk...',
      '#A....kkk.........',
      '##################',
    ],
  },
  {
    id: 'altstadt',
    name: 'Altstadt',
    desc: 'Backsteinhäuser, Plätze und Hinterhöfe',
    preview: 'linear-gradient(135deg, #b5523b, #6b8e4e)',
    theme: {
      sky: 0x9fd0ff, ground: 0x5f9e4f, floorA: '#b0a596', floorB: '#a2978a',
      wall: [0.03, 0.45, 0.47], crate: 0x9c6b3a, tree: 'tree', containers: [0x7f8c8d],
    },
    half: [
      '##################',
      '#A..#.....#.......',
      '#A..#.....#..c....',
      '#...#..b..#.......',
      '#...###.###...###.',
      '#.............#...',
      '#..c..........#...',
      '###...####....#...',
      '#.....#..#........',
      '#.....#..#....b...',
      '#..p.....#........',
      '#A.......####.....',
      '#A................',
      '#..p..........##..',
      '#.....#..#....##..',
      '#.....#..#........',
      '###...####....#...',
      '#..c..........#...',
      '#.............#...',
      '#...###.###...###.',
      '#...#..b..#.......',
      '#A..#.....#..c....',
      '#A..#.....#.......',
      '##################',
    ],
  },
];

export const mapById = (id: string): MapDef => MAPS.find((m) => m.id === id) ?? MAPS[0];
