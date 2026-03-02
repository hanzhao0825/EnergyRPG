// ============================================================
// EnergyRPG V3.0 - UI 渲染层 (ui.js)
// 战斗UI + 行动轴 + Canvas圆盘 + META流程界面
// ============================================================

// === 主渲染 ===
function renderAll() {
    renderHeader();
    renderTurnOrder();
    renderPartyArea();   // 左
    renderEnemyArea();   // 右
    renderBattleLog();
}

// === GDD 6.2 Rule 3: Esc 取消目标选择 ===
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && G.phase === 'target_select') {
        G.phase = 'player_action';
        G.pendingSkill = null;
        G._targetMode = null;
        renderAll();
    }
});

// === GDD 6.2 Rule 1: 一键获胜 ===
function cheatWin() {
    G.enemies.forEach(e => { e.currentHp = 0; e.isAlive = false; });
    cleanupDead();
    checkBattleEnd();
}

function renderHeader() {
    const b = BATTLES[G.battleIndex];
    document.getElementById('level-info').textContent = b ? `Battle ${b.id}: ${b.name}` : '';
    document.getElementById('round-info').textContent = G.phase === 'battle' || G.phase === 'player_action' || G.phase === 'enemy_phase' || G.phase === 'target_select' || G.phase === 'end_round' ? `Round ${G.round}` : '';
}

// === Turn Order ===
function renderTurnOrder() {
    const bar = document.getElementById('turn-order-bar');
    bar.innerHTML = '';
    if (G.phase !== 'player_action' && G.phase !== 'enemy_phase' && G.phase !== 'target_select') {
        bar.innerHTML = '<span style="color:var(--text-3);font-size:.75rem">等待中...</span>';
        return;
    }

    // 我方
    G.party.forEach((c, i) => {
        if (!c.isAlive) return;
        const token = document.createElement('span');
        token.className = 'turn-token player';
        if (G.phase === 'player_action' && i === G.currentCharIdx) token.classList.add('active');
        if (c.hasActed) token.classList.add('done');
        token.textContent = `${c.emoji} ${c.name}`;
        bar.appendChild(token);
    });

    // Arrow
    const arrow = document.createElement('span');
    arrow.className = 'turn-arrow';
    arrow.textContent = ' → ';
    bar.appendChild(arrow);

    // 敌方
    G.enemies.forEach(e => {
        if (!e.isAlive) return;
        const token = document.createElement('span');
        token.className = 'turn-token enemy';
        if (G.phase === 'enemy_phase') token.classList.add('active');
        token.textContent = `${e.emoji} ${e.name}`;
        bar.appendChild(token);
    });
}

// === Enemy Area ===
function renderEnemyArea() {
    const container = document.getElementById('enemy-area');
    container.innerHTML = '';

    G.enemies.forEach(enemy => {
        if (!enemy.isAlive) return;
        const panel = document.createElement('div');
        panel.className = 'enemy-panel';
        if (enemy.telegraphing) panel.classList.add('targeted');

        const hpPct = Math.max(0, enemy.currentHp / enemy.maxHp * 100);
        const isLow = hpPct < 30;
        const shieldPct = enemy.shield > 0 ? Math.min(enemy.shield / enemy.maxHp * 100, 100) : 0;

        // Action pattern indicator
        let patternHtml = '<div class="action-pattern">';
        enemy.actionPattern.forEach((step, i) => {
            const idx = enemy.patternIdx % enemy.actionPattern.length;
            let cls = 'pattern-step';
            if (i === idx) cls += ' current';
            else if (i === (idx + 1) % enemy.actionPattern.length) cls += ' next';
            patternHtml += `<span class="${cls}" title="${step.desc}">${i + 1}. ${step.name}</span>`;
        });
        patternHtml += '</div>';

        // Telegraph line
        let telegraphHtml = '';
        if (enemy.telegraphing && enemy.telegraphTarget) {
            const target = findUnit(enemy.telegraphTarget);
            const tName = target ? target.name : '???';
            const color = enemy.telegraphColor || 'red';
            telegraphHtml = `<div class="telegraph-line ${color}">⚠️ 蓄力连线 → ${tName}</div>`;
        }

        // Status
        let statusHtml = renderStatusBadges(enemy);

        panel.innerHTML = `
            <div class="enemy-header">
                <span class="enemy-emoji">${enemy.emoji}</span>
                <div class="enemy-info">
                    <div class="enemy-name">${enemy.name}</div>
                    <div class="enemy-sub">${enemy.nameEn} | HP:${enemy.currentHp}/${enemy.maxHp}${enemy.shield > 0 ? ' 🛡' + enemy.shield : ''}</div>
                </div>
            </div>
            <div class="hp-bar-wrap">
                ${enemy.shield > 0 ? `<div class="shield-fill" style="width:${Math.min(hpPct + shieldPct, 100)}%"></div>` : ''}
                <div class="hp-fill${isLow ? ' low' : ''}" style="width:${hpPct}%"></div>
                <span class="hp-text">${enemy.currentHp}/${enemy.maxHp}</span>
            </div>
            ${statusHtml}
            ${patternHtml}
            ${telegraphHtml}
        `;

        // Target selection
        if (G.phase === 'target_select' && G._targetMode === 'enemy') {
            panel.classList.add('target-highlight');
            panel.onclick = () => onTargetClick(enemy.uid);
        }

        panel.onmouseenter = (ev) => showTooltipUnit(ev, enemy);
        panel.onmouseleave = hideTooltip;

        container.appendChild(panel);
    });
}

