// ============================================================
// EnergyRPG V3.0 - 核心游戏引擎 (game.js)
// META流程控制 + 简化充能 + 固定回合 + DOT/Snapshot
// ============================================================

// === 全局状态 ===
const G = {
    phase: 'title', // title|battle|player_action|target_select|enemy_phase|end_round|
    // reward_accessories|reward_levelup|reward_skills|tavern|prep|formation|gameover|victory
    battleIndex: 0,    // 0-3
    round: 0,
    roster: [],        // 全部已招募角色 (最多5人)
    party: [],         // 出战角色 (最多4人)
    enemies: [],
    inventory: [],     // 背包中饰品
    currentCharIdx: 0, // 我方当前行动角色index
    pendingSkill: null,
    logs: [],
    stats: { totalDamage: 0, totalHealing: 0, skillsUsed: {} },
};

// ============================================================
// 初始化
// ============================================================
function initGame() {
    G.phase = 'title';
    G.battleIndex = 0;
    G.round = 0;
    G.roster = [];
    G.party = [];
    G.enemies = [];
    G.inventory = [];
    G.logs = [];
    G.stats = { totalDamage: 0, totalHealing: 0, skillsUsed: {} };

    // Phase 1: 初始2人队伍 (战士Lv1 + 牧师Lv1)
    G.roster.push(createChar('warrior', 1));
    G.roster.push(createChar('cleric', 1));
    G.party = [...G.roster];

    renderAll();
    showPhaseIntro(1);
}

// ============================================================
// 角色创建
// ============================================================
function createChar(classId, level) {
    const base = CLASS_DATA[classId];
    const allSkills = getSkillsForClass(classId);
    const basicSkill = allSkills.find(s => s.tier === 'basic');
    const initialSmall = allSkills.find(s => s.tier === 'small' && s.initial);

    const char = {
        uid: classId + '_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4),
        classId, name: base.name, nameEn: base.nameEn, emoji: base.emoji,
        isPlayer: true, isAlive: true,

        // Base stats (before accessories)
        baseStr: base.str, baseInt: base.int, baseCon: base.con, baseHp: base.hp,
        // Effective stats (after accessories)
        str: base.str, int: base.int, con: base.con,
        maxHp: base.hp, currentHp: base.hp,
        shield: 0,
        weapon: base.weapon,
        baseFlow: { ...base.flow },

        level: level,
        accessorySlots: 0, // 0 at Lv1, 1 at Lv2, 2 at Lv3
        accessories: [],

        // Skills: basic + initial small
        skills: [],
        availableSkillIds: [], // 已learn的skill id列表

        buffs: [],  // [{type, duration, ...}]
        debuffs: [], // [{type, duration, stacks, snapshot, ...}]

        hasActed: false,
        _dismemberBonus: 0, // for 处刑者
    };

    // Add basic skill
    char.skills.push(makeSkillInstance(basicSkill));
    char.availableSkillIds.push(basicSkill.id);

    // Add initial small skill
    if (initialSmall) {
        char.skills.push(makeSkillInstance(initialSmall));
        char.availableSkillIds.push(initialSmall.id);
    }

    // Set level
    if (level >= 2) {
        char.accessorySlots = 1;
    }
    if (level >= 3) {
        char.accessorySlots = 2;
    }

    return char;
}

function makeSkillInstance(skillDef) {
    return {
        id: skillDef.id,
        name: skillDef.name,
        tier: skillDef.tier,
        cost: skillDef.cost.map(c => ({ ...c })),
        cd: skillDef.cd,
        targetType: skillDef.targetType,
        desc: skillDef.desc,
        execute: skillDef.execute,
        tags: skillDef.tags || [],

        // Runtime state
        state: SKILL_STATE.IDLE,
        currentCd: 0,
        sectors: skillDef.cost.map(c => ({ color: c.color, capacity: c.amount, current: 0 }))
    };
}

// ============================================================
// 属性重算 (饰品影响)
// ============================================================
function recalcStats(char) {
    char.str = char.baseStr;
    char.int = char.baseInt;
    char.con = char.baseCon;
    char.maxHp = char.baseHp;

    char.accessories.forEach(acc => {
        const a = ACCESSORIES.find(x => x.id === acc.id);
        if (!a) return;
        if (a.statMod) {
            if (a.statMod.str) char.str += a.statMod.str;
            if (a.statMod.int) char.int += a.statMod.int;
            if (a.statMod.con) char.con += a.statMod.con;
            if (a.statMod.intZero) char.int = 0;
            if (a.statMod.hpMult) char.maxHp = Math.floor(char.maxHp * (1 + a.statMod.hpMult));
        }
    });

    char.str = Math.max(0, char.str);
    char.int = Math.max(0, char.int);
    char.con = Math.max(0, char.con);
    char.maxHp = Math.max(1, char.maxHp);
    if (char.currentHp > char.maxHp) char.currentHp = char.maxHp;
}

