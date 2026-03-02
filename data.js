// ============================================================
// EnergyRPG V3.0 - 数据层 (data.js)
// 唯一数据源，直译自 Data_Tables.md V3.0
// ============================================================

const ENERGY = { RED: 'red', YELLOW: 'yellow', GREEN: 'green', PURPLE: 'purple' };
const ENERGY_COLORS = {
  [ENERGY.RED]: '#e74c3c',
  [ENERGY.YELLOW]: '#f1c40f',
  [ENERGY.GREEN]: '#2ecc71',
  [ENERGY.PURPLE]: '#9b59b6'
};
const ENERGY_EMOJI = {
  [ENERGY.RED]: '🔴', [ENERGY.YELLOW]: '🟡',
  [ENERGY.GREEN]: '🟢', [ENERGY.PURPLE]: '🟣'
};
const SKILL_STATE = { IDLE: 'IDLE', READY: 'READY', COOLDOWN: 'COOLDOWN' };

// === 角色基础面板 ===
const CLASS_DATA = {
  warrior: {
    name: '战士', nameEn: 'Warrior', emoji: '⚔️',
    hp: 80, str: 15, int: 5, con: 12,
    weapon: '制式铁剑',
    flow: { [ENERGY.RED]: 2, [ENERGY.YELLOW]: 1 }
  },
  cleric: {
    name: '牧师', nameEn: 'Cleric', emoji: '✝️',
    hp: 60, str: 6, int: 15, con: 14,
    weapon: '旧木祈祷杖',
    flow: { [ENERGY.GREEN]: 2, [ENERGY.YELLOW]: 1 }
  },
  berserker: {
    name: '狂战士', nameEn: 'Berserker', emoji: '🪓',
    hp: 100, str: 18, int: 3, con: 8,
    weapon: '生锈的双刃斧',
    flow: { [ENERGY.RED]: 2, [ENERGY.GREEN]: 1 }
  },
  executioner: {
    name: '处刑者', nameEn: 'Executioner', emoji: '🗡️',
    hp: 70, str: 16, int: 8, con: 10,
    weapon: '行刑者短刀',
    flow: { [ENERGY.RED]: 2, [ENERGY.PURPLE]: 1 }
  },
  alchemist: {
    name: '炼金术士', nameEn: 'Alchemist', emoji: '🧪',
    hp: 55, str: 4, int: 18, con: 9,
    weapon: '残缺的调和瓶',
    flow: { [ENERGY.GREEN]: 2, [ENERGY.PURPLE]: 1 }
  }
};

