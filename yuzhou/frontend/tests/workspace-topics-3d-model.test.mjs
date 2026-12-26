import assert from 'node:assert/strict';
import test from 'node:test';
import { buildTopicScene } from '../src/workspace-topics-3d-model.js';

test('topic scene retains visible group order, counts and original navigation cards', () => {
  const exhibition = Object.freeze({ id: 'space:exhibition', title: '校园展览', kind: 'space' });
  const checklist = Object.freeze({ id: 'block:checklist', title: '筹备清单', kind: 'block' });
  const ledger = Object.freeze({ id: 'ledger', title: '记账', kind: 'module' });
  const groupedCards = Object.freeze([exhibition, checklist]);
  const groups = Object.freeze([
    Object.freeze(['校园创作展', groupedCards]),
    Object.freeze([null, Object.freeze([ledger])]),
  ]);

  const scene = buildTopicScene(groups);

  assert.deepEqual(scene.map(({ key, label, count }) => ({ key, label, count })), [
    { key: '"校园创作展"', label: '校园创作展', count: 2 },
    { key: 'null', label: '未归类', count: 1 },
  ]);
  assert.equal(scene[0].cards, groupedCards);
  assert.equal(scene[0].cards[0], exhibition);
  assert.equal(scene[0].cards[1], checklist);
  assert.equal(scene[1].cards[0], ledger);
});

test('topic color survives filtering and reordering while keys distinguish unclassified', () => {
  const topicCards = [{ id: 'note' }];
  const [topic, explicitlyNamed, unclassified] = buildTopicScene([
    ['校园创作展', topicCards], ['未归类', topicCards], [null, []],
  ]);
  const [filtered] = buildTopicScene([['校园创作展', []]]);

  assert.equal(filtered.color, topic.color);
  assert.match(topic.color, /^#[0-9a-f]{6}$/);
  assert.equal(explicitlyNamed.label, unclassified.label);
  assert.notEqual(explicitlyNamed.key, unclassified.key);
  assert.notEqual(explicitlyNamed.color, unclassified.color);
  assert.equal(unclassified.count, 0);
  assert.deepEqual(buildTopicScene([]), []);
});
