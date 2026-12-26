import {icon} from './icons.js';

// 沿用舞台已保存的偏好。主题属于设备，不进入工作台快照、撤销栈或账号同步。
const key = 'yuzhou.topics3d.theme';
const themes = new EventTarget();
const normalize = value => value === 'dark' ? 'dark' : 'light';
let current = 'light';

export function getTheme() {
  return current;
}

export function onThemeChange(callback, signal) {
  themes.addEventListener('change', () => callback(current), {signal});
}

function applyTheme(value) {
  const previous = current;
  current = normalize(value);
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = current;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = current === 'dark' ? '#101328' : '#f5f4ff';
    for (const button of document.querySelectorAll('[data-cosmos-theme]')) {
      button.setAttribute('aria-pressed', String(button.dataset.cosmosTheme === current));
    }
  }
  if (previous !== current) themes.dispatchEvent(new Event('change'));
}

export function setTheme(value) {
  if (value !== 'dark' && value !== 'light') return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // 隐私模式仍允许本次会话在各页面与三维舞台间同步。
  }
  applyTheme(value);
}

export function themeSwitch() {
  const moon = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M20.6 14A9 9 0 0 1 10 3.4 9 9 0 1 0 20.6 14Z"/></svg>';
  return `<div class="cos-theme-switch" role="group" aria-label="应用主题">
    <button type="button" data-cosmos-theme="light" aria-pressed="${current === 'light'}" aria-label="浅色" title="浅色">${icon('sun',16)}<span>浅色</span></button>
    <button type="button" data-cosmos-theme="dark" aria-pressed="${current === 'dark'}" aria-label="深空" title="深空">${moon}<span>深空</span></button>
  </div>`;
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  let saved;
  try { saved = window.localStorage.getItem(key); } catch { /* 存储受限，默认浅色 */ }
  applyTheme(saved);
  document.addEventListener('click', event => {
    const button = event.target.closest?.('[data-cosmos-theme]');
    if (button) setTheme(button.dataset.cosmosTheme);
  });
  window.addEventListener('storage', event => {
    if (event.key === key || event.key === null) applyTheme(event.newValue);
  });
}