// === 技能数据 ===
// tier: 'basic'|'small'|'medium'|'big'
// cost: 能量消耗数组 [{color, amount}]
// targetType: 'enemy_single'|'enemy_all'|'ally_single'|'ally_all'|'self'
const SKILLS = {
  warrior: [
    {
      id: 'w_basic', tier: 'basic', name: '基础攻击',
      cost: [], cd: 0, targetType: 'enemy_single',
      desc: '造成 STR×100% 物理伤害',
      execute: (caster, target, ctx) => {
        const dmg = caster.str * 1.0;
        ctx.dealPhysical(caster, target, dmg);
      }
    },
    {
      id: 'w_small1', tier: 'small', name: '迅捷劈砍', initial: true,
      cost: [{ color: ENERGY.RED, amount: 2 }, { color: ENERGY.YELLOW, amount: 1 }],
      cd: 1, targetType: 'enemy_single',
      desc: '造成 STR×140% 物理伤害',
      execute: (caster, target, ctx) => {
        ctx.dealPhysical(caster, target, caster.str * 1.4);
      }
    },
    {
      id: 'w_small2', tier: 'small', name: '铁壁架势',
      cost: [{ color: ENERGY.RED, amount: 1 }, { color: ENERGY.YELLOW, amount: 2 }],
      cd: 1, targetType: 'ally_single',
      desc: '为单体友方附加 CON×120% 护盾',
      execute: (caster, target, ctx) => {
        ctx.addShield(target, caster.con * 1.2);
      }
    },
    {
      id: 'w_mid1', tier: 'medium', name: '撕裂重击',
      cost: [{ color: ENERGY.RED, amount: 5 }, { color: ENERGY.YELLOW, amount: 1 }],
      cd: 2, targetType: 'enemy_single',
      desc: '造成 STR×200% 物理伤害，附加【破甲】1回合',
      execute: (caster, target, ctx) => {
        ctx.dealPhysical(caster, target, caster.str * 2.0);
        ctx.applyDebuff(target, 'armor_break', 1, caster);
      }
    },
    {
      id: 'w_mid2', tier: 'medium', name: '挑衅怒吼',
      cost: [{ color: ENERGY.RED, amount: 1 }, { color: ENERGY.YELLOW, amount: 5 }],
      cd: 2, targetType: 'enemy_single',
      desc: '嘲讽目标1回合，获得 CON×50% 护盾',
      execute: (caster, target, ctx) => {
        ctx.applyTaunt(caster, target, 1);
        ctx.addShield(caster, caster.con * 0.5);
      }
    },
    {
      id: 'w_big1', tier: 'big', name: '处决大剑',
      cost: [{ color: ENERGY.RED, amount: 9 }, { color: ENERGY.YELLOW, amount: 2 }],
      cd: 3, targetType: 'enemy_single',
      desc: '造成 STR×400% 物理伤害。若自身有护盾，伤害+50%',
      execute: (caster, target, ctx) => {
        let mult = 4.0;
        if (caster.shield > 0) mult *= 1.5;
        ctx.dealPhysical(caster, target, caster.str * mult);
      }
    },
    {
      id: 'w_big2', tier: 'big', name: '绝对防线',
      cost: [{ color: ENERGY.RED, amount: 2 }, { color: ENERGY.YELLOW, amount: 9 }],
      cd: 3, targetType: 'self',
      desc: '获得 CON×200% 护盾，下次受伤减半',
      execute: (caster, target, ctx) => {
        ctx.addShield(caster, caster.con * 2.0);
        ctx.applyBuff(caster, 'damage_halve', 1);
      }
    }
  ],

  cleric: [
    {
      id: 'c_basic', tier: 'basic', name: '基础攻击',
      cost: [], cd: 0, targetType: 'enemy_single',
      desc: '造成 INT×80% 魔法伤害',
      execute: (caster, target, ctx) => {
        ctx.dealMagic(caster, target, caster.int * 0.8);
      }
    },
    {
      id: 'c_small1', tier: 'small', name: '治愈之光', initial: true,
      cost: [{ color: ENERGY.GREEN, amount: 2 }, { color: ENERGY.YELLOW, amount: 1 }],
      cd: 1, targetType: 'ally_single',
      desc: '恢复单体友方 INT×200% 生命值',
      execute: (caster, target, ctx) => {
        ctx.heal(target, caster.int * 2.0);
      }
    },
    {
      id: 'c_small2', tier: 'small', name: '庇护真言',
      cost: [{ color: ENERGY.GREEN, amount: 1 }, { color: ENERGY.YELLOW, amount: 2 }],
      cd: 1, targetType: 'ally_single',
      desc: '为单体友方附加 CON×100% 护盾(2回合)',
      execute: (caster, target, ctx) => {
        ctx.addShield(target, caster.con * 1.0);
      }
    },
    {
      id: 'c_mid1', tier: 'medium', name: '生命涌动',
      cost: [{ color: ENERGY.GREEN, amount: 5 }, { color: ENERGY.YELLOW, amount: 1 }],
      cd: 2, targetType: 'ally_single',
      desc: '驱散1个负面状态，恢复 INT×250% 生命值',
      execute: (caster, target, ctx) => {
        ctx.cleanse(target, 1);
        ctx.heal(target, caster.int * 2.5);
      }
    },
    {
      id: 'c_mid2', tier: 'medium', name: '神圣结界',
      cost: [{ color: ENERGY.GREEN, amount: 1 }, { color: ENERGY.YELLOW, amount: 5 }],
      cd: 2, targetType: 'ally_all',
      desc: '为全体友方附加 CON×80% 护盾',
      execute: (caster, targets, ctx) => {
        targets.forEach(t => ctx.addShield(t, caster.con * 0.8));
      }
    },
    {
      id: 'c_big1', tier: 'big', name: '奇迹复苏',
      cost: [{ color: ENERGY.GREEN, amount: 9 }, { color: ENERGY.YELLOW, amount: 2 }],
      cd: 3, targetType: 'ally_all',
      desc: '全体恢复 INT×400% HP，溢出转护盾',
      execute: (caster, targets, ctx) => {
        targets.forEach(t => {
          const healed = ctx.heal(t, caster.int * 4.0);
          const overflow = Math.max(0, Math.floor(caster.int * 4.0) - healed);
          if (overflow > 0) ctx.addShield(t, overflow);
        });
      }
    },
    {
      id: 'c_big2', tier: 'big', name: '神明领域',
      cost: [{ color: ENERGY.GREEN, amount: 2 }, { color: ENERGY.YELLOW, amount: 9 }],
      cd: 3, targetType: 'ally_all',
      desc: '全体获得 CON×150% 护盾，1回合伤害减半',
      execute: (caster, targets, ctx) => {
        targets.forEach(t => {
          ctx.addShield(t, caster.con * 1.5);
          ctx.applyBuff(t, 'damage_halve', 1);
        });
      }
    }
  ],

  berserker: [
    {
      id: 'b_basic', tier: 'basic', name: '基础攻击',
      cost: [], cd: 0, targetType: 'enemy_single',
      desc: '造成 STR×100% 物理伤害',
      execute: (caster, target, ctx) => {
        ctx.dealPhysical(caster, target, caster.str * 1.0);
      }
    },
    {
      id: 'b_small1', tier: 'small', name: '疯狂挥砍', initial: true,
      cost: [{ color: ENERGY.RED, amount: 2 }, { color: ENERGY.GREEN, amount: 1 }],
      cd: 1, targetType: 'enemy_single',
      desc: '消耗5%最大HP，造成 STR×180% 物理伤害',
      execute: (caster, target, ctx) => {
        ctx.selfDamage(caster, Math.floor(caster.maxHp * 0.05));
        ctx.dealPhysical(caster, target, caster.str * 1.8);
        ctx.triggerBerserkerPassive(caster);
      }
    },
    {
      id: 'b_small2', tier: 'small', name: '嗜血本能',
      cost: [{ color: ENERGY.RED, amount: 1 }, { color: ENERGY.GREEN, amount: 2 }],
      cd: 1, targetType: 'enemy_single',
      desc: '造成 STR×80% 物理伤害，50%转自身治疗',
      execute: (caster, target, ctx) => {
        const dmgDealt = ctx.dealPhysical(caster, target, caster.str * 0.8);
        ctx.heal(caster, Math.floor(dmgDealt * 0.5));
      }
    },
    {
      id: 'b_mid1', tier: 'medium', name: '旋风绞肉',
      cost: [{ color: ENERGY.RED, amount: 5 }, { color: ENERGY.GREEN, amount: 1 }],
      cd: 2, targetType: 'enemy_all',
      desc: '消耗10%最大HP，全体 STR×150% 物理伤害',
      execute: (caster, targets, ctx) => {
        ctx.selfDamage(caster, Math.floor(caster.maxHp * 0.10));
        targets.forEach(t => ctx.dealPhysical(caster, t, caster.str * 1.5));
        ctx.triggerBerserkerPassive(caster);
      }
    },
    {
      id: 'b_mid2', tier: 'medium', name: '伤口沸腾',
      cost: [{ color: ENERGY.RED, amount: 1 }, { color: ENERGY.GREEN, amount: 5 }],
      cd: 2, targetType: 'enemy_single',
      desc: 'STR×120% 物理伤害，恢复已损失HP 30%',
      execute: (caster, target, ctx) => {
        ctx.dealPhysical(caster, target, caster.str * 1.2);
        const lostHp = caster.maxHp - caster.currentHp;
        ctx.heal(caster, Math.floor(lostHp * 0.3));
      }
    },
    {
      id: 'b_big1', tier: 'big', name: '舍身爆破',
      cost: [{ color: ENERGY.RED, amount: 9 }, { color: ENERGY.GREEN, amount: 2 }],
      cd: 3, targetType: 'enemy_single',
      desc: '消耗30%当前HP，单体 STR×500% 物理伤害',
      execute: (caster, target, ctx) => {
        ctx.selfDamage(caster, Math.floor(caster.currentHp * 0.30));
        ctx.dealPhysical(caster, target, caster.str * 5.0);
        ctx.triggerBerserkerPassive(caster);
      }
    },
    {
      id: 'b_big2', tier: 'big', name: '浴血重生',
      cost: [{ color: ENERGY.RED, amount: 2 }, { color: ENERGY.GREEN, amount: 9 }],
      cd: 3, targetType: 'enemy_single',
      desc: 'STR×200% 物理伤害，血量恢复至80%最大HP',
      execute: (caster, target, ctx) => {
        ctx.dealPhysical(caster, target, caster.str * 2.0);
        const targetHp = Math.floor(caster.maxHp * 0.8);
        if (caster.currentHp < targetHp) {
          ctx.heal(caster, targetHp - caster.currentHp);
        }
      }
    }
  ],

  executioner: [
    {
      id: 'e_basic', tier: 'basic', name: '基础攻击',
      cost: [], cd: 0, targetType: 'enemy_single',
      desc: '造成 STR×80% 物理伤害',
      execute: (caster, target, ctx) => {
        ctx.dealPhysical(caster, target, caster.str * 0.8);
      }
    },
    {
      id: 'e_small1', tier: 'small', name: '锯齿利刃', initial: true,
      cost: [{ color: ENERGY.RED, amount: 2 }, { color: ENERGY.PURPLE, amount: 1 }],
      cd: 1, targetType: 'enemy_single',
      desc: 'STR×120% 物理伤害。目标破甲/流血时+30%',
      execute: (caster, target, ctx) => {
        let mult = 1.2;
        if (ctx.hasDebuff(target, 'armor_break') || ctx.hasDebuff(target, 'heavy_armor_break') || ctx.hasDebuff(target, 'bleed')) {
          mult *= 1.3;
        }
        ctx.dealPhysical(caster, target, caster.str * mult);
      }
    },
    {
      id: 'e_small2', tier: 'small', name: '寻找破绽',
      cost: [{ color: ENERGY.RED, amount: 1 }, { color: ENERGY.PURPLE, amount: 2 }],
      cd: 1, targetType: 'enemy_single',
      desc: 'STR×50% 物理伤害，附加【破甲】2回合',
      execute: (caster, target, ctx) => {
        ctx.dealPhysical(caster, target, caster.str * 0.5);
        ctx.applyDebuff(target, 'armor_break', 2, caster);
      }
    },
    {
      id: 'e_mid1', tier: 'medium', name: '无情肢解',
      cost: [{ color: ENERGY.RED, amount: 5 }, { color: ENERGY.PURPLE, amount: 1 }],
      cd: 2, targetType: 'enemy_single',
      desc: 'STR×220% 物理伤害。每次释放永久+20%',
      execute: (caster, target, ctx) => {
        if (!caster._dismemberBonus) caster._dismemberBonus = 0;
        const mult = 2.2 * (1 + caster._dismemberBonus);
        ctx.dealPhysical(caster, target, caster.str * mult);
        caster._dismemberBonus += 0.2;
        ctx.log(`  └ 无情肢解永久加成: +${Math.round(caster._dismemberBonus * 100)}%`, 'info');
      }
    },
    {
      id: 'e_mid2', tier: 'medium', name: '痛苦烙印',
      cost: [{ color: ENERGY.RED, amount: 1 }, { color: ENERGY.PURPLE, amount: 5 }],
      cd: 2, targetType: 'enemy_single',
      desc: '附加【流血】持续4回合',
      execute: (caster, target, ctx) => {
        ctx.applyDebuff(target, 'bleed', 4, caster);
      }
    },
    {
      id: 'e_big1', tier: 'big', name: '断头台',
      cost: [{ color: ENERGY.RED, amount: 9 }, { color: ENERGY.PURPLE, amount: 2 }],
      cd: 3, targetType: 'enemy_single',
      desc: 'STR×350% 物理伤害。目标HP<25%时翻倍',
      execute: (caster, target, ctx) => {
        let mult = 3.5;
        if (target.currentHp / target.maxHp < 0.25) mult *= 2;
        ctx.dealPhysical(caster, target, caster.str * mult);
      }
    },
    {
      id: 'e_big2', tier: 'big', name: '死亡宣判',
      cost: [{ color: ENERGY.RED, amount: 2 }, { color: ENERGY.PURPLE, amount: 9 }],
      cd: 3, targetType: 'enemy_single',
      desc: '驱散目标所有增益，附加【重度破甲】2回合',
      execute: (caster, target, ctx) => {
        ctx.purgeBuffs(target);
        ctx.applyDebuff(target, 'heavy_armor_break', 2, caster);
      }
    }
  ],

  alchemist: [
    {
      id: 'a_basic', tier: 'basic', name: '基础攻击',
      cost: [], cd: 0, targetType: 'enemy_single',
      desc: '造成 INT×80% 魔法伤害',
      execute: (caster, target, ctx) => {
        ctx.dealMagic(caster, target, caster.int * 0.8);
      }
    },
    {
      id: 'a_small1', tier: 'small', name: '毒性试剂', initial: true,
      cost: [{ color: ENERGY.GREEN, amount: 2 }, { color: ENERGY.PURPLE, amount: 1 }],
      cd: 1, targetType: 'enemy_single',
      desc: 'INT×50% 魔法伤害，附加1层【中毒】',
      execute: (caster, target, ctx) => {
        ctx.dealMagic(caster, target, caster.int * 0.5);
        ctx.applyDebuff(target, 'poison', 99, caster);
      }
    },
    {
      id: 'a_small2', tier: 'small', name: '致盲粉尘',
      cost: [{ color: ENERGY.GREEN, amount: 1 }, { color: ENERGY.PURPLE, amount: 2 }],
      cd: 1, targetType: 'enemy_single',
      desc: 'INT×50% 魔法伤害，附加【虚弱】1回合',
      execute: (caster, target, ctx) => {
        ctx.dealMagic(caster, target, caster.int * 0.5);
        ctx.applyDebuff(target, 'weakness', 1, caster);
      }
    },
    {
      id: 'a_mid1', tier: 'medium', name: '烈性催化',
      cost: [{ color: ENERGY.GREEN, amount: 5 }, { color: ENERGY.PURPLE, amount: 1 }],
      cd: 2, targetType: 'enemy_single',
      desc: 'INT×100% 魔法伤害。每层中毒额外INT×50%',
      execute: (caster, target, ctx) => {
        const poisonStacks = ctx.countDebuff(target, 'poison');
        const totalDmg = caster.int * 1.0 + poisonStacks * caster.int * 0.5;
        ctx.dealMagic(caster, target, totalDmg);
      }
    },
    {
      id: 'a_mid2', tier: 'medium', name: '衰弱烟雾',
      cost: [{ color: ENERGY.GREEN, amount: 1 }, { color: ENERGY.PURPLE, amount: 5 }],
      cd: 2, targetType: 'enemy_all',
      desc: '全体敌方附加【虚弱】2回合',
      execute: (caster, targets, ctx) => {
        targets.forEach(t => ctx.applyDebuff(t, 'weakness', 2, caster));
      }
    },
    {
      id: 'a_big1', tier: 'big', name: '瘟疫弥漫',
      cost: [{ color: ENERGY.GREEN, amount: 9 }, { color: ENERGY.PURPLE, amount: 2 }],
      cd: 3, targetType: 'enemy_all',
      desc: '全体INT×150%魔法伤害+3层【中毒】',
      execute: (caster, targets, ctx) => {
        targets.forEach(t => {
          ctx.dealMagic(caster, t, caster.int * 1.5);
          for (let i = 0; i < 3; i++) ctx.applyDebuff(t, 'poison', 99, caster);
        });
      }
    },
    {
      id: 'a_big2', tier: 'big', name: '基因崩溃',
      cost: [{ color: ENERGY.GREEN, amount: 2 }, { color: ENERGY.PURPLE, amount: 9 }],
      cd: 3, targetType: 'enemy_single',
      desc: '附加【重度虚弱】+【重度破甲】2回合',
      execute: (caster, target, ctx) => {
        ctx.applyDebuff(target, 'heavy_weakness', 2, caster);
        ctx.applyDebuff(target, 'heavy_armor_break', 2, caster);
      }
    }
  ]
};

