/** Pixel icons on the same 11-step grid as the kit's font. "#" is a lit pixel. */
const ART = {
  car: "...........|...######..|..#..#..#..|.#...#...#.|###########|###########|##.#####.##|#...###...#|.##.....##.|.##.....##.|...........",
  walk: "....##.....|....##.....|...........|...###.....|..######...|.#.##..##..|#..##......|...###.....|..##.##....|.##...##...|##.....##..",
  bike: "...........|...##...##.|....#....#.|....#####..|...##..##..|.###.##.##.|#..##.##..#|#..####...#|#...#.#...#|.###...###.|...........",
  transit: ".#########.|#.........#|#.........#|#.........#|###########|##.#####.##|###########|.#########.|..#.....#..|.#.......#.|#.........#",
  locate: ".....#.....|.....#.....|...#####...|..#.....#..|..#.....#..|###..#..###|..#.....#..|..#.....#..|...#####...|.....#.....|.....#.....",
  pin: "...#####...|..#######..|..##...##..|..##...##..|..##...##..|..#######..|...#####...|....###....|....###....|.....#.....|.....#.....",
} as const;
export type IconName = keyof typeof ART;

function pathOf(art: string): string {
  let d = "";
  art.split("|").forEach((row, y) => {
    for (const run of row.matchAll(/#+/g)) d += `M${run.index} ${y}h${run[0].length}v1h-${run[0].length}z`;
  });
  return d;
}
const PATHS = Object.fromEntries(Object.entries(ART).map(([k, v]) => [k, pathOf(v)])) as Record<IconName, string>;

export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="mf-icon" viewBox="0 0 11 11" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}
