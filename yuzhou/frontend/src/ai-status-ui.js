// Pure UI models & HTML builders for AI thinking-stage visualization and
// one-click navigation from action-review receipts to real workspace targets.

export function chatThinkingModel(job, working) {
  const checking = job?.status === 'checking';
  if (!checking && !working) return null;
  const phase = checking ? 'checking' : (job?.phase || 'planning');
  const activeIndex = (phase === 'checking' || phase === 'querying') ? 0
    : phase === 'repairing' ? 2 : 1;
  const badge = activeIndex === 0 ? '检索上下文' : activeIndex === 2 ? '校验约束' : '思考规划中';
  const message = checking
    ? '消息已保存，正在检查 AI 调用条件…'
    : phase === 'querying'
      ? '正在查询工作台资料与上下文…'
      : phase === 'repairing'
        ? '正在校正回复格式与动作白名单（2/2），无需重复发送…'
        : '正在结合前文和附件规划回复与行动方案…';
  const steps = ['检索工作区上下文', '规划回复与行动单', '校验白名单与格式'].map((label, index) => ({
    label,
    state: index < activeIndex ? 'done' : index === activeIndex ? 'active' : 'pending',
  }));
  return { phase, activeIndex, badge, message, steps };
}

export function renderChatThinking(job, working, esc) {
  const model = chatThinkingModel(job, working);
  if (!model) return '';
  return `<div class="ai-thinking-card" data-ai-thinking="${esc(model.phase)}">` +
    `<div class="ai-thinking-head">` +
      `<span class="ai-thinking-pulse" aria-hidden="true"></span>` +
      `<p class="ai-thinking-message">${esc(model.message)}</p>` +
      `<span class="ai-thinking-badge">${esc(model.badge)}</span>` +
    `</div>` +
    `<ol class="ai-thinking-steps" aria-label="AI 思考阶段">` +
      model.steps.map((step, index) =>
        `<li class="is-${step.state}"><b>${step.state === 'done' ? '✓' : index + 1}</b><span>${esc(step.label)}</span></li>`
      ).join('') +
    `</ol>` +
  `</div>`;
}

export function topicThinkingModel(status, count = 0) {
  if (!['starting', 'pending'].includes(status)) return null;
  const activeIndex = status === 'starting' ? 0 : 1;
  const badge = activeIndex === 0 ? '读取卡片' : '推理聚类中';
  const countText = count > 0 ? ` ${count} 张` : '';
  const hint = activeIndex === 0
    ? `正在同步所选${countText}卡片的名称、类型与简介…`
    : `AI 正在分析${countText}卡片语义并生成可审核归类草稿，切换页面后可随时回来查看。`;
  const steps = ['读取已选卡片信息', 'AI 推理主题聚类', '生成可审核草稿'].map((label, index) => ({
    label,
    state: index < activeIndex ? 'done' : index === activeIndex ? 'active' : 'pending',
  }));
  return { status, activeIndex, badge, hint, steps };
}

export function renderTopicThinking(status, count, esc) {
  const model = topicThinkingModel(status, count);
  if (!model) return '';
  return `<div class="wt-thinking" data-wt-thinking="${esc(model.status)}">` +
    `<div class="wt-thinking-head">` +
      `<span class="wt-thinking-pulse" aria-hidden="true"></span>` +
      `<p>${esc(model.hint)}</p>` +
      `<span class="wt-thinking-badge">${esc(model.badge)}</span>` +
    `</div>` +
    `<ol class="wt-thinking-steps" aria-label="AI 归类思考阶段">` +
      model.steps.map((step, index) =>
        `<li class="is-${step.state}"><b>${step.state === 'done' ? '✓' : index + 1}</b><span>${esc(step.label)}</span></li>`
      ).join('') +
    `</ol>` +
  `</div>`;
}

