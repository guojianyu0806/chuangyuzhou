import {isTopicBatchId,normalizeTopicName,TOPIC_ASSIGNMENT_LIMIT} from './workspace-topics-model.js';

export const MAX_CANVAS_TOPIC_BOXES=128;
export const TOPIC_BOX_WIDTH=424;
export const TOPIC_BOX_HEIGHT=376;
export const BOX_LIMITS={minWidth:320,minHeight:264,maxWidth:1680,maxHeight:1680};
export const BOX_MODES=['stack','wave','fan','coverflow','grid','timeline'];
export const TOPIC_BOX_HEADER=72;
const optional=['width','height','layout','sourceTopic','managedIds'];
const fields=['id','title','x','y','collapsed','cardIds'];
const invalid=()=>{throw new Error('画布收纳盒数据格式不正确。');};

export function isCanvasTopicBoxCardId(value){
  return typeof value==='string'&&value.length<=512&&Boolean(value.trim())&&
    !['ai','__proto__','constructor','prototype'].includes(value)&&!/[\u0000-\u001f]/.test(value);
}

export function validateCanvasTopicBoxes(value){
  if(!Array.isArray(value)||value.length>MAX_CANVAS_TOPIC_BOXES)invalid();
  const boxIds=new Set(),members=new Set();
  return value.map(box=>{
    if(!box||typeof box!=='object'||Array.isArray(box)||Object.keys(box).some(key=>!fields.includes(key)&&!optional.includes(key))||
      fields.some(key=>!Object.hasOwn(box,key))||!isTopicBatchId(box.id)||boxIds.has(box.id))invalid();
    const {id,title,x,y,collapsed,cardIds}=box;
    if(![x,y].every(n=>Number.isFinite(n)&&Math.abs(n)<=100000)||
      typeof collapsed!=='boolean'||!Array.isArray(cardIds)||cardIds.length>TOPIC_ASSIGNMENT_LIMIT)invalid();
    if(normalizeTopicName(title)!==title)invalid();
    boxIds.add(id);
    for(const cardId of cardIds){
      if(!isCanvasTopicBoxCardId(cardId)||members.has(cardId))invalid();
      members.add(cardId);
      if(members.size>TOPIC_ASSIGNMENT_LIMIT)invalid();
    }
    // Preserve absent fields for legacy backup equality and undo snapshots.
    const result={id,title,x,y,collapsed,cardIds:[...cardIds]};
    for(const key of ['width','height']){
      if(!Object.hasOwn(box,key))continue;
      const n=box[key],suffix=key==='width'?'Width':'Height';
      if(!Number.isInteger(n)||n<BOX_LIMITS['min'+suffix]||n>BOX_LIMITS['max'+suffix])invalid();
      result[key]=n;
    }
    if(Object.hasOwn(box,'layout')){
      if(!BOX_MODES.includes(box.layout))invalid();
      result.layout=box.layout;
    }
    if(Object.hasOwn(box,'sourceTopic')){
      if(normalizeTopicName(box.sourceTopic)!==box.sourceTopic)invalid();
      result.sourceTopic=box.sourceTopic;
    }
    if(Object.hasOwn(box,'managedIds')){
      const ids=box.managedIds,own=new Set(cardIds);
      if(!result.sourceTopic||!Array.isArray(ids)||ids.length>cardIds.length||
        ids.some(id=>!own.has(id))||new Set(ids).size!==ids.length)invalid();
      result.managedIds=[...ids];
    }
    return result;
  });
}

/** Compute the cards' display positions. Loose card geometry stays authoritative. */
export function layoutCanvasTopicBoxes(cards,boxes){
  const byId=new Map(cards.map(card=>[card.id,card]));
  const memberships=new Map(),positions=new Map();
  const regions=boxes.map(box=>{
    const members=box.cardIds.map(id=>byId.get(id)).filter(Boolean);
    for(const card of members)memberships.set(card.id,box.id);
    const w=box.width??TOPIC_BOX_WIDTH,h=box.collapsed?112:box.height??TOPIC_BOX_HEIGHT;
    // Keep the public projection for older consumers. The visual deck is inside its own region.
    if(!box.collapsed)members.forEach((card,index)=>positions.set(card.id,{
      x:box.x+16,y:box.y+TOPIC_BOX_HEADER+index*Math.min(46,(h-160)/Math.max(1,members.length-1))
    }));
    return {id:box.id,x:box.x,y:box.y,w,h,count:members.length};
  });
  return {regions,memberships,positions,cards:cards.filter(card=>!memberships.has(card.id)||positions.has(card.id))};
}

