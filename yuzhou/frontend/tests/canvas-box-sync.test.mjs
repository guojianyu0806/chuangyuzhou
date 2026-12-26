import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BOX_LIMITS, MAX_CANVAS_TOPIC_BOXES, layoutCanvasTopicBoxes, planTopicBoxes,
  setCanvasTopicBoxMembers, validateCanvasTopicBoxes
} from '../src/canvas-topic-boxes.js';

const uuid = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const box = (n, cardIds, extra = {}) => ({
  id: uuid(n), title: '竞赛', x: 36, y: 40, collapsed: false, cardIds, ...extra
});
const card = (id, x = 520) => ({id, x, y: 40, w: 340, h: 240});
const assignment = (id, topic) => ({id, topic, batchId: uuid(999)});
const intersects = (a, b) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

test('legacy boxes stay byte-shape compatible and six independent layouts accept integer size limits', () => {
  const legacy = box(1, ['a']);
  assert.deepEqual(validateCanvasTopicBoxes([legacy]), [legacy]);
  const modes = ['stack', 'wave', 'fan', 'coverflow', 'grid', 'timeline'];
  const boxes = modes.map((layout, i) => box(i, ['card-' + i, 'manual-' + i], {
    width: i % 2 ? BOX_LIMITS.minWidth : BOX_LIMITS.maxWidth,
    height: i % 2 ? BOX_LIMITS.maxHeight : BOX_LIMITS.minHeight,
    layout, sourceTopic: '项目' + i, managedIds: ['card-' + i]
  }));
  const checked = validateCanvasTopicBoxes(boxes);
  assert.deepEqual(checked, boxes);
  checked[0].cardIds.pop();
  checked[0].managedIds.pop();
  assert.deepEqual(boxes[0].cardIds, ['card-0', 'manual-0']);
  assert.deepEqual(boxes[0].managedIds, ['card-0']);
  const regions = layoutCanvasTopicBoxes([], boxes).regions;
  assert.deepEqual(regions.map(({w,h}) => [w,h]), boxes.map(({width,height}) => [width,height]));
});

test('optional box fields reject unknown modes, unsafe bounds and invalid ownership', () => {
  const invalid = [
    {layout: 'unknown'}, {layout: null}, {extra: 1}, {width: '420'}, {height: 310.5},
    {width: BOX_LIMITS.minWidth - 1}, {width: BOX_LIMITS.maxWidth + 1},
    {height: BOX_LIMITS.minHeight - 1}, {height: BOX_LIMITS.maxHeight + 1},
    {width: Infinity}, {height: NaN}, {sourceTopic: ' 竞赛'}, {sourceTopic: ''},
    {managedIds: ['a']}, {sourceTopic: '竞赛', managedIds: 'a'},
    {sourceTopic: '竞赛', managedIds: ['a','a']}, {sourceTopic: '竞赛', managedIds: ['other']}
  ];
  for (const values of invalid) {
    assert.throws(() => validateCanvasTopicBoxes([box(1, ['a','b'], values)]), JSON.stringify(values));
  }
});

test('52-card sync preview is immutable, avoids the existing box and loose cards, and repeats without changes', () => {
  const manual = box(500, ['fixed'], {layout: 'fan', width: 424, height: 350});
  const loose = [card('ai'), card('notes', 960)];
  const grouped = Array.from({length: 52}, (_,i) => card('demo-' + i));
  const cards = [...grouped, ...loose, card('fixed')];
  const assignments = grouped.map(({id},i) => assignment(id, '主题' + i % 12));
  assignments.push(assignment('ai', '忽略'), assignment('fixed', '主题1'), assignment('hidden', '未显示'));
  const before = structuredClone({cards, manual, assignments});
  let id = 1;
  const {next, changes} = planTopicBoxes(cards, [manual], assignments, () => uuid(id++));
  assert.deepEqual({cards, manual, assignments}, before);
  assert.deepEqual(next[0], manual);
  assert.equal(changes.length, 12);
  assert.ok(changes.every(change => change.created && !change.removed.length));
  assert.deepEqual(changes.flatMap(change => change.added).sort(), grouped.map(c => c.id).sort());
  const {regions} = layoutCanvasTopicBoxes(cards, next);
  for (const [index, region] of regions.entries()) {
    assert.ok(![...loose, ...regions.slice(0, index)].some(other => intersects(region, other)));
  }
  const repeat = planTopicBoxes(cards, next, assignments, () => assert.fail('no new box expected'));
  assert.deepEqual(repeat, {next, changes: []});
});

test('sync moves only visible managed cards, keeping manual entries, hidden cards and customized geometry', () => {
  const source = box(1, ['fixed','gone','move','undo'], {
    title: '自定义标题', sourceTopic: '竞赛', managedIds: ['gone','move','undo'],
    collapsed: true, layout: 'timeline', width: 352, height: 790
  });
  const target = box(2, [], {x: 890, title: '项目', sourceTopic: '项目'});
  const assignments = ['fixed','gone','move'].map(id => assignment(id, '项目'));
  assignments.push(assignment('undo', null));
  const visible = [card('fixed'), card('move'), card('undo')];
  const preview = planTopicBoxes(visible, [source, target], assignments);
  assert.deepEqual(preview.next, [
    {...source, cardIds: ['fixed','gone'], managedIds: ['gone']},
    {...target, cardIds: ['move'], managedIds: ['move']}
  ]);
  assert.deepEqual(preview.changes.map(({added,removed}) => ({added,removed})), [
    {added: [], removed: ['move','undo']}, {added: ['move'], removed: []}
  ]);
  const restored = planTopicBoxes([...visible, card('gone')], preview.next, assignments);
  assert.deepEqual(restored.next[0].cardIds, ['fixed']);
  assert.deepEqual(restored.next[1].managedIds, ['move','gone']);
});

test('manually moving a synced card to another box removes automatic ownership and keeps it there', () => {
  const first = box(1, ['a','hidden'], {sourceTopic: '竞赛', managedIds: ['a','hidden']});
  const second = box(2, ['b'], {sourceTopic: '生活', managedIds: ['b']});
  const moved = setCanvasTopicBoxMembers([first,second], second.id, ['b','a']);
  assert.deepEqual(moved[0].managedIds, ['hidden']);
  assert.deepEqual(moved[1].managedIds, ['b']);
  const preview = planTopicBoxes([card('a'),card('b')], moved, [assignment('a','竞赛'),assignment('b','生活')]);
  assert.deepEqual(preview, {next: moved, changes: []});
  assert.deepEqual(first.managedIds, ['a','hidden']);
});

test('box count overflow fails without modifying user boxes', () => {
  const boxes = Array.from({length: MAX_CANVAS_TOPIC_BOXES}, (_,i) => box(i, []));
  const before = structuredClone(boxes);
  assert.throws(() => planTopicBoxes([card('new')], boxes, [assignment('new','新增主题')]), /上限/);
  assert.deepEqual(boxes, before);
});
