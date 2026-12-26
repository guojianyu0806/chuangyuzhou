import test from 'node:test';
import assert from 'node:assert/strict';
import { hitBoxCard, layoutBoxCards } from '../src/canvas-box-layouts.js';
import { stackWave } from '../src/card-layouts.js';
import { BOX_MODES } from '../src/canvas-topic-boxes.js';

const box = (mode, options = {}) =>
  layoutBoxCards({ mode, width: 390, height: 270, count: 5, focus: 2, ...options });
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-7, a + ' ≈ ' + b);

test('box layouts keep per-box item order and produce finite geometry even when empty or resized', () => {
  for (const mode of BOX_MODES) {
    assert.deepEqual(box(mode, { count: 0 }).items, []);
    for (const [width, height] of [[280,146], [1600,146], [280,1600], [1600,1600], [NaN,Infinity]]) {
      for (const count of [1,2,3,4,6,12,52]) {
        const input = Object.freeze({ mode, width, height, count, focus: Infinity });
        const layout = layoutBoxCards(input);
        assert.equal(layout.items.length, count);
        assert.ok(Number.isFinite(layout.contentHeight));
        if (Number.isFinite(height)) assert.ok(layout.contentHeight >= height);
        for (const { x, y, w, h, z, transform, opacity } of layout.items) {
          assert.ok([x,y,w,h,z,opacity].every(Number.isFinite));
          assert.ok(w > 0 && h > 0 && opacity >= 0 && opacity <= 1);
          assert.doesNotMatch(transform, /NaN|Infinity/);
        }
      }
    }
  }
});

test('stack exposes each title, keeps its last card on top and has stable hover targets', () => {
  const count = 12;
  const layout = box('stack', { count });
  assert.ok(layout.contentHeight > 270);
  assert.equal(layout.activeIndex, count - 1);
  for (const [index, item] of layout.items.entries()) {
    if (index > 0) assert.ok(item.y - layout.items[index-1].y >= 38);
    assert.ok(item.y + item.h <= layout.contentHeight);
    const hovered = box('stack', { count, hover: index });
    assert.ok(hovered.items[index].y < item.y);
    assert.ok(hovered.items[index].z > layout.items.at(-1).z);
    assert.equal(hitBoxCard(layout, 190, item.y + 15), index);
    assert.equal(hitBoxCard(hovered, 190, item.y + 15), index);
    if (index < count - 1) assert.equal(hitBoxCard(hovered, 190, item.y + 50), index + 1);
  }
});

test('box wave uses the canvas Gaussian and keeps a continuous rail across index boundaries', () => {
  const layout = box('wave');
  const primary = layout.items[2], neighbor = layout.items[3];
  assert.equal(primary.transform, 'rotate(0deg) scale(1)');
  assert.ok(primary.x > neighbor.x && primary.z > neighbor.z);
  const step = (270 - primary.h - 8) / 4;
  const { offset, rotate, scale } = stackWave(1, primary.h, step);
  near(neighbor.y - primary.y, step + offset);
  assert.equal(neighbor.transform, 'rotate(' + rotate + 'deg) scale(' + scale + ')');
  near(layout.pointerY, 135);
  near(box('wave', { focus: -1 }).pointerY, 18);
  near(box('wave', { focus: 12 }).pointerY, 252);
  for (const focus of [0,.49,.51,1,1.8,50.8,51]) {
    const state = box('wave', { count: 52, focus, height: 146 });
    const current = state.items[state.activeIndex];
    assert.ok(current.y >= 0 && current.y + current.h <= 146);
    assert.ok(current.x >= 32);
  }
  const before = box('wave', { focus: 1.499999 }), after = box('wave', { focus: 1.500001 });
  assert.notEqual(before.activeIndex, after.activeIndex);
  for (let i = 0; i < 5; i++) assert.ok(Math.abs(before.items[i].y - after.items[i].y) < .001);
});

test('fan follows a symmetric arc, stretches horizontally and lifts cards without moving their hit regions', () => {
  const layout = box('fan'), wider = box('fan', { width: 640 });
  const [first,,middle,,last] = layout.items;
  near(first.y, last.y);
  assert.ok(middle.y < first.y);
  assert.ok(wider.items.at(-1).x - wider.items[0].x > last.x - first.x);
  const raised = box('fan', { hover: 0 });
  assert.equal(raised.items[0].transform, 'rotate(0rad)');
  assert.ok(raised.items[0].y < first.y && raised.items[0].z > last.z);
  for (let y = 0; y < 270; y += 15) for (let x = 0; x < 390; x += 12) {
    assert.equal(hitBoxCard(layout, x, y), hitBoxCard(raised, x, y));
  }
});

test('narrow fan exposes all members on additional, vertically scrollable arcs', () => {
  const layout = box('fan', { width: 280, height: 146, count: 20 });
  assert.ok(layout.rows > 1 && layout.contentHeight > 146);
  const reached = new Set();
  for (let y = 0; y < layout.contentHeight; y += 8) for (let x = 0; x < 280; x += 8) {
    const index = hitBoxCard(layout, x, y);
    if (index !== -1) reached.add(index);
  }
  assert.equal(reached.size, 20);
});

test('CoverFlow faces the selected card forward and leaves both tilted neighbors exposed', () => {
  const layout = box('coverflow', { count: 12, focus: 4 });
  const [left, center, right] = layout.items.slice(3, 6);
  assert.ok(left.x < center.x && right.x > center.x);
  assert.ok(left.z < center.z && right.z < center.z);
  assert.match(left.transform, /rotateY\(48deg\)/);
  assert.match(center.transform, /rotateY\(0deg\) scale\(1\)/);
  assert.match(right.transform, /rotateY\(-48deg\)/);
  near(center.x + center.w / 2, 195);
  assert.equal(layout.items[0].opacity, 0);
  assert.equal(box('coverflow', { focus: 100 }).activeIndex, 4);
});