// === Party Area ===
function renderPartyArea() {
    const container = document.getElementById('party-area');
    container.innerHTML = '';

    G.party.forEach((char, ci) => {
        if (!char.isAlive) return;
        const panel = document.createElement('div');
        panel.className = 'char-panel';
        if (G.phase === 'player_action' && ci === G.currentCharIdx) panel.classList.add('active-turn');

        const hpPct = Math.max(0, char.currentHp / char.maxHp * 100);
        const shieldPct = char.shield > 0 ? Math.min(char.shield / char.maxHp * 100, 100) : 0;
        const isLow = hpPct < 30;

        // Flow breakdown + all accessories
        const flow = getTotalFlow(char);
        let equipHtml = `<div class="equip-flow">`;
        equipHtml += `<div>武器「${char.weapon}」: ${formatFlow(char.baseFlow)}</div>`;
        char.accessories.forEach(acc => {
            const a = ACCESSORIES.find(x => x.id === acc.id);
            if (a) {
                let accLine = `饰品「${a.name}」`;
                if (a.flow) accLine += `: ${formatFlow(a.flow)}`;
                else if (a.flowRandom) accLine += `: 随机+1🟢/🟣`;
                accLine += ` <span style="color:var(--text-3);font-size:.6rem">${a.desc}</span>`;
                equipHtml += `<div>${accLine}</div>`;
            }
        });
        equipHtml += `<div class="flow-total">总流速: ${formatFlow(flow)}${flow._random ? ' +随机🟢/🟣' : ''}</div>`;
        equipHtml += `</div>`;

        let statusHtml = renderStatusBadges(char);

        // Skills
        let skillsHtml = '<div class="skills-row">';
        char.skills.forEach((skill, si) => {
            const isReady = skill.tier === 'basic' || skill.state === SKILL_STATE.READY;
            const isCd = skill.state === SKILL_STATE.COOLDOWN;
            const canClick = (G.phase === 'player_action') && ci === G.currentCharIdx && isReady;
            const wrapCls = canClick ? '' : ' disabled';

            const tierLabel = skill.tier === 'basic' ? '基础' : skill.tier === 'small' ? '小' : skill.tier === 'medium' ? '中' : '大';

            skillsHtml += `
                <div class="skill-wrap${wrapCls}"
                     onclick="onSkillClick('${char.uid}', ${si})"
                     onmouseenter="showTooltipSkill(event, '${char.uid}', ${si})"
                     onmouseleave="hideTooltip()">
                    <span class="skill-tier">${tierLabel}</span>
                    <div class="skill-disc${isReady && skill.tier !== 'basic' ? ' ready' : ''}${isCd ? ' cooldown' : ''}">
                        <canvas id="disc-${char.uid}-${si}" width="108" height="108"></canvas>
                        ${isCd ? `<div class="cd-overlay">${skill.currentCd}</div>` : ''}
                    </div>
                    <span class="skill-label">${skill.name}</span>
                </div>
            `;
        });
        skillsHtml += '</div>';

        // Target selection (ally)
        if (G.phase === 'target_select' && G._targetMode === 'ally') {
            panel.classList.add('target-highlight');
            panel.onclick = () => onTargetClick(char.uid);
        }

        panel.innerHTML = `
            <div class="char-header">
                <div class="char-avatar">${char.emoji}</div>
                <div class="char-info">
                    <div class="char-name">${char.name} <span style="font-size:.65rem;color:var(--text-3)">Lv${char.level}</span></div>
                    <div class="char-class">${char.nameEn} | STR:${char.str} INT:${char.int} CON:${char.con}</div>
                </div>
            </div>
            <div class="hp-bar-wrap">
                ${char.shield > 0 ? `<div class="shield-fill" style="width:${Math.min(hpPct + shieldPct, 100)}%"></div>` : ''}
                <div class="hp-fill${isLow ? ' low' : ''}" style="width:${hpPct}%"></div>
                <span class="hp-text">${char.currentHp}/${char.maxHp}${char.shield > 0 ? ' +🛡' + char.shield : ''}</span>
            </div>
            ${statusHtml}
            ${equipHtml}
            ${skillsHtml}
        `;

        container.appendChild(panel);

        // Draw canvases
        requestAnimationFrame(() => {
            char.skills.forEach((skill, si) => drawDisc(char.uid, si, skill));
        });
    });
}

