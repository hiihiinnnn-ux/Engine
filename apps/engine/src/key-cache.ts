const maximum = 512;
const ttl = 60_000;

export class KeyCache {
  private readonly entries = new Map<string, { id: string; expiry: number }>();

  get(fingerprint: string): string | undefined {
    const entry = this.entries.get(fingerprint);
    if (!entry) return;
    if (entry.expiry > performance.now()) return entry.id;
    this.entries.delete(fingerprint);
  }

  remember(fingerprint: string, id: string) {
    this.entries.delete(fingerprint);
    if (this.entries.size >= maximum) {
      const oldest = this.entries.keys().next();
      if (!oldest.done) this.entries.delete(oldest.value);
    }
    this.entries.set(fingerprint, { id, expiry: performance.now() + ttl });
  }

  invalidate(...fingerprints: string[]) {
    for (const fingerprint of fingerprints) this.entries.delete(fingerprint);
  }
}
