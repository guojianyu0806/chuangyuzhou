/** 仅去掉当前上下文中已经可见的主题名。保留原始标题供搜索、编辑与归类。 */
export function displayTopicTitle(title, ...topicNames) {
  const original = String(title ?? '').trim();
  if (!original) return '未命名卡片';
  const names = topicNames.filter(name => typeof name === 'string' && name.trim())
    .map(name => name.trim()).sort((a, b) => b.length - a.length);
  for (const name of names) {
    if (!original.startsWith(name)) continue;
    const rest = original.slice(name.length).trimStart();
    if (!/^[·:：–—－-]/u.test(rest)) continue;
    return rest.slice(1).trim() || original;
  }
  return original;
}

// “未归类”也可能是用户亲自命名的主题，只有 key 为 null 才是占位分组。
export function sceneCardTitle(card, group) {
  return displayTopicTitle(card.title, group.key === 'null' ? null : group.label);
}

/** 主题映射优先，手摆收纳盒按可见成员重合度、同名顺序匹配。 */
export function findTopicBox(boxes, topic, cards) {
  if (!topic || !boxes?.length || !cards.length) return null;
  const linked = boxes.find(box => box.sourceTopic === topic);
  if (linked) return linked;
  const ids = new Set(cards.map(card => card.id));
  let best = null, matches = 0;
  for (const box of boxes) {
    const count = box.cardIds.filter(id => ids.has(id)).length;
    if (count > matches || (count === matches && best?.title !== topic && box.title === topic && !box.sourceTopic)) {
      best = box;
      matches = count;
    }
  }
  return best;
}

// 只交给下一次主画布挂载，不将临时镜头选择写入账号或路由。
let pendingBoxId = null;
export function requestCanvasBoxFocus(boxId) {
  pendingBoxId = boxId;
}

export function takeCanvasBoxFocus() {
  const id = pendingBoxId;
  pendingBoxId = null;
  return id;
}
