import test from 'node:test';
import assert from 'node:assert/strict';
import {createBoxDealer,dealPosition,traceDealPath} from '../src/canvas-box-deal.js';

test('dealing interpolates a bent path, reverses along it and ignores subpixel jitter at canvas zoom',()=>{
  const path=[];
  const move=(x,y)=>traceDealPath(path,{x,y},.5);
  move(0,0);move(2,1);move(200,0);move(200,100);
  assert.equal(path.length,3);
  assert.deepEqual(dealPosition(path,240),{x:200,y:40,angle:4});
  assert.deepEqual(dealPosition(path,80),{x:80,y:0,angle:6});
  move(198,36);
  assert.equal(path.at(-1).s,236);
  move(200,0);move(0,0);
  assert.deepEqual(path,[{x:0,y:0,s:0}]);
});

test('crossing a previous section of the path does not pull cards back to the box',()=>{
  const path=[];
  for(const [x,y] of [[0,0],[100,0],[100,100],[0,100],[0,0]])traceDealPath(path,{x,y});
  assert.equal(path.at(-1).s,400);
});

class Surface extends EventTarget {
  constructor(id){
    super();this.children=[];this.dataset=id?{boxCard:id}:{};
    this.style={setProperty(key,value){this[key]=value;}};
    this.classList=new Set();this.classList.remove=key=>this.classList.delete(key);
  }
  cloneNode(){return new Surface(this.dataset.boxCard);}
  append(node){node.parent=this;this.children.push(node);}
  remove(){this.parent.children.splice(this.parent.children.indexOf(this),1);}
  setAttribute(){} removeAttribute(){} focus(){}
  setPointerCapture(id){this.pointer=id;}
  hasPointerCapture(id){return this.pointer===id;}
  releasePointerCapture(){this.pointer=null;}
  closest(){return this;}
  querySelector(){return null;}
  querySelectorAll(){return this.children;}
  getBoundingClientRect(){return {left:0,top:0,width:220,height:140,bottom:140,right:220};}
}

// Real gesture controller, simulated viewport and clock. The tests never
// need a live workspace, timing sleeps, a GPU or a dependency on a DOM library.
function fixture(t,{reduced=false,touch=false,ids=['bottom','mid','top']}={}){
  const win=new EventTarget(),world=new Surface(),box=new Surface(),handle=new Surface();
  const bed=new Surface();
  Object.assign(bed,{scrollHeight:390,clientHeight:190,scrollTop:0});
  box.querySelector=selector=>selector==='.cb-bed'?bed:null;
  const opened=[],drops=[],frames=new Map();
  let clock=0,serial=0,zoom=.5,mutation;
  win.matchMedia=()=>({matches:reduced});
  t.mock.timers.enable({apis:['setTimeout']});
  t.mock.method(performance,'now',()=>clock);
  const globals={
    window:win,document:{createElement:()=>new Surface(),querySelector:()=>null},
    MutationObserver:class{constructor(fn){mutation=fn;}observe(){}disconnect(){mutation=null;}},
    getComputedStyle:()=>({getPropertyValue:()=>''}),
    requestAnimationFrame:fn=>{frames.set(++serial,fn);return serial;},
    cancelAnimationFrame:id=>frames.delete(id)
  };
  for(const [key,value] of Object.entries(globals)){
    const original=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{configurable:true,value});
    t.after(()=>{if(original)Object.defineProperty(globalThis,key,original);else delete globalThis[key];});
  }
  for(const id of ids)box.append(new Surface(id));
  const dealer=createBoxDealer({world,getBox:()=>box,toWorld:(x,y)=>({x:x/zoom,y:y/zoom}),getZoom:()=>zoom,
    openCard:id=>opened.push(id),onTarget:x=>x>420?'other':null,onExtract:(...args)=>drops.push(args)});
  t.after(()=>dealer.destroy());
  function tick(ms){
    clock+=ms;t.mock.timers.tick(ms);
    const jobs=[...frames.values()];frames.clear();
    for(const job of jobs)job(clock);
  }
  const begin=(fromHandle=false,keyboard=false)=>dealer.start({
    target:handle,type:keyboard?'click':'pointerdown',button:0,pointerId:2,clientX:80,clientY:60,
    pointerType:touch?'touch':'mouse',
    preventDefault(){},stopPropagation(){}
  },'source',fromHandle);
  const fire=(type,x=80,y=60,id=2)=>win.dispatchEvent(Object.assign(new Event(type),{pointerId:id,clientX:x,clientY:y}));
  const away=()=>box.children.filter(node=>node.classList.has('is-cb-away')).map(node=>node.dataset.boxCard);
  return {begin,fire,tick,away,opened,drops,world,box,dealer,frames,bed,mutate:()=>mutation(),zoom:v=>{zoom=v;}};
}

test('tap opens once, holding 750 ms then moving extracts one card, and cancellation never writes',t=>{
  const f=fixture(t);
  f.begin();f.fire('pointerup');assert.deepEqual(f.opened,['top']);
  f.begin();f.tick(750);
  assert.ok(f.box.children.at(-1).classList.has('is-cb-lifted'));
  f.fire('pointermove',350);f.tick(16);assert.deepEqual(f.away(),['top']);
  f.fire('pointerup',350);
  assert.deepEqual(f.drops,[['top',{x:700,y:120},null]]);
  f.begin();f.fire('pointermove',500);f.fire('pointerup',500);
  assert.equal(f.drops[1][2],'other');
  f.begin();f.fire('pointermove',510);f.fire('pointercancel');
  f.tick(5000);
  assert.equal(f.drops.length,2);assert.deepEqual(f.away(),[]);
  assert.equal(f.world.children.length,0);
});