test('grid switches between one, two and three columns and timeline reserves a node gutter', () => {
  for (const [width, columns] of [[280,1],[490,2],[700,3],[1600,3]]) {
    const grid = box('grid', { width });
    assert.equal(grid.columns, columns);
    assert.ok(grid.items[columns].y > grid.items[0].y + grid.items[0].h);
    assert.ok(grid.items[columns - 1].x + grid.items[columns - 1].w < width);
  }
  const timeline = box('timeline', { width: 700, height: 680 });
  assert.equal(timeline.columns, 1);
  assert.ok(timeline.items.every(item => item.x >= 30));
  assert.ok(timeline.items.at(-1).y + timeline.items.at(-1).h <= timeline.contentHeight);
});

test('one card fills each layout at both extremes of the resize handles', () => {
  for (const mode of BOX_MODES) {
    for (const [width, height] of [[288,158], [828,434], [1648,158], [288,1574], [1648,1574]]) {
      const layout = box(mode, { count: 1, width, height });
      const [item] = layout.items;
      assert.equal(layout.contentHeight, height);
      assert.ok(item.w >= width - 42 && item.h >= height * .9, mode);
      assert.ok(item.x > 0 && item.x + item.w < width && item.y > 0 && item.y + item.h < height);
      if (mode === 'stack') near(layout.step, item.h);
    }
  }
});

test('stack reports its actual title spacing, fills tall faces, and lifts well above the next title', () => {
  for (const count of [2,3,4,5,6,7]) {
    const options = { width: 828, height: 434, count };
    const { items, contentHeight, step } = box('stack', options);
    near(contentHeight, 434);
    assert.ok(step >= 54 && step <= 62);
    near(items[1].y - items[0].y, step);
    near(items.at(-1).y + items.at(-1).h, contentHeight - 6);
    const lifted = box('stack', { ...options, hover: 1 });
    assert.ok(items[1].y - lifted.items[1].y >= 30);
    assert.equal(hitBoxCard(lifted, 90, items[1].y + 12), 1);
  }
  const tall = box('stack', { count: 3, height: 1574 });
  assert.ok(tall.step > 90 && tall.items[0].h > 1200);
  near(box('stack', { count: 5 }).contentHeight, 270);
});

test('a partial grid row shares all available width and both tile modes fill a tall box', () => {
  for (const mode of ['grid', 'timeline']) {
    for (const count of [2,4,5,7,8]) {
      const { items, columns } = box(mode, { count, width: 828, height: 1574 });
      for (let i = 0; i < count; i += columns) {
        const row = items.slice(i, i + columns);
        near(row[0].x, mode === 'timeline' ? 30 : 5);
        near(row.at(-1).x + row.at(-1).w, 828 - 5);
        for (const item of row) near(item.w, row[0].w);
      }
      near(items.at(-1).y + items.at(-1).h, 1574 - 5);
    }
  }
});

test('fan reaches the box edges and keeps every rotated title corner selectable', () => {
  for (const [width, height] of [[288,158],[390,270],[828,434],[1648,158],[288,1574],[1648,1574]]) {
    for (const count of [2,3,6,12,52]) {
      const layout = box('fan', { width, height, count });
      const raised = box('fan', { width, height, count, hover: 1 });
      let left = width, right = 0, bottom = 0;
      for (const [i, item] of layout.items.entries()) {
        const { x, y, w, h, rest } = item;
        const c = Math.cos(rest.radians), s = Math.sin(rest.radians);
        const cx = x + w / 2, cy = y + h / 2;
        const halfX = (w * c + h * Math.abs(s)) / 2, halfY = (h * c + w * Math.abs(s)) / 2;
        left = Math.min(left, cx - halfX);
        right = Math.max(right, cx + halfX);
        bottom = Math.max(bottom, cy + halfY);
        assert.ok(cy - halfY > 0);
        const px = cx + (9 - w / 2) * c - (20 - h / 2) * s;
        const py = cy + (9 - w / 2) * s + (20 - h / 2) * c;
        assert.equal(hitBoxCard(layout, px, py), i);
        assert.equal(hitBoxCard(raised, px, py), i);
      }
      near(left, 6);
      near(right, width - 6);
      near(bottom, layout.contentHeight - 6);
    }
  }
  const large = { width: 828, height: 434 };
  assert.ok(box('fan', large).items[2].y - box('fan', { ...large, hover: 2 }).items[2].y > 32);
});

test('CoverFlow releases a missing side at both endpoints and keeps the opposite wing visible', () => {
  for (const width of [288, 828, 1648]) {
    const dimensions = { width, height: 820 };
    const first = box('coverflow', { ...dimensions, focus: 0 }).items;
    const last = box('coverflow', { ...dimensions, focus: 4 }).items;
    near(first[0].x, 6);
    near(last[4].x + last[4].w, width - 6);
    assert.ok(first[0].w > width * .68 && first[0].h > 740);
    assert.ok(first[1].x + first[1].w / 2 > first[0].x + first[0].w);
    assert.ok(last[3].x + last[3].w / 2 < last[4].x);
  }
});

test('tall wave with two cards spans the whole rail at either endpoint', () => {
  for (const focus of [0, 1]) {
    const { items } = box('wave', { count: 2, height: 1574, focus });
    assert.ok(items[0].y < 20 && items[1].y + items[1].h > 1554);
    assert.ok(items[focus].h > 900);
    assert.equal(items[focus].transform, 'rotate(0deg) scale(1)');
  }
});
