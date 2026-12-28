/**
 * Collapsible Diagnostics & On-Screen Error Logger (Phase 2.1).
 *
 * Honest Diagnostics invariant:
 * - Displays FPS, renderer.info.render.calls, renderer.info.render.triangles,
 *   renderer.info.memory.geometries, renderer.info.memory.textures, Slot Sync,
 *   and Safari VisualViewport scale/zoom diagnostics.
 * - Never uses Chromium-only `performance.memory` and never invents GPU MB numbers.
 * - Captures runtime errors via `window.addEventListener('error', ...)` and
 *   `window.addEventListener('unhandledrejection', ...)` without overwriting `window.onerror`.
 */
export class DebugPanel {
  constructor() {
    this.panelEl = document.getElementById('debug-panel');
    this.headerEl = document.getElementById('debug-header');
    this.toggleBtn = document.getElementById('debug-toggle');
    this.fpsBadgeEl = document.getElementById('debug-fps-badge');

    this.fpsEl = document.getElementById('dbg-fps');
    this.callsEl = document.getElementById('dbg-calls');
    this.trisEl = document.getElementById('dbg-tris');
    this.geosEl = document.getElementById('dbg-geos');
    this.texsEl = document.getElementById('dbg-texs');
    this.soldiersEl = document.getElementById('dbg-soldiers');
    this.syncEl = document.getElementById('dbg-sync');
    this.scaleEl = document.getElementById('dbg-scale');
    this.zoomLogEl = document.getElementById('debug-zoom-log');

    this.errCountEl = document.getElementById('dbg-err-count');
    this.errListEl = document.getElementById('debug-errors-list');

    this.errors = [];
    this.maxErrors = 5;
    this._lastUpdateMs = 0;

    this._onToggle = this._toggleCollapse.bind(this);
    this.headerEl.addEventListener('click', this._onToggle);

    this._onWindowError = (event) => {
      const msg = event.message || String(event.error || 'Unknown error');
      const src = event.filename ? ` (${event.filename.split('/').pop()}:${event.lineno})` : '';
      this.logError(`ERR: ${msg}${src}`);
    };

    this._onUnhandledRejection = (event) => {
      const reason = event.reason instanceof Error
        ? event.reason.message
        : String(event.reason || 'Unhandled promise rejection');
      this.logError(`PROMISE: ${reason}`);
    };

    window.addEventListener('error', this._onWindowError);
    window.addEventListener('unhandledrejection', this._onUnhandledRejection);
  }

  _toggleCollapse() {
    const collapsed = this.panelEl.classList.toggle('collapsed');
    this.toggleBtn.textContent = collapsed ? '展開' : '收合';
  }

  logError(message) {
    const time = new Date().toLocaleTimeString('en-GB', { hour12: false });
    this.errors.unshift(`[${time}] ${message}`);
    if (this.errors.length > this.maxErrors) {
      this.errors.length = this.maxErrors;
    }
    this._renderErrors();
  }

  /**
   * Updates Safari gesture / visualViewport diagnostic readout.
   */
  recordViewportDiagnostic(snap, gestureCount, zoomCount) {
    if (!snap) return;
    if (this.scaleEl) {
      this.scaleEl.textContent = `${snap.scale.toFixed(2)}x`;
      this.scaleEl.style.color = snap.suspectedZoom ? '#ff7b72' : '#7ee787';
    }
    if (this.zoomLogEl) {
      this.zoomLogEl.textContent =
        `${snap.eventType} | s=${snap.scale.toFixed(2)} ` +
        `win=${snap.innerWidth}x${snap.innerHeight} ` +
        `vv=${snap.vvWidth}x${snap.vvHeight} (g:${gestureCount} z:${zoomCount})`;
      this.zoomLogEl.style.color = snap.suspectedZoom ? '#ffb86c' : '#93c5fd';
    }
  }

  _renderErrors() {
    this.errCountEl.textContent = String(this.errors.length);
    this.errListEl.textContent = '';

    if (this.errors.length === 0) {
      const li = document.createElement('li');
      li.className = 'empty';
      li.textContent = 'No runtime errors';
      this.errListEl.appendChild(li);
      return;
    }

    for (let i = 0; i < this.errors.length; i++) {
      const li = document.createElement('li');
      li.textContent = this.errors[i];
      this.errListEl.appendChild(li);
    }
  }

  update(fps, rendererInfo, shuAlive, weiAlive, syncStatusText = 'OK') {
    const now = performance.now();
    // Throttle DOM updates to ~4 Hz to avoid layout overhead on iPad Safari
    if (now - this._lastUpdateMs < 250) return;
    this._lastUpdateMs = now;

    const fpsText = fps > 0 ? Math.round(fps).toString() : '--';
    this.fpsBadgeEl.textContent = `${fpsText} FPS`;
    this.fpsEl.textContent = fpsText;

    if (rendererInfo) {
      this.callsEl.textContent = String(rendererInfo.render.calls);
      this.trisEl.textContent = rendererInfo.render.triangles.toLocaleString();
      this.geosEl.textContent = String(rendererInfo.memory.geometries);
      this.texsEl.textContent = String(rendererInfo.memory.textures);
    }

    if (typeof shuAlive === 'number' && typeof weiAlive === 'number') {
      this.soldiersEl.textContent = `Shu ${shuAlive} / Wei ${weiAlive}`;
    }

    if (this.syncEl) {
      this.syncEl.textContent = syncStatusText;
      this.syncEl.style.color = syncStatusText === 'OK' ? '#7ee787' : '#ff7b72';
    }

    if (this.scaleEl && window.visualViewport) {
      const s = window.visualViewport.scale;
      this.scaleEl.textContent = `${s.toFixed(2)}x`;
      this.scaleEl.style.color = Math.abs(s - 1) > 0.01 ? '#ff7b72' : '#7ee787';
    }
  }

  dispose() {
    this.headerEl.removeEventListener('click', this._onToggle);
    window.removeEventListener('error', this._onWindowError);
    window.removeEventListener('unhandledrejection', this._onUnhandledRejection);
  }
}