function getTotalFlow(char) {
    const flow = {};
    for (const [c, v] of Object.entries(char.baseFlow)) {
        flow[c] = (flow[c] || 0) + v;
    }
    char.accessories.forEach(acc => {
        const a = ACCESSORIES.find(x => x.id === acc.id);
        if (!a) return;
        if (a.flow) {
            for (const [c, v] of Object.entries(a.flow)) {
                flow[c] = (flow[c] || 0) + v;
            }
        }
        if (a.flowRandom) {
            // Will be resolved at charge time
            flow._random = a.flowRandom;
        }
    });
    return flow;
}

function formatFlow(flow) {
    return Object.entries(flow)
        .filter(([c]) => c !== '_random')
        .map(([c, v]) => `${ENERGY_EMOJI[c] || c}${v}`)
        .join(' ');
}

// ============================================================
// 简化充能引擎 (V3.0)
// ============================================================
function chargeCharacter(char) {
    const flow = getTotalFlow(char);
    let flowDesc = formatFlow(flow);

    // Handle random flow from 混沌引流器
    if (flow._random) {
        const pick = flow._random[Math.floor(Math.random() * flow._random.length)];
        flow[pick] = (flow[pick] || 0) + 1;
        flowDesc += ` +${ENERGY_EMOJI[pick]}1(随机)`;
    }

    log(`⚡ ${char.name} 充能: ${flowDesc}`, 'energy');

    char.skills.forEach(skill => {
        if (skill.tier === 'basic') return;
        if (skill.state === SKILL_STATE.COOLDOWN) return;
        if (skill.state === SKILL_STATE.READY) return;

        // 同色直充, 溢出浪费
        skill.sectors.forEach(sec => {
            const available = flow[sec.color] || 0;
            const absorbed = Math.min(available, sec.capacity - sec.current);
            sec.current += absorbed;
        });

        // 就绪判定
        if (skill.sectors.every(s => s.current >= s.capacity)) {
            skill.state = SKILL_STATE.READY;
            log(`  ✦「${skill.name}」已就绪!`, 'energy');
        }
    });

    // 饰品自伤 (混沌引流器)
    char.accessories.forEach(acc => {
        const a = ACCESSORIES.find(x => x.id === acc.id);
        if (a && a.selfDotDmg) {
            char.currentHp -= a.selfDotDmg;
            if (char.currentHp <= 0) char.currentHp = 1; // 饰品不会杀死自己
            log(`  ⚡ ${a.name} 自伤 ${a.selfDotDmg}`, 'damage');
        }
    });
}

// ============================================================
// 战斗流程
// ============================================================
function startBattle() {
    const battle = BATTLES[G.battleIndex];
    G.round = 1;
    G.enemies = [];
    G.phase = 'battle';

    // 重置角色战斗状态
    G.party.forEach(c => {
        c.isAlive = true;
        c.currentHp = c.maxHp;
        c.shield = 0;
        c.buffs = [];
        c.debuffs = [];
        c.hasActed = false;
        c._dismemberBonus = 0;
        recalcStats(c);
        c.currentHp = c.maxHp;
        c.skills.forEach(s => {
            if (s.tier === 'basic') return;
            s.state = SKILL_STATE.IDLE;
            s.currentCd = 0;
            s.sectors.forEach(sec => sec.current = 0);
        });
    });

    // 创建敌人
    battle.enemies.forEach(cfg => {
        for (let i = 0; i < cfg.count; i++) {
            G.enemies.push(createEnemy(cfg.id, i));
        }
    });

    log(`═══ Battle ${battle.id}: ${battle.name} ═══`, 'system');
    log(`${battle.subtitle}`, 'info');

    renderAll();
    startPlayerPhase();
}

function createEnemy(templateId, idx) {
    const t = ENEMIES[templateId];
    return {
        uid: templateId + '_' + idx + '_' + Date.now(),
        templateId, name: t.name + (idx > 0 ? ` ${String.fromCharCode(65 + idx)}` : ''),
        nameEn: t.nameEn, emoji: t.emoji,
        isPlayer: false, isAlive: true, isSummon: t.isSummon || false,
        maxHp: t.hp, currentHp: t.hp, shield: 0,
        actionPattern: t.actionPattern,
        patternIdx: 0,
        passive: t.passive || null,
        // Telegraph state
        telegraphing: false, telegraphTarget: null, telegraphColor: null,
        buffs: [], debuffs: [],
    };
}

// ============================================================
// 回合流程: 我方全员 → 敌方全员
// ============================================================
function startPlayerPhase() {
    G.phase = 'player_action';
    log(`──── 第 ${G.round} 回合 (我方阶段) ────`, 'system');

    // 重置行动标记
    G.party.forEach(c => c.hasActed = false);

    // 充能 (只充 IDLE 状态的技能, COOLDOWN 的跳过)
    G.party.forEach(c => {
        if (!c.isAlive) return;
        chargeCharacter(c);
    });

    G.currentCharIdx = 0;
    advanceToNextAliveChar();
    renderAll();
}

function advanceToNextAliveChar() {
    while (G.currentCharIdx < G.party.length && (!G.party[G.currentCharIdx].isAlive || G.party[G.currentCharIdx].hasActed)) {
        G.currentCharIdx++;
    }
    if (G.currentCharIdx >= G.party.length) {
        // 我方全员行动完毕 → 敌方阶段
        startEnemyPhase();
        return;
    }
    G.phase = 'player_action';
    const c = G.party[G.currentCharIdx];
    log(`▶ ${c.emoji} ${c.name} 的回合 — 选择技能`, 'system');
    renderAll();
}