/** Assign only the selected cards to a box, removing their old memberships. */
export function setCanvasTopicBoxMembers(boxes,boxId,cardIds){
  if(!boxes.some(box=>box.id===boxId))return boxes;
  const selected=new Set(cardIds);
  return boxes.map(box=>{
    const ids=box.id===boxId?[...selected]:box.cardIds.filter(id=>!selected.has(id));
    const result={...box,cardIds:ids};
    if(box.managedIds){
      const kept=new Set(ids);
      result.managedIds=box.managedIds.filter(id=>kept.has(id));
    }
    return result;
  });
}

/** Preview from confirmed assignments only. Manual membership always wins, even inside a synced box. */
export function planTopicBoxes(cards,boxes,assignments,makeId=()=>crypto.randomUUID()){
  const topics=new Map(assignments.map(({id,topic})=>[id,topic]));
  const visible=new Set(cards.map(({id})=>id));
  const owners=new Map(),targets=new Map();
  const next=boxes.map(box=>{
    const managed=new Set(box.managedIds);
    // A hidden card retains its old membership until it can be seen and reviewed.
    const keep=box.cardIds.filter(id=>!managed.has(id)||!visible.has(id)||topics.get(id)===box.sourceTopic);
    const copy={...box,cardIds:keep};
    if(box.managedIds)copy.managedIds=keep.filter(id=>managed.has(id));
    for(const id of keep)owners.set(id,box.id);
    if(box.sourceTopic&&!targets.has(box.sourceTopic))targets.set(box.sourceTopic,copy);
    return copy;
  });
  for(const {id} of cards){
    const topic=topics.get(id);
    if(!topic||!isCanvasTopicBoxCardId(id)||owners.has(id))continue;
    let box=targets.get(topic);
    if(!box){
      if(next.length>=MAX_CANVAS_TOPIC_BOXES)throw new Error('收纳盒数量将超过上限，请先合并或移除空盒。');
      box={id:makeId(),title:topic,x:0,y:0,collapsed:false,cardIds:[],sourceTopic:topic,managedIds:[]};
      next.push(box);
      targets.set(topic,box);
    }
    box.cardIds.push(id);
    (box.managedIds??=[]).push(id);
    owners.set(id,box.id);
  }
  // Pack new boxes around existing objects. Never shift a hand-placed object.
  const added=next.slice(boxes.length);
  const occupied=[...cards.filter(({id})=>!owners.has(id)),...layoutCanvasTopicBoxes(cards,boxes).regions];
  const columns=Math.max(3,Math.ceil(Math.sqrt(added.length*1.3)));
  let slot=0;
  for(const box of added){
    box.height=Math.min(568,Math.max(284,246+box.cardIds.length*45));
    for(;;){
      box.x=36+slot%columns*(TOPIC_BOX_WIDTH+40);
      box.y=40+Math.floor(slot/columns)*56;
      slot++;
      if(box.y>100000)throw new Error('画布没有足够的连续空间。');
      if(!occupied.some(r=>r.x<box.x+TOPIC_BOX_WIDTH+24&&r.x+r.w+24>box.x&&
        r.y<box.y+box.height+24&&r.y+r.h+24>box.y))break;
    }
    occupied.push({...box,w:TOPIC_BOX_WIDTH,h:box.height});
  }
  const changes=[];
  next.forEach((box,i)=>{
    const old=new Set(boxes[i]?.cardIds),current=new Set(box.cardIds);
    const added=box.cardIds.filter(id=>!old.has(id)),removed=[...old].filter(id=>!current.has(id));
    if(added.length||removed.length)changes.push({id:box.id,title:box.title,created:!boxes[i],added,removed});
  });
  return {next:validateCanvasTopicBoxes(next),changes};
}
