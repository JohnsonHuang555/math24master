type Counters = {
  connections: number;
  disconnections: number;
  disconnectedDurationMs: number;
  receivedEvents: number;
  roomReconnects: number;
  lobbyDisconnects: number;
};

const emptyCounters = (): Counters => ({
  connections: 0,
  disconnections: 0,
  disconnectedDurationMs: 0,
  receivedEvents: 0,
  roomReconnects: 0,
  lobbyDisconnects: 0,
});

export function createSocketMetrics(now = Date.now) {
  const connectedAt = new Map<string, number>();
  let counters = emptyCounters();
  let windowStart = now();

  return {
    connect(id: string) {
      connectedAt.set(id, now());
      counters.connections++;
    },
    disconnect(id: string, wasLobby: boolean) {
      const start = connectedAt.get(id);
      if (start === undefined) return;
      connectedAt.delete(id);
      counters.disconnections++;
      counters.disconnectedDurationMs += Math.max(0, now() - start);
      if (wasLobby) counters.lobbyDisconnects++;
    },
    event() {
      counters.receivedEvents++;
    },
    reconnect() {
      counters.roomReconnects++;
    },
    snapshot() {
      const timestamp = now();
      const result = {
        ...counters,
        windowMs: Math.max(0, timestamp - windowStart),
        activeConnections: connectedAt.size,
        meanCompletedConnectionMs: counters.disconnections
          ? Math.round(
              counters.disconnectedDurationMs / counters.disconnections,
            )
          : null,
      };
      counters = emptyCounters();
      windowStart = timestamp;
      return result;
    },
  };
}