// === 玩家点击技能 ===
function onSkillClick(charUid, skillIdx) {
    if (G.phase !== 'player_action') return;
    const char = G.party[G.currentCharIdx];
    if (!char || char.uid !== charUid) return;
    const skill = char.skills[skillIdx];
    if (!skill) return;
    if (skill.tier !== 'basic' && skill.state !== SKILL_STATE.READY) return;

    G.pendingSkill = { char, skill, skillIdx };

    if (skill.targetType === 'self') {
        executePlayerSkill(char, skill, [char]);
    } else if (skill.targetType === 'enemy_single') {
        G.phase = 'target_select';
        G._targetMode = 'enemy';
        renderAll();
    } else if (skill.targetType === 'enemy_all') {
        executePlayerSkill(char, skill, G.enemies.filter(e => e.isAlive));
    } else if (skill.targetType === 'ally_single') {
        G.phase = 'target_select';
        G._targetMode = 'ally';
        renderAll();
    } else if (skill.targetType === 'ally_all') {
        executePlayerSkill(char, skill, G.party.filter(c => c.isAlive));
    }
}

function onTargetClick(uid) {
    if (G.phase !== 'target_select' || !G.pendingSkill) return;
    const target = [...G.party, ...G.enemies].find(u => u.uid === uid);
    if (!target || !target.isAlive) return;
    executePlayerSkill(G.pendingSkill.char, G.pendingSkill.skill, [target]);
}

// ============================================================
// 战斗结算上下文 (Combat Context)
// ============================================================
function makeCombatCtx() {
    return {
        dealPhysical(caster, target, baseDmg) {
            let dmg = Math.floor(baseDmg);
            // 虚弱 (caster debuff on caster — 注意这里是"造成伤害降低")
            // 虚弱在caster身上
            if (hasDebuff(caster, 'heavy_weakness')) dmg = Math.floor(dmg * 0.5);
            else if (hasDebuff(caster, 'weakness')) dmg = Math.floor(dmg * 0.8);

            // 饰品: 稳压黄管 (伤害-15%)
            if (caster.isPlayer) {
                caster.accessories.forEach(acc => {
                    const a = ACCESSORIES.find(x => x.id === acc.id);
                    if (a && a.damagePenalty) dmg = Math.floor(dmg * (1 - a.damagePenalty));
                });
            }

            // 饰品: 带血的磨刀石 (攻击流血敌人+20%)
            if (caster.isPlayer && hasDebuff(target, 'bleed')) {
                caster.accessories.forEach(acc => {
                    const a = ACCESSORIES.find(x => x.id === acc.id);
                    if (a && a.bleedBonusDmg) dmg = Math.floor(dmg * (1 + a.bleedBonusDmg));
                });
            }

            // 破甲 (target)
            if (hasDebuff(target, 'heavy_armor_break')) dmg = Math.floor(dmg * 1.5);
            else if (hasDebuff(target, 'armor_break')) dmg = Math.floor(dmg * 1.2);

            // 核心暴露 (target self-debuff: 受伤+50%)
            if (hasDebuff(target, 'exposed')) dmg = Math.floor(dmg * 1.5);

            // 铅制内衬 (target: 受物理+15%)
            if (target.isPlayer) {
                target.accessories.forEach(acc => {
                    const a = ACCESSORIES.find(x => x.id === acc.id);
                    if (a && a.physRecvPenalty) dmg = Math.floor(dmg * (1 + a.physRecvPenalty));
                });
            }

            const actual = applyDamage(target, dmg);
            log(`  → ${target.name} 受到 ${actual} 物理伤害 (${target.currentHp}/${target.maxHp})`, 'damage');
            G.stats.totalDamage += actual;

            // 反应装甲
            if (target.isPlayer && target.shield > 0) {
                target.accessories.forEach(acc => {
                    const a = ACCESSORIES.find(x => x.id === acc.id);
                    if (a && a.reactiveArmor && !caster.isPlayer) {
                        const rDmg = Math.floor(target.con * 0.5);
                        const rActual = applyDamage(caster, rDmg);
                        log(`  ⚡ 反应装甲反伤 ${rActual} → ${caster.name}`, 'info');
                    }
                });
            }

            checkDeath(target);
            return actual;
        },

        dealMagic(caster, target, baseDmg) {
            let dmg = Math.floor(baseDmg);
            if (hasDebuff(caster, 'heavy_weakness')) dmg = Math.floor(dmg * 0.5);
            else if (hasDebuff(caster, 'weakness')) dmg = Math.floor(dmg * 0.8);

            if (caster.isPlayer) {
                caster.accessories.forEach(acc => {
                    const a = ACCESSORIES.find(x => x.id === acc.id);
                    if (a && a.damagePenalty) dmg = Math.floor(dmg * (1 - a.damagePenalty));
                });
            }

            if (hasDebuff(target, 'exposed')) dmg = Math.floor(dmg * 1.5);

            const actual = applyDamage(target, dmg);
            log(`  → ${target.name} 受到 ${actual} 魔法伤害 (${target.currentHp}/${target.maxHp})`, 'damage');
            G.stats.totalDamage += actual;
            checkDeath(target);
            return actual;
        },

        heal(target, amount) {
            const amt = Math.floor(amount);
            const before = target.currentHp;
            target.currentHp = Math.min(target.currentHp + amt, target.maxHp);
            const healed = target.currentHp - before;
            if (healed > 0) {
                log(`  💚 ${target.name} 恢复 ${healed} HP (${target.currentHp}/${target.maxHp})`, 'heal');
                G.stats.totalHealing += healed;
            }
            return healed;
        },

        addShield(target, amount) {
            const amt = Math.floor(amount);
            target.shield += amt;
            log(`  🛡️ ${target.name} 获得 ${amt} 护盾 (总: ${target.shield})`, 'info');
        },

        selfDamage(caster, amount) {
            caster.currentHp -= amount;
            if (caster.currentHp <= 0) caster.currentHp = 1; // 自伤不致死
            log(`  💔 ${caster.name} 自损 ${amount} HP (${caster.currentHp}/${caster.maxHp})`, 'damage');
        },

        applyDebuff(target, type, duration, source) {
            applyDebuffFn(target, type, duration, source);
        },
        applyBuff(target, type, duration) {
            target.buffs.push({ type, duration });
            const def = BUFF_DEFS[type];
            log(`  ✨ ${target.name} 获得【${def?.name || type}】${duration}回合`, 'info');
        },
        applyTaunt(caster, target, duration) {
            // 嘲讽: 敌人的攻击被强制导向嘲讽者
            target.debuffs.push({ type: 'taunt', duration, taunterId: caster.uid });
            // 如果有蓄力连线，重定向
            if (target.telegraphing) {
                target.telegraphTarget = caster.uid;
                log(`  🔶 ${target.name} 蓄力连线被重定向至 ${caster.name}!`, 'system');
            }
            log(`  📢 ${caster.name} 嘲讽 ${target.name} ${duration}回合`, 'system');
        },
        cleanse(target, count) {
            let removed = 0;
            for (let i = target.debuffs.length - 1; i >= 0 && removed < count; i--) {
                const d = target.debuffs[i];
                if (d.type !== 'taunt') {
                    target.debuffs.splice(i, 1);
                    removed++;
                }
            }
            if (removed > 0) log(`  ✨ ${target.name} 驱散了 ${removed} 个负面状态`, 'heal');
        },
        purgeBuffs(target) {
            const count = target.buffs.length;
            target.buffs = [];
            target.shield = 0;
            if (count > 0) log(`  💥 ${target.name} 所有增益+护盾被驱散!`, 'info');
        },
        hasDebuff(target, type) { return hasDebuff(target, type); },
        countDebuff(target, type) { return target.debuffs.filter(d => d.type === type).length; },
        log(msg, type) { log(msg, type); },
        triggerBerserkerPassive(caster) {
            // 狂热核心: 消耗HP技能 → STR+1
            if (caster.isPlayer) {
                caster.accessories.forEach(acc => {
                    const a = ACCESSORIES.find(x => x.id === acc.id);
                    if (a && a.frenzyCore) {
                        caster.str += 1;
                        caster.baseStr += 1;
                        log(`  🔥 狂热核心! STR永久+1 (当前STR:${caster.str})`, 'energy');
                    }
                });
            }
        }
    };
}

