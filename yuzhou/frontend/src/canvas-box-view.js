import {BOX_MODES,BOX_LIMITS,TOPIC_BOX_WIDTH,TOPIC_BOX_HEIGHT} from './canvas-topic-boxes.js';
import {layoutBoxCards,hitBoxCard} from './canvas-box-layouts.js';
import {createBoxDealer} from './canvas-box-deal.js';
import {colorForTopic} from './workspace-topics-3d-model.js';
import {boxCardMetrics,boxCardFrom} from './canvas-box-presentation.js';
import {displayTopicTitle} from './topic-display.js';

const clamp=(n,min,max)=>Math.max(min,Math.min(n,max));
const forms={
  stack:['立体卡栈','卡栈','长按抽出或跟手铺牌','M3 9h18v12H3z M5 6h14M7 3h10'],
  wave:['波浪指针','波浪','拖动光标或滚动，逐张舒展','M4 3v18m4-17h12M8 8h9M8 12h14M8 16h9M8 20h12'],
  fan:['扇形手牌','扇形','滑过扇面，抽起任意一张','M7 20 2 6l7-2m2 16-1-17h7m-4 17 4-15 6 2-4 15z'],
  coverflow:['立体画廊','画廊','左右翻动，点侧牌移至中央','M7 4h10v16H7zM4 6 1 8v8l3 2M20 6l3 2v8l-3 2'],
  grid:['磁贴网格','磁贴','随宽度切换一至三列摘要','M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z'],
  timeline:['星轨脉络','星轨','按顺序浏览子项和进度','M6 5v14M4 5a2 2 0 1 0 4 0a2 2 0 1 0-4 0M12 5h9M12 12h6M12 19h9']
};
function glyph(mode){
  return `<svg width="16" height="16" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="${forms[mode][3]}"/></svg>`;
}

// Use the same geometry as the full-size deck, scaled to a miniature stage.
function thumbnail(mode){
  const tiled=mode==='grid'||mode==='timeline';
  const size={mode,width:mode==='grid'?480:360,height:tiled?264:215,count:mode==='grid'?4:3,focus:1,hover:-1};
  const {items,pointerY}=layoutBoxCards(size);
  const cards=items.map(({x,y,w,h,z,transform})=>
    `<i style="left:${x}px;top:${y}px;width:${w}px;height:${h}px;z-index:${z};transform:${transform}"></i>`).join('');
  return `<span class="cb-thumb" aria-hidden="true"><span style="width:${size.width}px;transform:translateX(-50%) scale(${tiled ? .21 : .26})">${cards}${mode==='wave'?`<b style="top:${pointerY}px"></b>`:''}</span></span>`;
}

export function boxLayoutDialog(ctx,box,save,manage){
  const {esc,modal,closeModal,icon}=ctx;
  let selected=box.layout||'stack',width=box.width??TOPIC_BOX_WIDTH,height=box.height??TOPIC_BOX_HEIGHT;
  const presets=[['紧凑',348,286],['标准',424,376],['宽幅',752,408],['长条',368,652]];
  modal({title:'排布形式',rememberDraft:false,submitLabel:'应用到此盒',
    body:`<section class="cb-picker">
      <div class="cb-picker-name">${icon('folder',18)}<strong>${esc(box.title)}</strong><button type="button" class="btn" data-box-manage>管理收纳盒</button></div>
      <div class="cb-modes">${BOX_MODES.map(mode=>`<button type="button" data-box-mode="${mode}" aria-pressed="${mode===selected}">${thumbnail(mode)}<strong>${glyph(mode)}${forms[mode][0]}</strong><small>${forms[mode][2]}</small></button>`).join('')}</div>
      <div class="cb-picker-size"><strong>快捷尺寸</strong><output>${width} × ${height}</output></div>
      <div class="cb-presets">${presets.map(([name,w,h],i)=>`<button type="button" data-box-size="${i}" aria-pressed="${w===width&&h===height}">${name}</button>`).join('')}</div>
    </section>`,
    onSubmit:()=>{if(!save({layout:selected,width,height,collapsed:false}))return false;closeModal();return false;}
  });
  const host=document.querySelector('#modal .cb-picker');
  host.onclick=event=>{
    const button=event.target.closest('button');
    if(!button)return;
    if(button.hasAttribute('data-box-manage')){manage();return;}
    if(button.dataset.boxMode)selected=button.dataset.boxMode;
    else {
      [,width,height]=presets[button.dataset.boxSize];
      host.querySelector('output').textContent=`${width} × ${height}`;
    }
    for(const item of button.parentNode.children)item.setAttribute('aria-pressed',String(item===button));
  };
}

