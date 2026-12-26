import {icon} from './icons.js';
import {escapeHTML as esc} from './services.js';
import {buildTopicScene} from './workspace-topics-3d-model.js';
import {createAntigravityThreeAdapter} from './workspace-topics-3d-antigravity.js';
import {findTopicBox, sceneCardTitle} from './topic-display.js';
import {buildLivingGalaxySignals, filterByHorizon} from './topics-3d-living.js';

const ALL_KEY = '__all__';

export const topicSceneMarkup = `
  <section class="wt3d" id="wt-3d-view" aria-labelledby="wt-3d-title" hidden>
    <header class="wt3d-head">
      <div class="wt3d-head-copy">
        <h2 id="wt-3d-title">三维主题图</h2>
        <p>点星球查看卡片与跨模块关联，拖动切换视角。DDL 提示样式可在「偏好与连接」中自由切换。</p>
      </div>
      <div class="wt3d-living-tools" data-scene-living-tools hidden>
        <button type="button" class="btn compact" data-scene-links aria-pressed="true">✦ 引力连线</button>
        <div class="wt3d-horizon-switch" role="group" aria-label="时间焦点窗口">
          <button type="button" data-scene-horizon="all" aria-pressed="true">全部星域</button>
          <button type="button" data-scene-horizon="72h" aria-pressed="false">72h 紧急</button>
          <button type="button" data-scene-horizon="7d" aria-pressed="false">本周</button>
          <button type="button" data-scene-horizon="14d" aria-pressed="false">未来14天</button>
        </div>
      </div>
    </header>
    <div class="wt3d-preview-bar" data-scene-preview-bar hidden></div>
    <div class="wt3d-layout">
      <div class="wt3d-stage">
        <div class="wt3d-controls" role="group" aria-label="三维视角">
          <button type="button" data-camera="left" aria-label="向左旋转" title="向左旋转">${icon('arrow-left',16)}</button>
          <button type="button" data-camera="right" aria-label="向右旋转" title="向右旋转">${icon('arrow-right',16)}</button>
          <button type="button" data-camera="in" aria-label="放大" title="放大">${icon('plus',16)}</button>
          <button type="button" data-camera="out" aria-label="缩小" title="缩小"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="1.7" aria-hidden="true"><path d="M5 12H19"/></svg></button>
          <button type="button" data-camera="reset" aria-label="重置视角" title="重置视角">${icon('refresh',16)}</button>
        </div>
        <p class="wt3d-fallback" role="status" hidden></p>
      </div>
      <aside class="wt3d-side" aria-label="主题和卡片">
        <div class="wt3d-groups" role="group" aria-label="可查看的主题"></div>
        <div class="wt3d-living-panel" data-scene-living-panel hidden></div>
        <div class="wt3d-card-list"></div>
      </aside>
    </div>
  </section>`;

