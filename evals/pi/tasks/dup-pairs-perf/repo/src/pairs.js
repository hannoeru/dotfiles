/**
 * Returns every pair of indexes [i, j] with i < j and nums[i] + nums[j] === target,
 * sorted by i, then by j.
 */
export function findPairs(nums, target) {
  const pairs = [];
  for (let i = 0; i < nums.length; i++) {
    for (let j = i + 1; j < nums.length; j++) {
      if (nums[i] + nums[j] === target) pairs.push([i, j]);
    }
  }
  return pairs;
}