export function boxMarkup(box,region,members,{esc,icon,resizeIcon}){
  const {id,title,collapsed}=box,mode=box.layout||'stack';
  const count=members.length;
  const cards=members.map(({id,raw,topic,symbol,summary,meta,progress},index)=>{
    const name=displayTopicTitle(raw,title,topic);
    const label=esc(name);
    const hint=mode==='stack'&&index===count-1?' · 长按抽出，继续按住铺牌':'';
    const attrs=`data-box-card="${esc(id)}" data-topic-box-member="${esc(box.id)}" data-index="${index}" title="${esc(raw+hint)}" aria-label="进入${label}"`;
    if(collapsed)return `<button type="button" class="cb-chip" ${attrs}>${symbol}<span>${label}</span></button>`;
    return `<button type="button" class="cb-card" ${attrs}>
      <span class="cb-card-line"><span class="cb-symbol">${symbol}</span><strong class="cb-card-title">${label}</strong>${icon('arrow-right',15)}</span>
      <span class="cb-summary">${esc(summary)}</span>
      <span class="cb-meta">${esc(meta)}${progress==null?'':`<span class="cb-meter"><i style="width:${clamp(progress,0,100)}%"></i></span>`}</span>
    </button>`;
  }).join('');
  const rail=mode==='wave'&&count?`<div class="cb-wave"><i></i><button type="button" role="slider" aria-orientation="vertical" aria-label="拖动波浪指针" aria-valuemin="1" aria-valuemax="${count}" data-cv="box-wave">${icon('chevron-right',16)}</button></div>`:'';
  const front=mode==='stack'&&count>1?`<button type="button" class="cb-deal" data-cv="box-deal" title="按住拖动铺牌，折返回收，满 3 秒松手保留">${glyph('fan')}铺牌</button>`:
    ['coverflow','wave'].includes(mode)&&count>1?`<span class="cb-pager"><button type="button" data-cv="box-prev" aria-label="上一张">${icon('arrow-left',16)}</button><span></span><button type="button" data-cv="box-next" aria-label="下一张">${icon('arrow-right',16)}</button></span>`:'';
  return `<div class="cv-topic-box" data-topic-box="${esc(id)}" data-layout="${mode}" ${collapsed?'data-collapsed':''}
    style="left:${region.x}px;top:${region.y}px;width:${region.w}px;height:${region.h}px;--cv-topic-color:${colorForTopic(box.sourceTopic??title)}">
    <div class="cv-topic-box-head">
      <div class="cb-tab">
        <button type="button" class="cv-topic-box-menu" data-cv="topic-box-menu" aria-label="管理${esc(title)}收纳盒" title="管理收纳盒">${icon('folder',19)}</button>
        <button type="button" class="cv-topic-box-drag" data-cv="topic-box-drag" aria-label="移动${esc(title)}收纳盒" title="${esc(title)} · 拖动或按方向键移动"><span class="cv-topic-box-title">${esc(title)}</span><span class="cv-topic-box-count">${count}</span></button>
      </div>
      <button type="button" class="cb-switch" data-cv="box-layout" title="排布形式 · ${forms[mode][0]}" aria-haspopup="dialog">${glyph(mode)}${forms[mode][1]}${icon('chevron-down',13)}</button>
      <button type="button" class="cv-topic-box-toggle" data-cv="topic-box-toggle" aria-expanded="${!collapsed}" aria-label="${collapsed?'展开':'折叠'}${esc(title)}">${icon('chevron-down',18)}</button>
    </div>
    ${collapsed?`<div class="cb-chips">${cards||'尚无卡片'}</div>`:
      `<div class="cb-bed"><div class="cb-field">${cards||`<button type="button" class="cv-topic-box-empty" data-cv="topic-box-menu">${icon('plus',23)}拖入卡片或点此选择</button>`}</div>${rail}</div>
       <div class="cb-front">${front}</div>
       <div class="cb-scroll" hidden>
         ${['up','down'].map((dir,i)=>`<button type="button" data-cv="box-${dir}" aria-label="${i?'下移':'上移'}查看卡片">${icon('chevron-down',16)}</button>`).join('')}
       </div>
       ${['x','y','xy'].map((axis,i)=>`<button type="button" class="cb-grip" data-axis="${axis}" data-cv="box-resize" aria-label="调整收纳盒${['宽度','高度','宽高'][i]}" title="拖动或按方向键调整尺寸">${i===2?resizeIcon:''}</button>`).join('')}
       <output class="cb-size" hidden></output>`}
  </div>`;
}

