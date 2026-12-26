// Real HTTP/auth and SQLite persistence; the provider is always an offline fixture.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createWorkbenchServer} from '../server.mjs';
import {createHermesService} from '../hermes.mjs';

const STAMP='2026-09-21T04:00:00.000Z';
const baseState=()=>({schema:1,mode:'personal',profile:{name:'测试同学',major:'软件工程',provider:'deepseek'},courses:[],spaces:[],tasks:[],captures:[],english:{},calendar:{version:1,events:[]},ledger:{version:1,currency:'CNY',projects:[],entries:[]},aiRequests:[],aiDraft:{text:'',files:[],targetId:'auto'},updatedAt:STAMP});
const plan=actions=>({title:'工作台行动',summary:'按用户要求修改，等待审核。',destinationId:'workspace',reason:'本次用户明确要求。',warnings:[],actions});
const create=(entity,data,extra={})=>({entity,operation:'create',data,...extra});

async function fixture(t,runModel){
  const directory=await mkdtemp(join(tmpdir(),'universe-workspace-ai-'));
  const modelErrors=[];
  const app=await createWorkbenchServer({dataDir:directory,secureCookie:false,setupToken:'offline-workspace-setup',modelFactory:({dataDir,store})=>createHermesService({dataDir,store,engineAvailable:()=>true,runModel:async input=>{try{return await runModel(input);}catch(error){modelErrors.push(error);throw error;}}})});
  await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));
  const origin=`http://127.0.0.1:${app.server.address().port}`;
  let cookie='',csrf='';
  async function api(path,{method='GET',body,auth=true,omitCsrf=false}={}){
    const response=await fetch(origin+path,{method,headers:{...(body===undefined?{}:{'Content-Type':'application/json'}),...(auth&&cookie?{Cookie:cookie,...(omitCsrf?{}:{'X-CSRF-Token':csrf})}:{}),...(['POST','PUT','DELETE','PATCH'].includes(method)?{Origin:origin}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
    const setCookie=response.headers.get('set-cookie');if(setCookie)cookie=setCookie.split(';')[0];
    const value=await response.json();if(value.csrfToken)csrf=value.csrfToken;
    return {status:response.status,body:value};
  }
  t.after(async()=>{await app.close();assert.ok(directory.startsWith(join(tmpdir(),'universe-workspace-ai-')));await rm(directory,{recursive:true,force:true});});
  assert.equal((await api('/api/auth/setup',{method:'POST',body:{username:'test-workspace',password:'offline-test-password-only-2026',setupToken:'offline-workspace-setup'}})).status,201);
  assert.equal((await api('/api/model/config',{method:'PUT',body:{provider:'deepseek',model:'deepseek-flash',apiKey:'offline-test-key-no-provider-call'}})).status,200);
  app.store.saveWorkspace(0,baseState());
  const state=()=>app.store.getWorkspace().state;
  function change(fn){const current=app.store.getWorkspace();fn(current.state);app.store.saveWorkspace(current.revision,current.state);}
  function conversation(text,{targetId='auto',mutate}={}){
    const requestId=`test-request-${state().aiRequests.length+1}`,turnId=`${requestId}-turn`;
    change(state=>{mutate?.(state);state.aiRequests.push({id:requestId,text,targetId,files:[],status:'waiting_model',createdAt:STAMP,updatedAt:STAMP,conversation:{version:1,messages:[{id:turnId,role:'user',text,createdAt:STAMP}]}});});
    return {requestId,turnId,text,destinationId:targetId,kind:'conversation'};
  }
  async function start(input){const result=await api('/api/ai/jobs',{method:'POST',body:input});assert.equal(result.status,202,JSON.stringify(result.body));return result.body.job;}
  async function finish(job){
    for(let count=0;count<160;count++){
      const result=await api(`/api/ai/jobs/${job.id}`),value=result.body.job;
      if(['succeeded','failed'].includes(value.status)){if(modelErrors.length)throw modelErrors[0];return value;}
      await new Promise(resolve=>setTimeout(resolve,5));
    }
    assert.fail('Fixture AI job did not finish');
  }
  const confirm=job=>api(`/api/ai/jobs/${job.id}/confirm`,{method:'POST',body:{}});
  return {app,api,state,change,conversation,start,finish,confirm};
}

import {reviewSelection} from '../../frontend/src/action-review.js';
const actions=[create('task',{title:'录制演示视频',date:'2026-12-22'}),create('task',{title:'整理课件',date:'2026-12-23'})];
async function setup(t,items=actions){
  const f=await fixture(t,async()=>({reply:'请审核安排。',proposal:plan(items)}));
  const job=await f.finish(await f.start(f.conversation('帮我安排答辩预演。')));
  assert.equal(job.status,'succeeded',JSON.stringify(job.error));
  const choose=selection=>f.api('/api/ai/jobs/'+job.id+'/confirm-selection',{method:'POST',body:{selection}});
  return {...f,choose};
}
test('选择并改期，原案不变，重复提交不重复写入',async t=>{
 const f=await setup(t);
 assert.equal(f.state().tasks.length,0);
 const selected=[{index:0,date:'2026-12-21'}];
 for(let i=0;i<2;i++)assert.equal((await f.choose(selected)).status,200);
 const state=f.state();
 assert.deepEqual(state.tasks.map(x=>[x.title,x.date]),[['录制演示视频','2026-12-21']]);
 assert.equal(state.aiRequests[0].conversation.messages.at(-1).proposal.actions.length,2);
 assert.equal(state.aiRequests[0].receipt.items.length,1);
});
test('空选、越界、重复、换序、非法日期、夹带目标均拒绝且零写入',async t=>{
 const f=await setup(t);
 const original=f.state();
 for(const rows of [[],[{index:2}],[{index:0},{index:0}],[{index:1},{index:0}],[{index:1,date:'2026-02-30'}],[{index:1,id:'other'}],[{index:1,data:{title:'other'}}],null]){
  const r=await f.choose(rows);assert.equal(r.status,400,JSON.stringify(r.body));assert.deepEqual(f.state(),original);
 }
});
test('审核期间其他设备变更仍返回冲突',async t=>{
 const f=await setup(t);f.change(s=>s.profile.name='后续编辑');
 assert.equal((await f.choose([{index:0}])).status,409);assert.equal(f.state().tasks.length,0);
});
test('取消父级阻止子项，不能在不支持的操作上篡改日期',async t=>{
 const deps=[create('space',{title:'冲刺周'},{ref:'plan'}),create('task',{title:'排练',spaceId:'$plan'}),actions[1]];
 const f=await setup(t,deps);
 const draft=[{skip:true},{},{}];
 assert.deepEqual(reviewSelection(deps,draft).selection,[{index:2}]);
 draft[0].skip=false;assert.equal(reviewSelection(deps,draft).selection.length,3);
 assert.equal((await f.choose([{index:1}])).status,400);
 assert.equal((await f.choose([{index:0,date:'2026-12-21'}])).status,400);
 assert.equal(f.state().spaces.length,0);
 assert.equal((await f.choose([{index:2}])).status,200);
 assert.equal(f.state().tasks.length,1);assert.equal(f.state().spaces.length,0);
});
