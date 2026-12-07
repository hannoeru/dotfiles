function parse(v) {
  const [core, pre] = v.split("+")[0].split(/-(.*)/s);
  return { nums: core.split(".").map(Number), pre: pre ? pre.split(".") : [] };
}
function cmpId(x, y) {
  const nx = /^\d+$/.test(x), ny = /^\d+$/.test(y);
  if (nx && ny) return Math.sign(Number(x) - Number(y));
  if (nx) return -1;
  if (ny) return 1;
  return x < y ? -1 : x > y ? 1 : 0;
}
export function compareVersions(a, b) {
  const pa = parse(a), pb = parse(b);
  for (let i = 0; i < 3; i++) if (pa.nums[i] !== pb.nums[i]) return Math.sign(pa.nums[i] - pb.nums[i]);
  if (!pa.pre.length || !pb.pre.length) return pa.pre.length ? -1 : pb.pre.length ? 1 : 0;
  for (let i = 0; i < Math.max(pa.pre.length, pb.pre.length); i++) {
    if (pa.pre[i] === undefined) return -1;
    if (pb.pre[i] === undefined) return 1;
    const c = cmpId(pa.pre[i], pb.pre[i]);
    if (c) return c;
  }
  return 0;
}
export function sortVersions(versions) {
  return [...versions].sort(compareVersions);
}
