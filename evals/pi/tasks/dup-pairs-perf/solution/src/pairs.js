export function findPairs(nums, target) {
  const positions = new Map();
  for (let j = 0; j < nums.length; j++) {
    const list = positions.get(nums[j]);
    if (list) list.push(j); else positions.set(nums[j], [j]);
  }
  const pairs = [];
  for (let i = 0; i < nums.length; i++) {
    const list = positions.get(target - nums[i]);
    if (!list) continue;
    let lo = 0, hi = list.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (list[mid] <= i) lo = mid + 1; else hi = mid; }
    for (let k = lo; k < list.length; k++) pairs.push([i, list[k]]);
  }
  return pairs;
}
