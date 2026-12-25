import { LEVELS } from '../ai/levels.js';
import { SLOTS } from '../store.js';

const modal = document.getElementById('modal');
let current = null;

/**
 * 窓を開く。data-act を持つボタンが押されると、その値で終わる。
 * 外側のタップや Esc は cancel 扱い（locked のときは無視）。
 */
export function openDialog(html, { setup, locked = false, clear = false, wide = false } = {}) {
  closeDialog('cancel');
  return new Promise((resolve) => {
    modal.innerHTML = `<div class="panel ${wide ? 'result' : ''}" role="dialog" aria-modal="true">${html}</div>`;
    modal.hidden = false;
    modal.classList.toggle('clear', clear);
    const back = document.activeElement;
    const done = (v) => {
      current = null;
      modal.hidden = true;
      modal.innerHTML = '';
      removeEventListener('keydown', key);
      back?.focus?.({ preventScroll: true });
      resolve(v);
    };
    const key = (e) => { if (e.key === 'Escape' && !locked) done('cancel'); };
    addEventListener('keydown', key);
    modal.onclick = (e) => {
      const b = e.target.closest('[data-act]');
      if (b && !b.disabled) done(b.dataset.act);
      else if (e.target === modal && !locked && !clear) done('cancel');
    };
    current = done;
    setup?.(modal.firstElementChild);
    modal.querySelector('.btn.main')?.focus({ preventScroll: true });
  });
}

export function closeDialog(value = 'cancel') { current?.(value); }
export const dialogOpen = () => !!current;

export const confirmDialog = (title, text, ok, cancel = 'やめる') => openDialog(
  `<h2>${title}</h2><p>${text}</p><div class="actions"><button class="btn" data-act="cancel">${cancel}</button><button class="btn main" data-act="ok">${ok}</button></div>`,
).then((v) => v === 'ok');

// fieldset と legend は Safari で横に並ばないので使わず、同じ意味を role で伝える
export const field = (name, body, attrs = '') => `<div class="field" role="group" aria-label="${name}" ${attrs}><span class="label" aria-hidden="true">${name}</span>${body}</div>`;

export const seg = (name, legend, options, value) => field(legend, `<div class="seg">${options
  .map(([v, t]) => `<label><input type="radio" name="${name}" value="${v}" ${String(v) === String(value) ? 'checked' : ''}><span>${t}</span></label>`).join('')}</div>`, `data-row="${name}"`);

const gameRows = (s) => seg('mode', '対戦相手', [['cpu', 'CPU'], ['two', '人間（2人で交互）']], s.mode)
  + seg('color', '自分の色', [[1, '黒（先手）'], [2, '白']], s.color)
  + seg('level', 'CPUの強さ', LEVELS.map((l) => [l.id, l.name]), s.level)
  + '<p class="note" data-row="two">この端末を2人で交互に使って、人間同士で対局します。手前が黒（先手）、奥が白です。</p>';

const volume = (key, name, s) => field(name, `<div class="vol"><div class="seg">${[[1, 'オン'], [0, 'オフ']]
  .map(([v, t]) => `<label><input type="radio" name="${key}On" value="${v}" ${!!v === s[`${key}On`] ? 'checked' : ''}><span>${t}</span></label>`).join('')}</div>
  <input type="range" name="${key}Volume" min="0" max="100" value="${s[`${key}Volume`]}" aria-label="${name}の音量"><output>${s[`${key}Volume`]}</output></div>`);

function bind(root, settings, onChange) {
  const rows = () => {
    for (const [r, mode] of [['color', 'cpu'], ['level', 'cpu'], ['two', 'two']]) {
      root.querySelector(`[data-row="${r}"]`).style.display = settings.mode === mode ? '' : 'none';
    }
  };
  rows();
  root.addEventListener('input', (e) => {
    const { name, value } = e.target;
    if (name === 'mode') settings.mode = value;
    else if (/On$|^effects$|^high$/.test(name)) settings[name] = value === '1';
    else settings[name] = Number(value);
    if (e.target.type === 'range') e.target.nextElementSibling.textContent = value;
    rows();
    onChange(name);
  });
}

export const newGameDialog = (settings, onChange) => openDialog(
  `<h2>新規対局</h2>${gameRows(settings)}<div class="actions"><button class="btn" data-act="cancel">やめる</button><button class="btn main" data-act="ok">対局を始める</button></div>`,
  { setup: (r) => bind(r, settings, onChange) },
).then((v) => v === 'ok');

export const settingsDialog = (settings, onChange, inGame) => openDialog(
  `<h2>設定</h2>${gameRows(settings)}${inGame ? '<p class="note">対戦相手と色は、次の新規対局から変わります。強さはすぐに変わります。</p>' : ''}
  ${volume('bgm', 'BGM', settings)}${volume('sfx', '効果音', settings)}
  ${seg('effects', 'グラス・ほこり', [[1, '表示する'], [0, '表示しない']], settings.effects ? 1 : 0)}
  ${seg('high', '画質', [[1, '高画質'], [0, '軽い']], settings.high ? 1 : 0)}
  <div class="actions"><button class="btn main" data-act="cancel">閉じる</button></div>`,
  { setup: (r) => bind(r, settings, onChange) },
);

/** describe(data) は { title, detail } を返す。壊れたデータなら null */
export const saveDialog = (slots, describe, canSave) => openDialog(
  `<h2>保存・読込</h2><div class="slots">${Array.from({ length: SLOTS }, (_, i) => {
    const d = slots[i] && describe(slots[i]);
    return `<div><span>${i + 1}</span><span>${d ? `${d.title}<small>${d.detail}</small>` : '<span class="note">空き</span>'}</span>
      <button class="btn" data-act="save:${i}" ${canSave ? '' : 'disabled'}>${d ? '上書き' : '保存'}</button>
      <button class="btn" data-act="load:${i}" ${d ? '' : 'disabled'}>読込</button></div>`;
  }).join('')}</div><div class="actions"><button class="btn main" data-act="cancel">閉じる</button></div>`,
);
