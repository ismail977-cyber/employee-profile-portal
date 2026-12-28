/** Small in-memory cache for server-side reads. Concurrent requests for
 *  the same key share one load. Failed loads are never cached, and
 *  neither are results `shouldCache` rejects. clear() also stops loads
 *  already in progress from being saved. */
export class TtlCache<T> {
  private entries = new Map<string, { value: T; expiresAt: number }>();
  private inFlight = new Map<string, Promise<T>>();
  private generation = 0;

  constructor(
    private ttlMs: number,
    private maxEntries: number,
    private shouldCache: (value: T) => boolean = () => true,
  ) {}

  get(key: string, load: () => Promise<T>): Promise<T> {
    const hit = this.entries.get(key);
    if (hit && hit.expiresAt > Date.now()) return Promise.resolve(hit.value);
    const existing = this.inFlight.get(key);
    if (existing) return existing;

    const generation = this.generation;
    const pending = load()
      .then((value) => {
        if (generation === this.generation && this.shouldCache(value)) {
          this.entries.delete(key);
          if (this.entries.size >= this.maxEntries) {
            this.entries.delete(this.entries.keys().next().value!);
          }
          this.entries.set(key, { value, expiresAt: Date.now() + this.ttlMs });
        }
        return value;
      })
      .finally(() => {
        if (this.inFlight.get(key) === pending) this.inFlight.delete(key);
      });
    this.inFlight.set(key, pending);
    return pending;
  }

  clear() {
    this.generation += 1;
    this.entries.clear();
    this.inFlight.clear();
  }
}