const axes={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]};
function sizeOf(deck,axis,x,y){
  const {minWidth,minHeight,maxWidth,maxHeight}=BOX_LIMITS;
  return {
    width:clamp(Math.round(deck.w+(axis.includes('x')?x:0)),minWidth,maxWidth),
    height:clamp(Math.round(deck.h+(axis.includes('y')?y:0)),minHeight,maxHeight)
  };
}

function setCardType(node,w,h,step){
  // Estimate just the line count. No per-frame text measurement or layout reads.
  if(node.titleUnits===undefined){
    const title=node.querySelector('.cb-card-title').textContent;
    node.titleUnits=Array.from(title).reduce((sum,ch)=>sum+(ch.charCodeAt(0)<128 ? .6 : 1),0);
  }
  const {split,wrap,...metrics}=boxCardMetrics(w,h,step,node.titleUnits);
  for(const [name,value] of Object.entries(metrics)){
    node.style.setProperty('--cb-'+name,name==='lines'?String(value):value+'px');
  }
  node.classList.toggle('cb-split',split);
  node.classList.toggle('cb-wrap',wrap);
  node.classList.toggle('is-cb-slim',w<225);
  node.classList.toggle('is-cb-compact',h<122||w<260||split);
}

/** Only the active box repaints. Geometry is local to the deck, never written to a member card. */
function paint(deck,width=deck.w,height=deck.h){
  const {mode,field,nodes,focus,hover,rail,pager}=deck;
  const layout=layoutBoxCards({mode,width:width-32,height:height-106,count:nodes.length,focus,hover});
  const previous=deck.layout;
  deck.layout=layout;
  field.style.height=layout.contentHeight+'px';
  deck.scroll.hidden=layout.contentHeight<=height-105;
  deck.el.classList.toggle('cb-overflow',!deck.scroll.hidden);
  layout.items.forEach(({x,y,w,h,z,transform,opacity},i)=>{
    const node=nodes[i];
    const last=previous?.items[i];
    if(!last||w!==last.w||h!==last.h||layout.step!==previous.step){
      node.style.width=w+'px';node.style.height=h+'px';
      setCardType(node,w,h,layout.step);
    }
    if(!last||x!==last.x||y!==last.y||last.transform!==transform){
      node.style.transform=`translate3d(${x}px,${y}px,0)${transform==='none'?'':' '+transform}`;
    }
    if(!last||last.z!==z)node.style.zIndex=z;
    if(!last||last.opacity!==opacity){node.style.opacity=opacity;node.inert=!opacity;}
    node.classList.toggle('is-cb-raised',i===hover);
    node.classList.toggle('is-cb-active',i===layout.activeIndex);
    if(mode==='wave'||mode==='coverflow'){
      node.classList.toggle('cb-trailing',i>layout.activeIndex);
      node.classList.toggle('cb-far',Math.abs(i-layout.activeIndex)>1);
      if(!previous||layout.activeIndex!==previous.activeIndex)node.tabIndex=i===layout.activeIndex?0:-1;
    }
    if(mode==='fan'){
      const next=layout.items[i+1];
      const front=!next||next.x<=x;
      node.classList.toggle('cb-under',!front&&i!==hover);
      if(!front&&(!last||last.x!==x||last.w!==w)){
        node.style.setProperty('--cb-reveal',Math.max(22,Math.min(w*.45,next.x-x))+'px');
      }
    }
  });
  if(rail){
    rail.style.setProperty('--pointer',layout.pointerY+'px');
    rail.querySelector('button').setAttribute('aria-valuenow',layout.activeIndex+1);
  }
  if(pager&&previous?.activeIndex!==layout.activeIndex){
    pager.querySelector('span').textContent=`${layout.activeIndex+1} / ${nodes.length}`;
    pager.firstElementChild.disabled=layout.activeIndex===0;
    pager.lastElementChild.disabled=layout.activeIndex===nodes.length-1;
  }
}
function schedule(deck){
  if(!deck.frame)deck.frame=requestAnimationFrame(()=>{
    deck.frame=0;
    const size=deck.preview;
    if(size){
      deck.el.style.width=size.width+'px';deck.el.style.height=size.height+'px';
      const output=deck.el.querySelector('.cb-size');
      output.hidden=false;output.textContent=size.width+' × '+size.height;
    }
    paint(deck,size?.width,size?.height);
  });
}