// === Draw Skill Disc (Canvas) ===
function drawDisc(charUid, skillIdx, skill) {
    const canvas = document.getElementById(`disc-${charUid}-${skillIdx}`);
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width, h = canvas.height;
    const cx = w / 2, cy = h / 2, r = w / 2 - 4;
    ctx.clearRect(0, 0, w, h);

    if (skill.tier === 'basic') {
        ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fillStyle = '#2d3548'; ctx.fill();
        ctx.strokeStyle = '#4a5568'; ctx.lineWidth = 2; ctx.stroke();
        ctx.fillStyle = '#94a3b8'; ctx.font = 'bold 11px Orbitron';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('0耗', cx, cy);
        return;
    }

    if (skill.state === SKILL_STATE.COOLDOWN) {
        ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fillStyle = '#1e293b'; ctx.fill();
        ctx.strokeStyle = '#4b5563'; ctx.lineWidth = 2; ctx.stroke();
        return;
    }

    const sectors = skill.sectors;
    const n = sectors.length;
    if (n === 0) return;
    const angleEach = (Math.PI * 2) / n;
    const start = -Math.PI / 2;

    sectors.forEach((sec, i) => {
        const sA = start + i * angleEach;
        const eA = sA + angleEach;
        const pct = sec.current / sec.capacity;

        // 背景
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, r, sA, eA); ctx.closePath();
        ctx.fillStyle = adjustAlpha(ENERGY_COLORS[sec.color] || '#666', 0.15); ctx.fill();
        ctx.strokeStyle = '#2d3548'; ctx.lineWidth = 1; ctx.stroke();

        // 进度
        if (pct > 0) {
            ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, r * pct, sA, eA); ctx.closePath();
            ctx.fillStyle = adjustAlpha(ENERGY_COLORS[sec.color] || '#666', 0.7); ctx.fill();
        }

        // 满充发光
        if (sec.current >= sec.capacity) {
            ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, r, sA, eA); ctx.closePath();
            ctx.fillStyle = adjustAlpha(ENERGY_COLORS[sec.color] || '#666', 0.4); ctx.fill();
        }

        // 文字
        const midA = (sA + eA) / 2;
        const tx = cx + Math.cos(midA) * r * 0.55;
        const ty = cy + Math.sin(midA) * r * 0.55;
        ctx.fillStyle = '#fff'; ctx.font = 'bold 10px Orbitron';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(`${Math.floor(sec.current)}/${sec.capacity}`, tx, ty);
    });

    // 外圈
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = skill.state === SKILL_STATE.READY ? '#22c55e' : '#4a5568';
    ctx.lineWidth = skill.state === SKILL_STATE.READY ? 3 : 2; ctx.stroke();
}

function adjustAlpha(hex, alpha) {
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return `rgba(${r},${g},${b},${alpha})`;
}

// === Status Badges ===
function renderStatusBadges(unit) {
    let html = '<div class="status-row">';
    (unit.buffs || []).forEach(b => {
        const def = BUFF_DEFS[b.type];
        html += `<span class="status-badge buff" title="${def?.desc || b.type}">${def?.emoji || '✨'} ${def?.name || b.type}</span>`;
    });
    // Count stackable debuffs
    const debuffCounts = {};
    (unit.debuffs || []).forEach(d => {
        debuffCounts[d.type] = (debuffCounts[d.type] || 0) + 1;
    });
    for (const [type, count] of Object.entries(debuffCounts)) {
        const def = DEBUFF_DEFS[type];
        const label = count > 1 ? `×${count}` : (unit.debuffs.find(d => d.type === type)?.duration < 99 ? `${unit.debuffs.find(d => d.type === type).duration}回合` : '');
        html += `<span class="status-badge debuff" title="${def?.desc || type}">${def?.emoji || '•'} ${def?.name || type}${label ? ' ' + label : ''}</span>`;
    }
    html += '</div>';
    return html;
}

// === Battle Log ===
function renderBattleLog() {
    const container = document.getElementById('battle-log');
    container.innerHTML = '';
    G.logs.slice(-60).forEach(entry => {
        const div = document.createElement('div');
        div.className = `log-line ${entry.type}`;
        div.textContent = entry.msg;
        container.appendChild(div);
    });
    container.scrollTop = container.scrollHeight;
}

// === Tooltip ===
function showTooltipUnit(ev, unit) {
    const tip = document.getElementById('tooltip');
    let html = `<div class="tip-title">${unit.emoji} ${unit.name}</div>`;
    html += `<div class="tip-desc">HP: ${unit.currentHp}/${unit.maxHp}`;
    if (unit.shield > 0) html += ` | 🛡${unit.shield}`;
    if (unit.str !== undefined) html += `<br>STR:${unit.str} INT:${unit.int} CON:${unit.con}`;
    html += '</div>';
    tip.innerHTML = html;
    positionTip(tip, ev);
    tip.style.display = 'block';
}

function showTooltipSkill(ev, charUid, skillIdx) {
    const char = G.party.find(c => c.uid === charUid);
    if (!char) return;
    const skill = char.skills[skillIdx];
    if (!skill) return;
    const tip = document.getElementById('tooltip');
    let html = `<div class="tip-title">[${skill.tier}] ${skill.name}</div>`;
    html += `<div class="tip-desc">${skill.desc}</div>`;
    if (skill.cost.length > 0) {
        html += '<div class="tip-cost">';
        skill.sectors.forEach(s => {
            const c = ENERGY_COLORS[s.color];
            html += `<span class="tip-cost-item" style="background:${adjustAlpha(c, 0.3)};color:${c}">${ENERGY_EMOJI[s.color]}${Math.floor(s.current)}/${s.capacity}</span>`;
        });
        html += '</div>';
    }
    if (skill.cd > 0) {
        html += `<div style="margin-top:4px;color:var(--text-3);font-size:.7rem">CD: ${skill.cd}回合${skill.state === SKILL_STATE.COOLDOWN ? ' (剩余' + skill.currentCd + ')' : ''}</div>`;
    }
    html += `<div style="margin-top:2px;color:var(--text-3);font-size:.65rem">状态: ${skill.state}</div>`;
    tip.innerHTML = html;
    positionTip(tip, ev);
    tip.style.display = 'block';
}

function hideTooltip() { document.getElementById('tooltip').style.display = 'none'; }

