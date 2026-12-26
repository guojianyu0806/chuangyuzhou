import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createTelemetryState,
  recordTelemetryEvent,
  watchdogMetrics,
  RED_TEAM_PROBES,
  SANDBOX_LIMITS,
  formatBytes,
} from '../src/sandbox-xray-model.js';
import {
  buildLivingGalaxySignals,
  filterByHorizon,
  DDL_STYLE_OPTIONS,
  getDdlStyle,
  setDdlStyle,
} from '../src/topics-3d-living.js';
import { analyzeCosmosWeather } from '../src/cosmos-weather-model.js';
import * as THREE from '../src/vendor/three/three.module.js';
import { createGravityArcMesh, createDdlVisualizerMesh } from '../src/topics-3d-living-meshes.js';
import { cardsOverlap, ensureCanvas, resolveCanvasOverlaps } from '../src/canvas.js';
import { createCustomBlock } from '../src/custom-blocks-model.js';
import {
  createColliderState,
  assignColliderSlot,
  clearColliderSlot,
  pickBlindboxPair,
  synthesizeCollisionResults,
  buildCommitPayload,
} from '../src/dream-collider-model.js';

test('DEV-059 Sandbox X-Ray records heartbeats, payload bytes, and watchdog alerts', () => {
  let st = createTelemetryState(1000);
  st = recordTelemetryEvent(st, { type: 'started', payload: { ok: true } }, 1050);
  assert.equal(st.status, 'running');
  st = recordTelemetryEvent(st, { type: 'heartbeat', payload: { type: 'heartbeat' } }, 1550);
  assert.equal(st.heartbeatCount, 1);
  assert.ok(st.totalBytes > 0);
  assert.equal(formatBytes(2048), '2.0 KB');
  assert.equal(watchdogMetrics(st, 2000, SANDBOX_LIMITS.timeoutMs).health, 'ok');
  assert.equal(watchdogMetrics(st, 5150, SANDBOX_LIMITS.timeoutMs).health, 'danger');
  assert.equal(RED_TEAM_PROBES.length, 3);
});

test('DEV-059 3D Living Galaxy extracts cross-planet links, DDL signals, and validates DDL style preference', () => {
  assert.equal(DDL_STYLE_OPTIONS.length, 4);
  setDdlStyle('comet');
  assert.equal(getDdlStyle(), 'comet');
  setDdlStyle('invalid-style-name');
  assert.equal(getDdlStyle(), 'beacon');

  const groups = [
    { key: '国赛冲刺', label: '国赛冲刺', color: '#8b5cf6', cards: [{ id: 'competitions', title: '赛事中心' }, { id: 'sp-ex', title: '校园创作展筹备' }] },
    { key: '日常推进', label: '日常推进', color: '#06b6d4', cards: [{ id: 'tasks', title: '待办事项' }, { id: 'calendar', title: '日历日程' }] },
    { key: '课程学习', label: '课程学习', color: '#10b981', cards: [{ id: 'timetable', title: '学期课表' }, { id: 'courses', title: '课程空间' }] },
  ];
  const state = {
    tasks: [{ id: 't1', title: '录制演示视频', date: '2026-12-26', spaceId: 'sp-ex', done: false, archived: false }],
    competitions: {
      items: [{ id: 'c1', title: '第九届传智杯' }],
      milestones: [{ id: 'm1', competitionId: 'c1', title: '国赛提交截止', date: '2026-12-27', done: false, archived: false }],
      tasks: [],
    },
    timetable: { terms: [{ id: 'term1', entries: [{ id: 'e1', title: '操作系统', weekday: 3, courseId: 'cs1' }] }] },
  };
  const signals = buildLivingGalaxySignals(state, groups, '2026-12-25T10:00:00+08:00');
  assert.equal(signals.urgentPlanetCount, 2);
  assert.ok(signals.crossPlanetLinks.length >= 2);
  const urgentSlice = filterByHorizon(groups, signals, '72h');
  assert.equal(urgentSlice.activeGroupKeys.has('国赛冲刺'), true);
  assert.equal(urgentSlice.activeGroupKeys.has('课程学习'), false);
});

test('DEV-059 Cosmos Weather scans timetable/deadline collisions and protects fixed competition milestones', () => {
  const state = {
    timetable: {
      activeTermId: 't1',
      terms: [{
        id: 't1',
        weekOne: '2026-12-21',
        entries: [
          { id: 'e1', title: '人工智能导论', weekday: 6, startPeriod: 1, endPeriod: 2, weeks: [1] },
          { id: 'e2', title: '编译原理实验', weekday: 6, startPeriod: 3, endPeriod: 4, weeks: [1] },
          { id: 'e3', title: '软件工程实践', weekday: 6, startPeriod: 5, endPeriod: 6, weeks: [1] },
        ],
      }],
    },
    tasks: [
      { id: 'tk1', title: '打磨国赛技术文档', date: '2026-12-26', done: false },
      { id: 'tk2', title: '整理三条 Prompt 链', date: '2026-12-26', done: false },
    ],
    competitions: {
      milestones: [{ id: 'ms1', title: '国赛作品截止', date: '2026-12-26', done: false }],
      tasks: [{ id: 'ct1', title: '录制 1080p 演示视频', date: '2026-12-26', done: false }],
    },
    fitness: { records: [] },
    ledger: { monthlyBudget: 1000, entries: [{ type: 'expense', amount: 850 }] },
    captures: [{ id: 'cap1', createdAt: '2026-12-24T10:00:00.000Z' }],
  };
  const report = analyzeCosmosWeather(state, '2026-12-25T10:00:00+08:00');
  assert.equal(report.climate.code, 'overload');
  assert.ok(report.conflicts.some(c => c.id.startsWith('overload:')));
  assert.ok(report.reliefActions.length >= 2);
  assert.equal(report.reliefActions.some(a => a.id === 'ms1'), false);
});

