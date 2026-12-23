/**
 * MASTER STUDIO® RESTORATION LAB — Stage Snapshot & Rollback Manager
 *
 * Guarantees bit-exact rollback if any processor triggers Quality Gate FAIL,
 * while discarding obsolete snapshots immediately to control memory on long tracks.
 */

export class RollbackManager {
  constructor(initialChannels) {
    this.original = initialChannels.map(c => c.slice());
    this.current = initialChannels.map(c => c.slice());
    this.history = [];
  }

  snapshot() {
    return this.current.map(c => c.slice());
  }

  commit(stageId, nextChannels, meta = {}) {
    this.current = nextChannels;
    this.history.push({ stageId, action: 'accepted', ...meta });
  }

  rollback(stageId, prevSnapshot, meta = {}) {
    this.current = prevSnapshot;
    this.history.push({ stageId, action: 'rolled_back', ...meta });
  }

  recordBypass(stageId, meta = {}) {
    this.history.push({ stageId, action: 'bypassed', ...meta });
  }

  getOutput() {
    return this.current;
  }

  getOriginal() {
    return this.original;
  }
}