export function mountTopicScene({page, preferences, kinds, paint}) {
  const panel = page.querySelector('.wt3d');
  const toggle = page.querySelector('.wt3d-toggle');
  const list = page.querySelector('.wt-content');
  const stage = panel.querySelector('.wt3d-stage');
  const controls = panel.querySelector('.wt3d-controls');
  const fallback = panel.querySelector('.wt3d-fallback');
  const groupsHost = panel.querySelector('.wt3d-groups');
  const cardsHost = panel.querySelector('.wt3d-card-list');
  const previewBar = panel.querySelector('[data-scene-preview-bar]');
  const livingTools = panel.querySelector('[data-scene-living-tools]');
  const livingPanel = panel.querySelector('[data-scene-living-panel]');

  let topics = [];
  let searching = false;
  let meta = {appearances: new Map(), selected: new Set(), review: null, locked: false, workspace: null};
  let groups = [];
  let signals = null;
  let showLinks = true;
  let horizon = 'all';
  let adapter = null;
  let unavailableMessage = '';
  let previewReview = null;
  let compareMode = 'preview'; // 'preview' | 'current'
  let lastPreviewCards = new Map();

  function showStatus(message) {
    adapter?.setHidden(Boolean(message));
    controls.hidden = Boolean(message);
    fallback.textContent = message;
    fallback.hidden = !message;
  }

  function effectiveGroups() {
    const review = meta.review?.status === 'ready' ? meta.review : null;
    if (!review) {
      compareMode = 'preview';
      return {list: buildTopicScene(topics).filter(group => group.count), previewCards: new Map(), summary: null};
    }
    const reviewMap = new Map((review.cards || []).map(card => [card.id, card]));
    const bucket = new Map();
    const previewCards = new Map();
    let movedCount = 0;
    const targetTopics = new Set();
    for (const [currentTopic, entries] of topics) {
      for (const card of entries) {
        const draft = reviewMap.get(card.id);
        const proposed = draft && !draft.skip && draft.topic?.trim() ? draft.topic.trim() : currentTopic;
        const isProposed = Boolean(draft && !draft.skip && draft.topic?.trim() && proposed !== currentTopic);
        if (isProposed) {
          movedCount += 1;
          targetTopics.add(proposed);
        }
        if (draft) previewCards.set(card.id, {reason: draft.reason || '', proposed, currentTopic, isProposed});
        const bucketTopic = compareMode === 'current' ? currentTopic : proposed;
        if (!bucket.has(bucketTopic)) bucket.set(bucketTopic, []);
        bucket.get(bucketTopic).push(card);
      }
    }
    const ordered = [...bucket].sort(([a], [b]) => a === null ? 1 : b === null ? -1 : a.localeCompare(b, 'zh-CN'));
    return {
      list: buildTopicScene(ordered).filter(group => group.count),
      previewCards: compareMode === 'current' ? new Map() : previewCards,
      summary: {movedCount, topicCount: targetTopics.size, totalDraft: reviewMap.size}
    };
  }

  function ensureAdapter() {
    if (adapter || unavailableMessage) return adapter;
    adapter = createAntigravityThreeAdapter({
      stage,
      kinds,
      onActivate: select,
      onUnavailable(message) {
        unavailableMessage = message || '三维画面暂不可用，仍可通过主题打开卡片。';
        showStatus(unavailableMessage);
      }
    });
    if (!adapter && !unavailableMessage) {
      unavailableMessage = '三维画面暂不可用，仍可通过主题打开卡片。';
    }
    return adapter;
  }

  function drawSide() {
    const active = preferences.activeKey ? groups.find(group => group.key === preferences.activeKey) : null;
    for (const button of groupsHost.querySelectorAll('.wt3d-group')) {
      const key = button.dataset.sceneGroup;
      const pressed = active ? key === active.key : key === ALL_KEY;
      button.setAttribute('aria-pressed', String(pressed));
    }
    cardsHost.style.setProperty('--topic-color', active?.color || '');
    if (!groups.length) {
      paint(cardsHost, '<p class="wt3d-empty">'+(searching ? '没有符合搜索条件的卡片。' : '当前没有可查看的卡片。')+'</p>');
    } else if (active) {
      // 预演中只定位到已确认的主题，避免把建议误认为已收纳的卡片。
      const confirmed = topics.find(([topic]) => JSON.stringify(topic) === active.key);
      const box = confirmed && findTopicBox(meta.boxes, ...confirmed);
      const locate = box ? '<button type="button" class="wt3d-locate" data-topics-locate="'+esc(box.id)+
        '" title="定位到「'+esc(box.title)+'」收纳盒">'+icon('target', 15)+'在画布定位</button>' : '';
      paint(cardsHost, '<h3><span>'+esc(active.label)+'</span>'+locate+'</h3>'+active.cards.map(card => {
        const app = meta.appearances.get(card.id);
        const preview = lastPreviewCards.get(card.id);
        const tag = preview?.isProposed
          ? ' · 待迁入（原：'+(preview.currentTopic || '未归类')+'）'
          : '';
        return '<button type="button" class="wt3d-card'+(preview?.isProposed ? ' is-proposed' : '')+'" data-topics-open="'+esc(card.id)+'"'+
          (app ? ' style="--wt-card-color:'+app.color+'"' : '')+'>'+
          '<strong>'+esc(sceneCardTitle(card, active))+'</strong><small>'+esc((kinds[card.kind] || '')+tag)+'</small></button>';
      }).join(''));
    } else {
      const totalCards = groups.reduce((sum, group) => sum + group.count, 0);
      paint(cardsHost, '<h3>全部卡片 · '+totalCards+' 张</h3>'+groups.flatMap(group => group.cards.map(card => {
        const app = meta.appearances.get(card.id);
        return '<button type="button" class="wt3d-card" data-topics-open="'+esc(card.id)+'"'+
          ' style="--wt-card-color:'+(app?.color || group.color)+'">'+
          '<strong>'+esc(sceneCardTitle(card, group))+'</strong><small>'+esc(group.label)+'</small></button>';
      })).join(''));
    }
    const groupKey = active?.key ?? ALL_KEY;
    if (cardsHost.dataset.activeGroup !== groupKey) {
      cardsHost.dataset.activeGroup = groupKey;
      cardsHost.scrollTop = 0;
    }
    if (livingPanel && signals) {
      const slice = filterByHorizon(groups, signals, horizon);
      const pulsar = active ? signals.groupPulsars.get(active.key) : null;
      const relatedLinks = active
        ? signals.links.filter(link => link.fromGroup === active.key || link.toGroup === active.key)
        : signals.crossPlanetLinks;
      const hasInfo = Boolean(pulsar || slice.overloaded || relatedLinks.length);
      livingPanel.hidden = !hasInfo;
      if (hasInfo) {
        const pulsarHtml = pulsar ? `<div class="wt3d-living-ddl is-${pulsar.level}"><span>最近截止 · ${esc(pulsar.nearestTitle)}</span><strong>${pulsar.nearestDays < 0 ? `已逾期 ${-pulsar.nearestDays} 天` : pulsar.nearestDays === 0 ? '今天截止' : `还剩 ${pulsar.nearestDays} 天（${esc(pulsar.nearestDate.slice(5))}）`}</strong></div>` : '';
        const overloadHtml = slice.overloaded ? `<p class="wt3d-living-alert">当前时间窗命中 ${slice.matchingDeadlines} 项临期任务，建议前往首页气象站或小宇减负重排。</p>` : '';
        const linksHtml = relatedLinks.length ? `<ul class="wt3d-living-links">${relatedLinks.slice(0, 4).map(link => `<li><span>${esc(link.relation)}</span><strong>${esc(link.fromTitle)} ⇄ ${esc(link.toTitle)}</strong></li>`).join('')}</ul>` : '';
        paint(livingPanel, pulsarHtml + overloadHtml + linksHtml);
      } else {
        paint(livingPanel, '');
      }
    }
    adapter?.setActive(active?.key ?? null);
    const current = groupsHost.querySelector('[aria-pressed="true"]');
    if (current && groupsHost.scrollHeight > groupsHost.clientHeight) {
      const row = current.getBoundingClientRect(), box = groupsHost.getBoundingClientRect();
      if (row.top < box.top) groupsHost.scrollTop += row.top - box.top;
      else if (row.bottom > box.bottom) groupsHost.scrollTop += row.bottom - box.bottom;
    }
  }

  function select(key) {
    if (!preferences.open) return;
    if (key === ALL_KEY || key === null) {
      preferences.activeKey = null;
    } else if (groups.some(group => group.key === key)) {
      preferences.activeKey = preferences.activeKey === key ? null : key;
    } else return;
    drawSide();
  }

  function draw() {
    toggle.setAttribute('aria-pressed', String(preferences.open));
    panel.hidden = !preferences.open;
    list.hidden = preferences.open;
    if (!preferences.open) {
      adapter?.destroy();
      adapter = null;
      unavailableMessage = '';
      return;
    }

    const {list: nextGroups, previewCards, summary} = effectiveGroups();
    lastPreviewCards = previewCards;
    groups = nextGroups;
    signals = buildLivingGalaxySignals(meta.workspace || {}, groups);
    if (livingTools) {
      const hasSignals = signals.crossPlanetLinks.length > 0 || signals.cardPulsars.size > 0;
      livingTools.hidden = !groups.length || !hasSignals;
      const linkBtn = livingTools.querySelector('[data-scene-links]');
      if (linkBtn) {
        linkBtn.setAttribute('aria-pressed', String(showLinks));
        linkBtn.textContent = `✦ 引力连线${signals.crossPlanetLinks.length ? ` (${signals.crossPlanetLinks.length})` : ''}`;
      }
      for (const hBtn of livingTools.querySelectorAll('[data-scene-horizon]')) {
        hBtn.setAttribute('aria-pressed', String(hBtn.dataset.sceneHorizon === horizon));
      }
    }
    if (preferences.activeKey && !groups.some(group => group.key === preferences.activeKey)) {
      preferences.activeKey = null;
    }

    if (summary) {
      previewBar.hidden = false;
      const isCurrent = compareMode === 'current';
      const detail = summary.movedCount
        ? (isCurrent
          ? `当前显示确认前的原始星域；切回「预演星图」可预览 ${summary.movedCount} 张卡片聚拢至 ${summary.topicCount} 个主题`
          : `AI 预演中（尚未写入）· 拟迁移 ${summary.movedCount} 张卡片至 ${summary.topicCount} 个主题，修改草稿将实时联动`)
        : 'AI 归类草稿当前无变更项（均已跳过或与原主题一致）';
      paint(previewBar,
        '<div class="wt3d-preview-copy"><span class="wt3d-preview-dot" aria-hidden="true"></span><span>'+esc(detail)+'</span></div>'+
        '<div class="wt3d-preview-switch" role="group" aria-label="预演对比模式">'+
          '<button type="button" data-scene-compare="preview" aria-pressed="'+String(!isCurrent)+'">预演星图</button>'+
          '<button type="button" data-scene-compare="current" aria-pressed="'+String(isCurrent)+'">对比原状</button>'+
        '</div>');
    } else {
      previewBar.hidden = true;
      paint(previewBar, '');
    }

    // 新一轮预演优先聚焦待审核的目标。后续勾选、手改和翻页尊重当前视角。
    if (previewCards.size && previewReview !== meta.review) {
      const proposed = groups.find(group => group.cards.some(card => previewCards.get(card.id)?.isProposed));
      preferences.activeKey = proposed?.key ?? preferences.activeKey;
    }
    previewReview = summary ? meta.review : null;
    const totalCards = groups.reduce((sum, group) => sum + group.count, 0);
    paint(groupsHost, groups.length ? (
      '<button type="button" class="wt3d-group" data-scene-group="'+ALL_KEY+'" aria-pressed="false" style="--topic-color:#7950f2">'+
      '<span>全部主题</span><small>'+totalCards+' 张</small></button>'+
      groups.map(group =>
        '<button type="button" class="wt3d-group" data-scene-group="'+esc(group.key)+'" aria-pressed="false" style="--topic-color:'+group.color+'">'+
        '<span>'+esc(group.label)+'</span><small>'+group.count+' 张</small></button>'
      ).join('')
    ) : '');

    if (!groups.length) {
      showStatus(searching ? '没有符合搜索条件的卡片。' : '工作台还没有可查看的卡片。');
    } else {
      const currentAdapter = ensureAdapter();
      if (unavailableMessage || !currentAdapter) {
        showStatus(unavailableMessage || '三维画面暂不可用，仍可通过主题打开卡片。');
      } else {
        showStatus('');
        const horizonSlice = filterByHorizon(groups, signals, horizon);
        currentAdapter.update({groups, activeKey: preferences.activeKey, meta, previewCards, signals, showLinks, horizonSlice});
      }
    }
    drawSide();
  }

  return {
    update(nextTopics, queryActive, nextMeta) {
      topics = nextTopics;
      searching = queryActive;
      if (nextMeta) meta = nextMeta;
      draw();
    },
    handle(button) {
      if (button === toggle) {
        preferences.open = !preferences.open;
        if (!preferences.open) preferences.activeKey = null;
        draw();
        return true;
      }
      if (button.hasAttribute('data-scene-compare')) {
        const nextMode = button.dataset.sceneCompare === 'current' ? 'current' : 'preview';
        if (compareMode !== nextMode) {
          compareMode = nextMode;
          preferences.activeKey = null;
          draw();
        }
        return true;
      }
      if (button.hasAttribute('data-scene-links')) {
        showLinks = !showLinks;
        draw();
        return true;
      }
      if (button.hasAttribute('data-scene-horizon')) {
        const nextHorizon = button.dataset.sceneHorizon || 'all';
        if (horizon !== nextHorizon) {
          horizon = nextHorizon;
          draw();
        }
        return true;
      }
      if (button.hasAttribute('data-scene-group')) {
        select(button.dataset.sceneGroup);
        return true;
      }
      switch (button.dataset.camera) {
        case 'left': adapter?.orbit(-24); break;
        case 'right': adapter?.orbit(24); break;
        case 'in': adapter?.zoom(1.2); break;
        case 'out': adapter?.zoom(1 / 1.2); break;
        case 'reset':
          preferences.activeKey = null;
          adapter?.reset();
          drawSide();
          break;
        default: return false;
      }
      return true;
    },
    destroy() {
      adapter?.destroy();
      adapter = null;
    }
  };
}
