type Entry<V> = { value: V; expires: number };
export class LRUCache<K, V> {
  #map = new Map<K, Entry<V>>();
  #capacity: number;
  #ttl: number;
  #now: () => number;
  constructor({ capacity, ttlMs = Infinity, now = Date.now }: { capacity: number; ttlMs?: number; now?: () => number }) {
    this.#capacity = capacity; this.#ttl = ttlMs; this.#now = now;
  }
  #prune() {
    const t = this.#now();
    for (const [k, e] of this.#map) if (e.expires <= t) this.#map.delete(k);
  }
  get(key: K): V | undefined {
    this.#prune();
    const e = this.#map.get(key);
    if (!e) return undefined;
    this.#map.delete(key); this.#map.set(key, e);
    return e.value;
  }
  set(key: K, value: V) {
    this.#prune();
    this.#map.delete(key);
    this.#map.set(key, { value, expires: this.#now() + this.#ttl });
    while (this.#map.size > this.#capacity) this.#map.delete(this.#map.keys().next().value as K);
  }
  delete(key: K) { this.#prune(); return this.#map.delete(key); }
  get size() { this.#prune(); return this.#map.size; }
}