function positionTip(tip, ev) {
    tip.style.left = Math.min(ev.clientX + 12, window.innerWidth - 320) + 'px';
    tip.style.top = Math.min(ev.clientY + 12, window.innerHeight - 200) + 'px';
}

// GDD 6.2 Rule 6/7: 按 skillId 显示技能 Tooltip（不依赖战斗中的char实例）
function showSkillDetailTooltip(ev, skillId) {
    const sk = getSkillById(skillId);
    if (!sk) return;
    const tip = document.getElementById('tooltip');
    const tierLabel = sk.tier === 'basic' ? '基础' : sk.tier === 'small' ? '小' : sk.tier === 'medium' ? '中' : '大';
    const costStr = sk.cost.map(c => `${ENERGY_EMOJI[c.color]}${c.amount}`).join(' + ') || '0耗';
    let html = `<div class="tip-title">[${tierLabel}技能] ${sk.name}</div>`;
    html += `<div class="tip-desc">${sk.desc}</div>`;
    html += `<div class="tip-cost"><span style="color:var(--text-2)">${costStr || '0耗'}</span></div>`;
    if (sk.cd > 0) html += `<div style="margin-top:4px;color:var(--text-3);font-size:.7rem">CD: ${sk.cd}回合</div>`;
    tip.innerHTML = html;
    positionTip(tip, ev);
    tip.style.display = 'block';
}

// GDD 6.2 Rule 4/6: 按 accessoryId 显示饰品 Tooltip
function showAccTooltip(ev, accId) {
    const a = ACCESSORIES.find(x => x.id === accId);
    if (!a) return;
    const tip = document.getElementById('tooltip');
    let html = `<div class="tip-title">🟡 ${a.name}</div>`;
    html += `<div class="tip-desc">${a.desc}</div>`;
    if (a.flow) html += `<div style="margin-top:4px;color:var(--e-yellow)">流速: ${formatFlow(a.flow)}</div>`;
    if (a.flowRandom) html += `<div style="margin-top:4px;color:var(--e-yellow)">流速: 随机+1🟢/🟣</div>`;
    tip.innerHTML = html;
    positionTip(tip, ev);
    tip.style.display = 'block';
}

// ============================================================
// META 流程界面
// ============================================================

function getOverlay() { return document.getElementById('overlay'); }

function showOverlay(html) {
    hideTooltip(); // GDD 6.2 Rule 8: 强制清除所有 Tooltip
    const o = getOverlay();
    o.innerHTML = `<div class="overlay-content">${html}</div>`;
    o.classList.add('show');
}
function hideOverlay() { getOverlay().classList.remove('show'); }

// === Phase Intro ===
function showPhaseIntro(phaseNum) {
    const titles = {
        1: '🔰 阶段一：初始与初见',
        2: '⛺ 阶段二：扩军与抉择',
        3: '⚔️ 阶段三：成型与初阶大考',
        4: '👑 阶段四：完全体与终局之战'
    };
    const battle = BATTLES[G.battleIndex];
    const subs = {
        1: '战士 + 牧师 vs 2只机械犬 — 学习充能与出牌',
        2: '3人小队 vs 安保机甲 — 应对蓄力连线威胁',
        3: '4人小队 vs 毒囊+瘟疫散播者 — DoT与驱散的极限考验',
        4: '5选4 vs 巢穴母体 — 终局DPS与策略抉择'
    };

    showOverlay(`
        <div class="section-card phase-intro">
            <div class="phase-intro-title">${titles[phaseNum] || ''}</div>
            <div class="phase-intro-sub">${subs[phaseNum] || ''}</div>
            <p style="color:var(--text-2);margin-bottom:16px">
                ${battle ? `Battle ${battle.id}: ${battle.name} — ${battle.subtitle}` : ''}
            </p>
            <div style="color:var(--text-3);font-size:.8rem;margin-bottom:16px">
                队伍: ${G.party.map(c => `${c.emoji}${c.name}(Lv${c.level})`).join(' | ')}
            </div>
            <button class="btn primary" onclick="hideOverlay();startNextBattle()">⚔️ 开始战斗</button>
        </div>
    `);
}

// === GDD 6.2 Rule 5: 技能学习对话框 — 逐角色逐个弹出 ===
// limitToUids: 若提供，只处理该列表中的角色（追赶升级用）
function renderSkillSelection(targetLevel, limitToUids) {
    window._skillQueue = [];
    window._skillSelections = {};

    const charsToProcess = limitToUids
        ? G.roster.filter(c => limitToUids.includes(c.uid))
        : G.roster;

    charsToProcess.forEach(char => {
        const allClassSkills = getSkillsForClass(char.classId);
        const learned = char.availableSkillIds;
        let pool = [];
        if (targetLevel === 2) {
            const unlearnedSmall = allClassSkills.filter(s => s.tier === 'small' && !learned.includes(s.id));
            const mids = allClassSkills.filter(s => s.tier === 'medium' && !learned.includes(s.id));
            pool = [...unlearnedSmall.slice(0, 1), ...mids.slice(0, 2)];
        } else if (targetLevel === 3) {
            const unlearnedMid = allClassSkills.filter(s => s.tier === 'medium' && !learned.includes(s.id));
            const bigs = allClassSkills.filter(s => s.tier === 'big' && !learned.includes(s.id));
            pool = [...unlearnedMid.slice(0, 1), ...bigs.slice(0, 2)];
        }
        if (pool.length > 0) window._skillQueue.push({ char, pool });
    });

    renderNextSkillDialog();
}

