const topicColors = [
  '#8b5cf6', '#06b6d4', '#ec4899', '#f59e0b',
  '#10b981', '#3b82f6', '#f97316', '#14b8a6',
];
const unclassifiedColor = '#8a85a8';

export function colorForTopic(topic) {
  if (topic === null) return unclassifiedColor;
  let hash = 2166136261;
  for (let index = 0; index < topic.length; index++) {
    hash = Math.imul(hash ^ topic.charCodeAt(index), 16777619);
  }
  return topicColors[(hash >>> 0) % topicColors.length];
}

/** Map the already filtered topic groups to scene data, retaining their navigation cards. */
export function buildTopicScene(groups) {
  return groups.map(([topic, cards]) => ({
    key: JSON.stringify(topic),
    label: topic ?? '未归类',
    color: colorForTopic(topic),
    count: cards.length,
    cards,
  }));
}
