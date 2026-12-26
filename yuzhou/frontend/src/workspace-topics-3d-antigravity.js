import * as THREE from './vendor/three/three.module.js';
import {icon} from './icons.js';
import {getTheme, setTheme, onThemeChange} from './theme.js';
import {escapeHTML as esc} from './services.js';
import {sceneCardTitle} from './topic-display.js';
import {
  createCosmicEnvironment,
  createOrbitalTrackRing,
  createTopicIslandMesh,
  createLightTetherMesh
} from './workspace-topics-3d-meshes.js';
import {getDdlStyle, onDdlStyleChange} from './topics-3d-living.js';
import {createGravityArcMesh, createDdlVisualizerMesh} from './topics-3d-living-meshes.js';

const DEFAULT_GALAXY_PHI = .99;
const DEFAULT_BELT_PHI = 1.24;
const TAU = Math.PI * 2;
const clamp = THREE.MathUtils.clamp;

function buildOrbits(count) {
  const rings = [], slots = [];
  if (count === 1) return {rings, slots:[{r:0,a:0,speed:0}], extent:0};
  // 内外圈错向慢速公转。大集合均摊余量，避免最后一颗独占外圈。
  const levels = Math.ceil((Math.sqrt(1 + 4 * count / 3) - 1) / 2);
  for (let ring = 1; ring <= levels; ring++) {
    const remaining = (levels+ring)*(levels-ring+1)/2;
    const n = Math.round((count-slots.length)*ring/remaining);
    const r = (count <= 3 ? 5.1 : 6.25)*ring;
    const speed = .068 * (ring%2 ? 1 : -1) / Math.sqrt(ring);
    rings.push(r);
    for (let i = 0; i < n; i++) {
      slots.push({r, a: i*TAU/n + (count === 2 ? .25 : -.39 + .31*(ring-1)), speed});
    }
  }
  return {rings, slots, extent:rings.at(-1)};
}

function nearestIndex(index, target, count) {
  return target + count * Math.round((index-target)/count);
}

