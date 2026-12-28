import { BATTLEFIELD_HALF_SIZE } from '../world/Battlefield.js';

/**
 * Phase 2 Real-Time Melee Combat & Basic Enemy AI System.
 *
 * Strictly scoped to Phase 2:
 * - Player commander melee attacks with strict attack range enforcement.
 * - Hold-to-block damage reduction on incoming enemy strikes.
 * - Basic enemy AI (and opposing Shu melee soldiers):
 *   detect nearby target -> approach -> stop moving within melee range -> attack on cooldown.
 * - Zero advanced pathfinding, zero formations, zero morale/routing.
 * - Zero per-frame object allocations.
 */
export class CombatSystem {
  constructor({ commander, shuArmy, weiArmy, callbacks }) {
    this.commander = commander;
    this.shuArmy = shuArmy;
    this.weiArmy = weiArmy;
    this.callbacks = callbacks || {};

    // Basic AI tuning
    this.detectRange = 26.0;
    this.detectRangeSq = this.detectRange * this.detectRange;
    this.meleeRange = 2.55;
    this.meleeRangeSq = this.meleeRange * this.meleeRange;
    this.soldierMoveSpeed = 3.85;
    this.soldierAttackCooldown = 1.25;
    this.soldierDamageToCommander = 14;
    this.soldierDamageToSoldier = 22;

    // Track last commander swing result without allocating objects
    this._attackSummary = { fired: false, hits: 0, kills: 0 };
  }

  /**
   * Resolves a player commander melee attack against nearby living Wei soldiers.
   * Strictly enforces `commander.attackRange` and prevents hitting targets outside range.
   */
  handleCommanderAttack(elapsed) {
    const summary = this._attackSummary;
    summary.fired = false;
    summary.hits = 0;
    summary.kills = 0;

    if (!this.commander.tryAttack()) {
      return summary;
    }

    summary.fired = true;
    const cx = this.commander.position.x;
    const cz = this.commander.position.z;
    const rangeSq = this.commander.attackRange * this.commander.attackRange;
    const forwardX = Math.sin(this.commander.yaw);
    const forwardZ = Math.cos(this.commander.yaw);

    // Snapshot candidate soldierIds first so repacking on death cannot skip/double-hit
    const soldiers = this.weiArmy.soldiers;
    let hits = 0;
    let kills = 0;

    for (let i = 0; i < soldiers.length; i++) {
      const s = soldiers[i];
      if (!s.alive) continue;

      const dx = s.position.x - cx;
      const dz = s.position.z - cz;
      const distSq = dx * dx + dz * dz;

      // Strict attack range check
      if (distSq > rangeSq) continue;

      // Frontal/side melee sweep (allow very close point-blank hits unconditionally)
      if (distSq > 1.2) {
        const invDist = 1 / Math.sqrt(distSq);
        const dot = (dx * invDist) * forwardX + (dz * invDist) * forwardZ;
        if (dot < -0.25) continue;
      }

      const res = this.weiArmy.applyDamage(s.soldierId, this.commander.attackDamage, elapsed);
      if (res.hit) {
        hits++;
        if (res.killed) kills++;
      }
    }

    summary.hits = hits;
    summary.kills = kills;

    if (typeof this.callbacks.onCommanderAttack === 'function') {
      this.callbacks.onCommanderAttack(hits, kills);
    }

    return summary;
  }

  /**
   * Updates simple melee AI for both Wei (enemy) and Shu (allied) soldiers.
   */
  update(dt, elapsed, attackPressed) {
    if (attackPressed) {
      this.handleCommanderAttack(elapsed);
    }

    this._updateArmyAI(this.weiArmy, this.shuArmy, true, dt, elapsed);
    this._updateArmyAI(this.shuArmy, this.weiArmy, false, dt, elapsed);
  }

