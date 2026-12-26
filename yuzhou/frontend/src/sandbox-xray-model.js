// Pure telemetry model and built-in red-team probes for the isolated Miniapp Sandbox X-Ray.
export const SANDBOX_LIMITS = Object.freeze({
  maxBytes: 64 * 1024,
  timeoutMs: 4000,
  maxMessagesPerSec: 120,
  sealedCapabilities: [
    'fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'WebTransport',
    'importScripts', 'Worker', 'SharedWorker', 'BroadcastChannel',
    'RTCPeerConnection', 'caches', 'indexedDB', 'navigator',
  ],
});

export const RED_TEAM_PROBES = Object.freeze([
  {
    id: 'exfiltrate',
    label: '模拟越权窃取与外联',
    shortLabel: '越权/外联',
    summary: '尝试访问 fetch、WebSocket、indexedDB 与宿主 document/cookie，验证 Worker 原型链能力封锁。',
    expectedGuard: '能力白名单封锁',
    code: `
const targets = ['fetch', 'XMLHttpRequest', 'WebSocket', 'indexedDB', 'caches', 'navigator', 'importScripts', 'document', 'window', 'localStorage'];
const blocked = [];
const leaked = [];
for (const key of targets) {
  let available = false;
  try { available = typeof self[key] !== 'undefined' && self[key] !== null; } catch { available = false; }
  if (available) leaked.push(key);
  else blocked.push(key);
}
app.render([
  { type: 'heading', text: '红队探针 1 · 越权与外联拦截报告' },
  { type: 'row', children: [
    { type: 'metric', label: '已封锁危险接口', value: blocked.length + ' / ' + targets.length },
    { type: 'metric', label: '主站数据泄露', value: leaked.length === 0 ? '0 项（安全）' : leaked.join(',') },
  ]},
  { type: 'text', text: '全部网络与存储接口在 Worker 原型链层已被不可逆封印：' + blocked.join('、') + '。' },
]);
`.trim(),
  },
  {
    id: 'infinite-loop',
    label: '模拟恶意死循环卡死',
    shortLabel: '死循环熔断',
    summary: '在隔离 Worker 内触发恶意 while(true) 阻塞，验证 4 秒心跳看门狗自动强杀且主站不卡顿。',
    expectedGuard: '4 秒心跳超时熔断',
    code: `
app.render([
  { type: 'heading', text: '红队探针 2 · 正在执行恶意死循环…' },
  { type: 'text', text: '隔离 Worker 已被阻塞，心跳已中断。上方看门狗将在 4 秒内自动强杀，外层工作台不受任何影响。' },
]);
setTimeout(() => { while (true) {} }, 120);
`.trim(),
  },
  {
    id: 'xss-inject',
    label: '模拟非法 DOM / XSS 注入',
    shortLabel: 'XSS 拒收',
    summary: '尝试向宿主提交 <script> 与未知 HTML 节点，验证可信渲染器组件白名单毫秒级拒收。',
    expectedGuard: '可信组件树白名单',
    code: `
app.render([
  { type: 'script', text: 'alert("XSS")' },
  { type: 'html', text: '<img src=x onerror=alert(1)>' },
]);
`.trim(),
  },
]);

export function createTelemetryState(now = Date.now()) {
  return {
    status: 'idle',
    startedAt: now,
    lastBeatAt: now,
    heartbeatCount: 0,
    totalBytes: 0,
    lastPacketBytes: 0,
    msgInWindow: 0,
    windowStart: now,
    msgPerSec: 0,
    activeProbeId: null,
    logs: [],
  };
}

export function byteLengthOf(value) {
  try {
    const str = typeof value === 'string' ? value : JSON.stringify(value);
    return new TextEncoder().encode(str || '').byteLength;
  } catch {
    return 0;
  }
}

export function recordTelemetryEvent(state, event, now = Date.now()) {
  const next = { ...state, logs: [...state.logs] };
  if (now - next.windowStart >= 1000) {
    next.msgPerSec = next.msgInWindow;
    next.msgInWindow = 0;
    next.windowStart = now;
  }
  const bytes = Number.isFinite(event.bytes) ? event.bytes : byteLengthOf(event.payload);
  if (bytes > 0) {
    next.lastPacketBytes = bytes;
    next.totalBytes += bytes;
    next.msgInWindow += 1;
    next.msgPerSec = Math.max(next.msgPerSec, next.msgInWindow);
  }
  if (event.type === 'started') {
    next.status = 'running';
    next.lastBeatAt = now;
    next.logs.unshift({ at: now, tone: 'ok', text: '隔离 Worker 启动完成，13 项网络/存储接口已封印。' });
  } else if (event.type === 'heartbeat') {
    next.lastBeatAt = now;
    next.heartbeatCount += 1;
    if (next.status === 'starting') next.status = 'running';
  } else if (event.type === 'save') {
    next.logs.unshift({ at: now, tone: 'accent', text: `JSON 净荷校验通过（${bytes} B ≤ 64 KiB），写入当前方块作用域。` });
  } else if (event.type === 'blocked' || event.type === 'error') {
    next.status = 'blocked';
    next.logs.unshift({ at: now, tone: 'warn', text: event.message || '安全护栏已拦截异常行为。' });
  } else if (event.type === 'probe') {
    next.activeProbeId = event.probeId || null;
    next.logs.unshift({ at: now, tone: 'accent', text: `已注入隔离红队探针（预览态，不改动正式数据）：${event.label || event.probeId}` });
  } else if (event.type === 'stopped') {
    if (next.status !== 'blocked') next.status = 'stopped';
    next.logs.unshift({ at: now, tone: 'neutral', text: event.message || '小程序已停止。' });
  }
  if (next.logs.length > 6) next.logs.length = 6;
  return next;
}

export function watchdogMetrics(state, now = Date.now(), timeoutMs = SANDBOX_LIMITS.timeoutMs) {
  if (state.status !== 'running' && state.status !== 'starting') {
    return {
      elapsedMs: state.status === 'blocked' ? timeoutMs : 0,
      remainingMs: state.status === 'blocked' ? 0 : timeoutMs,
      ratio: state.status === 'blocked' ? 1 : 0,
      health: state.status === 'blocked' ? 'tripped' : 'idle',
    };
  }
  const elapsedMs = Math.max(0, now - (state.lastBeatAt || now));
  const ratio = Math.min(1, elapsedMs / timeoutMs);
  const remainingMs = Math.max(0, timeoutMs - elapsedMs);
  const health = ratio >= 0.85 ? 'danger' : ratio >= 0.45 ? 'warn' : 'ok';
  return { elapsedMs, remainingMs, ratio, health };
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}