function applyDamage(target, dmg) {
    // Buff: 伤害减半
    const halve = target.buffs.findIndex(b => b.type === 'damage_halve');
    if (halve >= 0) {
        dmg = Math.floor(dmg * 0.5);
        target.buffs.splice(halve, 1);
    }

    let remaining = dmg;
    if (target.shield > 0) {
        const absorbed = Math.min(target.shield, remaining);
        target.shield -= absorbed;
        remaining -= absorbed;
    }
    target.currentHp -= remaining;
    if (target.currentHp < 0) target.currentHp = 0;
    return dmg;
}

function checkDeath(unit) {
    if (unit.currentHp <= 0 && unit.isAlive) {
        unit.isAlive = false;
        log(`  💀 ${unit.name} 被击败!`, 'system');
    }
}

function hasDebuff(unit, type) {
    return unit.debuffs.some(d => d.type === type);
}

function applyDebuffFn(target, type, duration, source) {
    const def = DEBUFF_DEFS[type];
    if (!def) return;

    // 覆盖规则
    if (def.overrides) {
        target.debuffs = target.debuffs.filter(d => d.type !== def.overrides);
    }

    if (def.stackable) {
        // 可叠加DOT: 快照机制
        const snapshot = source ? { str: source.str, int: source.int } : {};
        target.debuffs.push({ type, duration, snapshot });
    } else {
        // 不可叠加: 刷新duration
        const existing = target.debuffs.find(d => d.type === type);
        if (existing) {
            existing.duration = Math.max(existing.duration, duration);
        } else {
            target.debuffs.push({ type, duration });
        }
    }

    log(`  ${def.emoji} ${target.name} 获得【${def.name}】${def.stackable ? '' : duration + '回合'}`, 'info');
}