test('long press starts the three second clock at the deal transition, not at pointerdown',t=>{
  const f=fixture(t);
  f.begin();f.tick(1250);f.fire('pointermove',300);f.tick(16);
  assert.deepEqual(f.away(),['mid','top']);
  f.fire('pointermove',110);f.tick(16);
  assert.deepEqual(f.away(),['top']);
  f.tick(2300);f.fire('pointerup',350);
  assert.equal(f.frames.size,1);
  f.tick(210);assert.deepEqual(f.away(),['top']);
  f.tick(1000);assert.deepEqual(f.away(),[]);
  assert.equal(f.world.children.length,0);assert.deepEqual(f.opened,[]);assert.deepEqual(f.drops,[]);
});

test('the handle starts immediately, preserves the base, pins at three seconds and recalls in reverse',t=>{
  const f=fixture(t);
  f.begin(true);f.fire('pointermove',330);f.tick(16);
  assert.deepEqual(f.away(),['mid','top']);
  f.fire('pointerup',330,60,3);assert.ok(f.dealer.busy());
  f.tick(2984);f.fire('pointerup',330);
  assert.equal(f.dealer.busy(),false);
  const [layer,hud]=f.world.children;
  assert.equal(layer.inert,false);assert.equal(layer.children.length,2);
  layer.children[1].dispatchEvent(new Event('click'));assert.deepEqual(f.opened,['mid']);
  hud.children[0].dispatchEvent(new Event('click'));
  f.tick(200);assert.deepEqual(f.away(),['top']);
  f.tick(1000);assert.equal(f.world.children.length,0);assert.deepEqual(f.away(),[]);
});

test('reduced motion recalls synchronously, keyboard use and teardown preserve the source',t=>{
  const f=fixture(t,{reduced:true});
  f.begin(true);f.fire('pointermove',260);f.fire('pointerup',260);
  assert.equal(f.frames.size,0);assert.deepEqual(f.away(),[]);
  f.begin(true,true);assert.ok(f.away().length>0);
  f.dealer.destroy();f.begin();f.tick(8000);
  assert.equal(f.world.children.length,0);assert.deepEqual(f.away(),[]);
});

test('the return starts at the tail and docks each card in reverse deal order',t=>{
  const f=fixture(t,{ids:['bottom','a','b','c','top']});
  const original=f.box.children.at(-1);
  original.style.setProperty('--cb-lines','7');original.style.width='1250px';
  original.append(new Surface());
  f.begin(true);f.fire('pointermove',430);f.tick(16);f.fire('pointerup',430);
  const hand=f.world.children[0].children;
  assert.deepEqual(hand.map(node=>node.dataset.dealtCard),['top','c','b','a']);
  assert.equal(hand[0].dataset.boxCard,undefined);
  assert.equal(hand[0].style.width,undefined);assert.equal(hand[0].style['--cb-lines'],undefined);
  assert.notEqual(hand[0].children[0],original.children[0]);
  const poses=hand.map(node=>node.style.transform);
  f.tick(15);
  assert.notEqual(hand[3].style.transform,poses[3]);
  assert.equal(hand[0].style.transform,poses[0]);
  f.tick(120);assert.deepEqual(f.away(),['b','c','top']);
  f.tick(70);assert.deepEqual(f.away(),['c','top']);
  f.tick(90);assert.deepEqual(f.away(),['top']);
  f.tick(90);assert.deepEqual(f.away(),[]);
  assert.equal(original.style.width,'1250px');
  assert.equal(f.frames.size,0);
});

test('a quick vertical touch scrolls an overflowing deck, intentional pickup and handle still work',t=>{
  const f=fixture(t,{touch:true});
  f.begin();f.fire('pointermove',80,20);f.fire('pointerup',80,20);
  assert.equal(f.bed.scrollTop,80);
  assert.deepEqual(f.drops,[]);assert.deepEqual(f.opened,[]);
  f.begin();f.tick(750);f.fire('pointermove',80,250);f.fire('pointerup',80,250);
  assert.deepEqual(f.drops,[['top',{x:160,y:500},null]]);
  f.begin(true);f.fire('pointermove',85,275);f.tick(16);
  assert.deepEqual(f.away(),['mid','top']);
  f.fire('pointercancel');assert.deepEqual(f.away(),[]);
});

test('geometry, theme changes and page exit cannot leave detached cards or stale callbacks',t=>{
  const f=fixture(t);
  f.begin(true);f.fire('pointermove',300);f.fire('pointerup',300);
  f.zoom(.7);f.tick(16);
  assert.equal(f.frames.size,0);assert.deepEqual(f.away(),[]);
  f.begin(true,true);assert.ok(f.away().length);f.mutate();
  assert.equal(f.world.children.length,0);assert.deepEqual(f.away(),[]);
  f.begin();f.tick(750);f.fire('pagehide');f.tick(4000);
  assert.equal(f.dealer.busy(),false);
  assert.equal(f.world.children.length,0);
  assert.deepEqual(f.drops,[]);assert.deepEqual(f.opened,[]);
});
