// UI mount for Home Canvas "Cosmos Load Weather Station" badge & interactive briefing modal
// with direct source jumping, local atomic reschedule + undo, and 小宇 AI handoff.

import { analyzeCosmosWeather } from './cosmos-weather-model.js';
import { escapeHTML as esc } from './services.js';

export function mountCosmosWeatherBadge(ctx, hostEl, { prepend = false } = {}) {
  if (!hostEl || !ctx?.state) return null;

  const chip = document.createElement('button');
  chip.type = 'button';
  chip.dataset.cwTrigger = '1';
  chip.title = '查看本周宇宙负荷气象与跨模块冲突扫描';

  function refreshChip() {
    const report = analyzeCosmosWeather(ctx.state);
    chip.className = `cv-button cw-weather-chip is-${report.climate.tone}`;
    chip.setAttribute('aria-label', `宇宙负荷气象：${report.climate.shortLabel}，点击查看详情`);
    chip.innerHTML = `<span class="cw-chip-dot" aria-hidden="true"></span><span>${esc(report.climate.shortLabel)}</span>`;
  }

  refreshChip();
  chip.addEventListener('click', () => openCosmosWeatherModal(ctx, { onStateChange: refreshChip }));
  if (prepend) hostEl.prepend(chip);
  else hostEl.append(chip);
  return chip;
}