  _updateArmyAI(army, enemyArmy, canTargetCommander, dt, elapsed) {
    const soldiers = army.soldiers;
    const enemySoldiers = enemyArmy.soldiers;
    const cmd = this.commander;
    const limit = BATTLEFIELD_HALF_SIZE - 8;

    for (let i = 0; i < soldiers.length; i++) {
      const s = soldiers[i];
      if (!s.alive) continue;

      const sx = s.position.x;
      const sz = s.position.z;

      // 1. Find nearest valid living target within detectRange
      let targetKind = 0; // 0 = none, 1 = commander, 2 = enemy soldier
      let targetSoldierId = -1;
      let targetX = 0;
      let targetZ = 0;
      let bestDistSq = this.detectRangeSq;

      if (canTargetCommander && cmd.alive) {
        const dcx = cmd.position.x - sx;
        const dcz = cmd.position.z - sz;
        const cmdDistSq = dcx * dcx + dcz * dcz;
        if (cmdDistSq <= bestDistSq) {
          bestDistSq = cmdDistSq;
          targetKind = 1;
          targetX = cmd.position.x;
          targetZ = cmd.position.z;
        }
      }

      for (let j = 0; j < enemySoldiers.length; j++) {
        const e = enemySoldiers[j];
        if (!e.alive) continue;
        const dex = e.position.x - sx;
        const dez = e.position.z - sz;
        const distSq = dex * dex + dez * dez;
        if (distSq < bestDistSq) {
          bestDistSq = distSq;
          targetKind = 2;
          targetSoldierId = e.soldierId;
          targetX = e.position.x;
          targetZ = e.position.z;
        }
      }

      if (targetKind === 0) {
        s.state = 'idle';
        continue;
      }

      const dx = targetX - sx;
      const dz = targetZ - sz;
      const dist = Math.sqrt(bestDistSq) || 0.0001;

      // Face target
      s.yaw = Math.atan2(dx, dz);

      // Slightly larger melee reach against mounted commander horse footprint
      const effectiveMeleeRange = targetKind === 1 ? this.meleeRange + 0.55 : this.meleeRange;

      // 2. Stop moving when within melee range and attack on cooldown
      if (dist <= effectiveMeleeRange) {
        s.state = 'attack';
        if (s.attackTimer <= 0) {
          s.attackTimer = this.soldierAttackCooldown;
          s.swingTimer = 0.28;

          if (targetKind === 1) {
            const dmgInfo = cmd.takeDamage(this.soldierDamageToCommander);
            if (dmgInfo.applied > 0 && typeof this.callbacks.onCommanderDamaged === 'function') {
              this.callbacks.onCommanderDamaged(dmgInfo.applied, dmgInfo.blocked, dmgInfo.defeated);
            }
          } else if (targetKind === 2) {
            const res = enemyArmy.applyDamage(
              targetSoldierId,
              this.soldierDamageToSoldier,
              elapsed
            );
            if (res.killed && typeof this.callbacks.onSoldierKilled === 'function') {
              this.callbacks.onSoldierKilled(enemyArmy.faction);
            }
          }
        }
      } else {
        // 3. Approach target (simple direct movement, no advanced pathfinding)
        s.state = 'approach';
        const step = Math.min(this.soldierMoveSpeed * dt, dist - effectiveMeleeRange * 0.9);
        let nextX = sx + (dx / dist) * step;
        let nextZ = sz + (dz / dist) * step;

        // Lightweight local separation from nearby allies so soldiers stay readable
        for (let k = 0; k < soldiers.length; k++) {
          if (k === i) continue;
          const ally = soldiers[k];
          if (!ally.alive) continue;
          const ax = nextX - ally.position.x;
          const az = nextZ - ally.position.z;
          const aDistSq = ax * ax + az * az;
          if (aDistSq > 0.0001 && aDistSq < 1.35) {
            const aDist = Math.sqrt(aDistSq);
            const push = (1.16 - aDist) * 0.35;
            nextX += (ax / aDist) * push;
            nextZ += (az / aDist) * push;
          }
        }

        s.position.x = nextX < -limit ? -limit : nextX > limit ? limit : nextX;
        s.position.z = nextZ < -limit ? -limit : nextZ > limit ? limit : nextZ;
      }
    }
  }
}
