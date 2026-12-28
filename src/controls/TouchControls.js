/**
 * iPad Multi-Touch Pointer Events Controller + Safari Gesture Diagnostics (Phase 2.1).
 *
 * Strict Multi-Touch Isolation & Pointer Lifecycle:
 * - Tracks `joystickPointerId`, `cameraPointerId`, `attackPointerId`, and
 *   `blockPointerId` independently.
 * - Handles `pointerup`, `pointercancel`, and `lostpointercapture` on ALL four controls.
 * - Canceling or losing one pointer never disturbs other active controls.
 * - Never calls `requestPointerLock()` and has zero keyboard/mouse dependency.
 *
 * Safari Gesture & VisualViewport Diagnostics:
 * - Observes `dblclick`, `gesturestart`, `gesturechange`, `gestureend` on the gameplay
 *   viewport (calling preventDefault where cancelable) and `visualViewport.resize`.
 * - Records `visualViewport.scale`, `window.innerWidth`, `window.innerHeight`,
 *   `visualViewport.width`, and `visualViewport.height` whenever a gesture or suspected
 *   zoom occurs.
 * - Note: JS handlers cannot guarantee overriding Safari browser-level zoom on all
 *   iPadOS versions; diagnostics surface exact measurements for physical-device checks.
 */
export class TouchControls {
  constructor({
    viewportEl,
    joystickZone,
    joystickBase,
    joystickKnob,
    cameraZone,
    attackButton,
    blockButton,
    onFirstTouch,
    onViewportDiagnostic,
  }) {
    this.viewportEl = viewportEl || document.getElementById('viewport');
    this.joystickZone = joystickZone;
    this.joystickBase = joystickBase;
    this.joystickKnob = joystickKnob;
    this.cameraZone = cameraZone;
    this.attackButton = attackButton;
    this.blockButton = blockButton;
    this.onFirstTouch = onFirstTouch || null;
    this.onViewportDiagnostic = onViewportDiagnostic || null;
    this._firstTouchFired = false;

    // Independent pointer IDs for simultaneous multi-touch
    this.joystickPointerId = null;
    this.cameraPointerId = null;
    this.attackPointerId = null;
    this.blockPointerId = null;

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

    // Combat input state
    this._attackQueued = false;
    this.isBlocking = false;

    // Safari gesture & visualViewport diagnostics state
    this.gestureEventCount = 0;
    this.suspectedZoomCount = 0;
    this.lastViewportSnapshot = this.readViewportMetrics('init');

    // Reusable frame input object (zero per-frame allocations)
    this._frameInput = {
      moveX: 0,
      moveY: 0,
      camDeltaYaw: 0,
      camDeltaPitch: 0,
      attackPressed: false,
      isBlocking: false,
    };

    this._bindEvents();
  }

  readViewportMetrics(eventType = 'sample') {
    const vv = window.visualViewport;
    const scale = vv && typeof vv.scale === 'number' ? vv.scale : 1;
    const vvWidth = vv && typeof vv.width === 'number' ? Math.round(vv.width) : window.innerWidth;
    const vvHeight = vv && typeof vv.height === 'number' ? Math.round(vv.height) : window.innerHeight;
    return {
      eventType,
      scale,
      innerWidth: Math.round(window.innerWidth),
      innerHeight: Math.round(window.innerHeight),
      vvWidth,
      vvHeight,
      suspectedZoom: Math.abs(scale - 1) > 0.01,
    };
  }

  _recordViewportDiagnostic(eventType) {
    const snap = this.readViewportMetrics(eventType);
    this.lastViewportSnapshot = snap;
    if (snap.suspectedZoom || eventType === 'dblclick' || eventType.startsWith('gesture')) {
      this.gestureEventCount++;
      if (snap.suspectedZoom) {
        this.suspectedZoomCount++;
      }
      if (typeof this.onViewportDiagnostic === 'function') {
        this.onViewportDiagnostic(snap, this.gestureEventCount, this.suspectedZoomCount);
      }
    }
    return snap;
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
    this.joystickZone.addEventListener('lostpointercapture', this._onJoyEnd);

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
    this.cameraZone.addEventListener('lostpointercapture', this._onCamEnd);

    // --- ATTACK BUTTON (INDEPENDENT POINTER) ---
    if (this.attackButton) {
      this._onAttackDown = (e) => {
        e.stopPropagation();
        this._notifyFirstTouch();
        if (this.attackPointerId !== null) return;

        this.attackPointerId = e.pointerId;
        this._attackQueued = true;
        this.attackButton.classList.add('active');
        try {
          this.attackButton.setPointerCapture(e.pointerId);
        } catch {
          // Ignore if pointer capture is unavailable
        }
      };

      this._onAttackEnd = (e) => {
        if (e.pointerId !== this.attackPointerId) return;
        this._resetAttack();
      };

      this.attackButton.addEventListener('pointerdown', this._onAttackDown);
      this.attackButton.addEventListener('pointerup', this._onAttackEnd);
      this.attackButton.addEventListener('pointercancel', this._onAttackEnd);
      this.attackButton.addEventListener('lostpointercapture', this._onAttackEnd);
    }

    // --- HOLD-TO-BLOCK BUTTON (INDEPENDENT POINTER) ---
    if (this.blockButton) {
      this._onBlockDown = (e) => {
        e.stopPropagation();
        this._notifyFirstTouch();
        if (this.blockPointerId !== null) return;

        this.blockPointerId = e.pointerId;
        this.isBlocking = true;
        this.blockButton.classList.add('active');
        try {
          this.blockButton.setPointerCapture(e.pointerId);
        } catch {
          // Ignore if pointer capture is unavailable
        }
      };

      this._onBlockEnd = (e) => {
        if (e.pointerId !== this.blockPointerId) return;
        this._resetBlock();
      };

      this.blockButton.addEventListener('pointerdown', this._onBlockDown);
      this.blockButton.addEventListener('pointerup', this._onBlockEnd);
      this.blockButton.addEventListener('pointercancel', this._onBlockEnd);
      this.blockButton.addEventListener('lostpointercapture', this._onBlockEnd);
    }

    // --- SAFARI GESTURE & VISUALVIEWPORT DIAGNOSTICS ---
    this._onDblClick = (e) => {
      if (e.cancelable) e.preventDefault();
      this._recordViewportDiagnostic('dblclick');
    };

    this._onGestureStart = (e) => {
      if (e.cancelable) e.preventDefault();
      this._recordViewportDiagnostic('gesturestart');
    };

    this._onGestureChange = (e) => {
      if (e.cancelable) e.preventDefault();
      this._recordViewportDiagnostic('gesturechange');
    };

    this._onGestureEnd = (e) => {
      if (e.cancelable) e.preventDefault();
      this._recordViewportDiagnostic('gestureend');
    };

    if (this.viewportEl) {
      this.viewportEl.addEventListener('dblclick', this._onDblClick, { passive: false });
      this.viewportEl.addEventListener('gesturestart', this._onGestureStart, { passive: false });
      this.viewportEl.addEventListener('gesturechange', this._onGestureChange, { passive: false });
      this.viewportEl.addEventListener('gestureend', this._onGestureEnd, { passive: false });
    }

    this._onVisualViewportResize = () => {
      this._recordViewportDiagnostic('vv-resize');
    };

    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', this._onVisualViewportResize);
    }

