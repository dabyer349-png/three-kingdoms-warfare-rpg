import { BATTLEFIELD_HALF_SIZE } from '../world/Battlefield.js';
import { COMBAT_CONFIG } from './CombatConfig.js';

/**
 * Phase 2 / 2.1 Real-Time Melee Combat & Basic Enemy AI System.
 *
 * Uses centralized COMBAT_CONFIG:
 * - Reduced enemy damage to commander (`damageToCommander`).
 * - Limits simultaneous attackers engaging the player commander
 *   (`maxSimultaneousCommanderAttackers`) so the commander isn't overwhelmed at once.
 * - Zero per-frame object allocations.
 */
export class CombatSystem {
  constructor({ commander, shuArmy, weiArmy, callbacks }) {
    const cfg = COMBAT_CONFIG.soldier;
    this.commander = commander;
    this.shuArmy = shuArmy;
    this.weiArmy = weiArmy;
    this.callbacks = callbacks || {};

    this.detectRange = cfg.detectRange;
    this.detectRangeSq = this.detectRange * this.detectRange;
    this.meleeRange = cfg.meleeRange;
    this.commanderMeleeBonus = cfg.commanderMeleeBonus;
    this.soldierMoveSpeed = cfg.moveSpeed;
    this.soldierAttackCooldown = cfg.attackCooldown;
    this.soldierSwingDuration = cfg.swingDuration;
    this.soldierDamageToCommander = cfg.damageToCommander;
    this.soldierDamageToSoldier = cfg.damageToSoldier;
    this.maxSimultaneousCommanderAttackers = cfg.maxSimultaneousCommanderAttackers;

    this._attackSummary = { fired: false, hits: 0, kills: 0 };
  }

  /**
   * Resolves a player commander melee attack against nearby living Wei soldiers.
   * Strictly enforces `commander.attackRange` and passes strike direction for knockback.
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

    const soldiers = this.weiArmy.soldiers;
    let hits = 0;
    let kills = 0;

    for (let i = 0; i < soldiers.length; i++) {
      const s = soldiers[i];
      if (!s.alive) continue;

      const dx = s.position.x - cx;
      const dz = s.position.z - cz;
      const distSq = dx * dx + dz * dz;

      // Strict attack range enforcement
      if (distSq > rangeSq) continue;

      const invDist = distSq > 0.0001 ? 1 / Math.sqrt(distSq) : 1;
      const dirX = distSq > 0.0001 ? dx * invDist : forwardX;
      const dirZ = distSq > 0.0001 ? dz * invDist : forwardZ;

      if (distSq > 1.2) {
        const dot = dirX * forwardX + dirZ * forwardZ;
        if (dot < -0.25) continue;
      }

      const res = this.weiArmy.applyDamage(
        s.soldierId,
        this.commander.attackDamage,
        elapsed,
        dirX,
        dirZ
      );

      if (res.hit) {
        hits++;
        if (res.killed) kills++;
        if (typeof this.callbacks.onHitImpact === 'function') {
          this.callbacks.onHitImpact(res.x, res.y, res.z, res.damage, res.killed);
        }
      }
    }

    if (hits > 0) {
      this.commander.triggerHitShake(kills > 0 ? 0.2 : 0.12);
    }

    summary.hits = hits;
    summary.kills = kills;

    if (typeof this.callbacks.onCommanderAttack === 'function') {
      this.callbacks.onCommanderAttack(hits, kills);
    }

    return summary;
  }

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

    // Limit how many enemy soldiers may actively engage/attack the player commander at once
    let activeCommanderAttackers = 0;

    for (let i = 0; i < soldiers.length; i++) {
      const s = soldiers[i];
      if (!s.alive) continue;

      const sx = s.position.x;
      const sz = s.position.z;

      let targetKind = 0; // 0 = none, 1 = commander, 2 = enemy soldier
      let targetSoldierId = -1;
      let targetX = 0;
      let targetZ = 0;
      let bestDistSq = this.detectRangeSq;

      // Check nearest opposing soldier first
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

      // Check player commander only if attacker cap has capacity
      if (
        canTargetCommander &&
        cmd.alive &&
        activeCommanderAttackers < this.maxSimultaneousCommanderAttackers
      ) {
        const dcx = cmd.position.x - sx;
        const dcz = cmd.position.z - sz;
        const cmdDistSq = dcx * dcx + dcz * dcz;
        if (cmdDistSq <= bestDistSq) {
          bestDistSq = cmdDistSq;
          targetKind = 1;
          targetSoldierId = -1;
          targetX = cmd.position.x;
          targetZ = cmd.position.z;
          activeCommanderAttackers++;
        }
      }

      if (targetKind === 0) {
        s.state = 'idle';
        continue;
      }

      const dx = targetX - sx;
      const dz = targetZ - sz;
      const dist = Math.sqrt(bestDistSq) || 0.0001;
      s.yaw = Math.atan2(dx, dz);

      const effectiveMeleeRange =
        targetKind === 1 ? this.meleeRange + this.commanderMeleeBonus : this.meleeRange;

      if (dist <= effectiveMeleeRange) {
        s.state = 'attack';
        if (s.attackTimer <= 0) {
          s.attackTimer = this.soldierAttackCooldown;
          s.swingTimer = this.soldierSwingDuration;

          if (targetKind === 1) {
            const dmgInfo = cmd.takeDamage(this.soldierDamageToCommander);
            if (dmgInfo.applied > 0 && typeof this.callbacks.onCommanderDamaged === 'function') {
              this.callbacks.onCommanderDamaged(
                dmgInfo.applied,
                dmgInfo.blocked,
                dmgInfo.defeated
              );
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
        s.state = 'approach';
        const step = Math.min(this.soldierMoveSpeed * dt, dist - effectiveMeleeRange * 0.9);
        let nextX = sx + (dx / dist) * step;
        let nextZ = sz + (dz / dist) * step;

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
