export class LruCache<Key, Value> {
  private readonly values = new Map<Key, Value>();

  constructor(private readonly capacity = 500) {
    if (!Number.isInteger(capacity) || capacity < 1) {
      throw new RangeError("LRU cache capacity must be a positive integer.");
    }
  }

  get size(): number {
    return this.values.size;
  }

  get(key: Key): Value | undefined {
    const value = this.values.get(key);
    if (value === undefined) return undefined;
    this.values.delete(key);
    this.values.set(key, value);
    return value;
  }

  set(key: Key, value: Value): void {
    if (this.values.has(key)) this.values.delete(key);
    this.values.set(key, value);

    while (this.values.size > this.capacity) {
      const oldest = this.values.keys().next().value as Key | undefined;
      if (oldest === undefined) break;
      this.values.delete(oldest);
    }
  }

  clear(): void {
    this.values.clear();
  }
}
