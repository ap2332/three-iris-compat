export function attachment(key: string): number | undefined {
  const m = /^colortex(\d+)$/.exec(key);
  if (m) return Number(m[1]);
  if (key === "gcolor") return 0;
  if (/^gaux[1-4]$/.test(key)) return Number(key[4]) + 3;
}
// Track versions rather than logical ids. Keep an MRT group until its last reader finishes.
export function plan(
  passes: { stage: string; outputs: number[]; reads: string[] }[],
  opaque: number[],
  water: boolean,
) {
  const writer = new Map<number, number>(),
    previous = new Set<number>();
  const end = passes.map((_, i) => i),
    history = passes.map(() => [] as number[]);
  let pending = water;
  const barrier = (i: number) => {
    for (const j of writer.values()) end[j] = i;
    pending = false;
  };
  passes.forEach(({ stage, outputs, reads }, i) => {
    if (pending && !stage.startsWith("deferred")) barrier(i);
    for (const name of reads) {
      const id = attachment(name);
      if (id === undefined) continue;
      const j = writer.get(id);
      if (j !== undefined) end[j] = i;
      else if (!opaque.includes(id)) previous.add(id);
    }
    for (const id of outputs) writer.set(id, i);
  });
  if (pending) barrier(passes.length);
  const display = writer.get(0);
  if (display !== undefined) end[display] = passes.length;
  for (const id of previous) {
    const j = writer.get(id);
    if (j !== undefined) history[j].push(id);
  }
  const slots: { width: number; end: number }[] = [];
  return passes.map(({ outputs }, i) => {
    const width = outputs.length;
    if (history[i].length) return { slot: -1, history: history[i] };
    let slot = slots.findIndex((s) => s.width === width && s.end < i);
    if (slot < 0) slot = slots.length;
    slots[slot] = { width, end: end[i] };
    return { slot, history: history[i] };
  });
}
export function skyClock(ticks: number) {
  const day = (((ticks % 24000) + 24000) % 24000) / 24000;
  const f = (day + 0.75) % 1;
  const sunAngle = (0.25 + f + ((1 - Math.cos(f * Math.PI)) / 2 - f) / 3) % 1;
  return {
    sunAngle,
    shadowAngle: sunAngle % 0.5,
    worldDay: Math.floor(ticks / 24000),
    worldTime: Math.floor(day * 24000 + 0.000001),
  };
}
// Stable bridge ids. A host can override this map with its own biome registry.
export const biomeIds = Object.fromEntries(
  `ocean plains desert windswept_hills forest taiga swamp river nether_wastes the_end frozen_ocean frozen_river snowy_plains snowy_slopes mushroom_fields mushroom_field_shore beach desert_hills wooded_hills taiga_hills mountain_edge jungle jungle_hills sparse_jungle deep_ocean stony_shore snowy_beach birch_forest birch_forest_hills dark_forest snowy_taiga snowy_taiga_hills old_growth_pine_taiga giant_tree_taiga_hills windswept_forest savanna savanna_plateau badlands wooded_badlands badlands_plateau small_end_islands end_midlands end_highlands end_barrens warm_ocean lukewarm_ocean cold_ocean deep_warm_ocean deep_lukewarm_ocean deep_cold_ocean deep_frozen_ocean the_void sunflower_plains windswept_gravelly_hills flower_forest ice_spikes old_growth_birch_forest old_growth_spruce_taiga windswept_savanna eroded_badlands bamboo_jungle soul_sand_valley crimson_forest warped_forest basalt_deltas dripstone_caves lush_caves meadow grove jagged_peaks frozen_peaks stony_peaks deep_dark mangrove_swamp cherry_grove pale_garden`
    .split(" ")
    .map((n, i) => ["BIOME_" + n.toUpperCase(), i]),
);
