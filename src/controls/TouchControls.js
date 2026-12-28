/**
 * iPad Multi-Touch Pointer Events Controller.
 *
 * Strict Multi-Touch Isolation:
 * - Tracks `joystickPointerId` (left zone) and `cameraPointerId` (right zone) independently.
 * - Never uses `touches[0]` or a single shared dragging boolean.
 * - Cleanly resets each input on both `pointerup` and `pointercancel`.
 * - Never calls `requestPointerLock()` and has zero keyboard/mouse dependency.
 */
export class TouchControls {
  constructor({ joystickZone, joystickBase, joystickKnob, cameraZone, onFirstTouch }) {
    this.joystickZone = joystickZone;
    this.joystickBase = joystickBase;
    this.joystickKnob = joystickKnob;
    this.cameraZone = cameraZone;
    this.onFirstTouch = onFirstTouch || null;
    this._firstTouchFired = false;

    // Independent pointer IDs for simultaneous multi-touch
    this.joystickPointerId = null;
    this.cameraPointerId = null;

    // Normalized joystick vector in [-1, 1]
    this.moveX = 0;
    this.moveY = 0;
    this.maxRadius = 46;
    this._joyOriginX = 0;
    this._joyOriginY = 0;

    // Accumulated camera rotation deltas consumed each frame
    this._camDeltaYaw = 0;
    this._camDeltaPitch = 0;
    this._lastCamX = 0;
    this._lastCamY = 0;
    this.yawSensitivity = 0.0055;
    this.pitchSensitivity = 0.0042;

    this._bindEvents();
  }

  _notifyFirstTouch() {
    if (!this._firstTouchFired) {
      this._firstTouchFired = true;
      if (typeof this.onFirstTouch === 'function') {
        this.onFirstTouch();
      }
    }
  }

  _bindEvents() {
    // --- LEFT ZONE: VIRTUAL JOYSTICK ---
    this._onJoyDown = (e) => {
      this._notifyFirstTouch();
      if (this.joystickPointerId !== null) return;

      this.joystickPointerId = e.pointerId;
      try {
        this.joystickZone.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture is unavailable
      }

      const rect = this.joystickBase.getBoundingClientRect();
      this._joyOriginX = rect.left + rect.width * 0.5;
      this._joyOriginY = rect.top + rect.height * 0.5;

      this.joystickBase.classList.add('active');
      this._updateJoystickFromPoint(e.clientX, e.clientY);
    };

    this._onJoyMove = (e) => {
      if (e.pointerId !== this.joystickPointerId) return;
      this._updateJoystickFromPoint(e.clientX, e.clientY);
    };

    this._onJoyEnd = (e) => {
      if (e.pointerId !== this.joystickPointerId) return;
      this._resetJoystick();
    };

    this.joystickZone.addEventListener('pointerdown', this._onJoyDown);
    this.joystickZone.addEventListener('pointermove', this._onJoyMove);
    this.joystickZone.addEventListener('pointerup', this._onJoyEnd);
    this.joystickZone.addEventListener('pointercancel', this._onJoyEnd);

    // --- RIGHT ZONE: CAMERA ORBIT DRAG ---
    this._onCamDown = (e) => {
      this._notifyFirstTouch();
      if (this.cameraPointerId !== null) return;

      this.cameraPointerId = e.pointerId;
      this._lastCamX = e.clientX;
      this._lastCamY = e.clientY;

      try {
        this.cameraZone.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture is unavailable
      }
    };

    this._onCamMove = (e) => {
      if (e.pointerId !== this.cameraPointerId) return;
      const dx = e.clientX - this._lastCamX;
      const dy = e.clientY - this._lastCamY;
      this._lastCamX = e.clientX;
      this._lastCamY = e.clientY;

      this._camDeltaYaw += dx * this.yawSensitivity;
      this._camDeltaPitch += dy * this.pitchSensitivity;
    };

    this._onCamEnd = (e) => {
      if (e.pointerId !== this.cameraPointerId) return;
      this._resetCameraPointer();
    };

    this.cameraZone.addEventListener('pointerdown', this._onCamDown);
    this.cameraZone.addEventListener('pointermove', this._onCamMove);
    this.cameraZone.addEventListener('pointerup', this._onCamEnd);
    this.cameraZone.addEventListener('pointercancel', this._onCamEnd);
  }

  _updateJoystickFromPoint(clientX, clientY) {
    let dx = clientX - this._joyOriginX;
    let dy = clientY - this._joyOriginY;
    const dist = Math.hypot(dx, dy);

    if (dist > this.maxRadius) {
      const scale = this.maxRadius / dist;
      dx *= scale;
      dy *= scale;
    }

    this.moveX = dx / this.maxRadius;
    this.moveY = dy / this.maxRadius;
    this.joystickKnob.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;
  }

  _resetJoystick() {
    this.joystickPointerId = null;
    this.moveX = 0;
    this.moveY = 0;
    this.joystickBase.classList.remove('active');
    this.joystickKnob.style.transform = 'translate3d(0, 0, 0)';
  }

  _resetCameraPointer() {
    this.cameraPointerId = null;
  }

  /**
   * Returns current frame input snapshot and consumes accumulated camera drag deltas.
   */
  consumeFrameInput() {
    const input = {
      moveX: this.moveX,
      moveY: this.moveY,
      camDeltaYaw: this._camDeltaYaw,
      camDeltaPitch: this._camDeltaPitch,
    };
    this._camDeltaYaw = 0;
    this._camDeltaPitch = 0;
    return input;
  }

  dispose() {
    this.joystickZone.removeEventListener('pointerdown', this._onJoyDown);
    this.joystickZone.removeEventListener('pointermove', this._onJoyMove);
    this.joystickZone.removeEventListener('pointerup', this._onJoyEnd);
    this.joystickZone.removeEventListener('pointercancel', this._onJoyEnd);

    this.cameraZone.removeEventListener('pointerdown', this._onCamDown);
    this.cameraZone.removeEventListener('pointermove', this._onCamMove);
    this.cameraZone.removeEventListener('pointerup', this._onCamEnd);
    this.cameraZone.removeEventListener('pointercancel', this._onCamEnd);

    this._resetJoystick();
    this._resetCameraPointer();
  }
}
