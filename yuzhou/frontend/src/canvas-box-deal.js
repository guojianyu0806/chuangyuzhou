const LIFT_MS=750,DEAL_MS=1250,KEEP_MS=3000;
const clamp=(x,min,max)=>Math.max(min,Math.min(max,x));
const smooth=t=>t*t*(3-2*t);

/** Arc lengths, in canvas units. Reversing along a bend erases only the
 * retraced tail. Crossing an older part of the line must not teleport a card. */
export function traceDealPath(path,point,zoom=1){
  const last=path.at(-1);
  if(!last){path.push({...point,s:0});return;}
  const delta=Math.hypot(point.x-last.x,point.y-last.y);
  if(delta*zoom<1.5)return;
  const tolerance=Math.min(20/zoom,delta*.68);
  const prev=path.at(-2);
  const reverse=prev&&(point.x-last.x)*(last.x-prev.x)+(point.y-last.y)*(last.y-prev.y)<0;
  let back=null,error=tolerance;
  for(let i=path.length-1;reverse&&i>0&&last.s-path[i].s<delta*2+tolerance;i--){
    const a=path[i-1],b=path[i],dx=b.x-a.x,dy=b.y-a.y;
    const t=clamp(((point.x-a.x)*dx+(point.y-a.y)*dy)/(dx*dx+dy*dy),0,1);
    const s=a.s+t*(b.s-a.s);
    if(last.s-s<delta*.6||last.s-s>delta*1.6+tolerance)continue;
    const x=a.x+t*dx,y=a.y+t*dy,d=Math.hypot(point.x-x,point.y-y);
    if(d<error){back={i,x,y,s};error=d;}
  }
  if(back){
    path.length=back.i;
    if(back.s-path.at(-1).s>.01)path.push({x:back.x,y:back.y,s:back.s});
  }else path.push({...point,s:last.s+delta});
}

/** Linear interpolation by travelled distance, independent of event frequency. */
export function dealPosition(path,s){
  let lo=0,hi=path.length-1;
  if(!hi)return {...path[0],angle:0};
  while(hi-lo>1){
    const mid=(hi+lo)>>1;
    if(path[mid].s<s)lo=mid;else hi=mid;
  }
  const a=path[lo],b=path[hi],len=b.s-a.s,t=clamp((s-a.s)/len,0,1);
  const dx=b.x-a.x,dy=b.y-a.y;
  return {x:a.x+dx*t,y:a.y+dy*t,angle:(dx*6+dy*4)/len};
}

/** A spread is a temporary projection. No card coordinates or memberships
 * change unless a single lifted card is deliberately dropped outside its box. */