// ============================================================
// 执行玩家技能
// ============================================================
function executePlayerSkill(char, skill, targets) {
    G.phase = 'player_action';
    log(`${char.emoji} ${char.name} 使用「${skill.name}」`, 'info');

    // Track stats
    G.stats.skillsUsed[skill.name] = (G.stats.skillsUsed[skill.name] || 0) + 1;

    const ctx = makeCombatCtx();
    const tgt = (skill.targetType === 'enemy_all' || skill.targetType === 'ally_all') ? targets : targets[0];
    skill.execute(char, tgt, ctx);

    // CD & 归零
    if (skill.tier !== 'basic' && skill.cd > 0) {
        skill.state = SKILL_STATE.COOLDOWN;
        skill.currentCd = skill.cd;
        skill.sectors.forEach(s => s.current = 0);
    } else if (skill.tier !== 'basic') {
        skill.state = SKILL_STATE.IDLE;
        skill.sectors.forEach(s => s.current = 0);
    }

    char.hasActed = true;
    G.pendingSkill = null;

    cleanupDead();
    if (checkBattleEnd()) return;

    G.currentCharIdx++;
    renderAll();
    setTimeout(() => advanceToNextAliveChar(), 400);
}

// ============================================================
// 敌方阶段
// ============================================================
function startEnemyPhase() {
    G.phase = 'enemy_phase';
    log(`──── 第 ${G.round} 回合 (敌方阶段) ────`, 'system');
    renderAll();
    processEnemyActions(0);
}

function processEnemyActions(idx) {
    const alive = G.enemies.filter(e => e.isAlive);
    if (idx >= alive.length) {
        endRound();
        return;
    }

    const enemy = alive[idx];
    executeEnemyAction(enemy);
    cleanupDead();

    if (checkBattleEnd()) return;

    renderAll();
    setTimeout(() => processEnemyActions(idx + 1), 500);
}

function executeEnemyAction(enemy) {
    const action = enemy.actionPattern[enemy.patternIdx % enemy.actionPattern.length];
    const ctx = makeCombatCtx();
    const aliveParty = G.party.filter(c => c.isAlive);
    if (aliveParty.length === 0) return;

    log(`▶ ${enemy.emoji} ${enemy.name}「${action.name}」`, 'info');

    switch (action.type) {
        case 'attack': {
            let target = selectTarget(aliveParty, action.targeting, enemy);
            if (!target) break;

            let dmg = action.damage;
            // 狂暴buff
            const enraged = enemy.buffs.findIndex(b => b.type === 'enraged');
            if (enraged >= 0) {
                dmg = Math.floor(dmg * 1.5);
                enemy.buffs.splice(enraged, 1);
                log(`  └ 狂暴加成!`, 'damage');
            }

            if (action.damageType === 'physical') {
                ctx.dealPhysical(enemy, target, dmg);
            } else {
                ctx.dealMagic(enemy, target, dmg);
            }
            break;
        }

        case 'telegraph': {
            let target = selectTarget(aliveParty, action.targeting, enemy);
            if (!target) break;
            enemy.telegraphing = true;
            enemy.telegraphTarget = target.uid;
            enemy.telegraphColor = action.color;
            log(`  ⚠️ 锁定 ${target.name}! 红线预警!`, 'damage');
            break;
        }

        case 'self_shield': {
            const amt = Math.floor(enemy.maxHp * action.shieldPercent);
            enemy.shield += amt;
            log(`  🛡️ 获得 ${amt} 护盾`, 'info');
            break;
        }

        case 'release': {
            let target = findUnit(enemy.telegraphTarget);
            if (!target || !target.isAlive) target = aliveParty[0];
            let dmg = action.damage;
            if (action.damageType === 'physical') {
                ctx.dealPhysical(enemy, target, dmg);
            } else {
                ctx.dealMagic(enemy, target, dmg);
            }
            enemy.telegraphing = false;
            enemy.telegraphTarget = null;
            break;
        }

        case 'passive_only': {
            // Do nothing active, passive is processed at end of round
            log(`  (被动效果将在回合结束时触发)`, 'info');
            break;
        }

        case 'self_debuff': {
            applyDebuffFn(enemy, action.debuff, 1, null);
            break;
        }

        case 'detonate': {
            let target = findUnit(enemy.telegraphTarget);
            if (!target || !target.isAlive) target = aliveParty[0];
            const stacks = target.debuffs.filter(d => d.type === 'poison').length;
            const totalDmg = action.baseDamage + stacks * action.perStackDamage;
            ctx.dealMagic(enemy, target, totalDmg);
            if (stacks > 0) log(`  └ ${stacks} 层中毒引爆!`, 'damage');
            target.debuffs = target.debuffs.filter(d => d.type !== 'poison');
            enemy.telegraphing = false;
            enemy.telegraphTarget = null;
            break;
        }

        case 'summon': {
            const current = G.enemies.filter(e => e.templateId === action.summonId && e.isAlive).length;
            const canSummon = Math.min(action.count, action.maxOnField - current);
            for (let i = 0; i < canSummon; i++) {
                const newE = createEnemy(action.summonId, G.enemies.length + i);
                G.enemies.push(newE);
                log(`  🐝 召唤 ${newE.name}!`, 'info');
            }
            if (canSummon <= 0) log(`  工蜂已达上限!`, 'info');
            break;
        }

        case 'drain': {
            let target = selectTarget(aliveParty, action.targeting, enemy);
            if (!target) break;
            const actual = ctx.dealMagic(enemy, target, action.damage);
            const healed = Math.min(actual, enemy.maxHp - enemy.currentHp);
            enemy.currentHp += healed;
            log(`  ${enemy.name} 吸血回复 ${healed} HP`, 'heal');
            break;
        }

        case 'enrage_summons': {
            const drones = G.enemies.filter(e => e.templateId === action.summonId && e.isAlive);
            drones.forEach(d => d.buffs.push({ type: 'enraged', duration: 99 }));
            enemy.shield += 10; // 微量护盾
            log(`  🔥 ${drones.length} 只工蜂获得狂暴! 母体+10护盾`, 'info');
            break;
        }
    }

    enemy.patternIdx++;
}

