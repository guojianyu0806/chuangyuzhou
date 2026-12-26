import test from 'node:test';
import assert from 'node:assert/strict';
import {
  displayTopicTitle, findTopicBox, requestCanvasBoxFocus, sceneCardTitle, takeCanvasBoxFocus
} from '../src/topic-display.js';
import {buildTopicScene} from '../src/workspace-topics-3d-model.js';

test('only the exact visible topic prefix is removed, including literal punctuation', () => {
  for (const joiner of [' · ', ' - ', '：', ': ', '　·　']) {
    assert.equal(displayTopicTitle('AI (C++)' + joiner + '预算 - 待核对', 'AI (C++)'), '预算 - 待核对');
  }
  assert.equal(displayTopicTitle('赛程 · 国赛：答辩', '赛程', '赛程 · 国赛'), '答辩');
  assert.equal(displayTopicTitle('赛程表 · 彩排', '赛程'), '赛程表 · 彩排');
  assert.equal(displayTopicTitle('准备赛程 · 彩排', '赛程'), '准备赛程 · 彩排');
  assert.equal(displayTopicTitle('赛程 · 彩排', null, ''), '赛程 · 彩排');
  assert.equal(displayTopicTitle('赛程： ', '赛程'), '赛程：');
  assert.equal(displayTopicTitle('赛程', '赛程'), '赛程');
  assert.ok(displayTopicTitle('', '赛程'));
});

test('the unclassified placeholder does not strip card titles and the named group keeps the original data', () => {
  const card = Object.freeze({id: 'demo', title: '未归类 · 答辩'});
  const [placeholder, named] = buildTopicScene([[null, [card]], ['未归类', [card]]]);
  assert.equal(sceneCardTitle(card, placeholder), card.title);
  assert.equal(sceneCardTitle(card, named), '答辩');
  assert.equal(named.cards[0].title, '未归类 · 答辩');
});

test('scene locator uses confirmed box links, then membership, then manual names', () => {
  const entries = [{id: 'a'}, {id: 'b'}, {id: 'c'}];
  const name = {id: 'name', title: '竞赛', cardIds: []};
  const partial = {id: 'partial', title: '会务', cardIds: ['a']};
  const majority = {id: 'main', title: '项目', cardIds: ['b', 'c']};
  const linked = {id: 'auto', title: '改过标题', sourceTopic: '竞赛', cardIds: []};
  assert.equal(findTopicBox([name, partial, majority, linked], '竞赛', entries), linked);
  assert.equal(findTopicBox([name, partial, majority], '竞赛', entries), majority);
  assert.equal(findTopicBox([name], '竞赛', entries), name);
  assert.equal(findTopicBox([name], '课程', entries), null);
  assert.equal(findTopicBox([partial], null, entries), null);
  assert.equal(findTopicBox([linked], '竞赛', []), null);
  assert.equal(findTopicBox(undefined, '竞赛', entries), null);
});

test('scene camera target is consumed once and never persists into a second workspace visit', () => {
  assert.equal(takeCanvasBoxFocus(), null);
  requestCanvasBoxFocus('box-1');
  assert.equal(takeCanvasBoxFocus(), 'box-1');
  assert.equal(takeCanvasBoxFocus(), null);
});