function renderNextSkillDialog() {
    if (!window._skillQueue || window._skillQueue.length === 0) {
        // 全员完毕
        hideOverlay();
        confirmSkillSelections(window._skillSelections);
        return;
    }

    const { char, pool } = window._skillQueue[0];
    const remaining = window._skillQueue.length;

    // 当前已有技能列表（供参考）
    const ownedSkillsHtml = char.skills.map(s => {
        const tierLabel = s.tier === 'basic' ? '基础' : s.tier === 'small' ? '小' : s.tier === 'medium' ? '中' : '大';
        return `<div onmouseenter="showSkillDetailTooltip(event,'${s.id}')" onmouseleave="hideTooltip()" style="cursor:help;font-size:.75rem;padding:2px 0">▸ [${tierLabel}] ${s.name} — ${s.desc}</div>`;
    }).join('');

    let cardsHtml = '';
    pool.forEach(sk => {
        const costStr = sk.cost.map(c => `${ENERGY_EMOJI[c.color]}${c.amount}`).join(' + ') || '0耗';
        const tierLabel = sk.tier === 'small' ? '小技能' : sk.tier === 'medium' ? '中技能' : '大技能';
        cardsHtml += `
            <div class="choice-card" id="skill-card-${char.uid}-${sk.id}"
                 onclick="selectSkillCard('${char.uid}','${sk.id}')"
                 onmouseenter="showSkillDetailTooltip(event,'${sk.id}')" onmouseleave="hideTooltip()">
                <div class="card-tier">${tierLabel}</div>
                <div class="card-name">${sk.name}</div>
                <div class="card-cost">${costStr}</div>
                <div class="card-desc">${sk.desc}</div>
                <div class="card-cd">CD: ${sk.cd}回合</div>
            </div>
        `;
    });

    showOverlay(`
        <div class="section-card">
            <div class="section-title victory">⬆️ 技能选择 (剩余 ${remaining} 位)</div>
        </div>
        <div class="section-card">
            <div class="section-title" style="color:var(--e-purple)">${char.emoji} ${char.name} — 选择技能</div>
            <div style="font-size:.75rem;color:var(--text-2);margin-bottom:4px">STR:${char.str} INT:${char.int} CON:${char.con} | HP:${char.maxHp}</div>
            <div style="margin-bottom:12px">
                <div style="font-size:.7rem;color:var(--text-3);margin-bottom:4px">📋 当前已有技能（悬浮查看详情）：</div>
                ${ownedSkillsHtml}
            </div>
            <div style="font-size:.8rem;color:var(--text-2);margin-bottom:8px">▼ 从以下三选一：</div>
            <div class="card-grid">${cardsHtml}</div>
        </div>
        <div class="btn-row"><button class="btn primary" onclick="onConfirmOneSkill('${char.uid}')">✅ 确认，下一位</button></div>
    `);
}

function onConfirmOneSkill(charUid) {
    const sel = window._skillSelections[charUid];
    if (!sel) { alert('请选择一个技能!'); return; }
    window._skillQueue.shift();
    renderNextSkillDialog();
}

function selectSkillCard(charUid, skillId) {
    // Deselect others for same char
    document.querySelectorAll(`[id^="skill-card-${charUid}-"]`).forEach(el => el.classList.remove('selected'));
    document.getElementById(`skill-card-${charUid}-${skillId}`).classList.add('selected');
    if (!window._skillSelections) window._skillSelections = {};
    window._skillSelections[charUid] = skillId;
}

function onConfirmSkills() {
    const selections = window._skillSelections || {};
    // Validate each char has a selection
    let allSelected = true;
    G.roster.forEach(c => {
        const pool = getSkillPool(c);
        if (pool.length > 0 && !selections[c.uid]) allSelected = false;
    });

    if (!allSelected) {
        alert('请为每个角色选择一个技能!');
        return;
    }

    hideOverlay();
    confirmSkillSelections(selections);
}

function getSkillPool(char) {
    const allClassSkills = getSkillsForClass(char.classId);
    const learned = char.availableSkillIds;
    if (char.level === 2) {
        const unlearnedSmall = allClassSkills.filter(s => s.tier === 'small' && !learned.includes(s.id));
        const mids = allClassSkills.filter(s => s.tier === 'medium');
        return [...unlearnedSmall.slice(0, 1), ...mids.slice(0, 2)];
    } else if (char.level === 3) {
        const unlearnedMid = allClassSkills.filter(s => s.tier === 'medium' && !learned.includes(s.id));
        const bigs = allClassSkills.filter(s => s.tier === 'big');
        return [...unlearnedMid.slice(0, 1), ...bigs.slice(0, 2)];
    }
    return [];
}