test('DEV-059 Dream Idea Collider pairs cross-category thoughts and builds reviewable commit payload', () => {
  const items = [
    { id: 'i1', category: '学习灵感', text: '把星图和遗忘曲线结合做 3D 复习' },
    { id: 'i2', category: '备忘', text: '每天早上听 15 分钟英语播客克服拖延焦虑' },
    { id: 'i3', category: '消息摘录', text: '校园音乐节声音明信片创意' },
  ];
  const pair = pickBlindboxPair(items, [], () => 0);
  assert.ok(pair && pair.length === 2);
  assert.notEqual(pair[0].category, pair[1].category);

  let st = createColliderState();
  st = assignColliderSlot(st, items[0]);
  st = assignColliderSlot(st, items[1]);
  const results = synthesizeCollisionResults(st.slotA, st.slotB);
  assert.equal(results.length, 3);
  assert.deepEqual(results[0].provenance.sourceIds, ['i1', 'i2']);
  assert.equal(buildCommitPayload(results).length, 1);

  st = clearColliderSlot(st, 'A');
  assert.equal(st.slotA, null);
});

test('DEV-059 3D Living Galaxy volumetric gravity arc & DDL visualizers support theme switch, static reduce, and clean dispose', () => {
  const arc = createGravityArcMesh(THREE, 0x8b5cf6, 'light');
  const start = new THREE.Vector3(-4, 0, 2);
  const end = new THREE.Vector3(5, 0, -3);
  arc.update(start, end, 1.25, { highlighted: true, dimmed: false, reduce: false });
  assert.equal(arc.root.visible, true);
  arc.setTheme('dark');
  arc.update(start, end, 2.5, { highlighted: false, dimmed: true, reduce: true });
  arc.dispose();

  const ddl = createDdlVisualizerMesh(THREE, { colorHex: 0xf59e0b, urgencyRatio: 0.75, theme: 'light' });
  for (const style of ['beacon', 'arc', 'comet']) {
    ddl.update(1.4, style, true, false);
    assert.equal(ddl.root.visible, true);
  }
  ddl.update(1.4, 'off', true, false);
  assert.equal(ddl.root.visible, false);
  ddl.setTheme('dark');
  ddl.update(0, 'beacon', true, true);
  assert.equal(ddl.root.visible, true);
  ddl.dispose();
});

test('Freeform canvas anti-overlap separates stacked cards while keeping anchor card & organic feel', () => {
  // 1. Already separated cards must remain completely untouched
  const clean = [
    { id: 'a', x: 40, y: 40, w: 280, h: 220 },
    { id: 'b', x: 340, y: 56, w: 280, h: 220 },
  ];
  assert.deepEqual(resolveCanvasOverlaps(clean, { gap: 24, triggerGap: 0 }), []);
  assert.equal(clean[0].x, 40);
  assert.equal(clean[1].x, 340);

  // 2. Dropping an anchored card onto a neighbor pins the anchor and nudges the neighbor cleanly
  const anchored = [
    { id: 'moved', x: 200, y: 200, w: 300, h: 240 },
    { id: 'neighbor', x: 260, y: 220, w: 280, h: 220 },
  ];
  const movedIds = resolveCanvasOverlaps(anchored, { anchorId: 'moved', gap: 20, triggerGap: 0 });
  assert.deepEqual(movedIds, ['neighbor']);
  assert.deepEqual({ x: anchored[0].x, y: anchored[0].y }, { x: 200, y: 200 });
  assert.equal(cardsOverlap(anchored[0], anchored[1], 19), false);

  // 3. Severely piled cards + obstacle separate to zero overlaps
  const piled = Array.from({ length: 6 }, (_, i) => ({ id: `c${i}`, x: 40 + i * 6, y: 40 + i * 4, w: 280, h: 220 }));
  const obstacles = [{ x: 40, y: 40, w: 260, h: 200 }];
  resolveCanvasOverlaps(piled, { obstacles, gap: 20, triggerGap: 0, keepNonNegative: true });
  for (let i = 0; i < piled.length; i++) {
    assert.ok(piled[i].x >= 24 && piled[i].y >= 24);
    assert.equal(cardsOverlap(piled[i], obstacles[0], 0), false);
    for (let j = i + 1; j < piled.length; j++) {
      assert.equal(cardsOverlap(piled[i], piled[j], 0), false, `Residual overlap: ${piled[i].id} / ${piled[j].id}`);
    }
  }

  // 4. ensureCanvas places many mixed cards without overlapping
  const state = {
    spaces: Array.from({ length: 6 }, (_, i) => ({ id: `sp-${i}`, color: '#7950f2' })),
  };
  for (let i = 0; i < 4; i++) {
    createCustomBlock(state, { kind: 'note', title: `B${i}`, config: { text: `note ${i}` } }, { id: `block:b-${i}` });
  }
  ensureCanvas(state);
  const cards = state.canvas.cards;
  for (let i = 0; i < cards.length; i++) {
    for (let j = i + 1; j < cards.length; j++) {
      assert.equal(cardsOverlap(cards[i], cards[j], 0), false, `ensureCanvas overlap: ${cards[i].id} / ${cards[j].id}`);
    }
  }
});
