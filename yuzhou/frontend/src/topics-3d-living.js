// Pure model & device preference store for 3D Living Galaxy:
// cross-module gravitational links, real DDL urgency signals, time-horizon slicing,
// and Settings-driven 3D DDL visualizer preference (beacon / arc / comet / off).

const DAY_MS = 86400000;
const DDL_STYLE_KEY = 'yuzhou.topics3d.ddlStyle';
export const DDL_STYLE_OPTIONS = Object.freeze([
  { id: 'beacon', label: '星标灯塔光柱', desc: '从临期星球北极竖起渐变金光柱与悬浮菱晶，横向 0 占位，纵向一眼锁死。' },
  { id: 'arc', label: '天文倒计时星弧', desc: '倾斜套在星球外的精密 3D 进度弧与光标星珠，弧长直观反映剩余时间。' },
  { id: 'comet', label: '环绕彗星哨兵', desc: '发光暖金彗星携渐隐星尘尾迹沿斜轨疾驰绕飞，动态节奏感强。' },
  { id: 'off', label: '隐藏 3D 截止提示', desc: '三维舞台保持纯粹主题星图，仅在侧栏保留截止信息。' },
]);

const VALID_STYLES = new Set(DDL_STYLE_OPTIONS.map(o => o.id));
const normalizeStyle = value => (VALID_STYLES.has(value) ? value : 'beacon');
const styleBus = typeof EventTarget === 'function' ? new EventTarget() : null;
let currentDdlStyle = 'beacon';

export function getDdlStyle() {
  return currentDdlStyle;
}

export function onDdlStyleChange(callback, signal) {
  if (!styleBus) return;
  styleBus.addEventListener('change', () => callback(currentDdlStyle), { signal });
}

export function setDdlStyle(value) {
  const next = normalizeStyle(value);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(DDL_STYLE_KEY, next);
    }
  } catch { /* ignore private browsing storage restriction */ }
  if (next !== currentDdlStyle) {
    currentDdlStyle = next;
    styleBus?.dispatchEvent(new Event('change'));
  }
}

if (typeof window !== 'undefined') {
  try {
    currentDdlStyle = normalizeStyle(window.localStorage.getItem(DDL_STYLE_KEY));
  } catch { /* fallback to beacon */ }
  window.addEventListener('storage', event => {
    if (event.key === DDL_STYLE_KEY || event.key === null) {
      const next = normalizeStyle(event.newValue);
      if (next !== currentDdlStyle) {
        currentDdlStyle = next;
        styleBus?.dispatchEvent(new Event('change'));
      }
    }
  });
}

function parseDayStamp(day) {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return NaN;
  return Date.parse(`${day}T00:00:00Z`);
}

