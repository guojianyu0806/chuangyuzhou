import {canReschedule,reviewedProposal,reviewSelection} from './action-review.js';
import {previewOrganizedContent} from './ai-organizer.js';

// 草稿仅存在当前页面，以任务编号和原案共同隔离。切换对话不互相覆盖。
export function createActionReview({state,esc,actionFields}) {
  const drafts = new Map();
  let current;
  function evaluate() {
    const {p,draft,id}=current;
    const {selection,blocked}=reviewSelection(p.actions,draft);
    const preview = new Map();
    let issue='';
    try {
      const rows=previewOrganizedContent(state,id,reviewedProposal(p,selection));
      rows.forEach((row,i)=>preview.set(selection[i].index,row));
    } catch(error) {issue=error.message || '请核对所选项的关联关系。';}
    return {selection,blocked,preview,issue};
  }

  function details(a,editable) {
    const fields=a.fields.filter(f=>!(editable && f.label==='日期') && !(f.label==='名称' && f.before===undefined));
    const body=actionFields({...a,fields});
    return body ? `<details open><summary>查看变更 · ${esc(a.destination)}</summary>${body}</details>` : '';
  }
  function html(req,p,rows,busy) {
    const job=req.conversation.pendingJobId;
    const key=JSON.stringify(p.actions);
    if (drafts.get(job)?.key!==key)
      drafts.set(job,{key,draft:p.actions.map(a=>({skip:false,date:canReschedule(a)?a.data.date:undefined}))});
    const {draft}=drafts.get(job);
    current={job,id:req.id,p,draft,rows,busy};
    return `<section class="ar-plan" aria-label="行动审核单">
      <header class="ar-head"><span class="ar-status">待审核 · 尚未执行</span><strong class="ar-count" aria-live="polite"></strong></header>
      <h3 class="ar-title">${esc(p.title)}</h3>
      <p class="ar-summary">${esc(p.summary)}</p>
      <div class="ar-guardrails" role="list" aria-label="意图控制与安全护栏"></div>
      ${p.reason?`<details class="ar-reason"><summary>方案依据</summary>${esc(p.reason)}</details>`:''}
      ${p.warnings.map(w=>`<p class="ar-alert">${esc(w)}</p>`).join('')}
      <div class="ar-items">${rows.map((a,i)=>`<article class="ar-item" data-row="${i}">
        <label class="ar-pick"><input type="checkbox" data-pick="${i}" aria-label="执行${esc(a.title)}">
          <span class="ar-type">${esc(a.type)}</span><strong class="ar-name">${esc(a.title)}</strong></label>
        ${canReschedule(p.actions[i])?`<div class="ar-diff"><span class="ar-old"></span><span class="ar-arrow" aria-hidden="true">→</span>
          <input type="date" data-date="${i}" value="${esc(draft[i].date)}" aria-label="${esc(a.title)}的新日期"></div>`:''}
        <div class="ar-extra"></div></article>`).join('')}</div>
      <div class="ar-note" role="status"></div>
      <footer class="ar-foot"><button class="btn" data-chat="revise">继续修改方案</button>
        <button class="btn primary" data-chat="confirm" disabled>确认执行</button></footer>
    </section>`;
  }
  function sync(root) {
    const host=root.querySelector('.ar-plan');
    if(!host)return;
    const {selection,blocked,preview,issue}=evaluate();
    const {draft,rows,busy,p}=current;
    const count=selection.length;
    host.querySelector('.ar-count').textContent=`已选 ${count} / ${rows.length}`;
    host.querySelectorAll('[data-row]').forEach((el,i)=>{
      const block=blocked.has(i),off=draft[i].skip||block;
      const a=preview.get(i)||rows[i];
      el.classList.toggle('is-off',off);
      el.classList.toggle('is-blocked',block);
      const box=el.querySelector('[data-pick]');
      box.checked=!off;box.disabled=block||busy;
      el.querySelector('.ar-name').textContent=a.title;
      const input=el.querySelector('[data-date]');
      if(input){
        input.disabled=off||busy;
        el.querySelector('.ar-old').textContent=a.before?.date || (a.before?'未排期':'新增');
        const changed=draft[i].date!==p.actions[i].data.date;
        el.classList.toggle('is-edited',changed&&!off);
        input.title=changed?'原建议 '+p.actions[i].data.date:'修改建议日期';
      }
      const extra=el.querySelector('.ar-extra');
      const open=extra.querySelector('details')?.open;
      extra.innerHTML=block?`依赖「${esc(rows[blocked.get(i)].title)}」，请先勾选上游操作。`:details(a,!!input);
      if(open===false && extra.querySelector('details'))extra.querySelector('details').open=false;
    });
    const changed=selection.filter(x=>x.date!==undefined).length;
    const skipped=rows.length-count;
    const guardrails=host.querySelector('.ar-guardrails');
    if(guardrails){
      const pills=[
        {tone:'ok',text:'白名单动作 ✓'},
        blocked.size?{tone:'warn',text:`依赖拦截 ${blocked.size} 项`}:{tone:'ok',text:'依赖链校验 ✓'},
        changed||skipped?{tone:'accent',text:`人工修订 ${changed?`改期 ${changed}`:''}${changed&&skipped?' · ':''}${skipped?`跳过 ${skipped}`:''}`}:{tone:'neutral',text:'支持逐项改期与跳过'},
        {tone:'ok',text:'原子快照可撤销 ✓'},
      ];
      guardrails.innerHTML=pills.map(item=>`<span class="ar-guard is-${item.tone}" role="listitem">${esc(item.text)}</span>`).join('');
    }
    const note=host.querySelector('.ar-note');
    note.classList.toggle('ar-alert',!!issue);
    note.textContent=issue || [changed?'手动改期 '+changed+' 项':'',rows.length-count?'跳过 '+(rows.length-count)+' 项':'','仅执行勾选项，确认前不会写入工作台。'].filter(Boolean).join(' · ');
    const btn=host.querySelector('[data-chat="confirm"]');
    btn.disabled=busy||!!issue;
    btn.textContent=busy?'正在执行…':'确认执行 '+count+' 项';
  }
  function change(e) {
    const t=e.target;
    if(!t.closest('.ar-plan')||!current||current.busy)return;
    if(t.hasAttribute('data-pick'))current.draft[Number(t.dataset.pick)].skip=!t.checked;
    else if(t.hasAttribute('data-date'))current.draft[Number(t.dataset.date)].date=t.value;
    else return;
    sync(e.currentTarget);
  }
  function selected(req){
    if(current?.job!==req.conversation.pendingJobId||current.id!==req.id||
        JSON.stringify(current.p.actions)!==JSON.stringify(req.conversation.proposal.actions))
      throw new Error('方案已更新，请重新审核。');
    const {selection,issue}=evaluate();
    if(issue)throw new Error(issue);
    return selection;
  }
  return {html,sync,change,selected};
}
