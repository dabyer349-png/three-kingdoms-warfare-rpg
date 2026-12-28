/**
 * RequestAnimationFrame game loop with clamped delta time and rolling FPS measurement.
 */
export class GameLoop {
  constructor(onTick) {
    this.onTick = onTick;
    this.running = false;
    this.rafId = null;
    this.lastTime = 0;
    this.elapsed = 0;

    this.fps = 0;
    this._frameCount = 0;
    this._fpsAccum = 0;

    this._tick = this._tick.bind(this);
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.lastTime = performance.now();
    this.rafId = requestAnimationFrame(this._tick);
  }

  stop() {
    this.running = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  _tick(now) {
    if (!this.running) return;

    const rawDt = (now - this.lastTime) * 0.001;
    this.lastTime = now;

    // Clamp dt to avoid giant simulation jumps after backgrounding Safari
    const dt = Math.min(Math.max(rawDt, 0.0001), 0.05);
    this.elapsed += dt;

    this._frameCount += 1;
    this._fpsAccum += rawDt;
    if (this._fpsAccum >= 0.35) {
      this.fps = this._frameCount / this._fpsAccum;
      this._frameCount = 0;
      this._fpsAccum = 0;
    }

    this.onTick(dt, this.elapsed, this.fps);
    this.rafId = requestAnimationFrame(this._tick);
  }
}
