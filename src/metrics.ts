import { IBrowserlessStats } from '@browserless.io/browserless';

import { EventEmitter } from 'events';

export class Metrics extends EventEmitter {
  protected sessionTimes: number[] = [];
  protected successful = 0;
  protected queued = 0;
  protected rejected = 0;
  protected unauthorized = 0;
  protected concurrent = 0;
  protected timedout = 0;
  protected running = 0;
  protected unhealthy = 0;
  protected error = 0;
  protected lifetime = {
    successful: 0,
    error: 0,
    timedout: 0,
    queued: 0,
    rejected: 0,
    maxConcurrent: 0,
  };
  private lifetimeRunning = 0;

  addSuccessful(sessionTime: number): number {
    --this.running;
    --this.lifetimeRunning;
    ++this.lifetime.successful;
    this.sessionTimes.push(sessionTime);
    return ++this.successful;
  }

  addTimedout(sessionTime: number): number {
    --this.running;
    --this.lifetimeRunning;
    ++this.lifetime.timedout;
    this.sessionTimes.push(sessionTime);
    return ++this.timedout;
  }

  addError(sessionTime: number): number {
    --this.running;
    --this.lifetimeRunning;
    ++this.lifetime.error;
    this.sessionTimes.push(sessionTime);
    return ++this.error;
  }

  addQueued(): number {
    ++this.lifetime.queued;
    return ++this.queued;
  }

  addRejected(): number {
    ++this.lifetime.rejected;
    return ++this.rejected;
  }

  addUnhealthy(): number {
    return ++this.unhealthy;
  }

  addUnauthorized(): number {
    return ++this.unauthorized;
  }

  addRunning(): number {
    ++this.running;
    this.lifetime.maxConcurrent = Math.max(
      this.lifetime.maxConcurrent,
      ++this.lifetimeRunning,
    );

    if (this.concurrent < this.running) {
      this.concurrent = this.running;
    }

    return this.running;
  }

  public getLifetime() {
    return { ...this.lifetime };
  }

  public get(): Omit<IBrowserlessStats, 'cpu' | 'memory'> {
    const currentStat = {
      error: this.error,
      maxConcurrent: this.concurrent,
      queued: this.queued,
      rejected: this.rejected,
      running: this.running,
      sessionTimes: this.sessionTimes,
      successful: this.successful,
      timedout: this.timedout,
      unauthorized: this.unauthorized,
      unhealthy: this.unhealthy,
    };

    return {
      ...currentStat,
      ...this.calculateStats(currentStat.sessionTimes),
      date: Date.now(),
    };
  }

  public reset() {
    this.successful = 0;
    this.error = 0;
    this.queued = 0;
    this.rejected = 0;
    this.unauthorized = 0;
    this.concurrent = 0;
    this.timedout = 0;
    this.running = 0;
    this.unhealthy = 0;
    this.sessionTimes = [];
  }

  protected calculateStats(sessionTimes: number[]) {
    return {
      maxTime: Math.max(...sessionTimes) || 0,
      meanTime: sessionTimes.reduce(
        (avg, value, _, { length }) => avg + value / length,
        0,
      ),
      minTime: Math.min(...sessionTimes) || 0,
      totalTime: sessionTimes.reduce((sum, value) => sum + value, 0),
      units: sessionTimes.reduce(
        (sum, value) => sum + Math.ceil(value / 30000),
        0,
      ),
    };
  }

  /**
   * Implement any browserless-core-specific shutdown logic here.
   * Calls the empty-SDK stop method for downstream implementations.
   */
  public async shutdown() {
    await this.stop();
  }

  /**
   * Left blank for downstream SDK modules to optionally implement.
   */
  public stop() {}
}