export function createBoxDealer({world,toWorld,getZoom,openCard,onExtract,onTarget,getBox}){
  const viewport=world.closest('.cv-viewport')||world;
  let active=null,destroyed=false;
  const reduced=()=>window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const busy=()=>!!active?.tracking;
  const element=(tag,name,parent)=>{
    const node=document.createElement(tag);
    node.className=name;parent.append(node);return node;
  };

  function stopTracking(s){
    clearTimeout(s.liftTimer);clearTimeout(s.dealTimer);clearTimeout(s.keepTimer);
    if(!s.tracking)return;
    s.tracking.abort();s.tracking=null;
    if(s.box.hasPointerCapture?.(s.pointer))s.box.releasePointerCapture(s.pointer);
    s.box.classList.remove('is-cb-dealing');
    s.top.classList.remove('is-cb-lifted');
    if(s.mode==='extract')onTarget(null);
    cancelAnimationFrame(s.frame);s.frame=0;
  }

  function clear(){
    const s=active;
    if(!s)return;
    active=null;
    stopTracking(s);
    cancelAnimationFrame(s.frame);
    s.events.abort();s.observer?.disconnect();
    for(const item of s.items){
      item.source.classList.remove('is-cb-away');
      item.source.classList.remove('is-cb-landing');
    }
    s.box.classList.remove('cb-spread');
    s.layer.remove();s.hud.remove();
  }

  function copyPalette(s){
    const style=getComputedStyle(s.box);
    for(const key of ['--cv-topic-color','--cb-ink','--cb-paper','--cb-muted','--cb-accent',
      '--cb-shadow','--cb-line','--cb-sheen','--cb-surface','--cb-side']){
      const value=style.getPropertyValue(key);
      s.layer.style.setProperty(key,value);
      s.hud.style.setProperty(key,value);
    }
  }

  function newCard(s,index){
    // Copy only the contents (including the progress meter). The source's
    // dimensions, type scale, transforms and box action hooks stay in the box.
    const source=s.cards[index],node=document.createElement('button');
    node.type='button';
    for(const child of source.children)node.append(child.cloneNode(true));
    node.className='cb-card cb-dealt';
    node.title=node.querySelector('.cb-card-title')?.textContent||'';
    node.setAttribute('aria-label',source.getAttribute?.('aria-label')||'进入'+node.title);
    node.dataset.dealtCard=source.dataset.boxCard;
    node.style.setProperty('--deal-order',s.cards.length-index);
    node.addEventListener('pointerdown',event=>event.stopPropagation());
    node.addEventListener('click',event=>{
      event.stopPropagation();
      if(s.mode==='pinned')openCard(source.dataset.boxCard);
    });
    s.layer.append(node);
    const item={node,source,origin:s.origins[index]};
    s.items.push(item);
    return item;
  }

  function position(s,item,distance,index,returnPhase=0){
    const {node,origin}=item,extract=s.mode==='extract';
    const point=extract?s.point:dealPosition(s.path,distance);
    const mix=extract?1:smooth(Math.min(1,distance/Math.min(54,s.step*.58)));
    // Follow position without a spring delay. Smooth only the local tangent,
    // so a noisy touchscreen or a sharp turn doesn't flip the card's tilt.
    let tilt=0,turn=0,lift=0;
    if(!s.still){
      if(extract){
        tilt=clamp((s.clientX-s.x)/95,-1,1);turn=3.5*tilt;
      }else{
        const a=dealPosition(s.path,distance-16),b=dealPosition(s.path,distance+16);
        const len=Math.max(1,Math.hypot(b.x-a.x,b.y-a.y));
        tilt=(b.x-a.x)/len;
        turn=tilt*5+(b.y-a.y)/len*3;
      }
      // Keep the title visible above a fingertip. The leading edge rises
      // slightly higher than the rest of the hand and settles as it lands.
      const arc=4*returnPhase*(1-returnPhase);
      lift=mix*((index?3:s.touch?24:9)+arc*11);
    }
    // Grabbing a wide card near the edge shouldn't snap its centre across
    // the screen. Ease out that initial grab offset, not the actual motion.
    const offset=extract?1-smooth(Math.min(1,Math.hypot(s.clientX-s.x,s.clientY-s.y)/84)):0;
    const left=origin.x+(point.x-origin.x)*mix-s.width/2+(origin.x-s.path[0].x)*offset;
    const top=origin.y+(point.y-origin.y)*mix-s.height/2-lift+(origin.y-s.path[0].y)*offset;
    const transform=`translate3d(${left}px,${top}px,0)`;
    node.style.transform=s.still?transform:
      transform+` perspective(880px) rotateZ(${turn*mix}deg) rotateX(${-lift*.23}deg) rotateY(${tilt*mix*4}deg) scale(${1+lift*.0016})`;
    node.style.opacity=.85+.15*mix;
  }

  function render(s,length,step){
    // The last (bottom) card stays in the box. The tip follows the finger
    // even after the entire hand has been dealt.
    const n=s.mode==='extract'?1:Math.min(s.cards.length-1,Math.ceil(length/step));
    // Measure each newly revealed source once, before any DOM writes.
    for(let i=s.origins.length;i<n;i++){
      const r=s.cards[i].getBoundingClientRect();
      s.origins.push(toWorld(r.left+r.width/2,clamp(r.top+r.height/2,s.bounds.top,s.bounds.bottom)));
    }
    for(let i=0;i<n;i++){
      const item=s.items[i]||newCard(s,i),{source,node}=item;
      if(i>=s.visible){source.classList.add('is-cb-away');node.hidden=false;}
      position(s,item,length-i*step,i);
    }
    for(let i=n;i<s.visible;i++){
      const {source,node}=s.items[i];
      source.classList.remove('is-cb-away');node.hidden=true;
    }
    s.visible=n;
  }

  function paint(s){
    if(active!==s)return;
    cancelAnimationFrame(s.frame);
    s.frame=0;
    const length=s.path.at(-1).s;
    s.step=Math.max(s.spacing,length/Math.max(1,s.cards.length-1));
    render(s,length,s.step);
    if(s.mode==='extract'){
      s.target=onTarget(s.clientX,s.clientY,s.boxId);
    }
  }

  function recall(s){
    if(s.mode==='returning')return;
    stopTracking(s);
    s.mode='returning';s.layer.inert=true;s.hud.hidden=true;
    s.layer.classList.remove('is-cb-pinned');
    s.box.classList.add('cb-spread');
    const length=s.path.at(-1).s,begin=performance.now();
    if(reduced()||!length){clear();return;}
    // Rewind each card along its exact segment of the recorded path. The
    // last dealt card starts first; each following card catches up in turn.
    const count=s.visible,duration=clamp(length*s.zoom*.75+count*15,350,1050);
    const stagger=Math.min(36,duration*.26/Math.max(1,count-1));
    function tick(time){
      if(active!==s)return;
      const elapsed=time-begin;
      if(s.box.isConnected===false||s.zoom!==getZoom()||elapsed>=duration){clear();return;}
      for(let i=s.visible-1;i>=0;i--){
        const order=count-i,delay=(order-1)*stagger;
        if(elapsed<delay)continue;
        const arrival=duration*(.12+.88*order/count);
        const phase=clamp((elapsed-delay)/(arrival-delay),0,1);
        const item=s.items[i];
        if(phase>=1){
          item.node.hidden=true;item.source.classList.remove('is-cb-away');
          item.source.classList.remove('is-cb-landing');s.visible--;
          continue;
        }
        const distance=(length-i*s.step)*(1-smooth(phase));
        position(s,item,distance,i,phase);
        if(phase>.72&&distance<40){
          // Briefly cross-fade to the real card to hide the size difference
          // between the airborne face and an unusually wide or tall source.
          item.source.classList.add('is-cb-landing');
          item.node.style.opacity=Math.min((1-phase)/.28,distance/40);
        }
      }
      s.frame=requestAnimationFrame(tick);
    }
    s.frame=requestAnimationFrame(tick);
  }

  function pin(s){
    s.box.classList.add('cb-spread');
    s.mode='pinned';s.layer.inert=false;
    s.hud.classList.remove('is-cb-counting');
    s.hud.textContent='';
    const button=element('button','cb-deal-return',s.hud);
    button.type='button';button.title='收回铺牌（Esc）';
    button.textContent=`收回 ${s.visible} 张`;
    button.addEventListener('pointerdown',e=>e.stopPropagation());
    button.addEventListener('click',e=>{e.stopPropagation();s.handle?.focus({preventScroll:true});recall(s);});
    s.layer.classList.add('is-cb-pinned');
    if(s.keyboard)button.focus({preventScroll:true});
  }

  function beginDeal(s){
    if(active!==s)return;
    s.mode='deal';s.began=performance.now();
    s.hud.hidden=false;s.hud.textContent='沿轨迹铺牌 · 松手收回';
    s.hud.style.setProperty('--deal-duration',KEEP_MS+'ms');
    s.hud.classList.add('is-cb-counting');
    s.keepTimer=setTimeout(()=>{
      s.hud.textContent='松手保留 · 折返收回';
      s.hud.classList.add('is-cb-keep');
    },KEEP_MS);
  }

  // Non-drag activation of the handle, including keyboard and switch input.
  function fanFromHandle(s){
    const bounds=viewport.getBoundingClientRect(),r=s.box.getBoundingClientRect();
    const center=r.left+r.width/2,right=bounds.right-center,left=center-bounds.left;
    const reach=Math.min((s.cards.length-1)*s.spacing,Math.max(s.spacing,(Math.max(right,left)-s.width*s.zoom/2)/s.zoom));
    const point=s.path[0];
    traceDealPath(s.path,{x:point.x+reach*(right>=left?1:-1),y:point.y},s.zoom);
  }

  function sample(s,event){
    s.clientX=event.clientX;s.clientY=event.clientY;
    s.point=toWorld(event.clientX,event.clientY);
    if(s.mode==='deal'){
      traceDealPath(s.path,s.point,s.zoom);
      if(s.path.length>1)s.traced=true;
    }else if(s.mode!=='extract'){
      const dx=event.clientX-s.x,dy=event.clientY-s.y;
      if(s.mode!=='scroll'&&Math.hypot(dx,dy)<=(s.touch?11:8))return;
      clearTimeout(s.liftTimer);clearTimeout(s.dealTimer);
      if(s.mode==='scroll'||s.touch&&s.bed&&performance.now()-s.started<350&&
        Math.abs(dy)>Math.abs(dx)&&s.bed.scrollHeight>s.bed.clientHeight+1){
        s.mode='scroll';s.bed.scrollTop=s.initialScroll-dy/s.zoom;return;
      }
      s.mode='extract';s.hud.hidden=false;s.hud.textContent='拖到桌面或另一个收纳盒';
    }
  }

  function finish(s,event){
    sample(s,event);
    const mode=s.mode,held=performance.now()-s.began;
    if(mode==='deal'&&s.handle&&held<300&&!s.traced)fanFromHandle(s);
    if(mode==='extract'||mode==='deal')paint(s);
    stopTracking(s);
    if(mode==='deal'&&s.visible){
      if(held>=KEEP_MS)pin(s);else recall(s);
      return;
    }
    clear();
    if(mode==='press')openCard(s.top.dataset.boxCard);
    if(mode==='extract'){
      const r=s.box.getBoundingClientRect();
      const inside=event.clientX>=r.left&&event.clientX<=r.right&&event.clientY>=r.top&&event.clientY<=r.bottom;
      if(s.target!==s.boxId&&(s.target||!inside)&&s.target!==undefined)onExtract(s.top.dataset.boxCard,s.point,s.target);
    }
  }

  function start(event,boxId,fromHandle=false){
    const keyboard=fromHandle&&event.type==='click'&&!event.detail;
    if(destroyed||busy()||(!keyboard&&(event.button!==0||event.isPrimary===false)))return;
    const box=getBox(boxId);
    if(!box)return;
    const cards=[...box.querySelectorAll('.cb-card[data-box-card]')].reverse();
    if(!cards.length||(fromHandle&&cards.length<2))return;
    event.preventDefault();event.stopPropagation();
    clear();
    const top=cards[0],r=top.getBoundingClientRect(),zoom=getZoom();
    const bed=box.querySelector('.cb-bed'),bounds=(bed||box).getBoundingClientRect();
    const origin=toWorld(r.left+r.width/2,clamp(r.top+r.height/2,bounds.top,bounds.bottom));
    const width=clamp(r.width/zoom,200,276),height=Math.round(width*.56);
    const s=active={box,boxId,top,cards,origins:[origin],bounds,zoom,width,height,spacing:width*.47,
      pointer:event.pointerId,x:event.clientX,y:event.clientY,mode:'press',keyboard,
      touch:event.pointerType==='touch',bed,initialScroll:bed?.scrollTop,started:performance.now(),
      handle:fromHandle?event.target.closest('button'):null,still:reduced(),
      path:[],items:[],visible:0,events:new AbortController(),
      layer:element('div','cb-deal-layer',world),hud:element('div','cb-deal-hud',viewport)};
    s.hud.hidden=true;s.hud.setAttribute('role','status');
    s.layer.inert=true;
    s.layer.style.setProperty('--deal-width',width+'px');s.layer.style.setProperty('--deal-height',height+'px');
    copyPalette(s);
    const options={signal:s.events.signal};
    const invalidate=()=>{if(active===s)clear();};
    // A cached origin is valid only for this geometry. Never finish a return
    // into a replaced/resized box or leave a stale, detached themed replica.
    s.observer=new MutationObserver(invalidate);
    s.observer.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
    s.observer.observe(box,{attributes:true,attributeFilter:['style','data-layout','data-collapsed']});
    window.addEventListener('resize',invalidate,options);
    window.addEventListener('pagehide',invalidate,options);
    window.matchMedia('(prefers-reduced-motion: reduce)').addEventListener?.('change',invalidate,options);
    bed?.addEventListener('scroll',()=>{if(s.mode!=='scroll')invalidate();},options);
    traceDealPath(s.path,keyboard?origin:toWorld(s.x,s.y),zoom);
    window.addEventListener('keydown',e=>{
      if(e.key!=='Escape'||document.querySelector('dialog[open]'))return;
      e.preventDefault();e.stopPropagation();
      if(s.mode==='pinned'){s.handle?.focus({preventScroll:true});recall(s);}else clear();
    },{capture:true,signal:s.events.signal});

    if(keyboard){
      fanFromHandle(s);
      s.mode='deal';paint(s);pin(s);return;
    }

    s.tracking=new AbortController();
    const capture={capture:true,signal:s.tracking.signal};
    const track=(type,fn)=>window.addEventListener(type,e=>{
      if(e.pointerId!==s.pointer)return;
      e.stopPropagation();fn(e);
    },capture);
    track('pointermove',e=>{
      for(const point of e.getCoalescedEvents?.()||[])sample(s,point);
      sample(s,e);
      if(!s.frame&&(s.mode==='deal'||s.mode==='extract'))s.frame=requestAnimationFrame(()=>paint(s));
    });
    track('pointerup',e=>finish(s,e));
    track('pointercancel',clear);
    track('lostpointercapture',e=>{if(e.target===s.box)clear();});
    window.addEventListener('blur',clear,capture);
    box.addEventListener('contextmenu',e=>e.preventDefault(),capture);
    box.setPointerCapture(event.pointerId);
    box.classList.add('is-cb-dealing');
    if(fromHandle){beginDeal(s);return;}
    s.liftTimer=setTimeout(()=>{
      s.mode='lift';top.classList.add('is-cb-lifted');
      s.hud.hidden=false;s.hud.textContent=cards.length>1?'移动抽出 · 继续按住铺牌':'移动抽出';
    },LIFT_MS);
    if(cards.length>1)s.dealTimer=setTimeout(()=>beginDeal(s),DEAL_MS);
  }

  return {start,clear,busy,destroy(){destroyed=true;clear();}};
}