// === Buff/Debuff 定义 ===
const BUFF_DEFS = {
  damage_halve: { name: '伤害减半', emoji: '🛡️', desc: '下次受到的伤害减半', isBuff: true },
  reactive_armor: { name: '反应装甲', emoji: '⚡', desc: '受攻击时反伤 CON×50%', isBuff: true },
  enraged: { name: '狂暴', emoji: '💢', desc: '下次攻击伤害+50%', isBuff: true, isEnemyBuff: true }
};
const DEBUFF_DEFS = {
  armor_break: { name: '破甲', emoji: '🔻', desc: '物理伤害+20%', stackable: false },
  heavy_armor_break: { name: '重度破甲', emoji: '🔻🔻', desc: '物理伤害+50%', stackable: false, overrides: 'armor_break' },
  weakness: { name: '虚弱', emoji: '📉', desc: '造成伤害-20%', stackable: false },
  heavy_weakness: { name: '重度虚弱', emoji: '📉📉', desc: '造成伤害-50%', stackable: false, overrides: 'weakness' },
  poison: { name: '中毒', emoji: '☠️', desc: 'INT×40%魔法伤害/回合', stackable: true, dot: true },
  bleed: { name: '流血', emoji: '🩸', desc: 'STR×40%物理伤害/回合', stackable: true, dot: true },
  taunt: { name: '被嘲讽', emoji: '🔶', desc: '攻击被锁定', stackable: false },
  exposed: { name: '核心暴露', emoji: '💥', desc: '受到伤害+50%', stackable: false, isEnemySelf: true }
};