// === \u9152\u9986\u62db\u52df \u2014 \u663e\u793a\u5019\u9009\u4eba\u7684\u5df2\u6709\u6280\u80fd\uff08\u521d\u59cb1\u4e2a\u5c0f\u6280\u80fd\uff09 ===
function renderTavern(choices) {
    // \u5f53\u524d\u961f\u4f0d\u6458\u8981
    let rosterHtml = `<div class="section-card"><div class="section-title">\ud83d\udccb \u5f53\u524d\u961f\u4f0d</div>`;
    G.roster.forEach(c => {
        const skills = c.skills.filter(s => s.tier !== 'basic').map(s => s.name).join(', ') || '\u65e0';
        const accs = c.accessories.map(a => { const d = ACCESSORIES.find(x => x.id === a.id); return d ? d.name : a.id; }).join(', ') || '\u65e0';
        rosterHtml += `<div style="font-size:.75rem;color:var(--text-2);padding:2px 0">${c.emoji} ${c.name} Lv${c.level} | \u6280\u80fd: ${skills} | \u9970\u54c1: ${accs}</div>`;
    });
    rosterHtml += `</div>`;

    let cardsHtml = '';
    choices.forEach(classId => {
        const cls = CLASS_DATA[classId];
        const allSkills = getSkillsForClass(classId);
        // \u5019\u9009\u4eba Lv1 \u5165\u961f \u2014 \u53ea\u663e\u793a\u5df2\u6709\u7684\u521d\u59cb\u5c0f\u6280\u80fd
        const initialSkills = allSkills.filter(s => s.initial || s.tier === 'basic');

        let skillsHtml = '';
        initialSkills.forEach(sk => {
            const costStr = sk.cost.map(c => `${ENERGY_EMOJI[c.color]}${c.amount}`).join('+') || '0\u8017';
            const tierLabel = sk.tier === 'basic' ? '\u57fa\u7840' : '\u5c0f';
            skillsHtml += `<div style="font-size:.68rem;color:var(--text-2);padding:2px 0;cursor:help"
                onmouseenter="showSkillDetailTooltip(event,'${sk.id}')" onmouseleave="hideTooltip()">\u25b8 [${tierLabel}] ${sk.name} (${costStr}) \u2014 ${sk.desc}</div>`;
        });

        cardsHtml += `
            <div class="char-card" style="min-width:200px;max-width:260px" onclick="onTavernSelect('${classId}')">
                <div class="char-card-emoji">${cls.emoji}</div>
                <div class="char-card-name">${cls.name}</div>
                <div style="font-size:.7rem;color:var(--text-3)">${cls.nameEn}</div>
                <div class="char-card-stats">
                    HP:${cls.hp} STR:${cls.str} INT:${cls.int} CON:${cls.con}<br>
                    \u6b66\u5668: ${cls.weapon} | \u6d41\u901f: ${formatFlow(cls.flow)}
                </div>
                <div style="border-top:1px solid var(--border);margin-top:6px;padding-top:4px">
                    <div style="font-size:.62rem;color:var(--text-3);margin-bottom:3px">\ud83d\udccb \u5f53\u524d\u5df2\u6709\u6280\u80fd\uff08\u5165\u961f\u540e\u9010\u7ea7\u5347\u7ea7\uff09\uff1a</div>
                    ${skillsHtml}
                </div>
            </div>
        `;
    });

    showOverlay(`
        ${rosterHtml}
        <div class="section-card">
            <div class="section-title" style="color:var(--e-yellow)">\ud83c\udf7a \u9152\u9986\u62db\u52df \u2014 \u9009\u62e9\u65b0\u961f\u53cb</div>
            <p style="text-align:center;color:var(--text-2);margin-bottom:12px">\u9009\u62e9 1 \u540d\u52a0\u5165\u961f\u4f0d\uff0c\u5165\u961f\u540e\u8fdb\u884c\u7b49\u7ea7\u8ffd\u8d76\u6280\u80fd\u9009\u62e9</p>
            <div class="card-grid" style="justify-content:center">${cardsHtml}</div>
        </div>
    `);
}

function onTavernSelect(classId) {
    hideOverlay();
    confirmTavernChoice(classId);
}

// === New Recruit Skill Selection ===
function renderNewRecruitSkills(char, targetLevel) {
    // 新兵追赶: 需要选择从Lv1到targetLevel的所有技能
    let html = `<div class="section-card"><div class="section-title" style="color:var(--e-green)">🆕 ${char.emoji} ${char.name} 入队! (追赶至Lv${targetLevel})</div></div>`;

    const allClassSkills = getSkillsForClass(char.classId);
    const learned = char.availableSkillIds;
    const sections = [];

    // Lv2 选择
    if (targetLevel >= 2) {
        const unlearnedSmall = allClassSkills.filter(s => s.tier === 'small' && !learned.includes(s.id));
        const mids = allClassSkills.filter(s => s.tier === 'medium');
        const pool = [...unlearnedSmall.slice(0, 1), ...mids.slice(0, 2)];

        if (pool.length > 0) {
            let cardsHtml = '';
            pool.forEach(sk => {
                const costStr = sk.cost.map(c => `${ENERGY_EMOJI[c.color]}${c.amount}`).join('+') || '0耗';
                cardsHtml += `
                    <div class="choice-card" id="recruit-lv2-${sk.id}" onclick="selectRecruitSkill('lv2','${sk.id}')">
                        <div class="card-tier">${sk.tier === 'small' ? '小技能' : '中技能'}</div>
                        <div class="card-name">${sk.name}</div>
                        <div class="card-cost">${costStr}</div>
                        <div class="card-desc">${sk.desc}</div>
                    </div>`;
            });
            sections.push(`<div class="section-card"><div class="section-title">Lv2 技能选择</div><div class="card-grid">${cardsHtml}</div></div>`);
        }
    }

    // Lv3 选择
    if (targetLevel >= 3) {
        const unlearnedMid = allClassSkills.filter(s => s.tier === 'medium' && !learned.includes(s.id));
        const bigs = allClassSkills.filter(s => s.tier === 'big');
        const pool = [...unlearnedMid.slice(0, 1), ...bigs.slice(0, 2)];

        if (pool.length > 0) {
            let cardsHtml = '';
            pool.forEach(sk => {
                const costStr = sk.cost.map(c => `${ENERGY_EMOJI[c.color]}${c.amount}`).join('+') || '0耗';
                cardsHtml += `
                    <div class="choice-card" id="recruit-lv3-${sk.id}" onclick="selectRecruitSkill('lv3','${sk.id}')">
                        <div class="card-tier">${sk.tier === 'medium' ? '中技能' : '大技能'}</div>
                        <div class="card-name">${sk.name}</div>
                        <div class="card-cost">${costStr}</div>
                        <div class="card-desc">${sk.desc}</div>
                    </div>`;
            });
            sections.push(`<div class="section-card"><div class="section-title">Lv3 终极技能选择</div><div class="card-grid">${cardsHtml}</div></div>`);
        }
    }

    html += sections.join('');
    html += `<div class="btn-row"><button class="btn primary" onclick="onConfirmRecruitSkills('${char.uid}')">✅ 确认</button></div>`;

    showOverlay(html);
    window._recruitSkills = { lv2: null, lv3: null };
}