    // Reset stuck inputs if Safari loses focus / switches apps
    this._onWindowBlur = () => this.resetAllPointers();
    this._onVisibilityChange = () => {
      if (document.hidden) this.resetAllPointers();
    };
    window.addEventListener('blur', this._onWindowBlur);
    document.addEventListener('visibilitychange', this._onVisibilityChange);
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

  _resetAttack() {
    this.attackPointerId = null;
    if (this.attackButton) {
      this.attackButton.classList.remove('active');
    }
  }

  _resetBlock() {
    this.blockPointerId = null;
    this.isBlocking = false;
    if (this.blockButton) {
      this.blockButton.classList.remove('active');
    }
  }

  resetAllPointers() {
    this._resetJoystick();
    this._resetCameraPointer();
    this._resetAttack();
    this._resetBlock();
    this._camDeltaYaw = 0;
    this._camDeltaPitch = 0;
    this._attackQueued = false;
  }

  /**
   * Returns current frame input snapshot (reused object) and consumes deltas/pulses.
   */
  consumeFrameInput() {
    this._frameInput.moveX = this.moveX;
    this._frameInput.moveY = this.moveY;
    this._frameInput.camDeltaYaw = this._camDeltaYaw;
    this._frameInput.camDeltaPitch = this._camDeltaPitch;
    this._frameInput.attackPressed = this._attackQueued;
    this._frameInput.isBlocking = this.isBlocking;

    this._camDeltaYaw = 0;
    this._camDeltaPitch = 0;
    this._attackQueued = false;

    return this._frameInput;
  }

  dispose() {
    this.joystickZone.removeEventListener('pointerdown', this._onJoyDown);
    this.joystickZone.removeEventListener('pointermove', this._onJoyMove);
    this.joystickZone.removeEventListener('pointerup', this._onJoyEnd);
    this.joystickZone.removeEventListener('pointercancel', this._onJoyEnd);
    this.joystickZone.removeEventListener('lostpointercapture', this._onJoyEnd);

    this.cameraZone.removeEventListener('pointerdown', this._onCamDown);
    this.cameraZone.removeEventListener('pointermove', this._onCamMove);
    this.cameraZone.removeEventListener('pointerup', this._onCamEnd);
    this.cameraZone.removeEventListener('pointercancel', this._onCamEnd);
    this.cameraZone.removeEventListener('lostpointercapture', this._onCamEnd);

    if (this.attackButton) {
      this.attackButton.removeEventListener('pointerdown', this._onAttackDown);
      this.attackButton.removeEventListener('pointerup', this._onAttackEnd);
      this.attackButton.removeEventListener('pointercancel', this._onAttackEnd);
      this.attackButton.removeEventListener('lostpointercapture', this._onAttackEnd);
    }

    if (this.blockButton) {
      this.blockButton.removeEventListener('pointerdown', this._onBlockDown);
      this.blockButton.removeEventListener('pointerup', this._onBlockEnd);
      this.blockButton.removeEventListener('pointercancel', this._onBlockEnd);
      this.blockButton.removeEventListener('lostpointercapture', this._onBlockEnd);
    }

    if (this.viewportEl) {
      this.viewportEl.removeEventListener('dblclick', this._onDblClick);
      this.viewportEl.removeEventListener('gesturestart', this._onGestureStart);
      this.viewportEl.removeEventListener('gesturechange', this._onGestureChange);
      this.viewportEl.removeEventListener('gestureend', this._onGestureEnd);
    }

    if (window.visualViewport) {
      window.visualViewport.removeEventListener('resize', this._onVisualViewportResize);
    }

    window.removeEventListener('blur', this._onWindowBlur);
    document.removeEventListener('visibilitychange', this._onVisibilityChange);

    this.resetAllPointers();
  }
}