// === 饰品数据 ===
const ACCESSORIES = [
  {
    id: 'acc_red_pump', name: '超载红泵', desc: '每回合+1🔴 | STR-3, CON-3',
    flow: { [ENERGY.RED]: 1 }, statMod: { str: -3, con: -3 }
  },
  {
    id: 'acc_yellow_pipe', name: '稳压黄管', desc: '每回合+1🟡 | 伤害-15%',
    flow: { [ENERGY.YELLOW]: 1 }, damagePenalty: 0.15
  },
  {
    id: 'acc_chaos', name: '混沌引流器', desc: '每回合随机+1🟢或🟣 | 每回合5真实伤害',
    flowRandom: [ENERGY.GREEN, ENERGY.PURPLE], selfDotDmg: 5
  },
  {
    id: 'acc_brute', name: '莽夫护腕', desc: 'STR+10 | INT归零',
    statMod: { str: 10, intZero: true }
  },
  {
    id: 'acc_glass', name: '玻璃棱镜', desc: 'INT+12 | 最大HP-20%',
    statMod: { int: 12, hpMult: -0.2 }
  },
  {
    id: 'acc_lead', name: '铅制内衬', desc: 'CON+8 | 受物理伤害+15%',
    statMod: { con: 8 }, physRecvPenalty: 0.15
  },
  {
    id: 'acc_whetstone', name: '带血的磨刀石', desc: '攻击流血敌人物理伤害+20%',
    bleedBonusDmg: 0.20
  },
  {
    id: 'acc_reactive', name: '反应装甲', desc: '带盾受攻击反伤 CON×50%',
    reactiveArmor: true
  },
  {
    id: 'acc_catalyst', name: '烈性催化剂', desc: '中毒发作额外+5真实伤害',
    poisonBonusDmg: 5
  },
  {
    id: 'acc_frenzy', name: '狂热核心', desc: '每次消耗HP技能→STR永久+1',
    frenzyCore: true
  }
];