function selectRecruitSkill(level, skillId) {
    document.querySelectorAll(`[id^="recruit-${level}-"]`).forEach(el => el.classList.remove('selected'));
    document.getElementById(`recruit-${level}-${skillId}`).classList.add('selected');
    window._recruitSkills[level] = skillId;
}

function onConfirmRecruitSkills(charUid) {
    const sel = window._recruitSkills || {};
    const skills = Object.values(sel).filter(Boolean);
    if (skills.length === 0) {
        alert('请至少选择一个技能!');
        return;
    }
    hideOverlay();
    confirmRecruitSkills(charUid, skills);
}

// === Formation (5 pick 4) ===
function renderFormation() {
    window._formationSelected = G.roster.slice(0, 4).map(c => c.uid);

    let cardsHtml = '';
    G.roster.forEach(c => {
        const skills = c.skills.filter(s => s.tier !== 'basic').map(s => s.name).join(', ');
        const accs = c.accessories.map(a => { const d = ACCESSORIES.find(x => x.id === a.id); return d ? d.name : a.id; }).join(', ') || '无';
        cardsHtml += `
            <div class="char-card selected" id="form-${c.uid}" onclick="toggleFormation('${c.uid}')">
                <div class="char-card-emoji">${c.emoji}</div>
                <div class="char-card-name">${c.name} Lv${c.level}</div>
                <div class="char-card-stats">
                    HP:${c.maxHp} STR:${c.str} INT:${c.int} CON:${c.con}<br>
                    流速: ${formatFlow(getTotalFlow(c))}<br>
                    技能: ${skills}<br>
                    饰品: ${accs}
                </div>
            </div>
        `;
    });

    showOverlay(`
        <div class="section-card">
            <div class="section-title" style="color:var(--e-red)">👑 阵容轮换 — 5 选 4 出战</div>
            <p style="text-align:center;color:var(--text-2);margin-bottom:12px">选择 4 名角色出战终局之战</p>
            <div class="card-grid">${cardsHtml}</div>
        </div>
        <div class="btn-row"><button class="btn primary" onclick="onConfirmFormation()">⚔️ 确认出战</button></div>
    `);
}

function toggleFormation(uid) {
    const sel = window._formationSelected;
    const idx = sel.indexOf(uid);
    if (idx >= 0) {
        sel.splice(idx, 1);
        document.getElementById(`form-${uid}`).classList.remove('selected');
    } else {
        if (sel.length >= 4) {
            alert('最多选择4人!');
            return;
        }
        sel.push(uid);
        document.getElementById(`form-${uid}`).classList.add('selected');
    }
}

function onConfirmFormation() {
    const sel = window._formationSelected;
    if (sel.length !== 4) {
        alert('请选择恰好4名角色!');
        return;
    }
    hideOverlay();
    confirmFormation(sel);
}