function parseSnapshot(item) {
  if (!item?.snapshot || typeof item.snapshot !== 'string') return null;
  try {
    const parsed = JSON.parse(item.snapshot);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function shortDate(value) {
  if (typeof value !== 'string') return '';
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value.slice(5) : value;
}

function formatDateBadge(snap) {
  if (!snap || !['task', 'competitionTask', 'competitionMilestone'].includes(snap.entity)) return '';
  const beforeDate = typeof snap.before?.date === 'string' ? snap.before.date : '';
  const afterDate = typeof snap.after?.date === 'string' ? snap.after.date : '';
  if (snap.operation === 'create' && afterDate) return `排期 ${shortDate(afterDate)}`;
  if (snap.operation === 'update' && afterDate && beforeDate !== afterDate) {
    return `${beforeDate ? shortDate(beforeDate) : '未排期'} → ${shortDate(afterDate)}`;
  }
  return '';
}

function hasSpace(state, id) {
  return Boolean(id && state?.spaces?.some(space => space.id === id));
}

function hasCourse(state, id) {
  return Boolean(id && state?.courses?.some(course => course.id === id));
}

function hasBlock(state, id) {
  return Boolean(id && state?.customBlocks?.items?.some(block => block.id === id));
}

function hasCompetition(state, id) {
  return Boolean(id && state?.competitions?.items?.some(comp => comp.id === id));
}

export function receiptItemMeta(state, item) {
  if (!item || typeof item !== 'object') return { route: null, label: '', dateBadge: '' };
  const snap = parseSnapshot(item);
  const dateBadge = formatDateBadge(snap);

  if (item.collection === 'actions' && snap?.entity) {
    const entity = snap.entity;
    const archived = snap.operation === 'archive';
    const after = snap.after || {};
    const container = typeof snap.containerId === 'string' ? snap.containerId : '';

    if (entity === 'task') {
      return { route: ['tasks'], label: '查看待办', dateBadge };
    }
    if (entity === 'competition') {
      const targetId = !archived && hasCompetition(state, snap.id) ? snap.id : '';
      return { route: targetId ? ['competitions', targetId] : ['competitions'], label: '查看比赛', dateBadge };
    }
    if (entity === 'competitionMilestone' || entity === 'competitionTask') {
      const compId = after.competitionId || container;
      const targetId = hasCompetition(state, compId) ? compId : '';
      return { route: targetId ? ['competitions', targetId] : ['competitions'], label: '查看比赛', dateBadge };
    }
    if (entity === 'space') {
      if (!archived && hasSpace(state, snap.id)) return { route: ['space', snap.id], label: '进入空间', dateBadge };
      return { route: ['home'], label: '查看画布', dateBadge };
    }
    if (entity === 'course') {
      if (!archived && hasCourse(state, snap.id)) return { route: ['courses', snap.id], label: '进入课程', dateBadge };
      return { route: ['courses'], label: '查看课程', dateBadge };
    }
    if (entity === 'customBlock') {
      if (!archived && hasBlock(state, snap.id)) return { route: ['block', snap.id], label: '打开方块', dateBadge };
      if (hasSpace(state, after.spaceId)) return { route: ['space', after.spaceId], label: '进入空间', dateBadge };
      return { route: ['home'], label: '查看画布', dateBadge };
    }
    if (entity === 'note' || entity === 'file') {
      if (container.startsWith('space:') && hasSpace(state, container.slice(6))) {
        return { route: ['space', container.slice(6), entity === 'note' ? 'notes' : 'files'], label: entity === 'note' ? '查看笔记' : '查看资料', dateBadge };
      }
      if (container.startsWith('course:') && hasCourse(state, container.slice(7))) {
        return { route: ['courses', container.slice(7)], label: '进入课程', dateBadge };
      }
      return { route: ['inbox'], label: '查看收集箱', dateBadge };
    }
    if (entity === 'capture') return { route: ['inbox'], label: '查看收集箱', dateBadge };
    if (entity === 'ledgerProject') {
      return { route: ['ledger', !archived && snap.id ? snap.id : 'daily'], label: '查看账本', dateBadge };
    }
    if (entity === 'ledgerEntry') {
      return { route: ['ledger', after.projectId || 'daily'], label: '查看账本', dateBadge };
    }
    if (entity === 'fitnessEntry') {
      if (hasSpace(state, after.spaceId)) return { route: ['space', after.spaceId, 'fitness'], label: '查看运动', dateBadge };
      return { route: ['home'], label: '查看工作台', dateBadge };
    }
    if (entity === 'calendarEvent') return { route: ['calendar'], label: '查看日历', dateBadge };
    if (entity === 'timetableTerm' || entity === 'timetableEntry' || entity === 'timetableSettings') {
      return { route: ['timetable'], label: '查看课表', dateBadge };
    }
    if (entity.startsWith('english')) return { route: ['english'], label: '查看英语', dateBadge };
    if (['canvasCard', 'canvasSettings', 'workbenchModule', 'workbenchSettings'].includes(entity)) {
      return { route: ['home'], label: '查看画布', dateBadge };
    }
    if (['profileSettings', 'uiSettings'].includes(entity)) {
      return { route: ['settings'], label: '偏好设置', dateBadge };
    }
    return { route: ['home'], label: '查看工作台', dateBadge };
  }

  // Legacy organized-content receipts
  const container = typeof item.containerId === 'string' ? item.containerId : '';
  if (item.collection === 'tasks') return { route: ['tasks'], label: '查看待办', dateBadge: '' };
  if (item.collection === 'ledgerEntries') {
    const projectId = container.startsWith('ledger:') ? container.slice(7) : 'daily';
    return { route: ['ledger', projectId], label: '查看账本', dateBadge: '' };
  }
  if (item.collection === 'captures') return { route: ['inbox'], label: '查看收集箱', dateBadge: '' };
  if (container.startsWith('space:') && hasSpace(state, container.slice(6))) {
    const detail = item.collection === 'notes' ? 'notes' : item.collection === 'files' ? 'files' : '';
    return { route: detail ? ['space', container.slice(6), detail] : ['space', container.slice(6)], label: '进入空间', dateBadge: '' };
  }
  if (container.startsWith('course:') && hasCourse(state, container.slice(7))) {
    return { route: ['courses', container.slice(7)], label: '进入课程', dateBadge: '' };
  }
  return { route: null, label: '', dateBadge: '' };
}
