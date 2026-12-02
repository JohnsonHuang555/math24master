import { describe, expect, it } from 'vitest';
import { createSocketMetrics } from './socket-metrics';

describe('socket metrics', () => {
  it('resets counters but preserves active connection durations', () => {
    let now = 0;
    const metrics = createSocketMetrics(() => now);
    metrics.connect('a');
    metrics.connect('b');
    metrics.event();
    now = 1000;
    expect(metrics.snapshot()).toMatchObject({
      activeConnections: 2,
      connections: 2,
      receivedEvents: 1,
      windowMs: 1000,
      meanCompletedConnectionMs: null,
    });

    now = 3000;
    metrics.disconnect('a', true);
    metrics.disconnect('a', true);
    metrics.reconnect();
    expect(metrics.snapshot()).toMatchObject({
      activeConnections: 1,
      connections: 0,
      disconnections: 1,
      lobbyDisconnects: 1,
      roomReconnects: 1,
      meanCompletedConnectionMs: 3000,
      receivedEvents: 0,
      windowMs: 2000,
    });
  });
});