// === GDD 6.2 Rule 6: 饰品分配界面 — 显示技能详情 + 空槽锁定 ===
function renderPrep() {
    let partyHtml = '';
    G.party.forEach(c => {
        recalcStats(c);
        const assignedAccs = G.inventory.filter(a => a.assignedTo === c.uid);

        // 技能列表（悬浮tooltip）
        let skillListHtml = '';
        c.skills.forEach(s => {
            const tierLabel = s.tier === 'basic' ? '基础' : s.tier === 'small' ? '小' : s.tier === 'medium' ? '中' : '大';
            skillListHtml += `<div style="font-size:.7rem;color:var(--text-2);cursor:help;padding:1px 0"
                onmouseenter="showSkillDetailTooltip(event,'${s.id}')" onmouseleave="hideTooltip()">▸ [${tierLabel}] ${s.name} — ${s.desc}</div>`;
        });

        // 饰品槽（含空槽锁定图标）— GDD 6.2 Rule 4
        let slotsHtml = '';
        for (let i = 0; i < c.accessorySlots; i++) {
            const accItem = assignedAccs[i];
            if (accItem) {
                const a = ACCESSORIES.find(x => x.id === accItem.id);
                slotsHtml += `<div style="font-size:.7rem;color:var(--e-yellow);padding:2px 0;cursor:help"
                    onmouseenter="showAccTooltip(event,'${accItem.id}')" onmouseleave="hideTooltip()">🟡 ${a?.name || accItem.id}</div>`;
            } else {
                slotsHtml += `<div style="font-size:.7rem;color:var(--text-3);padding:2px 0">🔒 空槽 ${i + 1}</div>`;
            }
        }

        partyHtml += `
            <div class="section-card" style="margin-bottom:8px">
                <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px">
                    <span style="font-size:1.5rem">${c.emoji}</span>
                    <div>
                        <div style="font-weight:700">${c.name} Lv${c.level}</div>
                        <div style="font-size:.7rem;color:var(--text-3)">STR:${c.str} INT:${c.int} CON:${c.con} | HP:${c.maxHp} | 饰品槽:${c.accessorySlots}</div>
                        <div style="font-size:.7rem;color:var(--text-2)">流速: ${formatFlow(getTotalFlow(c))}</div>
                    </div>
                </div>
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
                    <div>
                        <div style="font-size:.65rem;color:var(--text-3);font-weight:700;margin-bottom:2px">技能（悬浮查看）</div>
                        ${skillListHtml}
                    </div>
                    <div>
                        <div style="font-size:.65rem;color:var(--text-3);font-weight:700;margin-bottom:2px">饰品槽</div>
                        ${slotsHtml}
                    </div>
                </div>
            </div>
        `;
    });

    let invHtml = '';
    G.inventory.forEach((item, idx) => {
        const a = ACCESSORIES.find(x => x.id === item.id);
        const assigned = item.assignedTo ? G.roster.find(c => c.uid === item.assignedTo) : null;

        invHtml += `
            <div class="choice-card" style="min-width:200px">
                <div class="card-name">${a?.name || item.id}</div>
                <div class="card-desc">${a?.desc || ''}</div>
                <select class="acc-assign-select" onchange="onAssignAccessory(${idx}, this.value)">
                    <option value="">— 未分配 —</option>
                    ${G.party.map(c => `<option value="${c.uid}" ${item.assignedTo === c.uid ? 'selected' : ''}>${c.emoji} ${c.name} (${c.accessories.length}/${c.accessorySlots})</option>`).join('')}
                </select>
            </div>
        `;
    });

    showOverlay(`
        <div class="section-card">
            <div class="section-title" style="color:var(--e-yellow)">🎒 战前整备 — 分配饰品</div>
        </div>
        ${partyHtml}
        <div class="section-card">
            <div class="section-title">饰品背包 (${G.inventory.length}件)</div>
            <div class="card-grid">${invHtml}</div>
        </div>
        <div class="btn-row"><button class="btn primary" onclick="onConfirmPrep()">⚔️ 进入战斗</button></div>
    `);
}

function onAssignAccessory(invIdx, charUid) {
    const item = G.inventory[invIdx];
    if (!item) return;

    // Remove from old char
    if (item.assignedTo) {
        const oldChar = G.roster.find(c => c.uid === item.assignedTo);
        if (oldChar) {
            oldChar.accessories = oldChar.accessories.filter(a => a._invIdx !== invIdx);
            recalcStats(oldChar);
        }
    }

    if (!charUid) {
        item.assignedTo = null;
        renderPrep();
        return;
    }

    const char = G.roster.find(c => c.uid === charUid);
    if (!char) return;

    // Check slot limit
    if (char.accessories.length >= char.accessorySlots) {
        alert(`${char.name} 的饰品槽已满(${char.accessorySlots}个)!`);
        item.assignedTo = null;
        renderPrep();
        return;
    }

    item.assignedTo = charUid;
    char.accessories.push({ ...item, _invIdx: invIdx });
    recalcStats(char);
    renderPrep();
}

function onConfirmPrep() {
    hideOverlay();
    confirmPrep();
}

// === Game Over / Victory ===
function renderGameOver() {
    showOverlay(`
        <div class="section-card phase-intro">
            <div class="phase-intro-title" style="background:linear-gradient(135deg,var(--e-red),#dc2626);-webkit-background-clip:text;-webkit-text-fill-color:transparent">💀 全军覆没 💀</div>
            <p style="color:var(--text-2);margin:12px 0">队伍在 Battle ${G.battleIndex + 1} 阵亡</p>
            <button class="btn primary" onclick="location.reload()">🔄 重新开始</button>
        </div>
    `);
}

function renderFinalVictory() {
    const topSkill = Object.entries(G.stats.skillsUsed).sort((a, b) => b[1] - a[1])[0];
    showOverlay(`
        <div class="section-card phase-intro">
            <div class="phase-intro-title">🏆 通关成功！ 🏆</div>
            <p style="color:var(--text-2);margin:12px 0">你成功通过了所有四场战斗!</p>
            <div style="color:var(--text-3);font-size:.85rem;line-height:2">
                📊 战斗统计<br>
                总伤害: ${G.stats.totalDamage}<br>
                总治疗: ${G.stats.totalHealing}<br>
                最常用技能: ${topSkill ? `${topSkill[0]} (${topSkill[1]}次)` : '—'}
            </div>
            <div class="btn-row" style="margin-top:16px"><button class="btn primary" onclick="location.reload()">🔄 再来一次</button></div>
        </div>
    `);
}
