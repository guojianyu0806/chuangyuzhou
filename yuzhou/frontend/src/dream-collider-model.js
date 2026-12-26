// Pure state machine & catalysis model for Dream "Idea Collider".
export function createColliderState() {
  return {
    open: false,
    slotA: null,
    slotB: null,
    phase: 'idle', // 'idle' | 'colliding' | 'ready'
    results: [],
    savedBatch: null, // { items: [...], createdIds: { captures: [], tasks: [] } }
  };
}

export function assignColliderSlot(state, item) {
  if (!item || !item.id) return state;
  if (state.slotA?.id === item.id || state.slotB?.id === item.id) return state;
  if (!state.slotA) return { ...state, slotA: item, phase: 'idle', results: [], savedBatch: null };
  if (!state.slotB) return { ...state, slotB: item, phase: 'idle', results: [], savedBatch: null };
  return { ...state, slotB: item, phase: 'idle', results: [], savedBatch: null };
}

export function clearColliderSlot(state, which) {
  if (which === 'A') return { ...state, slotA: null, phase: 'idle', results: [], savedBatch: null };
  if (which === 'B') return { ...state, slotB: null, phase: 'idle', results: [], savedBatch: null };
  return { ...state, slotA: null, slotB: null, phase: 'idle', results: [], savedBatch: null };
}

export function pickBlindboxPair(items = [], currentPairIds = [], rng = Math.random) {
  const pool = items.filter(it => it && !it.archived && it.id);
  if (pool.length < 2) return null;

  const candidates = [];
  for (let i = 0; i < pool.length; i++) {
    for (let j = i + 1; j < pool.length; j++) {
      const a = pool[i], b = pool[j];
      const sameCurrent = currentPairIds.length === 2
        && currentPairIds.includes(a.id) && currentPairIds.includes(b.id);
      const diffCategory = (a.category || '') !== (b.category || '') ? 2 : 0;
      const weight = (sameCurrent ? 0.1 : 1) + diffCategory;
      candidates.push({ a, b, weight });
    }
  }
  const bestTier = Math.max(...candidates.map(c => c.weight));
  const top = candidates.filter(c => c.weight >= bestTier - 0.01);
  const picked = top[Math.floor(rng() * top.length)] || top[0];
  return [picked.a, picked.b];
}

function summarizeSnippet(item, maxLen = 26) {
  const clean = String(item?.text || item?.fileName || item?.title || '').replace(/\s+/g, ' ').trim();
  return clean.length > maxLen ? `${clean.slice(0, maxLen)}…` : clean;
}

export function synthesizeCollisionResults(slotA, slotB) {
  if (!slotA || !slotB) throw new Error('请先在粒子对撞槽放入两条灵感。');
  const catA = slotA.category || '灵感';
  const catB = slotB.category || '备忘';
  const shortA = summarizeSnippet(slotA, 22);
  const shortB = summarizeSnippet(slotB, 22);
  const pairText = `${slotA.text || ''} ${slotB.text || ''}`;

  let fusionTitle = `把「${catA}」与「${catB}」拼成可交互微方案`;
  let fusionBody = `将「${shortA}」的核心机制直接套用到「${shortB}」的场景中：用前者的结构化思路解决后者的碎片痛点，形成一篇有案例、有反差感的新方案。`;
  let actionTitle = `用 30 分钟做一次「${shortA.slice(0, 10)} × ${shortB.slice(0, 10)}」最小验证`;
  let actionBody = `今天列出两条灵感交汇处的 3 个具体切入点，写一段 150 字原型草稿，验证是否值得展开成独立项目空间。`;
  let critiqueTitle = `先反问：这两条想法结合是否只是“概念堆砌”？`;
  let critiqueBody = `如果去掉包装，用户真会在意「${shortA.slice(0, 14)}」和「${shortB.slice(0, 14)}」的联动吗？试着先找到一个 10 秒内能讲清的真实使用瞬间。`;

  if (/星图|3D|展示|动画|视觉|画布/.test(pairText) && /课表|时间|焦虑|拖延|复盘|声音|英语/.test(pairText)) {
    fusionTitle = '情绪化的“声光时间星图”复习法';
    fusionBody = `把「${shortA}」的空间记忆感和「${shortB}」的节律体验结合：每个知识点不只是文字，而是按遗忘曲线在 3D 轨道上闪烁的星点，越快遗忘的卡片提示越醒目，复习完恢复宁静。`;
    actionTitle = '为最容易拖延的 3 个复习点做一张视觉锚点卡';
    actionBody = `从「${catB}」里挑出最抗拒的 3 项任务，借用「${catA}」的视觉隐喻改写标题与 15 分钟微目标，立即接入今日待办。`;
    critiqueTitle = '警惕过度视觉化抢走专注力';
    critiqueBody = `动效太炫反而容易让人只顾欣赏界面而忘记推进任务。建议默认提供极简专注开关，把视觉冲击留给状态切换的一瞬间。`;
  } else if (/咖啡|校园|展览|海报|音乐|播客|采访|创作/.test(pairText)) {
    fusionTitle = '校园跨界“微展陈 + 声音留声机”企划';
    fusionBody = `把「${shortA}」与「${shortB}」融合：在校园线下场景放一张二维码故事卡片，路过同学扫码就能听见创作者 30 秒原声花絮并留下即时联想，线上线下共同生长。`;
    actionTitle = '今晚拟好 3 句活动钩子文案并找 2 位同学试读';
    actionBody = `用 20 分钟写完「${shortA.slice(0, 12)}」与「${shortB.slice(0, 12)}」结合后的首屏邀请语，测试哪一句最让人想点进去参与。`;
    critiqueTitle = '冷启动风险：如果前 10 个人没人留言怎么办？';
    critiqueBody = `创意互动最怕空场尴尬。上线前必须预埋 5 条高质量种子故事，并把参与门槛压到“点一下就能共鸣”。`;
  }

  const provenance = { sourceIds: [slotA.id, slotB.id], sourceTitles: [shortA, shortB] };

  return [
    {
      id: `col-fusion-${slotA.id}-${slotB.id}`,
      angle: 'fusion', badge: '跨界融合创意', targetKind: 'inspiration', targetLabel: '存为新灵感',
      title: fusionTitle, content: fusionBody, selected: true, provenance,
    },
    {
      id: `col-action-${slotA.id}-${slotB.id}`,
      angle: 'action', badge: '最小可执行一步', targetKind: 'task', targetLabel: '转为可执行待办',
      title: actionTitle, content: actionBody, selected: false, provenance,
    },
    {
      id: `col-critique-${slotA.id}-${slotB.id}`,
      angle: 'critique', badge: '反直觉挑刺视角', targetKind: 'inspiration', targetLabel: '存为反思灵感',
      title: critiqueTitle, content: critiqueBody, selected: false, provenance,
    },
  ];
}

export function buildCommitPayload(results = []) {
  const picked = results.filter(r => r.selected && String(r.title || '').trim());
  if (!picked.length) throw new Error('请至少勾选一条催化结果再确认保存。');
  return picked.map(item => ({
    id: item.id, angle: item.angle, targetKind: item.targetKind,
    title: String(item.title).trim(), content: String(item.content || '').trim(),
    provenance: item.provenance,
  }));
}
