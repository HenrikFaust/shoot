/**
 * Replace Math.random with a seeded generator until the returned function is called,
 * so a friends match builds exactly the same map, bots and pickups on every device.
 */
export function seedRandom(seed: number): () => void {
  const real = Math.random;
  let s = seed >>> 0 || 1;
  // mulberry32
  Math.random = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return () => {
    Math.random = real;
  };
}