// === 敌人数据 ===
const ENEMIES = {
  scrap_hound: {
    id: 'scrap_hound', name: '废品机械犬', nameEn: 'Scrap Hound', emoji: '🐕',
    hp: 65,
    actionPattern: [
      {
        name: '撕咬', type: 'attack', targeting: 'lowest_hp', damage: 14, damageType: 'physical',
        desc: '攻击HP最低角色 14 点物理伤害'
      }
    ]
  },
  guard_mech: {
    id: 'guard_mech', name: '失控安保机甲', nameEn: 'Rogue Guard Mech', emoji: '🤖',
    hp: 180,
    actionPattern: [
      {
        name: '锁定预热', type: 'telegraph', targeting: 'lowest_hp', color: 'red',
        desc: '锁定HP最低角色，亮起红线预警'
      },
      {
        name: '引擎充能', type: 'self_shield', shieldPercent: 0.40,
        desc: '自身获得40%物理减伤护盾'
      },
      {
        name: '过载加农炮', type: 'release', damage: 55, damageType: 'physical',
        desc: '对红线目标造成55点物理伤害'
      }
    ]
  },
  corrosive_sac: {
    id: 'corrosive_sac', name: '腐蚀毒囊', nameEn: 'Corrosive Sac', emoji: '🫧',
    hp: 220,
    passive: { type: 'poison_all', stacks: 1 },
    actionPattern: [
      { name: '剧毒雾气(被动)', type: 'passive_only', desc: '每回合结束全体+1层中毒' }
    ]
  },
  plague_spreader: {
    id: 'plague_spreader', name: '瘟疫散播者', nameEn: 'Plague Spreader', emoji: '☠️',
    hp: 350,
    actionPattern: [
      {
        name: '腐蚀打击', type: 'attack', targeting: 'random', damage: 22, damageType: 'physical',
        desc: '随机单体22点物理伤害'
      },
      {
        name: '引爆瞄准', type: 'telegraph', targeting: 'most_poison', color: 'green',
        desc: '锁定中毒层数最高角色'
      },
      {
        name: '核心暴露', type: 'self_debuff', debuff: 'exposed',
        desc: '自身受伤+50%'
      },
      {
        name: '毒素引爆', type: 'detonate', baseDamage: 15, perStackDamage: 18,
        desc: '基础15伤害+每层毒18魔法伤害，清空毒层'
      }
    ]
  },
  scrap_drone: {
    id: 'scrap_drone', name: '废品工蜂', nameEn: 'Scrap Drone', emoji: '🐝',
    hp: 40, isSummon: true,
    actionPattern: [
      {
        name: '冲撞', type: 'attack', targeting: 'random', damage: 16, damageType: 'physical',
        desc: '随机单体16点物理伤害'
      }
    ]
  },
  hive_mother: {
    id: 'hive_mother', name: '巢穴母体', nameEn: 'Hive Mother', emoji: '🕷️',
    hp: 500,
    actionPattern: [
      {
        name: '释放工蜂', type: 'summon', summonId: 'scrap_drone', count: 2, maxOnField: 4,
        desc: '召唤2只工蜂(上限4只)'
      },
      {
        name: '营养汲取', type: 'drain', targeting: 'highest_hp_pct', damage: 35, damageType: 'magic',
        desc: '对血量%最高角色35魔法伤害+等量自愈'
      },
      {
        name: '虫群狂暴', type: 'enrage_summons', summonId: 'scrap_drone',
        desc: '工蜂下次攻击+50%+自身微量护盾'
      }
    ]
  }
};

