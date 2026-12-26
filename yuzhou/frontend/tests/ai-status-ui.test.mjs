import assert from 'node:assert/strict';
import test from 'node:test';
import {
  chatThinkingModel,
  receiptItemMeta,
  renderChatThinking,
  renderTopicThinking,
  topicThinkingModel,
} from '../src/ai-status-ui.js';

const esc = s => String(s ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

test('chatThinkingModel maps job phases to 3 visible thinking stages', () => {
  assert.equal(chatThinkingModel(null, false), null);
  const checking = chatThinkingModel({ status: 'checking' }, false);
  assert.equal(checking.activeIndex, 0);
  assert.equal(checking.steps[0].state, 'active');
  assert.equal(checking.steps[1].state, 'pending');

  const querying = chatThinkingModel({ status: 'running', phase: 'querying' }, true);
  assert.equal(querying.activeIndex, 0);
  assert.equal(querying.badge, '检索上下文');

  const planning = chatThinkingModel({ status: 'running' }, true);
  assert.equal(planning.activeIndex, 1);
  assert.equal(planning.steps[0].state, 'done');
  assert.equal(planning.steps[1].state, 'active');

  const repairing = chatThinkingModel({ status: 'running', phase: 'repairing' }, true);
  assert.equal(repairing.activeIndex, 2);
  assert.equal(repairing.steps[0].state, 'done');
  assert.equal(repairing.steps[1].state, 'done');
  assert.equal(repairing.steps[2].state, 'active');

  const html = renderChatThinking({ status: 'running', phase: 'repairing' }, true, esc);
  assert.match(html, /ai-thinking-card/);
  assert.match(html, /校验白名单与格式/);
});

test('topicThinkingModel maps starting and pending states for AI topic grouping', () => {
  assert.equal(topicThinkingModel('ready', 3), null);
  const starting = topicThinkingModel('starting', 3);
  assert.equal(starting.activeIndex, 0);
  assert.match(starting.hint, /3 张/);

  const pending = topicThinkingModel('pending', 4);
  assert.equal(pending.activeIndex, 1);
  assert.equal(pending.steps[0].state, 'done');
  assert.equal(pending.steps[1].state, 'active');

  const html = renderTopicThinking('pending', 4, esc);
  assert.match(html, /wt-thinking-steps/);
  assert.match(html, /AI 推理主题聚类/);
});

test('receiptItemMeta resolves routes and date-change badges for action receipts', () => {
  const state = {
    spaces: [{ id: 'sp-1', title: '研发空间' }],
    courses: [{ id: 'co-1', title: '深度学习' }],
    competitions: { items: [{ id: 'cmp-1', title: '传智杯' }] },
    customBlocks: { items: [{ id: 'blk-1', spaceId: 'sp-1', title: '倒计时' }] },
  };

  const taskUpdate = receiptItemMeta(state, {
    collection: 'actions',
    snapshot: JSON.stringify({
      entity: 'task',
      operation: 'update',
      id: 't-1',
      before: { date: '2026-12-25' },
      after: { date: '2026-12-21' },
    }),
  });
  assert.deepEqual(taskUpdate.route, ['tasks']);
  assert.equal(taskUpdate.label, '查看待办');
  assert.equal(taskUpdate.dateBadge, '12-25 → 12-21');

  const compTask = receiptItemMeta(state, {
    collection: 'actions',
    snapshot: JSON.stringify({
      entity: 'competitionTask',
      operation: 'create',
      id: 'ct-1',
      containerId: 'cmp-1',
      before: null,
      after: { competitionId: 'cmp-1', date: '2026-12-26' },
    }),
  });
  assert.deepEqual(compTask.route, ['competitions', 'cmp-1']);
  assert.equal(compTask.dateBadge, '排期 12-26');

  const blockCreate = receiptItemMeta(state, {
    collection: 'actions',
    snapshot: JSON.stringify({
      entity: 'customBlock',
      operation: 'create',
      id: 'blk-1',
      before: null,
      after: { spaceId: 'sp-1' },
    }),
  });
  assert.deepEqual(blockCreate.route, ['block', 'blk-1']);
  assert.equal(blockCreate.label, '打开方块');

  const spaceNote = receiptItemMeta(state, {
    collection: 'actions',
    snapshot: JSON.stringify({
      entity: 'note',
      operation: 'create',
      id: 'n-1',
      containerId: 'space:sp-1',
      before: null,
      after: {},
    }),
  });
  assert.deepEqual(spaceNote.route, ['space', 'sp-1', 'notes']);
  assert.equal(spaceNote.label, '查看笔记');

  const legacyLedger = receiptItemMeta(state, {
    collection: 'ledgerEntries',
    containerId: 'ledger:proj-9',
  });
  assert.deepEqual(legacyLedger.route, ['ledger', 'proj-9']);
  assert.equal(legacyLedger.label, '查看账本');
});