function selectTarget(aliveParty, targeting, enemy) {
    if (aliveParty.length === 0) return null;
    // 嘲讽检查
    const taunt = enemy.debuffs.find(d => d.type === 'taunt');
    if (taunt) {
        const taunter = aliveParty.find(c => c.uid === taunt.taunterId);
        if (taunter && taunter.isAlive) return taunter;
    }

    switch (targeting) {
        case 'random':
            return aliveParty[Math.floor(Math.random() * aliveParty.length)];
        case 'lowest_hp':
            return aliveParty.reduce((min, c) => c.currentHp < min.currentHp ? c : min, aliveParty[0]);
        case 'highest_hp_pct':
            return aliveParty.reduce((max, c) => (c.currentHp / c.maxHp) > (max.currentHp / max.maxHp) ? c : max, aliveParty[0]);
        case 'most_poison':
            return aliveParty.reduce((max, c) => {
                const s = c.debuffs.filter(d => d.type === 'poison').length;
                const ms = max.debuffs.filter(d => d.type === 'poison').length;
                return s > ms ? c : max;
            }, aliveParty[0]);
        default:
            return aliveParty[0];
    }
}

// ============================================================
// 回合结束结算
// ============================================================
function endRound() {
    G.phase = 'end_round';

    // === 被动效果: 腐蚀毒囊的剧毒雾气 ===
    G.enemies.forEach(e => {
        if (!e.isAlive || !e.passive) return;
        if (e.passive.type === 'poison_all') {
            const aliveParty = G.party.filter(c => c.isAlive);
            aliveParty.forEach(c => {
                for (let i = 0; i < e.passive.stacks; i++) {
                    // 毒囊的中毒用INT=0(环境)，快照为固定伤害
                    c.debuffs.push({ type: 'poison', duration: 99, snapshot: { str: 0, int: 0 }, fixedDmg: 5 });
                }
            });
            log(`☁️ 剧毒雾气! 全体+${e.passive.stacks}层中毒`, 'damage');
        }
    });

    // === DOT 结算 ===
    G.party.forEach(c => {
        if (!c.isAlive) return;
        // 中毒
        const poisons = c.debuffs.filter(d => d.type === 'poison');
        if (poisons.length > 0) {
            let totalPoisonDmg = 0;
            poisons.forEach(p => {
                const dmg = p.fixedDmg ? p.fixedDmg : Math.floor(p.snapshot.int * 0.4);
                totalPoisonDmg += dmg;
                // 饰品: 烈性催化剂
                G.party.forEach(ally => {
                    if (!ally.isPlayer) return;
                    ally.accessories.forEach(acc => {
                        const a = ACCESSORIES.find(x => x.id === acc.id);
                        if (a && a.poisonBonusDmg) totalPoisonDmg += a.poisonBonusDmg;
                    });
                });
            });
            c.currentHp -= totalPoisonDmg;
            if (c.currentHp <= 0) { c.currentHp = 0; c.isAlive = false; }
            log(`  ☠️ ${c.name} 中毒(${poisons.length}层) 造成 ${totalPoisonDmg} 伤害 (${c.currentHp}/${c.maxHp})`, 'damage');
        }
        // 流血
        const bleeds = c.debuffs.filter(d => d.type === 'bleed');
        if (bleeds.length > 0) {
            let totalBleedDmg = 0;
            bleeds.forEach(b => {
                totalBleedDmg += Math.floor(b.snapshot.str * 0.4);
            });
            // 破甲加成物理
            if (hasDebuff(c, 'heavy_armor_break')) totalBleedDmg = Math.floor(totalBleedDmg * 1.5);
            else if (hasDebuff(c, 'armor_break')) totalBleedDmg = Math.floor(totalBleedDmg * 1.2);

            c.currentHp -= totalBleedDmg;
            if (c.currentHp <= 0) { c.currentHp = 0; c.isAlive = false; }
            log(`  🩸 ${c.name} 流血(${bleeds.length}层) 造成 ${totalBleedDmg} 伤害 (${c.currentHp}/${c.maxHp})`, 'damage');
        }
    });

    // DOT on enemies
    G.enemies.forEach(e => {
        if (!e.isAlive) return;
        const poisons = e.debuffs.filter(d => d.type === 'poison');
        if (poisons.length > 0) {
            let totalDmg = 0;
            poisons.forEach(p => {
                totalDmg += p.fixedDmg ? p.fixedDmg : Math.floor(p.snapshot.int * 0.4);
            });
            // 饰品催化剂
            G.party.forEach(ally => {
                if (!ally.isPlayer) return;
                ally.accessories.forEach(acc => {
                    const a = ACCESSORIES.find(x => x.id === acc.id);
                    if (a && a.poisonBonusDmg) totalDmg += poisons.length * a.poisonBonusDmg;
                });
            });
            e.currentHp -= totalDmg;
            if (e.currentHp <= 0) { e.currentHp = 0; e.isAlive = false; }
            log(`  ☠️ ${e.name} 中毒(${poisons.length}层) ${totalDmg}伤害 (${e.currentHp}/${e.maxHp})`, 'damage');
        }
        const bleeds = e.debuffs.filter(d => d.type === 'bleed');
        if (bleeds.length > 0) {
            let totalDmg = 0;
            bleeds.forEach(b => totalDmg += Math.floor(b.snapshot.str * 0.4));
            if (hasDebuff(e, 'heavy_armor_break')) totalDmg = Math.floor(totalDmg * 1.5);
            else if (hasDebuff(e, 'armor_break')) totalDmg = Math.floor(totalDmg * 1.2);
            e.currentHp -= totalDmg;
            if (e.currentHp <= 0) { e.currentHp = 0; e.isAlive = false; }
            log(`  🩸 ${e.name} 流血(${bleeds.length}层) ${totalDmg}伤害 (${e.currentHp}/${e.maxHp})`, 'damage');
        }
    });

    // === Debuff duration tick ===
    [...G.party, ...G.enemies].forEach(u => {
        u.debuffs = u.debuffs.filter(d => {
            if (d.duration <= 1) return false;
            if (d.duration < 99) d.duration--;
            return true;
        });
        u.buffs = u.buffs.filter(b => {
            if (b.duration <= 1) return false;
            if (b.duration < 99) b.duration--;
            return true;
        });
    });

    // === CD \u5012\u8ba1 (\u56de\u5408\u7ed3\u675f\u540e\u624d\u51cf, CD=1\u5c31\u662f\u8df3\u8fc7\u4e0b\u56de\u5408\u5145\u80fd) ===
    G.party.forEach(c => {
        if (!c.isAlive) return;
        c.skills.forEach(s => {
            if (s.state === SKILL_STATE.COOLDOWN) {
                s.currentCd--;
                if (s.currentCd <= 0) {
                    s.state = SKILL_STATE.IDLE;
                    s.currentCd = 0;
                    s.sectors.forEach(sec => sec.current = 0);
                    log(`  🔄 「${s.name}」CD结束，可充能`, 'info');
                }
            }
        });
    });

    cleanupDead();
    if (checkBattleEnd()) return;

    G.round++;
    renderAll();
    setTimeout(() => startPlayerPhase(), 500);
}