function todayString(now = new Date()) {
  const d = now instanceof Date ? now : new Date(now);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function daysUntil(dateStr, now = new Date()) {
  const target = parseDayStamp(dateStr);
  const base = parseDayStamp(todayString(now));
  if (!Number.isFinite(target) || !Number.isFinite(base)) return null;
  return Math.round((target - base) / DAY_MS);
}

export function buildLivingGalaxySignals(state = {}, groups = [], now = new Date()) {
  const cardToGroup = new Map();
  const cardById = new Map();
  for (const group of groups) {
    for (const card of group.cards || []) {
      cardToGroup.set(card.id, group.key);
      cardById.set(card.id, card);
    }
  }

  const cardDeadlines = new Map();
  const pushDeadline = (cardId, entry) => {
    if (!cardById.has(cardId)) return;
    if (!cardDeadlines.has(cardId)) cardDeadlines.set(cardId, []);
    cardDeadlines.get(cardId).push(entry);
  };

  for (const task of state?.tasks || []) {
    if (task.archived || task.done || !task.date) continue;
    const days = daysUntil(task.date, now);
    if (days === null) continue;
    const entry = { title: task.title || '待办', date: task.date, days, source: '待办' };
    if (task.spaceId && cardById.has(task.spaceId)) pushDeadline(task.spaceId, entry);
    if (task.courseId && cardById.has(`course:${task.courseId}`)) pushDeadline(`course:${task.courseId}`, entry);
    if (cardById.has('tasks')) pushDeadline('tasks', entry);
  }

  for (const milestone of state?.competitions?.milestones || []) {
    if (milestone.archived || milestone.done || !milestone.date) continue;
    const days = daysUntil(milestone.date, now);
    if (days === null) continue;
    const comp = (state.competitions?.items || []).find(item => item.id === milestone.competitionId);
    const entry = {
      title: `${comp?.title ? comp.title + ' · ' : ''}${milestone.title}`,
      date: milestone.date,
      days,
      source: '比赛节点',
    };
    if (cardById.has('competitions')) pushDeadline('competitions', entry);
    if (milestone.spaceId && cardById.has(milestone.spaceId)) pushDeadline(milestone.spaceId, entry);
  }

  for (const ctask of state?.competitions?.tasks || []) {
    if (ctask.archived || ctask.done || !ctask.date) continue;
    const days = daysUntil(ctask.date, now);
    if (days === null) continue;
    const entry = { title: ctask.title, date: ctask.date, days, source: '比赛任务' };
    if (cardById.has('competitions')) pushDeadline('competitions', entry);
    if (ctask.spaceId && cardById.has(ctask.spaceId)) pushDeadline(ctask.spaceId, entry);
  }

  for (const block of state?.customBlocks?.items || []) {
    if (block.archived) continue;
    const bid = block.id?.startsWith('block:') ? block.id : `block:${block.id}`;
    const targetDate = block.config?.date || block.config?.dueDate || block.dueDate;
    if (targetDate) {
      const days = daysUntil(targetDate, now);
      if (days !== null) {
        pushDeadline(bid, { title: block.title || '方块节点', date: targetDate, days, source: '方块日程' });
      }
    }
  }

  const cardPulsars = new Map();
  for (const [cardId, list] of cardDeadlines) {
    list.sort((a, b) => a.days - b.days);
    const nearest = list[0];
    const level = nearest.days < 0 ? 'overdue'
      : nearest.days <= 3 ? 'urgent'
      : nearest.days <= 7 ? 'soon'
      : nearest.days <= 14 ? 'upcoming' : 'calm';
    cardPulsars.set(cardId, {
      cardId,
      level,
      nearestDays: nearest.days,
      nearestTitle: nearest.title,
      nearestDate: nearest.date,
      count: list.length,
      urgentCount: list.filter(item => item.days <= 3).length,
      items: list,
    });
  }

  const groupPulsars = new Map();
  for (const group of groups) {
    const matches = (group.cards || []).map(c => cardPulsars.get(c.id)).filter(Boolean);
    if (!matches.length) continue;
    matches.sort((a, b) => a.nearestDays - b.nearestDays);
    const worst = matches[0];
    groupPulsars.set(group.key, {
      groupKey: group.key,
      level: worst.level,
      nearestDays: worst.nearestDays,
      nearestTitle: worst.nearestTitle,
      nearestDate: worst.nearestDate,
      urgentCount: matches.reduce((sum, item) => sum + item.urgentCount, 0),
      totalDeadlines: matches.reduce((sum, item) => sum + item.count, 0),
    });
  }

  const rawLinks = [];
  const seenLink = new Set();
  const addLink = (fromCardId, toCardId, relation, detail) => {
    if (!fromCardId || !toCardId || fromCardId === toCardId) return;
    if (!cardById.has(fromCardId) || !cardById.has(toCardId)) return;
    const fromGroup = cardToGroup.get(fromCardId);
    const toGroup = cardToGroup.get(toCardId);
    const pairKey = [fromCardId, toCardId].sort().join('<>') + ':' + relation;
    if (seenLink.has(pairKey)) return;
    seenLink.add(pairKey);
    rawLinks.push({
      id: pairKey,
      fromCardId,
      toCardId,
      fromTitle: cardById.get(fromCardId)?.title || fromCardId,
      toTitle: cardById.get(toCardId)?.title || toCardId,
      fromGroup,
      toGroup,
      crossPlanet: fromGroup !== toGroup,
      relation,
      detail,
    });
  };

  for (const block of state?.customBlocks?.items || []) {
    if (block.archived) continue;
    const bid = block.id?.startsWith('block:') ? block.id : `block:${block.id}`;
    if (block.spaceId) addLink(bid, block.spaceId, '所属空间', `方块「${block.title}」归属于空间`);
  }
  for (const task of state?.tasks || []) {
    if (task.archived) continue;
    if (task.spaceId) addLink(task.spaceId, 'tasks', '待办联动', `关联待办：${task.title}`);
    if (task.spaceId && task.date) addLink(task.spaceId, 'calendar', '日历投影', `${task.date} · ${task.title}`);
    if (task.competitionId && task.spaceId) addLink(task.spaceId, 'competitions', '赛事推进', `支撑任务：${task.title}`);
  }
  for (const milestone of state?.competitions?.milestones || []) {
    if (milestone.archived) continue;
    if (milestone.date) addLink('competitions', 'calendar', '截止节点', `${milestone.date} · ${milestone.title}`);
    if (milestone.spaceId) addLink('competitions', milestone.spaceId, '备赛空间', `节点：${milestone.title}`);
  }
  for (const term of state?.timetable?.terms || []) {
    for (const entry of term.entries || []) {
      if (entry.courseId) {
        addLink('timetable', 'courses', '课表直达', `课程：${entry.title}`);
      }
    }
  }

  return {
    cardPulsars,
    groupPulsars,
    links: rawLinks,
    crossPlanetLinks: rawLinks.filter(link => link.crossPlanet),
    urgentPlanetCount: [...groupPulsars.values()].filter(p => p.level === 'overdue' || p.level === 'urgent').length,
  };
}

export function filterByHorizon(groups, signals, horizon = 'all') {
  const maxDays = horizon === '72h' ? 3 : horizon === '7d' ? 7 : horizon === '14d' ? 14 : Infinity;
  const activeGroupKeys = new Set();
  const activeCardIds = new Set();
  let matchingDeadlines = 0;

  if (horizon === 'all') {
    for (const g of groups) {
      activeGroupKeys.add(g.key);
      for (const c of g.cards || []) activeCardIds.add(c.id);
    }
    matchingDeadlines = [...signals.cardPulsars.values()].reduce((s, p) => s + p.count, 0);
  } else {
    for (const [cardId, pulsar] of signals.cardPulsars) {
      const hits = pulsar.items.filter(item => item.days <= maxDays);
      if (hits.length) {
        activeCardIds.add(cardId);
        matchingDeadlines += hits.length;
        const owner = groups.find(g => (g.cards || []).some(c => c.id === cardId));
        if (owner) activeGroupKeys.add(owner.key);
      }
    }
  }

  return {
    horizon,
    activeGroupKeys,
    activeCardIds,
    matchingDeadlines,
    overloaded: horizon !== 'all' && matchingDeadlines >= 3,
  };
}