export function createAntigravityThreeAdapter({stage, kinds, onActivate, onUnavailable}) {
  const host = document.createElement('div');
  host.className = 'wt3d-ag-root';
  host.tabIndex = 0;
  host.setAttribute('aria-label', '三维主题星图，拖动或按方向键可自由浏览视角');

  const canvas = document.createElement('canvas');
  canvas.className = 'wt3d-ag-canvas';
  canvas.setAttribute('aria-hidden', 'true');

  const overlay = document.createElement('div');
  overlay.className = 'wt3d-ag-overlay';

  const hudBar = document.createElement('div');
  hudBar.className = 'wt3d-ag-hud';

  const modeSwitch = document.createElement('div');
  modeSwitch.className = 'wt3d-ag-mode-switch';
  modeSwitch.setAttribute('role','group');
  modeSwitch.setAttribute('aria-label','浏览方式');
  modeSwitch.innerHTML =
    '<button type="button" data-ag-view="galaxy" aria-pressed="true">'+icon('orbit',16)+'星域漫游</button>'+
    '<button type="button" data-ag-view="belt" aria-pressed="false">'+icon('layers',15)+'星轨巡航</button>';

  const themeSwitch = document.createElement('div');
  themeSwitch.className = 'wt3d-ag-theme-switch';
  themeSwitch.setAttribute('role', 'group');
  themeSwitch.setAttribute('aria-label', '三维舞台主题');
  themeSwitch.innerHTML =
    '<button type="button" data-ag-theme="light" aria-label="浅色" title="浅色" aria-pressed="true">'+icon('sun',16)+'<span>浅色</span></button>'+
    '<button type="button" data-ag-theme="dark" aria-label="深空" title="深空" aria-pressed="false"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M20.6 14A9 9 0 0 1 10 3.4 9 9 0 1 0 20.6 14Z"/></svg><span>深空</span></button>';

  const previewPill = document.createElement('div');
  previewPill.className = 'wt3d-ag-preview-pill';
  previewPill.hidden = true;

  const pagerEl = document.createElement('div');
  pagerEl.className = 'wt3d-ag-pager';
  pagerEl.hidden = true;
  pagerEl.innerHTML =
    '<button type="button" data-ag-page="prev" aria-label="上一批卡片">‹</button>'+
    '<span data-ag-page-label></span>'+
    '<button type="button" data-ag-page="next" aria-label="下一批卡片">›</button>';

  hudBar.append(modeSwitch, previewPill, themeSwitch);
  pagerEl.setAttribute('aria-label','卡片分页');
  pagerEl.querySelector('span').setAttribute('aria-live','polite');

  const signsLayer = document.createElement('div');
  signsLayer.className = 'wt3d-ag-signs';
  const cardsLayer = document.createElement('div');
  cardsLayer.className = 'wt3d-ag-cards';

  const hoverTip = document.createElement('div');
  hoverTip.className = 'wt3d-ag-hover-tip';
  hoverTip.hidden = true;

  const minimapBox = document.createElement('div');
  minimapBox.className = 'wt3d-ag-minimap';
  minimapBox.hidden = true;
  minimapBox.innerHTML =
    '<div class="wt3d-ag-minimap-head"><span>星域导航</span><small>点击跃迁</small></div>'+
    '<canvas width="132" height="104" aria-label="星域导航小地图"></canvas>';
  const minimapCanvas = minimapBox.querySelector('canvas');
  const minimapCtx = minimapCanvas.getContext('2d');


  const orbitalRail = document.createElement('div');
  orbitalRail.className = 'wt3d-ag-orbital-rail';
  orbitalRail.hidden = true;
  orbitalRail.innerHTML =
    '<button type="button" class="wt3d-ag-rail-arrow" data-ag-belt="prev" aria-label="上一个主题">‹</button>'+
    '<div class="wt3d-ag-rail-dots"></div>'+
    '<span class="wt3d-ag-rail-counter" aria-live="polite"></span>'+
    '<button type="button" class="wt3d-ag-rail-arrow" data-ag-belt="next" aria-label="下一个主题">›</button>';
  const orbitalDotsEl = orbitalRail.querySelector('.wt3d-ag-rail-dots');
  const orbitalCounterEl = orbitalRail.querySelector('.wt3d-ag-rail-counter');

  const deck = document.createElement('div');
  deck.className = 'wt3d-ag-deck';
  const portrait = document.createElement('div');
  portrait.className = 'wt3d-ag-portrait';
  deck.append(portrait, orbitalRail, cardsLayer);
  overlay.append(hudBar, deck, signsLayer, hoverTip, minimapBox, pagerEl);
  host.append(canvas, overlay);
  stage.prepend(host);

  function useCardList() {
    host.remove();
    onUnavailable?.('当前设备未开启 WebGL，已保留主题与卡片直达列表。');
    return null;
  }
  let renderer;
  try {
    // 本地 Three.js 使用 WebGL 2。复用这一个上下文，不支持时直接进入列表。
    const options = {antialias: true, alpha: true, powerPreference: 'low-power'};
    const context = canvas.getContext('webgl2', options);
    if (!context) return useCardList();
    renderer = new THREE.WebGLRenderer({canvas, context, ...options});
  } catch {
    return useCardList();
  }
  renderer.setClearColor(0x000000, 0);
  // 限制实际绘制像素，避免在高分屏上把整个星云背景放大四倍。
  function resizeBuffer() {
    const budget = layout?.slots.length >= 10 ? 1120000 : 1540000;
    const ratio = Math.min(window.devicePixelRatio || 1, 2, Math.max(1,Math.sqrt(budget/(width*height))));
    renderer.setDrawingBufferSize(width,height,ratio);
  }

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(39, 1, .1, 1600);
  const hemi = new THREE.HemisphereLight(0xfffaff,0x574ab7,1.6);
  const keyLight = new THREE.DirectionalLight(0xfffcfa,2.1);
  keyLight.position.set(-8,12,9);
  const cosmicEnv = createCosmicEnvironment(THREE);
  const tracks = new THREE.Group();
  const belt = new THREE.Group();
  const islandsGroup = new THREE.Group();
  const tethersGroup = new THREE.Group();
  const gravityGroup = new THREE.Group();
  const ddlGroup = new THREE.Group();
  scene.add(hemi, keyLight, cosmicEnv.group, tracks, belt, islandsGroup, tethersGroup, gravityGroup, ddlGroup);

  let trackHandles = [], beltTrack = null, layout = null;
  const islandObjects = new Map(), cardObjects = new Map(), gravityBeams = [], ddlVisuals = new Map();
  let ddlStyle = getDdlStyle();
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let width = 0, height = 0, lastState = null;
  let viewMode = 'galaxy', theme = getTheme();
  let activeKey = null, hoveredKey = null, pageIndex = 0, pageCount = 1;
  let beltTarget = 0, beltCurrent = 0;
  let alive = true, lost = false, rafId = null, hidden = false, offscreen = false;
  let drag = null, mapDrag = null;
  let lastFrame = 0, elapsed = 0, revolve = 0;
  let lastMapFrame = -Infinity;
  let userZoom = 1, theta = 0, targetTheta = 0, phi = DEFAULT_GALAXY_PHI, targetPhi = phi;
  let radius = 1, baseRadius = 1, focus = 0;
  const look = new THREE.Vector3(), targetLook = new THREE.Vector3();
  const center = new THREE.Vector2(), targetCenter = new THREE.Vector2();
  const tmp = new THREE.Vector3();
  const raycaster = new THREE.Raycaster();
  const mouse = new THREE.Vector2();
  const focalLength = () => height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));

  function applyTheme(next) {
    theme = next;
    stage.dataset.wt3dTheme = theme;
    for (const btn of themeSwitch.children) btn.setAttribute('aria-pressed', String(btn.dataset.agTheme === theme));
    hemi.intensity = theme === 'dark' ? .92 : 1.6;
    cosmicEnv.setTheme(theme);
    for (const track of trackHandles) track.setTheme(theme);
    beltTrack?.setTheme(theme);
    for (const item of islandObjects.values()) item.mesh.setTheme(theme);
    for (const item of cardObjects.values()) item.tether.setTheme(theme);
    for (const beam of gravityBeams) beam.mesh.setTheme?.(theme);
    for (const vis of ddlVisuals.values()) vis.setTheme(theme);
    kickRender();
  }

  function syncLivingOverlays(groups, signals) {
    for (const beam of gravityBeams) {
      gravityGroup.remove(beam.mesh.root);
      beam.mesh.dispose();
    }
    gravityBeams.length = 0;
    for (const vis of ddlVisuals.values()) {
      ddlGroup.remove(vis.group);
      vis.dispose();
    }
    ddlVisuals.clear();
    if (!signals) return;

    const seenPair = new Set();
    for (const link of signals.crossPlanetLinks || []) {
      const pk = [link.fromGroup, link.toGroup].sort().join('<>');
      if (seenPair.has(pk)) continue;
      seenPair.add(pk);
      const fromItem = islandObjects.get(link.fromGroup);
      const toItem = islandObjects.get(link.toGroup);
      if (!fromItem || !toItem) continue;
      const colorHex = new THREE.Color(fromItem.group.color || '#8b5cf6').getHex();
      const mesh = createGravityArcMesh(THREE, colorHex, theme);
      gravityGroup.add(mesh.root);
      gravityBeams.push({ link, fromItem, toItem, mesh });
    }

    for (const group of groups) {
      const pulsar = signals.groupPulsars?.get(group.key);
      if (!pulsar || !['overdue', 'urgent'].includes(pulsar.level)) continue;
      const urgencyRatio = pulsar.nearestDays <= 0 ? 0.88 : Math.max(0.25, 1 - pulsar.nearestDays / 4);
      const colorHex = pulsar.level === 'overdue' ? 0xf43f5e : 0xf59e0b;
      const vis = createDdlVisualizerMesh(THREE, { colorHex, urgencyRatio, theme });
      ddlGroup.add(vis.group);
      ddlVisuals.set(group.key, vis);
    }
  }

  function syncOrbits(n) {
    if (layout?.slots.length === n) return;
    for (const track of trackHandles) track.dispose();
    beltTrack?.dispose();
    layout = buildOrbits(n);
    trackHandles = layout.rings.map((r,i) => {
      const handle = createOrbitalTrackRing(THREE,{radius:r, colorHex:i%2 ? 0x49aecb : 0x9880ef, theme});
      tracks.add(handle.object);
      return handle;
    });
    layout.beltRadius = Math.max(8, n*1.4);
    belt.position.z = -layout.beltRadius;
    beltTrack = createOrbitalTrackRing(THREE, {radius:layout.beltRadius, colorHex:0xa38aef, isBelt:true, theme});
    belt.add(beltTrack.object);
  }

  function syncIslands(groups, previewCards) {
    const keys = new Set(groups.map(g => g.key));
    for (const [key,item] of islandObjects) {
      if (keys.has(key)) continue;
      item.mesh.dispose();
      item.signEl.remove();
      islandObjects.delete(key);
    }
    groups.forEach((group,idx) => {
      let item = islandObjects.get(group.key);
      if (!item) {
        const signEl = document.createElement('button');
        signEl.type = 'button';
        signEl.className = 'wt3d-ag-sign';
        signEl.dataset.sceneGroup = group.key;
        signEl.innerHTML = '<i aria-hidden="true"></i><span></span><small></small>';
        signsLayer.append(signEl);
        item = {signEl, position:new THREE.Vector3(), target:new THREE.Vector3()};
        islandObjects.set(group.key,item);
        signEl.addEventListener('pointerenter', () => hover(group.key));
        signEl.addEventListener('pointerleave', () => hover(null));
        signEl.addEventListener('focus', () => hover(group.key));
        signEl.addEventListener('blur', () => hover(null));
      }
      const isPreview = group.cards.some(c => previewCards.get(c.id)?.isProposed);
      if (!item.mesh || item.group.count !== group.count || item.group.color !== group.color || isPreview !== item.isPreview) {
        item.mesh?.dispose();
        item.mesh = createTopicIslandMesh(THREE, {
          color:group.color, isUnclassified:group.key === 'null',
          isPreview, cardCount:group.count, variant:idx, theme
        });
        islandsGroup.add(item.mesh.root);
      }
      Object.assign(item, {group, idx, isPreview});
      item.signEl.style.setProperty('--topic-color',group.color);
      item.signEl.querySelector('span').textContent = (isPreview ? '建议 · ' : '') + group.label;
      item.signEl.querySelector('small').textContent = group.count+' 张';
      item.signEl.title = group.label+' · '+group.count+' 张';
      item.signEl.hidden = Boolean(activeKey);
    });
  }

  function hover(key) {
    if (hoveredKey === key) return;
    hoveredKey = key;
    const group = islandObjects.get(key)?.group;
    hoverTip.hidden = !group || width < 690 || Boolean(activeKey);
    host.classList.toggle('has-hit',Boolean(group));
    if (!hoverTip.hidden) {
      hoverTip.style.setProperty('--topic-color', group.color);
      hoverTip.innerHTML = '<strong>'+esc(group.label)+'</strong> · ' +
        group.cards.slice(0,3).map(card => esc(sceneCardTitle(card, group))).join('、');
    }
    kickRender();
  }

  function syncRail(groups, hero) {
    orbitalRail.hidden = !hero;
    if (!hero) return;
    const idx = groups.indexOf(hero);
    orbitalCounterEl.innerHTML = '<strong>'+esc(hero.label)+'</strong><small>'+
      (idx+1)+' / '+groups.length+'　·　'+hero.count+' 张</small>';
    orbitalCounterEl.title = hero.label;
    for (const btn of orbitalRail.querySelectorAll('[data-ag-belt]')) btn.hidden = groups.length < 2;
    if (orbitalDotsEl.childElementCount !== groups.length) {
      orbitalDotsEl.innerHTML = groups.map((_,i) =>
        '<button type="button" class="wt3d-ag-rail-dot" data-ag-belt-idx="'+i+'"></button>').join('');
    }
    orbitalDotsEl.hidden = groups.length < 2 || groups.length > 9;
    Array.from(orbitalDotsEl.children).forEach((dot,i) => {
      dot.style.setProperty('--topic-color',groups[i].color);
      dot.title = groups[i].label;
      dot.setAttribute('aria-label',groups[i].label);
      dot.setAttribute('aria-pressed',String(i === idx));
      dot.classList.toggle('is-current',i === idx);
    });
  }

  function galleryMetrics() {
    const stacked = width < 620;
    const cols = width >= 810 ? 3 : width >= 356 ? 2 : 1;
    const rows = height >= (stacked ? 460 : 364) ? 2 : 1;
    return {stacked,cols,rows,pageSize:rows*cols};
  }

  // 根据本页实际张数分行，末页与整页共用同一套规则。六个网格单位可平分为 1、2 或 3 列。
  function galleryRows(count, maxCols) {
    if (count <= 1) return [1];
    if (maxCols === 1) return [1,1];
    if (count === 2) return [2];
    if (count === 3) return [1,2];
    if (count === 4) return [2,2];
    return [count-3,3];
  }

  function syncCards(hero, {meta,previewCards}) {
    const {cols,pageSize} = galleryMetrics();
    // 普通勾选不改变当前页或顺序。仅在预演时将待确认的新归类放在前面。
    let ordered = hero?.cards || [];
    if (previewCards.size) {
      const priority = c => previewCards.get(c.id)?.isProposed ? 2 : Number(previewCards.has(c.id));
      ordered = [...ordered].sort((a,b) => priority(b)-priority(a));
    }
    pageCount = Math.max(1,Math.ceil(ordered.length/pageSize));
    pageIndex = clamp(pageIndex,0,pageCount-1);
    const slice = ordered.slice(pageIndex*pageSize,(pageIndex+1)*pageSize);
    pagerEl.hidden = pageCount === 1;
    pagerEl.querySelector('span').textContent = (pageIndex+1)+' / '+pageCount;
    pagerEl.querySelector('[data-ag-page="prev"]').disabled = !pageIndex;
    pagerEl.querySelector('[data-ag-page="next"]').disabled = pageIndex >= pageCount-1;
    const rows = galleryRows(slice.length,cols);
    cardsLayer.dataset.count = String(slice.length);
    cardsLayer.style.setProperty('--rows',rows.length);
    cardsLayer.classList.toggle('is-single',slice.length === 1);
    const wanted = new Set(slice.map(c => c.id));
    for (const [id,item] of cardObjects) {
      if (wanted.has(id)) continue;
      item.tether.dispose();
      item.anchorEl.remove();
      cardObjects.delete(id);
    }
    slice.forEach((card, idx) => {
      const group = hero;
      const app = meta.appearances.get(card.id) || {color:group.color, fill:'#f3edff', icon:'star'};
      const checked = meta.selected.has(card.id);
      const previewInfo = previewCards.get(card.id);
      let item = cardObjects.get(card.id);
      if (!item) {
        const anchorEl = document.createElement('div');
        anchorEl.className = 'wt3d-ag-card-anchor';
        anchorEl.dataset.cardId = card.id;
        anchorEl.innerHTML =
          '<article class="wt3d-card3d">'+
            '<svg class="wt3d-card3d-orbit" viewBox="0 0 196 96" fill="none" aria-hidden="true">'+
              '<path d="M5 0C28 58 105 71 196 3M37 0C72 41 143 36 196 12"/>'+
              '<circle cx="117" cy="43" r="2.4"/>'+
            '</svg>'+
            '<div class="wt3d-card3d-top">'+
              '<span class="wt3d-card3d-type"><span class="wt3d-card3d-mark" aria-hidden="true"></span>'+
                '<span class="wt3d-card3d-kind"></span></span>'+
              '<span class="wt3d-card3d-badge"></span>'+
              '<label class="wt3d-card3d-check" title="勾选用于 AI 归类">'+
                '<span aria-hidden="true">已选</span>'+
                '<input type="checkbox" data-topics-select="'+esc(card.id)+'">'+
              '</label>'+
            '</div>'+
            '<button type="button" class="wt3d-card3d-body" data-topics-open="'+esc(card.id)+'">'+
              '<span class="wt3d-card3d-emblem" aria-hidden="true"></span>'+
              '<strong class="wt3d-card3d-title"></strong>'+
              '<span class="wt3d-card3d-copy">'+
                '<span class="wt3d-card3d-desc"></span>'+
                '<span class="wt3d-card3d-reason" hidden></span>'+
              '</span>'+
              '<span class="wt3d-card3d-foot"><span>进入原卡片</span>'+icon('arrow-up-right',16)+'</span>'+
            '</button>'+
          '</article>';
        cardsLayer.appendChild(anchorEl);

        item = {anchorEl, end:new THREE.Vector3()};
        cardObjects.set(card.id,item);
      }
      const dashed = Boolean(previewInfo?.isProposed) || group.key === 'null';
      if (!item.tether || item.color !== group.color || item.dashed !== dashed) {
        item.tether?.dispose();
        item.tether = createLightTetherMesh(THREE, {colorHex:group.color, dashed, theme});
        tethersGroup.add(item.tether.group);
        item.color = group.color;
        item.dashed = dashed;
      }
      item.isPreview = Boolean(previewInfo?.isProposed);
      item.phase = idx*.19;
      const anchor = item.anchorEl;
      const row = idx < rows[0] ? 0 : 1;
      anchor.style.gridColumn = 'span ' + 6 / rows[row];
      // 预演可能调整顺序，确保键盘焦点和连线顺序与阅读顺序一致。
      if (cardsLayer.children[idx] !== anchor) cardsLayer.insertBefore(anchor,cardsLayer.children[idx]);
      anchor.style.setProperty('--wt-card-color', app.color);
      anchor.style.setProperty('--wt-card-fill', app.fill);
      anchor.style.setProperty('--topic-color', group.color);
      const cardEl = anchor.querySelector('.wt3d-card3d');
      cardEl.classList.toggle('is-selected', checked);
      cardEl.classList.toggle('is-preview', Boolean(previewInfo?.isProposed));

      const mark = anchor.querySelector('.wt3d-card3d-mark');
      if (mark.dataset.icon !== app.icon) {
        mark.dataset.icon = app.icon;
        mark.innerHTML = icon(app.icon, 16);
        anchor.querySelector('.wt3d-card3d-emblem').innerHTML = icon(app.icon, 32);
      }
      anchor.querySelector('.wt3d-card3d-kind').textContent = kinds[card.kind] || '卡片';
      const badge = anchor.querySelector('.wt3d-card3d-badge');
      badge.textContent = previewInfo?.isProposed ? '→ ' + group.label : group.label;
      badge.title = group.label;

      const checkbox = anchor.querySelector('input[data-topics-select]');
      checkbox.checked = checked;
      checkbox.disabled = Boolean(meta.locked);
      checkbox.setAttribute('aria-label', '选择' + card.title);

      anchor.querySelector('.wt3d-card3d-title').textContent = sceneCardTitle(card, group);
      anchor.querySelector('.wt3d-card3d-desc').textContent = card.description || '点击打开工作台中的原始内容';
      anchor.querySelector('.wt3d-card3d-body').title = [card.title,card.description,previewInfo?.reason].filter(Boolean).join('\n');
      const reasonEl = anchor.querySelector('.wt3d-card3d-reason');
      if (previewInfo?.reason) {
        reasonEl.hidden = false;
        reasonEl.textContent = 'AI：' + previewInfo.reason;
      } else {
        reasonEl.hidden = true;
        reasonEl.textContent = '';
      }
    });
  }

  function overviewPhi() {
    // 纵向舞台提高俯视角，减少前后星球在窄屏上的遮挡。
    return layout?.slots.length === 1 ? DEFAULT_GALAXY_PHI : clamp(.4 + (width/height-.52)*.58,.43,DEFAULT_GALAXY_PHI);
  }

  function measure() {
    if (!width || !height || !layout) return;
    const f = focalLength();
    if (activeKey) {
      const box = host.getBoundingClientRect();
      const rect = portrait.getBoundingClientRect();
      targetCenter.set(rect.left-box.left+rect.width/2,rect.top-box.top+rect.height/2);
      baseRadius = f / Math.max(12,Math.min(rect.width*.204,rect.height*.255));
      for (const item of cardObjects.values()) {
        const c = item.anchorEl.getBoundingClientRect();
        item.x = c.left-box.left+c.width*.5;
        item.y = c.top-box.top+c.height*.5;
      }
    } else {
      const r = layout.extent;
      const availableH = height/2 - (previewPill.hidden || width >= 550 ? 69 : 90);
      const horizon = r*Math.cos(targetPhi);
      const depth = r*Math.sin(targetPhi);
      const margin = width < 420 ? 2.25 : 2.38;
      baseRadius = Math.max(
        f*(r+margin)/(width*.5-12)+depth*.22,
        f*(horizon+margin*.76)/Math.max(64,availableH)+depth*.42
      );
      if (!r) baseRadius = f/Math.max(10,Math.min((width-16)*.158,(height-130)*.187));
      const shift = f*horizon*depth/Math.max(1,baseRadius**2-depth**2);
      targetCenter.set(width/2,height/2-shift-(previewPill.hidden || width >= 550 ? (r ? 3 : 18) : -4));
    }
    if (lastFrame === 0) {
      center.copy(targetCenter);
      radius = baseRadius/userZoom;
      phi = targetPhi;
      focus = Number(Boolean(activeKey));
      beltCurrent = beltTarget;
    }
  }

  function applyLayoutState(payload) {
    if (!payload?.groups.length || !alive || lost) return;
    const {groups,previewCards} = payload;
    const hero = groups.find(g => g.key === payload.activeKey);
    const next = hero?.key ?? null;
    const changed = activeKey !== next;
    const resized = layout?.slots.length !== groups.length;
    syncOrbits(groups.length);
    if (resized && width && height) resizeBuffer();
    if (changed || !lastState || Boolean(previewCards.size) !== Boolean(lastState.previewCards.size)) {
      userZoom = 1;
      pageIndex = 0;
      targetTheta = 0;
      targetLook.set(0,0,0);
      targetPhi = hero ? DEFAULT_BELT_PHI : overviewPhi();
    }
    if (changed || !groups.some(g => g.key === hoveredKey)) hover(null);
    lastState = payload;
    activeKey = next;
    viewMode = hero ? 'belt' : 'galaxy';
    if (hero) beltTarget = nearestIndex(beltTarget,groups.indexOf(hero),groups.length);
    else if (!drag) beltTarget = Math.round(beltTarget);
    host.classList.toggle('is-compact',width < 620);
    host.dataset.view = viewMode;
    for (const btn of modeSwitch.children) btn.setAttribute('aria-pressed',String(btn.dataset.agView === viewMode));
    const proposed = [...previewCards.values()].filter(p => p.isProposed).length;
    previewPill.hidden = !previewCards.size;
    previewPill.textContent = 'AI 预演 · '+proposed+' 张变更';
    minimapBox.hidden = width < 730 || Boolean(hero) || groups.length < 10;
    deck.hidden = !hero;
    syncIslands(groups,previewCards);
    syncLivingOverlays(groups,payload.signals);
    for (const [key,item] of islandObjects) {
      const pulsar = payload.signals?.groupPulsars?.get(key);
      const urgent = Boolean(pulsar && ['overdue','urgent'].includes(pulsar.level));
      const horizonDim = Boolean(payload.horizonSlice && payload.horizonSlice.horizon !== 'all' && !payload.horizonSlice.activeGroupKeys?.has(key));
      item.signEl.classList.toggle('is-horizon-dim', horizonDim);
      item.signEl.classList.toggle('has-ddl-alert', urgent && ddlStyle !== 'off' && !horizonDim);
      let ddlPill = item.signEl.querySelector('.wt3d-ddl-tag');
      if (urgent && ddlStyle !== 'off') {
        if (!ddlPill) {
          ddlPill = document.createElement('em');
          ddlPill.className = 'wt3d-ddl-tag';
          item.signEl.append(ddlPill);
        }
        ddlPill.textContent = pulsar.nearestDays < 0 ? '逾期' : pulsar.nearestDays === 0 ? '今日' : `${pulsar.nearestDays * 24}h`;
      } else {
        ddlPill?.remove();
      }
    }
    if (!hero) {
      // 只在数据或容器变化后集中测量一次，渲染帧不触发布局读取。
      for (const item of islandObjects.values()) item.half = Math.ceil(item.signEl.offsetWidth/2);
      lastMapFrame = -Infinity;
    }
    syncRail(groups,hero);
    syncCards(hero,payload);
    measure();
    kickRender();
  }

  function resizeRenderer() {
    const rect = host.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1 || hidden || lost) return;
    const start = pageIndex*galleryMetrics().pageSize;
    const autoPitch = !activeKey && (!layout || Math.abs(targetPhi-overviewPhi())<.001);
    width = rect.width;
    height = rect.height;
    if (autoPitch) targetPhi = overviewPhi();
    pageIndex = Math.floor(start/galleryMetrics().pageSize);
    resizeBuffer();
    if (lastState) applyLayoutState(lastState);
  }

  function drawMinimap() {
    if (minimapBox.hidden || !minimapCtx) return;
    const w = minimapCanvas.width;
    const h = minimapCanvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const scale = (Math.min(w, h) * 0.44) / Math.max(8, layout.extent);

    const isDark = theme === 'dark';
    minimapCtx.clearRect(0, 0, w, h);
    minimapCtx.strokeStyle = isDark ? 'rgba(167, 139, 250, 0.24)' : 'rgba(121, 80, 242, 0.22)';
    minimapCtx.lineWidth = 1;
    for (const r of layout.rings) {
      minimapCtx.beginPath();
      minimapCtx.arc(cx, cy, r * scale, 0, Math.PI * 2);
      minimapCtx.stroke();
    }
    for (const item of islandObjects.values()) {
      const px = cx + item.position.x * scale;
      const py = cy + item.position.z * scale;
      minimapCtx.beginPath();
      minimapCtx.arc(px, py, item.group.key === activeKey ? 4.4 : 3.2, 0, Math.PI * 2);
      minimapCtx.fillStyle = item.group.color;
      minimapCtx.fill();
      if (item.group.key === activeKey || item.group.key === hoveredKey) {
        minimapCtx.strokeStyle = isDark ? '#ffffff' : '#1c2240';
        minimapCtx.lineWidth = 1.4;
        minimapCtx.stroke();
      }
    }
    const lx = cx + look.x * scale;
    const ly = cy + look.z * scale;
    minimapCtx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.85)' : 'rgba(95, 61, 196, 0.72)';
    minimapCtx.lineWidth = 1.4;
    minimapCtx.beginPath();
    minimapCtx.arc(lx, ly, 8, 0, Math.PI * 2);
    minimapCtx.stroke();
  }

  function handleMinimapJump(event) {
    const rect = minimapCanvas.getBoundingClientRect();
    const nx = (event.clientX - rect.left) / rect.width;
    const ny = (event.clientY - rect.top) / rect.height;
    const scale = (Math.min(minimapCanvas.width, minimapCanvas.height) * 0.44) / Math.max(8, layout.extent);
    const wx = (nx * minimapCanvas.width - minimapCanvas.width / 2) / scale;
    const wz = (ny * minimapCanvas.height - minimapCanvas.height / 2) / scale;
    targetLook.set(wx, 0, wz);
    kickRender();
  }

  // 标签的像素尺寸由相机空间深度决定，平移时星核也要一起投影。
  const projectedCore = new THREE.Vector3();
  const labelSlots = [[0,1],[0,-1],[1,0],[-1,0],[1,1],[-1,1],[1,-1],[-1,-1]];
  function placeLabels() {
    const items = [...islandObjects.values()];
    const focal = focalLength();
    for (const item of items) {
      tmp.copy(item.position).applyMatrix4(camera.matrixWorldInverse);
      item.pixels = item.mesh.root.scale.x*focal/Math.max(.1,-tmp.z);
      tmp.applyMatrix4(camera.projectionMatrix);
      item.x = (tmp.x+1)*width/2;
      item.y = (1-tmp.y)*height/2;
      item.depth = tmp.z;
    }
    projectedCore.set(0,0,0).applyMatrix4(camera.matrixWorldInverse);
    const coreRadius = cosmicEnv.centerHub.visible ? 1.76*cosmicEnv.centerHub.scale.x*focal/Math.max(.1,-projectedCore.z) : 0;
    projectedCore.applyMatrix4(camera.projectionMatrix);
    const coreX = (projectedCore.x+1)*width/2, coreY = (1-projectedCore.y)*height/2;
    const top = !previewPill.hidden && width < 550 ? 82 : 54;
    const boxes = [];
    // 保留可用的上一帧方位，避免每次转过水平线时名牌来回翻转。
    items.sort((a,b) => Number(b.group.key===hoveredKey)-Number(a.group.key===hoveredKey)
      || Number(a.signEl.hidden)-Number(b.signEl.hidden) || a.depth-b.depth);
    for (const item of items) {
      const {x,y,signEl,group,pixels,half} = item;
      const hot = group.key === hoveredKey;
      const front = y >= coreY-8 || items.length === 1;
      const side = x < coreX ? -1 : 1;
      const dy = pixels*(item.mesh.ringed ? 1.37 : 1.12)+19;
      let cx, cy, picked = -1;
      if (item.depth < 1 && item.depth > -1 && x >= 0 && x <= width && y > top-22 && y < height-25) {
        for (let attempt = -1; attempt < labelSlots.length; attempt++) {
          // 每对候选先尝试背离星核的一侧，再尝试另一侧。
          const flip = attempt < 2 ? !front : side < 0;
          const index = attempt < 0 ? item.slot : (flip ? (attempt ^ 1) : attempt);
          if (index == null || index < 0 || (attempt >= 0 && index === item.slot)) continue;
          const [sx,sy] = labelSlots[index];
          const dx = pixels*(item.mesh.ringed ? 1.92 : 1.21)+half+5;
          cx = clamp(x+sx*dx*(sy ? .77 : 1),half+6,width-half-6);
          cy = y+sy*dy*(sx ? .82 : 1);
          if (cy < top+15 || cy > height-24) continue;
          if (cy > height-69 && Math.abs(cx-width/2) < half+92) continue;
          if (!minimapBox.hidden && cx-half<141 && cy>height-184) continue;
          if (coreRadius && Math.hypot(Math.max(0,Math.abs(cx-coreX)-half),Math.max(0,Math.abs(cy-coreY)-14)) < coreRadius) continue;
          if (boxes.some(b => Math.abs(b.x-cx)<b.w+half+5 && Math.abs(b.y-cy)<32)) continue;
          if (items.some(other => {
            const px = other.pixels;
            const rx = other.mesh.ringed ? 1.63 : 1.09;
            const ry = other.mesh.ringed ? 1.25 : 1.06;
            const ax = Math.max(0,Math.abs(other.x-cx)-half)/(px*rx+2);
            const ay = Math.max(0,Math.abs(other.y-cy)-14)/(px*ry+2);
            return ax*ax+ay*ay < 1;
          })) continue;
          picked = index;
          break;
        }
        if (picked < 0 && hot) {
          cx = clamp(x,half+6,width-half-6);
          cy = clamp(y+(front ? dy : -dy),top+15,height-69);
          picked = front ? 0 : 1;
        }
      }
      item.slot = picked;
      if (signEl.hidden !== (picked < 0)) signEl.hidden = picked < 0;
      if (picked < 0) continue;
      boxes.push({x:cx,y:cy,w:half});
      signEl.style.transform = `translate3d(${cx.toFixed(1)}px,${cy.toFixed(1)}px,0) translate(-50%,-50%)`;
      signEl.classList.toggle('is-focused',hot);
    }
  }

  function renderFrame(now) {
    rafId = null;
    if (!alive || hidden || lost || !lastState || !width) return;
    const reduce = motion.matches;
    const dt = clamp((now-lastFrame)/1000,0,.12);
    const k = reduce || !lastFrame ? 1 : 1-Math.exp(-dt*8.6);
    lastFrame = now;
    if (!reduce) {
      elapsed += dt;
      if (!activeKey && !hoveredKey && !drag && !mapDrag) revolve += dt;
    }
    beltCurrent += (beltTarget-beltCurrent)*k;
    focus += (Number(Boolean(activeKey))-focus)*k;
    theta += (targetTheta-theta)*k;
    phi += (targetPhi-phi)*k;
    radius += (baseRadius/userZoom-radius)*k;
    center.lerp(targetCenter,k);
    look.lerp(targetLook,k);
    camera.position.setFromSphericalCoords(radius,phi,theta).add(look);
    camera.lookAt(look);
    camera.setViewOffset(width,height,width/2-center.x,height/2-center.y,width,height);
    camera.updateMatrixWorld();

    const n = layout.slots.length;
    const t = elapsed;
    cosmicEnv.centerHub.scale.setScalar((1-focus)*Math.min(1.5,.83+layout.extent*.025));
    cosmicEnv.update(t,reduce,n>1 && focus<.98,camera);
    tracks.visible = focus < .99;
    belt.visible = focus > .01;
    if (tracks.visible) for (const h of trackHandles) h.update(t,reduce,1-focus);
    if (belt.visible) beltTrack.update(t,reduce,focus);

    for (const [key,item] of islandObjects) {
      const {r,a,speed} = layout.slots[item.idx];
      const angle = a+revolve*speed;
      const beltAngle = (item.idx-beltCurrent)*TAU/n;
      item.position.set(Math.cos(angle)*r,0,Math.sin(angle)*r);
      item.target.set(Math.sin(beltAngle)*layout.beltRadius,0,(Math.cos(beltAngle)-1)*layout.beltRadius);
      item.position.lerp(item.target,focus);
      const selected = key === activeKey;
      const overviewSize = n===1 ? 1.14 : (.86+Math.min(.23,Math.log2(1+item.group.count)*.065))*(n<4 ? 1.13 : 1);
      // 拖动过程中由距离决定前景大小，越过星轨首尾时仍沿最短圆弧过渡。
      const distance = Math.abs(nearestIndex(beltCurrent,item.idx,n)-beltCurrent);
      const prominence = 1-THREE.MathUtils.smoothstep(distance,.06,.95);
      const size = THREE.MathUtils.lerp(overviewSize,.46+.54*prominence,focus);
      item.mesh.root.position.copy(item.position);
      item.mesh.root.scale.setScalar(size);
      const horizonDim = Boolean(lastState?.horizonSlice && lastState.horizonSlice.horizon !== 'all' && !lastState.horizonSlice.activeGroupKeys?.has(key));
      item.mesh.setVisualState({
        dimmed:(distance>.64 && focus>.56) || (!activeKey && horizonDim), focused:selected, hovered:hoveredKey===key,
        compact:width<620 || (focus>.985 && distance>1.6), distant:n>6 && userZoom<1.4
      });
      item.mesh.update(t,reduce,item.idx*1.37);
      const ddlVis = ddlVisuals.get(key);
      if (ddlVis) {
        ddlVis.group.position.copy(item.position);
        ddlVis.group.scale.setScalar(size);
        ddlVis.update(t, ddlStyle, focus < 0.72 && !horizonDim, reduce);
      }
    }
    const showGravity = Boolean(lastState?.showLinks && !activeKey && focus < 0.65);
    gravityGroup.visible = showGravity;
    if (showGravity) {
      const slice = lastState?.horizonSlice;
      for (const beam of gravityBeams) {
        const involves = !hoveredKey || beam.link.fromGroup === hoveredKey || beam.link.toGroup === hoveredKey;
        const horizonOk = !slice || slice.horizon === 'all' || slice.activeGroupKeys?.has(beam.link.fromGroup) || slice.activeGroupKeys?.has(beam.link.toGroup);
        beam.mesh.update(beam.fromItem.position, beam.toItem.position, t, {
          highlighted: Boolean(hoveredKey && involves),
          dimmed: !involves || !horizonOk,
          reduce,
        });
      }
    }
    if (!activeKey) {
      placeLabels();
      if (reduce || mapDrag !== null || hoveredKey || now-lastMapFrame>=80) {
        drawMinimap();
        lastMapFrame = now;
      }
    } else {
      const origin = islandObjects.get(activeKey).position;
      for (const item of cardObjects.values()) {
        // 把 DOM 画廊锚点反投影到聚焦星球的景深，卡片始终留在可用区域内。
        item.end.set(2*item.x/width-1,1-2*item.y/height,.5).unproject(camera);
        item.end.sub(camera.position).normalize().multiplyScalar(radius).add(camera.position);
        item.tether.update(origin,item.end,(t*.25+item.phase)%1,{isPreview:item.isPreview,reduce});
      }
    }
    renderer.render(scene,camera);
    if (!reduce) kickRender();
  }

  function kickRender() {
    if (alive && !lost && !hidden && !offscreen && rafId === null && lastState) rafId = requestAnimationFrame(renderFrame);
  }

  function choose(index) {
    const groups = lastState?.groups;
    if (!groups?.length) return;
    const key = groups[((index%groups.length)+groups.length)%groups.length].key;
    if (key !== activeKey) onActivate(key);
    else beltTarget = nearestIndex(beltTarget,groups.findIndex(g => g.key===key),groups.length);
    kickRender();
  }

  function step(direction) { choose(Math.round(beltTarget)+direction); }

  function onClick(event) {
    const btn = event.target.closest('button');
    if (!btn) return;
    const {agTheme,agView,agPage,agBelt,agBeltIdx} = btn.dataset;
    if (agTheme) setTheme(agTheme);
    else if (agView) {
      if (agView !== viewMode) {
        if (agView === 'belt') choose(Math.round(beltTarget));
        else onActivate(null);
      }
    } else if (agPage) {
      pageIndex = clamp(pageIndex+(agPage === 'next' ? 1 : -1),0,pageCount-1);
      applyLayoutState(lastState);
    } else if (agBelt) step(agBelt === 'prev' ? -1 : 1);
    else if (agBeltIdx !== undefined) choose(Number(agBeltIdx));
  }

  function hit(event) {
    if (activeKey || !lastState) return null;
    const rect = host.getBoundingClientRect();
    mouse.set(2*(event.clientX-rect.left)/width-1,1-2*(event.clientY-rect.top)/height);
    raycaster.setFromCamera(mouse,camera);
    let best = Infinity, key = null;
    for (const item of islandObjects.values()) {
      const distance = raycaster.ray.distanceSqToPoint(item.position);
      const extent = item.mesh.root.scale.x * 1.25;
      if (distance < extent*extent && distance < best) {
        best = distance;
        key = item.group.key;
      }
    }
    return key;
  }

  function pointerDown(event) {
    if (!event.isPrimary || !lastState || event.target.closest('button,input,label,.wt3d-ag-card-anchor,.wt3d-ag-orbital-rail')) return;
    if (event.target === minimapCanvas) {
      mapDrag = event.pointerId;
      handleMinimapJump(event);
    } else {
      drag = {id:event.pointerId, x:event.clientX, y:event.clientY, theta:targetTheta, phi:targetPhi,
        look:targetLook.clone(), pan:!activeKey && (event.button !== 0 || event.shiftKey),
        belt:beltTarget, key:event.button === 0 && !event.shiftKey ? hit(event) : null, moved:false};
      host.classList.add('is-dragging');
    }
    host.setPointerCapture?.(event.pointerId);
  }

  function pointerMove(event) {
    if (mapDrag === event.pointerId) return handleMinimapJump(event);
    if (!drag) {
      if (event.pointerType === 'mouse' && !event.target.closest('button')) hover(hit(event));
      return;
    }
    if (drag.id !== event.pointerId) return;
    const dx = event.clientX-drag.x, dy = event.clientY-drag.y;
    if (!drag.moved && Math.hypot(dx,dy)<5) return;
    drag.moved = true;
    hover(null);
    if (drag.pan) {
      pan(-dx*radius*.0018,-dy*radius*.0018,drag.look);
    } else if (activeKey && lastState.groups.length>1) {
      beltTarget = drag.belt - dx/clamp(width*.24,100,190);
    } else {
      targetTheta = drag.theta-dx*.007;
      targetPhi = clamp(drag.phi-dy*.005,.24,1.37);
      if (!activeKey) measure();
    }
    kickRender();
  }

  function pointerEnd(event) {
    if (mapDrag === event.pointerId) mapDrag = null;
    if (!drag || drag.id !== event.pointerId) return;
    const {moved,key,belt:initial} = drag;
    drag = null;
    host.classList.remove('is-dragging');
    if (event.type !== 'pointerup') beltTarget = initial;
    else if (!moved && key) onActivate(key);
    else if (activeKey && moved) choose(Math.round(beltTarget));
    kickRender();
  }

  function zoom(factor) {
    userZoom = clamp(userZoom*factor,.58,activeKey ? 1.6 : 2.25);
    kickRender();
  }

  function orbit(degrees) {
    if (activeKey && lastState.groups.length>1) return step(Math.sign(degrees));
    targetTheta -= degrees*Math.PI/180;
    kickRender();
  }

  function pan(dx,dz,base = targetLook) {
    if (activeKey) return;
    const s = Math.sin(theta), c = Math.cos(theta);
    const bound = layout.extent+5;
    targetLook.set(clamp(base.x+dx*c+dz*s,-bound,bound),0,clamp(base.z-dx*s+dz*c,-bound,bound));
    kickRender();
  }

  let lastWheel = -Infinity;
  function onWheel(event) {
    if (event.ctrlKey || event.metaKey || !event.deltaY) return;
    event.preventDefault();
    if (activeKey && lastState.groups.length>1) {
      if (event.timeStamp-lastWheel>260) {
        step(Math.sign(event.deltaY));
        lastWheel = event.timeStamp;
      }
    } else zoom(Math.exp(-event.deltaY*.001));
  }

  function resetView() {
    userZoom = 1;
    targetTheta = 0;
    targetPhi = overviewPhi();
    targetLook.set(0,0,0);
    beltTarget = 0;
    pageIndex = 0;
    if (activeKey) onActivate(null);
    else { measure(); kickRender(); }
  }

  function onKeyDown(event) {
    if (event.target !== host || event.metaKey || event.ctrlKey || !lastState) return;
    switch (event.key.toLowerCase()) {
      case 'arrowleft': orbit(-22); break;
      case 'arrowright': orbit(22); break;
      case 'arrowup':
      case 'arrowdown':
        targetPhi = clamp(targetPhi+(event.key.toLowerCase()==='arrowup' ? -.14 : .14),.24,1.37);
        if (!activeKey) measure();
        break;
      case 'w': pan(0,-2); break;
      case 's': pan(0,2); break;
      case 'a': pan(-2,0); break;
      case 'd': pan(2,0); break;
      case '+': case '=': zoom(1.16); break;
      case '-': zoom(1/1.16); break;
      case 'escape': case '0': resetView(); break;
      default: return;
    }
    event.preventDefault();
    kickRender();
  }

  function stopFrame() {
    if (rafId !== null) cancelAnimationFrame(rafId);
    rafId = null;
  }
  function onContextLost(event) {
    event.preventDefault();
    lost = true;
    stopFrame();
    host.hidden = true;
    onUnavailable?.('WebGL 暂不可用，仍可通过主题列表直接打开卡片。');
  }

  const listeners = new AbortController();
  const listen = (node,type,fn,options) => node.addEventListener(type,fn,{...options,signal:listeners.signal});
  listen(host,'contextmenu',event => event.preventDefault());
  listen(host,'pointerdown',pointerDown);
  listen(host,'pointermove',pointerMove);
  listen(host,'pointerup',pointerEnd);
  listen(host,'pointercancel',pointerEnd);
  listen(host,'lostpointercapture',pointerEnd);
  listen(host,'pointerleave',() => hover(null));
  listen(host,'wheel',onWheel,{passive:false});
  listen(host,'click',onClick);
  listen(host,'keydown',onKeyDown);
  listen(canvas,'webglcontextlost',onContextLost);
  listen(motion,'change',kickRender);
  const visibility = typeof IntersectionObserver === 'function' ? new IntersectionObserver(([entry]) => {
    offscreen = !entry.isIntersecting;
    if (offscreen) stopFrame();
    else kickRender();
  }) : null;
  visibility?.observe(host);
  const resizeObs = new ResizeObserver(resizeRenderer);
  resizeObs.observe(host);
  onThemeChange(applyTheme, listeners.signal);
  onDdlStyleChange(next => {
    ddlStyle = next;
    if (lastState) applyLayoutState(lastState);
    kickRender();
  }, listeners.signal);
  applyTheme(theme);
  resizeRenderer();

  return {
    update:applyLayoutState,
    setActive(next) {
      if (next !== activeKey && lastState && !hidden) applyLayoutState({...lastState,activeKey:next});
    },
    orbit,zoom,reset:resetView,
    setHidden(value) {
      if (hidden === value) return;
      hidden = value;
      host.hidden = value;
      if (value) stopFrame();
      else resizeRenderer();
    },
    destroy() {
      if (!alive) return;
      alive = false;
      stopFrame();
      listeners.abort();
      resizeObs.disconnect();
      visibility?.disconnect();
      delete stage.dataset.wt3dTheme;
      for (const item of islandObjects.values()) item.mesh.dispose();
      for (const item of cardObjects.values()) item.tether.dispose();
      for (const beam of gravityBeams) beam.mesh.dispose();
      for (const vis of ddlVisuals.values()) vis.dispose();
      for (const h of trackHandles) h.dispose();
      beltTrack?.dispose();
      cosmicEnv.dispose();
      renderer.dispose();
      host.remove();
    }
  };
}
