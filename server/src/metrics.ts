/** In-process counters exposed at GET /metrics. */
export const metrics = {
  startedAt: Date.now(),
  connectionsTotal: 0,
  connectionsCurrent: 0,
  mutationsTotal: 0,
  cursorPacketsTotal: 0,
  validationErrorsTotal: 0,
  rateLimitedTotal: 0,
  boardsCreatedTotal: 0,

  snapshot(activeBoards: number) {
    return {
      uptimeSec: Math.round((Date.now() - this.startedAt) / 1000),
      connections: { current: this.connectionsCurrent, total: this.connectionsTotal },
      mutationsTotal: this.mutationsTotal,
      cursorPacketsTotal: this.cursorPacketsTotal,
      validationErrorsTotal: this.validationErrorsTotal,
      rateLimitedTotal: this.rateLimitedTotal,
      boardsCreatedTotal: this.boardsCreatedTotal,
      activeBoards,
    };
  },
};