// ============================================================
// 战斗结束检测
// ============================================================
function checkBattleEnd() {
    const partyAlive = G.party.some(c => c.isAlive);
    let enemyAlive = G.enemies.some(e => e.isAlive);

    if (!partyAlive) {
        G.phase = 'gameover';
        log('══ 全军覆没 ══', 'system');
        renderAll();
        renderGameOver();
        return true;
    }

    if (!enemyAlive) {
        G.phase = 'victory';
        log('══ 战斗胜利！ ══', 'system');
        renderAll();
        setTimeout(() => startPostCombat(), 600);
        return true;
    }
    return false;
}

function cleanupDead() {
    G.enemies.forEach(e => { if (e.currentHp <= 0) e.isAlive = false; });
    G.party.forEach(c => { if (c.currentHp <= 0) c.isAlive = false; });
}

function findUnit(uid) {
    return [...G.party, ...G.roster, ...G.enemies].find(u => u.uid === uid);
}

// ============================================================
// META 流程: 战后结算
// ============================================================
function startPostCombat() {
    // 根据当前战斗index决定后续流程
    const bi = G.battleIndex;

    if (bi === 0) {
        // Battle 1 后: 饰品→升级Lv2→技能选→酒馆
        giveAccessories(2);
        startLevelUp(2);
    } else if (bi === 1) {
        // Battle 2 后: 饰品→升级Lv3→技能选→酒馆
        giveAccessories(2);
        startLevelUp(3);
    } else if (bi === 2) {
        // Battle 3 后: 饰品→不升级→酒馆+阵容轮换
        giveAccessories(2);
        startTavernPhase(true); // final recruit + formation
    } else if (bi === 3) {
        // Battle 4 后: 通关!
        renderFinalVictory();
        return;
    }
}

function giveAccessories(count) {
    const available = ACCESSORIES.filter(a => !G.inventory.some(i => i.id === a.id));
    const shuffled = [...(available.length >= count ? available : ACCESSORIES)].sort(() => Math.random() - 0.5);
    for (let i = 0; i < Math.min(count, shuffled.length); i++) {
        G.inventory.push({ ...shuffled[i], assignedTo: null });
    }
    log(`🎒 获得 ${count} 个饰品!`, 'system');
}

