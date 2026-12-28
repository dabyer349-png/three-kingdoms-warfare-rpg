/**
 * Centralized Phase 2.1 Combat Balance Configuration.
 * Single source of truth for commander stats, enemy damage, cooldowns,
 * blocking reduction, and simultaneous attacker limits.
 */
export const COMBAT_CONFIG = Object.freeze({
  commander: Object.freeze({
    maxHp: 250,
    moveSpeed: 13.5,
    blockMoveFactor: 0.68,
    turnRate: 8.0,
    attackRange: 4.5,
    attackDamage: 55,
    attackCooldown: 0.55,
    swingDuration: 0.3,
    blockDamageMultiplier: 0.2, // 80% incoming damage reduction while holding Block
    hitFlashDuration: 0.2,
  }),
  soldier: Object.freeze({
    maxHp: 100,
    detectRange: 26.0,
    meleeRange: 2.55,
    commanderMeleeBonus: 0.55,
    moveSpeed: 3.85,
    attackCooldown: 1.35,
    swingDuration: 0.28,
    hitFlashDuration: 0.22,
    hitKnockbackDistance: 0.65,
    damageToCommander: 7, // Reduced from 14 for fair sustained melee combat
    damageToSoldier: 20,
    maxSimultaneousCommanderAttackers: 3, // Prevent overwhelming commander dogpiling
  }),
});
