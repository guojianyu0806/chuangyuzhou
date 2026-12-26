import {isValidDate} from './ledger-model.js';
import {validateWorkspaceActions} from './workspace-actions.js';

// 只接受原行动序号和明确的任务日期。目标、类型、顺序和其他字段全部取自服务端原案。
export function canReschedule(action) {
  return ['task','competitionTask'].includes(action.entity) &&
    ['create','update'].includes(action.operation) && typeof action.data?.date === 'string';
}
export function reviewedProposal(proposal, selection) {
  if (!proposal?.actions || !Array.isArray(selection) || !selection.length || selection.length > proposal.actions.length)
    throw new Error('请至少选择一项有效操作。');
  let last = -1;
  const actions = selection.map(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item) ||
        Object.keys(item).some(key => !['index','date'].includes(key)) ||
        !Number.isSafeInteger(item.index) || item.index <= last || item.index >= proposal.actions.length)
      throw new Error('审核项顺序或编号异常，请重新审核。');
    last = item.index;
    const action = proposal.actions[last];
    if (!Object.hasOwn(item,'date')) return action;
    if (!canReschedule(action) || typeof item.date !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(item.date) || !isValidDate(item.date))
      throw new Error('请检查勾选项的任务日期。');
    return {...action,data:{...action.data,date:item.date}};
  });
  return {...proposal,actions:validateWorkspaceActions(actions)};
}

// 只解析和工作台执行器相同的引用字段。正文里的美元符号不代表依赖。
export function reviewSelection(actions, draft) {
  const refs = new Map(), blocked = new Map(), selection = [];
  actions.forEach((a,index) => {
    const fields = [a.id,a.containerId,...['projectId','spaceId','termId','courseId','activeTermId','targetContainerId','containerId'].map(k=>a.data?.[k])];
    const parent = fields.find(v=>typeof v==='string' && v.startsWith('$') && refs.has(v));
    if (parent) blocked.set(index,refs.get(parent));
    if (parent || draft[index].skip) {
      if (a.ref) refs.set('$'+a.ref,index);
      return;
    }
    const row={index};
    if (draft[index].date !== undefined && draft[index].date !== a.data.date) row.date=draft[index].date;
    selection.push(row);
  });
  return {blocked,selection};
}
