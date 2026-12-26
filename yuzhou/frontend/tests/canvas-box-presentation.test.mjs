import test from 'node:test';
import assert from 'node:assert/strict';
import { BOX_MODES } from '../src/canvas-topic-boxes.js';
import { layoutBoxCards } from '../src/canvas-box-layouts.js';
import { boxCardMetrics, boxCardFrom } from '../src/canvas-box-presentation.js';

test('the 860 × 540 grid sizes text, icons and spacing from each tile including its wider last row', () => {
  const { items } = layoutBoxCards({ mode:'grid', width:828, height:434, count:5 });
  const [first, last] = [items[0], items.at(-1)].map(({w,h}) => boxCardMetrics(w,h));
  const small = boxCardMetrics(180,112);
  for (const key of ['title','body','meta','icon','gap','padX','padY']) {
    assert.ok(first[key] > small[key], key);
    assert.ok(last[key] >= first[key], key);
  }
  assert.ok(first.title > 23 && last.title > 27);
  assert.ok(first.lines > small.lines);
});

test('all six modes reserve whole text lines, including narrow decks and wrapped project names', () => {
  for (const mode of BOX_MODES) {
    for (const [width,height] of [[288,158],[316,180],[392,270],[828,434],[1648,158],[288,1574],[1648,1574]]) {
      for (const count of [1,2,3,5,12,52]) {
        const {items,step} = layoutBoxCards({mode,width,height,count});
        for (const {w,h} of items) {
          for (const titleLength of [4,14,40]) {
            const m = boxCardMetrics(w,h,step,titleLength);
            assert.ok(m.title >= 14 && m.title > m.body && m.body > m.meta);
            assert.ok(Number.isInteger(m.lines) && m.lines >= 1);
            const heading = m.wrap ? m.title*2.54 : m.icon;
            const text = m.lines*m.body*1.46 + m.gap + (m.split ? 0 : m.meta*1.3 + m.gap);
            assert.ok(2 + 2*m.padY + heading + text <= h + .75, [mode,w,h,titleLength].join(' '));
          }
        }
      }
    }
  }
});

test('a shallow timeline moves status to the right and grows type continuously through the breakpoint', () => {
  assert.equal(boxCardMetrics(793,76.8).split,true);
  assert.ok(boxCardMetrics(793,76.8).title >= 23);
  assert.equal(boxCardMetrics(300,80).split,false);
  assert.equal(boxCardMetrics(240,200,200,20).wrap,true);
  for (let w=450; w<560; w++) {
    assert.ok(Math.abs(boxCardMetrics(w,92).title - boxCardMetrics(w+1,92).title) < .2);
  }
});

test('FLIP compensates for a resized and scrolled bed, retaining perspective and the card centre', () => {
  const pose = 'perspective(900px) rotateY(-48deg) scale(0.84)';
  const before = { w:400,h:300,x:72,y:56,transform:pose };
  const item = { w:200,h:150 };
  const from = boxCardFrom(before,item,{w:860,h:540,top:40},{w:430,h:270},8);
  assert.equal(from, 'translate3d(28px,-15px,0) scale(0.5,0.5) '+pose+' scale(2,2)');
});

test('an interrupted FLIP uses the on-screen matrix without doubling its translation', () => {
  const matrix = 'matrix(1, 0, 0, 1, 10, 40)';
  const before = { w:240,h:140,x:350,y:650,matrix };
  const bed = { w:860,h:540,top:8 };
  const from = boxCardFrom(before,{w:240,h:140},bed,bed,8);
  assert.equal(from,'translate3d(0px,0px,0) scale(1,1) '+matrix+' scale(1,1)');
});
