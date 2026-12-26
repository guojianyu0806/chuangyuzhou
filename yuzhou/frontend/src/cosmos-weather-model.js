// Pure local rule engine for "Cosmos Load Weather Station" & cross-module conflict scanner.
const DAY_MS = 86400000;
const WEEKDAY_NAMES = ['', '周一', '周二', '周三', '周四', '周五', '周六', '周日'];

function toDayStr(date) {
  const d = date instanceof Date ? date : new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function addDays(baseStr, offset) {
  const stamp = Date.parse(`${baseStr}T00:00:00Z`);
  return new Date(stamp + offset * DAY_MS).toISOString().slice(0, 10);
}

function isoWeekday(dayStr) {
  const d = new Date(`${dayStr}T00:00:00Z`).getUTCDay();
  return d === 0 ? 7 : d;
}

function periodCountForDay(timetable, dayStr) {
  const terms = timetable?.terms || [];
  const active = terms.find(t => t.id === timetable?.activeTermId) || terms[0];
  if (!active || !Array.isArray(active.entries)) return { periods: 0, courses: [] };
  const wd = isoWeekday(dayStr);
  const weekOneStamp = Date.parse(`${active.weekOne}T00:00:00Z`);
  const dayStamp = Date.parse(`${dayStr}T00:00:00Z`);
  const weekIndex = Number.isFinite(weekOneStamp) ? Math.floor((dayStamp - weekOneStamp) / (7 * DAY_MS)) + 1 : 1;

  let periods = 0;
  const courses = [];
  for (const entry of active.entries) {
    if (entry.archived || entry.weekday !== wd) continue;
    if (Array.isArray(entry.weeks) && entry.weeks.length && !entry.weeks.includes(weekIndex)) continue;
    const span = Math.max(1, (entry.endPeriod || 1) - (entry.startPeriod || 1) + 1);
    periods += span;
    courses.push(entry.title);
  }
  return { periods, courses };
}

export function analyzeCosmosWeather(state = {}, now = new Date()) {
  const today = toDayStr(now);
  const horizonDays = Array.from({ length: 7 }, (_, i) => addDays(today, i));
  const horizonSet = new Set(horizonDays);

  const datedItems = [];
  for (const task of state?.tasks || []) {
    if (task.archived || task.done || !task.date || !horizonSet.has(task.date)) continue;
    datedItems.push({
      id: task.id, entity: 'task', actionType: '修改待办', title: task.title,
      date: task.date, movable: true, route: 'tasks', sourceLabel: '待办',
    });
  }
  for (const ctask of state?.competitions?.tasks || []) {
    if (ctask.archived || ctask.done || !ctask.date || !horizonSet.has(ctask.date)) continue;
    datedItems.push({
      id: ctask.id, entity: 'competitionTask', actionType: '修改比赛任务', title: ctask.title,
      date: ctask.date, movable: true, route: 'competitions', sourceLabel: '比赛任务',
    });
  }
  for (const ms of state?.competitions?.milestones || []) {
    if (ms.archived || ms.done || !ms.date || !horizonSet.has(ms.date)) continue;
    datedItems.push({
      id: ms.id, entity: 'competitionMilestone', actionType: '比赛截止', title: ms.title,
      date: ms.date, movable: false, route: 'competitions', sourceLabel: '比赛节点',
    });
  }

  const daily = horizonDays.map(day => {
    const classInfo = periodCountForDay(state?.timetable, day);
    const items = datedItems.filter(it => it.date === day);
    const score = Math.min(100, classInfo.periods * 10 + items.length * 18);
    return {
      date: day, shortDate: day.slice(5), weekdayLabel: WEEKDAY_NAMES[isoWeekday(day)],
      periods: classInfo.periods, courses: classInfo.courses, items, score,
      overloaded: (classInfo.periods >= 4 && items.length >= 2) || score >= 76,
    };
  });

  const fitnessList = Array.isArray(state?.fitness?.entries)
    ? state.fitness.entries
    : (state?.fitness?.records || []);
  const recentFitness = fitnessList.filter(rec => {
    if (rec.archived || !rec.date) return false;
    const diff = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${rec.date}T00:00:00Z`)) / DAY_MS);
    return diff >= 0 && diff <= 6;
  });
  const recentCaptures = (state?.captures || []).filter(cap => {
    if (cap.archived || !cap.createdAt) return false;
    const diff = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(cap.createdAt.slice(0, 10) + 'T00:00:00Z')) / DAY_MS);
    return diff >= 0 && diff <= 6;
  });

  const ledgerBudget = Number(state?.ledger?.monthlyBudget) || 0;
  const ledgerSpent = (state?.ledger?.entries || [])
    .filter(e => !e.archived && e.type === 'expense')
    .reduce((sum, e) => sum + (Number.isFinite(Number(e.amount)) ? Number(e.amount) : (Number(e.amountCents) || 0) / 100), 0);
  const budgetRatio = ledgerBudget > 0 ? Math.round((ledgerSpent / ledgerBudget) * 100) : 0;

  const conflicts = [];
  const overloadedDays = daily.filter(d => d.overloaded);
  for (const day of overloadedDays) {
    conflicts.push({
      id: `overload:${day.date}`, severity: 'high',
      title: `${day.weekdayLabel}（${day.shortDate}）课表与截止任务撞车`,
      detail: `当天排课 ${day.periods} 节（${day.courses.slice(0, 2).join('、') || '主课'}），同时压着 ${day.items.length} 项未完成事项。`,
      badges: [
        { label: `课表 ${day.periods} 节`, route: 'timetable' },
        { label: `待办/比赛 ${day.items.length} 项`, route: 'tasks' },
      ],
      date: day.date,
    });
  }

  if (recentFitness.length === 0 && (overloadedDays.length > 0 || datedItems.length >= 2)) {
    const fitnessSpace = (state?.spaces || []).find(s => !s.archived && (s.type === 'fitness' || s.fitnessEnabled));
    conflicts.push({
      id: 'fitness:zero', severity: 'medium',
      title: '近 7 天运动续航为 0',
      detail: '高强度日程期间建议在空闲时段插入 20 分钟轻度拉伸或散步，避免疲劳堆积。',
      badges: [{ label: fitnessSpace ? '运动空间' : '安排待办', route: fitnessSpace ? `space:${fitnessSpace.id}:fitness` : 'tasks' }],
    });
  }

  if (budgetRatio >= 80) {
    conflicts.push({
      id: 'ledger:budget', severity: 'medium',
      title: `本月预算已消耗 ${budgetRatio}%`,
      detail: `当前支出 ¥${ledgerSpent} / 预算 ¥${ledgerBudget}，大额采买前建议核对项目账本。`,
      badges: [{ label: '账单明细', route: 'ledger' }],
    });
  }

  const peakDay = [...daily].sort((a, b) => b.score - a.score)[0];
  const classLoad = Math.min(100, Math.round((daily.reduce((s, d) => s + d.periods, 0) / 24) * 100));
  const ddlLoad = Math.min(100, Math.round((datedItems.length / 8) * 100));
  const fitnessScore = Math.min(100, recentFitness.length * 34);
  const captureScore = Math.min(100, recentCaptures.length * 25);
  const overallLoad = Math.min(100, Math.round(peakDay.score * 0.55 + ddlLoad * 0.35 + (recentFitness.length === 0 && datedItems.length >= 2 ? 12 : 0)));

  let climate;
  if (overloadedDays.length > 0 || overallLoad >= 75) {
    climate = {
      code: 'overload', tone: 'warn',
      label: `${peakDay.weekdayLabel}高引力过载`,
      shortLabel: `过载预警 · ${overallLoad}%`,
      summary: `检测到 ${overloadedDays.length || 1} 天满课与任务扎堆，建议将可移动事项挪至空闲日。`,
    };
  } else if (recentCaptures.length >= 4 && overallLoad < 55) {
    climate = {
      code: 'creative', tone: 'accent',
      label: '灵感创作活跃期',
      shortLabel: `创作活跃 · ${recentCaptures.length} 条新灵感`,
      summary: '日程松弛、近期灵感产出丰沛，非常适合进入梦境做灵感对撞或推进深度写作。',
    };
  } else {
    climate = {
      code: 'clear', tone: 'ok',
      label: '星轨清朗均衡',
      shortLabel: `星轨清朗 · 负荷 ${overallLoad}%`,
      summary: '本周课表、任务与运动节奏平稳，无明显日程碰撞。',
    };
  }

  const lightDays = [...daily]
    .filter(d => !d.overloaded && d.periods <= 2)
    .sort((a, b) => a.score - b.score);

  const reliefActions = [];
  if (overloadedDays.length && lightDays.length) {
    let targetIdx = 0;
    for (const day of overloadedDays) {
      const movables = day.items.filter(it => it.movable);
      for (const item of movables.slice(0, 2)) {
        const targetDay = lightDays[targetIdx % lightDays.length];
        if (!targetDay || targetDay.date === day.date) continue;
        targetIdx += 1;
        reliefActions.push({
          id: item.id, type: item.actionType, entity: item.entity, title: item.title,
          oldDate: item.date, suggestedDate: targetDay.date,
          reason: `避开 ${day.weekdayLabel}（${day.periods} 节课），挪至较空闲的 ${targetDay.weekdayLabel}（${targetDay.periods} 节课）`,
        });
      }
    }
  }

  return {
    today, climate, overallLoad,
    meters: [
      { key: 'class', label: '课表密度', value: classLoad, detail: `7 日共 ${daily.reduce((s, d) => s + d.periods, 0)} 节` },
      { key: 'ddl', label: 'DDL 压力', value: ddlLoad, detail: `${datedItems.length} 项待完成` },
      { key: 'fitness', label: '运动续航', value: fitnessScore, detail: `近 7 天 ${recentFitness.length} 次` },
      { key: 'capture', label: '灵感活跃', value: captureScore, detail: `近 7 天 ${recentCaptures.length} 条` },
    ],
    daily, conflicts, reliefActions,
    assistantPrompt: reliefActions.length
      ? `请帮我执行本周减负重排：${overloadedDays.map(d => `${d.weekdayLabel}(${d.shortDate})有${d.periods}节课且压了${d.items.length}项任务`).join('；')}。请生成可逐项改期与跳过的减负行动单。`
      : '请结合我本周课表、待办与运动记录，给我一份轻量的节奏复盘建议。',
  };
}