export function createBoxView({world,getZoom,toWorld,openCard,onExtract,onTarget,getBox,onResize}){
  const dealer=createBoxDealer({world,getZoom,toWorld,openCard,onExtract,onTarget,getBox});
  const decks=new Map(),positions=new Map();
  let drag=null;
  // Saving a box replaces the board DOM. Carry over geometry by card id, not
  // references to old buttons. Only explicit layout/preset changes play FLIP.
  const motion=matchMedia('(prefers-reduced-motion: reduce)');
  const flying=new Set();
  function settle(){
    for(const animation of flying)animation.cancel();
    flying.clear();
  }
  function animate(node,frames,duration,delay=0){
    if(motion.matches||!node?.animate)return;
    const anim=node.animate(frames,{duration,delay,easing:'cubic-bezier(.22,.86,.29,1.055)',fill:'backwards'});
    flying.add(anim);
    anim.onfinish=anim.oncancel=()=>flying.delete(anim);
  }
  function capture(id){
    const old=decks.get(id);
    if(!old||old.collapsed||motion.matches)return;
    const {w,h,mode}=old,top=old.bed.scrollTop;
    const previous={w,h,top};
    // Layout edits are discrete. Only take a computed-style snapshot if the
    // user changes direction mid-flight, never on a pointer or wheel frame.
    const transform=old.el.getAnimations?.().length&&getComputedStyle(old.el).transform;
    const scale=transform&&transform!=='none'?new DOMMatrixReadOnly(transform):null;
    const items=new Map(old.nodes.map((node,i)=>{
      const item=old.layout.items[i];
      if(!node.getAnimations?.().length)return [node.dataset.boxCard,item];
      const style=getComputedStyle(node);
      return [node.dataset.boxCard,{...item,matrix:style.transform==='none'?null:style.transform,opacity:Number(style.opacity)}];
    }));
    return ()=>{
      const deck=decks.get(id);
      if(!deck||deck.collapsed||mode===deck.mode&&w===deck.w&&h===deck.h)return;
      const scrollTop=deck.bed.scrollTop;
      if(w!==deck.w||h!==deck.h||scale){
        animate(deck.el,[{transform:`scale(${w*(scale?.a??1)/deck.w},${h*(scale?.d??1)/deck.h})`},{transform:'scale(1)'}],470);
      }
      let visible=0;
      deck.nodes.forEach((node,i)=>{
        const item=deck.layout.items[i],before=items.get(node.dataset.boxCard);
        if(!before)return;
        const wasVisible=before.opacity&&(before.matrix||before.y+before.h>=top&&before.y<top+h-106);
        const visibleNow=item.opacity&&item.y+item.h>=scrollTop&&item.y<scrollTop+deck.h-106;
        if(!visibleNow&&!wasVisible)return;
        const from=boxCardFrom(before,item,previous,deck,scrollTop);
        const to=node.style.transform;
        const delay=deck.mode==='fan'?Math.min(74,visible++*15):0;
        animate(node,[
          {transform:from,opacity:wasVisible?before.opacity:0},
          {transform:to,opacity:item.opacity}
        ],470,delay);
        if(visibleNow&&mode!==deck.mode){
          // Avoid stretching glyphs through a very wide-to-narrow change.
          const ratio=(item.w/item.h)/(before.w/before.h);
          if(ratio>1.6||ratio<.63){
            animate(node.querySelector('.cb-card-line'),[{opacity:.15},{opacity:1}],260,delay+40);
          }
        }
      });
    };
  }
  function receive(id,cardId,point){
    const deck=decks.get(id);
    if(!deck)return;
    const index=deck.nodes.findIndex(node=>node.dataset.boxCard===cardId);
    if(index>=0){
      if(deck.mode==='coverflow'||deck.mode==='wave'){
        deck.focus=index;paint(deck);
      }
      const {x,y,w,h}=deck.layout.items[index],node=deck.nodes[index];
      if(!deck.scroll.hidden)deck.bed.scrollTop=Math.max(0,y+h-(deck.h-106)+5);
      const px=point.x-parseFloat(deck.el.style.left)-16-x-w/2;
      const py=point.y-parseFloat(deck.el.style.top)-62-y-h/2+deck.bed.scrollTop;
      const dx=clamp(px*.28,-w*.25,w*.25),dy=clamp(py*.3,-h*.42,h*.42);
      const end=node.style.transform;
      animate(node,[
        {transform:`translate3d(${dx}px,${dy}px,0) ${end} scale(.83) rotate(${dx*.035}deg)`,opacity:.4},
        {transform:end,opacity:1}
      ],340);
    }else if(deck.chips)deck.chips.scrollLeft=deck.chips.scrollWidth;
    animate(deck.el.querySelector('.cb-tab'),[
      {transform:'translateY(0)'},{transform:'translateY(3px)',offset:.3},{transform:'translateY(0)'}
    ],310);
  }
  motion.addEventListener('change',settle);
  const deckFor=node=>decks.get(node.closest('[data-topic-box]')?.dataset.topicBox);
  function setFocus(deck,value,moveFocus=false){
    if(!deck.nodes.length)return;
    deck.focus=clamp(value,0,deck.nodes.length-1);
    if(moveFocus){
      paint(deck);
      deck.nodes[Math.round(deck.focus)]?.focus({preventScroll:true});
    }else schedule(deck);
  }
  function hover(deck,index){
    if(deck.hover===index)return;
    deck.hover=index;schedule(deck);
  }
  function indexAt(deck,event){
    const r=deck.field.getBoundingClientRect();
    return hitBoxCard(deck.layout,(event.clientX-r.left)/getZoom(),(event.clientY-r.top)/getZoom());
  }
  function over(event){
    if(flying.size||event.buttons||event.pointerType==='touch'||drag||dealer.busy())return;
    const deck=deckFor(event.target);
    if(deck&&!deck.collapsed&&['fan','stack'].includes(deck.mode))hover(deck,indexAt(deck,event));
  }
  function adjust(event){
    const {deck,axis,x,y,button}=drag;
    const zoom=getZoom(),dx=(event.clientX-x)/zoom,dy=(event.clientY-y)/zoom;
    if(axis){
      deck.preview=sizeOf(deck,axis,dx,dy);
      schedule(deck);
    }else if(button){
      const local=(event.clientY-deck.rail.getBoundingClientRect().top)/zoom;
      setFocus(deck,(local-18)/(deck.h-106-36)*(deck.nodes.length-1));
    }else if(drag.card){
      if(!drag.ghost&&!drag.scrolling&&Math.hypot(dx,dy)*zoom<7)return;
      if(!drag.ghost&&event.pointerType==='touch'&&!deck.scroll.hidden&&
        (drag.scrolling||Math.abs(dy)>Math.abs(dx)&&performance.now()-drag.started<350)){
        drag.scrolling=true;
        deck.bed.scrollTop=drag.initialScroll-dy;
        return;
      }
      if(!drag.ghost){
        const ghost=drag.ghost=document.createElement('div');
        ghost.className='cb-drag-ghost';
        ghost.textContent=drag.card.getAttribute('title');
        world.append(ghost);
        drag.card.classList.add('is-cb-away');
      }
      const p=toWorld(event.clientX,event.clientY);
      drag.ghost.style.transform=`translate(${p.x}px,${p.y}px) translate(-50%,-50%)`;
      drag.target=onTarget(event.clientX,event.clientY,deck.id);
    }
  }
  function finish(event){
    if(!drag||event&&event.pointerId!==drag.pointer)return;
    const done=event?.type==='pointerup',s=drag;
    if(done)adjust(event);
    const {deck,axis,button,card,ghost,pointer}=s;
    drag=null;
    s.events.abort();
    if(deck.el.hasPointerCapture(pointer))deck.el.releasePointerCapture(pointer);
    deck.el.classList.remove('cb-adjusting');
    if(axis){
      const size=deck.preview;
      deck.preview=null;
      deck.el.querySelector('.cb-size').hidden=true;
      if(done&&size&&(size.width!==deck.w||size.height!==deck.h)&&onResize(deck.id,size,axis))return;
      deck.el.style.width=deck.w+'px';deck.el.style.height=deck.h+'px';
      paint(deck);
    }else if(button){
      setFocus(deck,done?Math.round(deck.focus):s.original);
    }else if(ghost){
      ghost.remove();card.classList.remove('is-cb-away');onTarget(null);
      if(done&&s.target!==deck.id&&s.target!==undefined)onExtract(card.dataset.boxCard,toWorld(event.clientX,event.clientY),s.target);
    }else if(done&&card&&!s.scrolling)activate(deck,card);
  }
  function activate(deck,card){
    const index=Number(card.dataset.index);
    if(!deck.collapsed&&deck.mode==='coverflow'&&index!==deck.layout.activeIndex)setFocus(deck,index);
    else openCard(card.dataset.boxCard);
  }
  function begin(event){
    if(flying.size)settle();
    if(drag||dealer.busy())return true;
    if(event.target.closest('.cb-deal-layer'))return true;
    const deck=deckFor(event.target);
    if(!deck||event.button!==0||event.isPrimary===false)return false;
    const axis=event.target.closest('[data-axis]')?.dataset.axis;
    const button=event.target.closest('.cb-wave');
    const handle=event.target.closest('.cb-deal');
    let card=event.target.closest('.cb-card');
    if(deck.mode==='fan'||deck.mode==='stack'){
      if(event.target.closest('.cb-field'))card=deck.nodes[indexAt(deck,event)]||card;
      if(card?.classList.contains('is-cb-away'))return true;
      if(handle||deck.mode==='stack'&&card&&card===deck.nodes.at(-1)){
        dealer.start(event,deck.id,Boolean(handle));return true;
      }
    }
    if(!axis&&!button&&!card)return false;
    event.preventDefault();
    const events=new AbortController();
    drag={deck,button,axis,card,events,started:performance.now(),initialScroll:deck.bed.scrollTop,original:deck.focus,pointer:event.pointerId,x:event.clientX,y:event.clientY};
    deck.el.setPointerCapture(event.pointerId);
    const options={signal:events.signal};
    deck.el.addEventListener('pointermove',e=>{if(e.pointerId===drag.pointer)adjust(e);},options);
    for(const type of ['pointerup','pointercancel','lostpointercapture'])deck.el.addEventListener(type,finish,options);
    if(axis||button)deck.el.classList.add('cb-adjusting');
    if(button)adjust(event);
    return true;
  }
  function click(event){
    const deck=deckFor(event.target);
    if(!deck)return false;
    const card=event.target.closest('[data-box-card]');
    const action=event.target.closest('[data-cv]')?.dataset.cv;
    if(card){
      if(!event.detail||deck.collapsed)activate(deck,card);
    }else if(action==='box-deal'){
      if(!event.detail)dealer.start(event,deck.id,true);
    }else if(action==='box-up'||action==='box-down'){
      const {items,columns=1,rows,contentHeight}=deck.layout;
      if(deck.scroll.hidden)return true;
      const step=deck.mode==='fan'?contentHeight/rows:items[columns].y-items[0].y;
      deck.bed.scrollBy({top:step*(action==='box-up'?-1:1),behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
    }else if(action==='box-prev'||action==='box-next'){
      setFocus(deck,Math.round(deck.focus)+(action==='box-prev'?-1:1));
    }else return false;
    return true;
  }
  function wheel(event){
    if(flying.size)settle();
    if(drag||dealer.busy()){event.preventDefault();return true;}
    const deck=deckFor(event.target);
    if(!deck||event.ctrlKey||event.metaKey)return false;
    const delta=(Math.abs(event.deltaX)>Math.abs(event.deltaY)?event.deltaX:event.deltaY)*(event.deltaMode===1?18:event.deltaMode===2?120:1);
    if(deck.collapsed){
      if(deck.chips.scrollWidth<=deck.chips.clientWidth)return false;
      deck.chips.scrollLeft+=delta;
    }else if(['wave','coverflow'].includes(deck.mode)&&deck.nodes.length>1){
      if(deck.mode==='wave'){
        setFocus(deck,deck.focus+clamp(delta/100,-1.5,1.5));
      }else{
        if(performance.now()-deck.lastWheel>200)deck.delta=0;
        deck.lastWheel=performance.now();
        deck.delta+=delta;
        if(Math.abs(deck.delta)>=42){setFocus(deck,deck.focus+Math.sign(deck.delta));deck.delta=0;}
      }
    }else if(deck.bed.scrollHeight>deck.bed.clientHeight+1){
      hover(deck,-1);deck.bed.scrollTop+=delta;
    }else return false;
    event.preventDefault();return true;
  }
  function keydown(event){
    if(event.key==='Escape'&&drag){finish();return true;}
    const deck=deckFor(event.target);
    if(!deck)return false;
    const axis=event.target.dataset.axis,dir=axes[event.key];
    if(axis&&dir){
      const step=event.shiftKey?40:8;
      onResize(deck.id,sizeOf(deck,axis,dir[0]*step,dir[1]*step),axis);
    }else if(['wave','coverflow'].includes(deck.mode)&&!deck.collapsed&&deck.nodes.length&&
      (dir||['Home','End'].includes(event.key))){
      const next=dir?Math.round(deck.focus)+dir[0]+dir[1]:event.key==='Home'?0:deck.nodes.length-1;
      setFocus(deck,next,event.target.matches('.cb-card'));
    }else return false;
    event.preventDefault();return true;
  }
  function clear(){
    settle();finish();dealer.clear();
    positions.clear();
    for(const deck of decks.values()){
      cancelAnimationFrame(deck.frame);
      if(!deck.collapsed)positions.set(deck.id,{
        mode:deck.mode,focus:deck.focus,top:deck.bed.scrollTop,count:deck.nodes.length,
        atBottom:deck.bed.scrollTop+deck.bed.clientHeight>=deck.bed.scrollHeight-1
      });
    }
    decks.clear();
  }
  function refresh(){
    for(const el of world.querySelectorAll('[data-topic-box]')){
      const deck={el,id:el.dataset.topicBox,mode:el.dataset.layout,collapsed:el.hasAttribute('data-collapsed'),
        w:parseInt(el.style.width),h:parseInt(el.style.height),hover:-1,focus:0,frame:0,delta:0,
        scroll:el.querySelector('.cb-scroll'),bed:el.querySelector('.cb-bed'),field:el.querySelector('.cb-field'),chips:el.querySelector('.cb-chips'),
        nodes:[...el.querySelectorAll('.cb-card')],rail:el.querySelector('.cb-wave'),pager:el.querySelector('.cb-pager')};
      decks.set(deck.id,deck);
      if(deck.collapsed)continue;
      const last=positions.get(deck.id);
      const restore=last?.mode===deck.mode&&last.count===deck.nodes.length;
      if(['wave','coverflow'].includes(deck.mode))deck.focus=restore?last.focus:Math.floor(deck.nodes.length/2);
      paint(deck);
      if(deck.mode==='stack'&&(!restore||last.atBottom))deck.bed.scrollTop=deck.layout.contentHeight;
      else if(restore)deck.bed.scrollTop=last.top;
      if(['stack','fan'].includes(deck.mode)){
        deck.field.addEventListener('pointerleave',()=>hover(deck,-1));
        deck.field.addEventListener('focusin',event=>{if(event.target.matches('.cb-card'))hover(deck,Number(event.target.dataset.index));});
        deck.field.addEventListener('focusout',()=>hover(deck,-1));
      }
    }
  }
  world.addEventListener('pointermove',over);
  return {begin,click,keydown,wheel,refresh,clear,capture,receive,busy:()=>Boolean(drag)||dealer.busy(),
    cancel:()=>finish(),destroy(){clear();motion.removeEventListener('change',settle);dealer.destroy();world.removeEventListener('pointermove',over);}};
}