// ============================================================
// 通用升级序列 — 每个等级匹配一个技能对话框
// ============================================================
function startLevelUpSequence(levelsToProcess, onComplete) {
    // levelsToProcess: [2] 或 [2, 3] 或 [3]
    G._levelUpSeq = { queue: [...levelsToProcess], onComplete };
    processNextLevelUp();
}

function processNextLevelUp() {
    const seq = G._levelUpSeq;
    if (!seq || seq.queue.length === 0) {
        // 全部升级完成
        const cb = seq?.onComplete;
        G._levelUpSeq = null;
        cb && cb();
        return;
    }
    const targetLevel = seq.queue.shift();

    // 只升级未达标级的角色，记录被升级的 uid
    const justUpgraded = [];
    G.roster.forEach(c => {
        if (c.level < targetLevel) {
            c.level = targetLevel;
            if (targetLevel >= 2) c.accessorySlots = 1;
            if (targetLevel >= 3) c.accessorySlots = 2;
            justUpgraded.push(c.uid);
        }
    });
    log(`⬆️ 升至 Lv ${targetLevel}!`, 'system');
    G.phase = 'reward_levelup';
    // 只让刚升级的角色出现在技能选择界面
    renderSkillSelection(targetLevel, justUpgraded);
}

function startLevelUp(targetLevel) {
    startLevelUpSequence([targetLevel], () => startTavernPhase(false));
}

// 技能三选一确认: 由 UI (再下一个对话框)调用
function confirmSkillSelections(selections) {
    // selections: { charUid: skillId }
    for (const [uid, skillId] of Object.entries(selections)) {
        const char = G.roster.find(c => c.uid === uid);
        if (!char) continue;
        const skillDef = getSkillById(skillId);
        if (!skillDef) continue;
        char.skills.push(makeSkillInstance(skillDef));
        char.availableSkillIds.push(skillId);
    }
    // 继续序列（如果有），否则调用默认利其
    if (G._levelUpSeq) {
        processNextLevelUp();
    } else {
        startTavernPhase(false);
    }
}

function startTavernPhase(isFinalPhase) {
    G.phase = 'tavern';

    if (G.battleIndex === 2 && isFinalPhase) {
        // Phase 4: 直接招募最后1个耄业
        const unrecruited = getUnrecruitedClasses();
        if (unrecruited.length >= 1) {
            const classId = unrecruited[0];
            doRecruitWithCatchup(classId, 3, () => {
                G.phase = 'formation';
                renderFormation();
            });
        } else {
            G.phase = 'formation';
            renderFormation();
        }
        return;
    }

    // 正常酒馆: 2选1
    const unrecruited = getUnrecruitedClasses();
    if (unrecruited.length === 0) {
        startPrep();
        return;
    }

    const shuffled = [...unrecruited].sort(() => Math.random() - 0.5);
    const choices = shuffled.slice(0, Math.min(2, shuffled.length));
    renderTavern(choices);
}

function getUnrecruitedClasses() {
    const recruited = G.roster.map(c => c.classId);
    return Object.keys(CLASS_DATA).filter(id => !recruited.includes(id));
}

function recruitClass(classId, startAtLevel) {
    const newChar = createChar(classId, 1);
    // 以 Lv1 入队，仅拥有初始小技能
    G.roster.push(newChar);
    log(`🍺 ${newChar.name} 加入队伍!`, 'system');
    return newChar;
}

function doRecruitWithCatchup(classId, targetLevel, onComplete) {
    // 招募 + 逐级追赶升级
    const newChar = recruitClass(classId, 1);
    G.phase = 'reward_skills';

    // 构建升级队列 (Lv2高过一次, Lv3在需要时再过一次)
    const levels = [];
    for (let lv = 2; lv <= targetLevel; lv++) levels.push(lv);

    startLevelUpSequence(levels, onComplete);
}

function confirmTavernChoice(classId) {
    const targetLevel = G.battleIndex === 0 ? 2 : 3;
    doRecruitWithCatchup(classId, targetLevel, () => startPrep());
}

// 不再使用 — 保留以防异常
function confirmRecruitSkills(charUid, selections) {
    selections.forEach(skillId => {
        const char = G.roster.find(c => c.uid === charUid);
        if (!char) return;
        const skillDef = getSkillById(skillId);
        if (skillDef && !char.availableSkillIds.includes(skillId)) {
            char.skills.push(makeSkillInstance(skillDef));
            char.availableSkillIds.push(skillId);
        }
    });
    startPrep();
}

function startPrep() {
    G.phase = 'prep';
    G.party = G.roster.filter(c => c.isAlive).slice(0, 4);
    renderPrep();
}

function confirmPrep() {
    G.battleIndex++;
    showPhaseIntro(G.battleIndex + 1);
}

function startNextBattle() {
    startBattle();
}

function confirmFormation(selectedUids) {
    G.party = G.roster.filter(c => selectedUids.includes(c.uid));
    G.phase = 'prep';
    renderPrep();
}

// ============================================================
// Utility
// ============================================================
function log(msg, type) {
    G.logs.push({ msg, type, time: Date.now() });
}

// ============================================================
// Start
// ============================================================
document.addEventListener('DOMContentLoaded', () => {
    initGame();
});
