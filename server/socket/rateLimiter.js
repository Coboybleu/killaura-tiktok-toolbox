export class SocketRateLimiter {
  constructor(options = {}) {
    this.windowMs = options.windowMs ?? 1000;
    this.maxEvents = options.maxEvents ?? 20;
    this.buckets = new Map();
  }

  allow(socketId) {
    const now = Date.now();
    let bucket = this.buckets.get(socketId);
    if (!bucket || now - bucket.windowStart >= this.windowMs) {
      bucket = { windowStart: now, count: 0 };
      this.buckets.set(socketId, bucket);
    }
    bucket.count += 1;
    return bucket.count <= this.maxEvents;
  }

  cleanup(socketId) {
    this.buckets.delete(socketId);
  }
}