// === 关卡配置 ===
const BATTLES = [
  {
    id: 1, name: '废品处理厂', subtitle: '教学局',
    enemies: [{ id: 'scrap_hound', count: 2 }]
  },
  {
    id: 2, name: '安保关卡', subtitle: '机制初见',
    enemies: [{ id: 'guard_mech', count: 1 }, { id: 'scrap_hound', count: 1 }]
  },
  {
    id: 3, name: '毒气封锁区', subtitle: '异常状态大考',
    enemies: [{ id: 'corrosive_sac', count: 1 }, { id: 'plague_spreader', count: 1 }]
  },
  {
    id: 4, name: '巢穴深处', subtitle: '终局之战',
    enemies: [{ id: 'hive_mother', count: 1 }]
  }
];

// === Helper 函数 ===
function getSkillById(skillId) {
  for (const cls of Object.values(SKILLS)) {
    const s = cls.find(sk => sk.id === skillId);
    if (s) return s;
  }
  return null;
}

function getSkillsForClass(classId) {
  return SKILLS[classId] || [];
}

function deepClone(obj) {
  if (typeof obj === 'function') return obj;
  if (obj === null || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(deepClone);
  const clone = {};
  for (const key in obj) {
    clone[key] = typeof obj[key] === 'function' ? obj[key] : deepClone(obj[key]);
  }
  return clone;
}
