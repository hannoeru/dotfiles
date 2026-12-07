/**
 * A least-recently-used cache with a capacity and an optional time to live.
 *
 * - `new LRUCache<K, V>({ capacity, ttlMs?, now? })`. `now` returns the time in ms (default `Date.now`).
 * - `get(key)` returns the value, or `undefined` when the key is missing or expired. A hit makes the key the most recently used.
 * - `set(key, value)` stores the value and makes the key the most recently used. When the cache is over capacity, it drops the least recently used key.
 * - `delete(key)` returns whether the key was present and not expired.
 * - `size` is the number of keys that are not expired.
 * - An entry expires `ttlMs` after its last `set`. A `get` does not extend it. Expired entries never count toward capacity.
 */
export class LRUCache<K, V> {}