export function openCosmosWeatherModal(ctx, { onStateChange } = {}) {
  let reliefOpen = false;
  let draftState = [];
  let appliedSnapshot = null;

  function buildReport() {
    return analyzeCosmosWeather(ctx.state);
  }

  function renderBody(host) {
    const report = buildReport();
    if (!draftState.length && report.reliefActions.length) {
      draftState = report.reliefActions.map(a => ({ ...a, skip: false, date: a.suggestedDate }));
    }
    const activeCount = draftState.filter(d => !d.skip).length;
    const changedCount = draftState.filter(d => !d.skip && d.date !== d.suggestedDate).length;

    host.innerHTML = `
      <div class="cw-modal-body">
        <div class="cw-hero is-${report.climate.tone}">
          <div>
            <span class="cw-hero-eyebrow">纯本地规则感知 · 0 模型消耗</span>
            <h4>${esc(report.climate.label)}</h4>
            <p>${esc(report.climate.summary)}</p>
          </div>
          <div class="cw-load-ring" style="--load:${report.overallLoad}">
            <strong>${report.overallLoad}%</strong>
            <small>综合负荷</small>
          </div>
        </div>

        <div class="cw-meters">
          ${report.meters.map(m => `
            <div class="cw-meter">
              <div class="cw-meter-top"><span>${esc(m.label)}</span><b>${m.value}%</b></div>
              <div class="cw-meter-track"><i style="width:${m.value}%"></i></div>
              <small>${esc(m.detail)}</small>
            </div>
          `).join('')}
        </div>

        <div class="cw-conflicts">
          <h5>跨模块冲突与状态雷达（${report.conflicts.length}）</h5>
          ${report.conflicts.length ? report.conflicts.map(c => `
            <article class="cw-conflict-item is-${c.severity}">
              <div class="cw-conflict-copy">
                <strong>${esc(c.title)}</strong>
                <p>${esc(c.detail)}</p>
              </div>
              <div class="cw-conflict-badges">
                ${c.badges.map(b => `<button type="button" class="cw-source-btn" data-cw-go="${esc(b.route)}">${esc(b.label)} →</button>`).join('')}
              </div>
            </article>
          `).join('') : '<p class="cw-clear-ok">✓ 未来 7 天课表、待办、比赛与运动节律均衡，无日程碰撞。</p>'}
        </div>

        <div class="cw-modal-actions">
          ${report.reliefActions.length ? `<button type="button" class="btn primary" data-cw-relief-toggle>${reliefOpen ? '收起本地减负单' : `⚡ 展开减负改期单（${report.reliefActions.length} 项）`}</button>` : ''}
          ${ctx.askAssistant ? `<button type="button" class="btn" data-cw-ask-ai>带入小宇 AI 深度规划</button>` : ''}
        </div>

        ${appliedSnapshot ? `
          <div class="ai-chat-receipt">
            <strong>✓ 已执行 ${appliedSnapshot.length} 项减负改期 · 已避开满课日</strong>
            <p>已记录原始日期快照，可随时一键撤销回改期前状态。</p>
            <button type="button" class="btn" data-cw-undo>撤销本次减负调整</button>
          </div>
        ` : ''}

        ${reliefOpen && !appliedSnapshot ? `
          <section class="ar-plan">
            <header class="ar-head">
              <span class="ar-status">待审核 · 尚未写入工作台</span>
              <strong class="ar-count">已选 ${activeCount} / ${draftState.length}</strong>
            </header>
            <h3 class="ar-title">本周减负重排行动单</h3>
            <p class="ar-summary">根据本地课表密度自动避开满课日，你可直接改期或跳过任意项。</p>
            <div class="ar-guardrails">
              <span class="ar-guard is-ok">白名单改期 ✓</span>
              <span class="ar-guard is-ok">保护比赛官方截止日 ✓</span>
              <span class="ar-guard is-accent">${changedCount ? `人工改期 ${changedCount} 项` : '支持逐项改期与跳过'}</span>
              <span class="ar-guard is-ok">原子快照可撤销 ✓</span>
            </div>
            <div class="ar-items">
              ${draftState.map((item, idx) => `
                <article class="ar-item ${item.skip ? 'is-off' : ''} ${!item.skip && item.date !== item.suggestedDate ? 'is-edited' : ''}">
                  <label class="ar-pick">
                    <input type="checkbox" ${item.skip ? '' : 'checked'} data-cw-pick="${idx}" />
                    <span class="ar-type">${esc(item.type)}</span>
                    <strong class="ar-name">${esc(item.title)}</strong>
                  </label>
                  <div class="ar-diff">
                    <span class="ar-old">${esc(item.oldDate)}</span>
                    <span class="ar-arrow">→</span>
                    <input type="date" value="${esc(item.date)}" ${item.skip ? 'disabled' : ''} data-cw-date="${idx}" />
                  </div>
                  <div class="ar-extra">${esc(item.reason)}</div>
                </article>
              `).join('')}
            </div>
            <footer class="ar-foot">
              <button type="button" class="btn" data-cw-relief-toggle>收起</button>
              <button type="button" class="btn primary" data-cw-apply ${activeCount === 0 ? 'disabled' : ''}>确认执行 ${activeCount} 项改期</button>
            </footer>
          </section>
        ` : ''}
      </div>
    `;

    host.querySelectorAll('[data-cw-go]').forEach(btn => {
      btn.addEventListener('click', () => {
        ctx.closeModal?.();
        const raw = btn.dataset.cwGo || '';
        const parts = raw.split(':').filter(Boolean);
        ctx.go?.(...parts);
      });
    });
    host.querySelectorAll('[data-cw-relief-toggle]').forEach(btn => {
      btn.addEventListener('click', () => {
        reliefOpen = !reliefOpen;
        renderBody(host);
      });
    });
    host.querySelector('[data-cw-ask-ai]')?.addEventListener('click', async () => {
      const prompt = report.assistantPrompt;
      ctx.closeModal?.();
      await ctx.askAssistant?.(prompt);
    });
    host.querySelectorAll('[data-cw-pick]').forEach(input => {
      input.addEventListener('change', () => {
        draftState[Number(input.dataset.cwPick)].skip = !input.checked;
        renderBody(host);
      });
    });
    host.querySelectorAll('[data-cw-date]').forEach(input => {
      input.addEventListener('change', () => {
        draftState[Number(input.dataset.cwDate)].date = input.value;
        renderBody(host);
      });
    });
    host.querySelector('[data-cw-apply]')?.addEventListener('click', () => {
      const chosen = draftState.filter(d => !d.skip && /^\d{4}-\d{2}-\d{2}$/.test(d.date || ''));
      if (!chosen.length) return;
      const undoList = [];
      for (const item of chosen) {
        if (item.entity === 'task') {
          const rec = (ctx.state.tasks || []).find(t => t.id === item.id);
          if (rec) {
            undoList.push({ entity: 'task', id: rec.id, prevDate: rec.date });
            rec.date = item.date;
          }
        } else if (item.entity === 'competitionTask') {
          const rec = (ctx.state.competitions?.tasks || []).find(t => t.id === item.id);
          if (rec) {
            undoList.push({ entity: 'competitionTask', id: rec.id, prevDate: rec.date });
            rec.date = item.date;
          }
        }
      }
      if (!undoList.length) return;
      appliedSnapshot = undoList;
      ctx.save?.();
      onStateChange?.();
      ctx.toast?.(`已完成 ${undoList.length} 项减负改期，可随时撤销。`);
      renderBody(host);
    });
    host.querySelector('[data-cw-undo]')?.addEventListener('click', () => {
      if (!appliedSnapshot) return;
      for (const snap of appliedSnapshot) {
        if (snap.entity === 'task') {
          const rec = (ctx.state.tasks || []).find(t => t.id === snap.id);
          if (rec) rec.date = snap.prevDate;
        } else if (snap.entity === 'competitionTask') {
          const rec = (ctx.state.competitions?.tasks || []).find(t => t.id === snap.id);
          if (rec) rec.date = snap.prevDate;
        }
      }
      appliedSnapshot = null;
      ctx.save?.();
      onStateChange?.();
      ctx.toast?.('已按原子快照撤销本次减负改期。');
      renderBody(host);
    });
  }

  ctx.modal({
    title: '本周宇宙负荷气象与冲突雷达',
    body: '<div data-cw-modal-host></div>',
    onClose() {
      if (appliedSnapshot) ctx.refresh?.();
    },
  });
  const host = document.querySelector('#modal [data-cw-modal-host]');
  if (host) renderBody(host);
}
