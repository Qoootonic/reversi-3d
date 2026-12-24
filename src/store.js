/** 端末内への保存。使えない環境（プライベートブラウズなど）でも遊べるようにする */
const PREFIX = 'othello3d.';
const memory = new Map();

function read(key, fallback) {
  try {
    const v = localStorage.getItem(PREFIX + key) ?? memory.get(key);
    return v == null ? fallback : JSON.parse(v);
  } catch {
    const v = memory.get(key);
    return v == null ? fallback : JSON.parse(v);
  }
}

function write(key, value) {
  const text = JSON.stringify(value);
  memory.set(key, text);
  try {
    localStorage.setItem(PREFIX + key, text);
    return true;
  } catch {
    return false;
  }
}

export const DEFAULTS = {
  mode: 'cpu', color: 1, level: 1, nickname: '',
  bgmOn: true, bgmVolume: 55, sfxOn: true, sfxVolume: 75,
  effects: true, high: true,
};
const num = (v, lo, hi, d) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);

export function loadSettings() {
  const s = { ...DEFAULTS, ...read('settings', {}) };
  s.mode = s.mode === 'two' ? 'two' : 'cpu';
  s.color = s.color === 2 ? 2 : 1;
  s.level = Math.round(num(s.level, 1, 5, 1));
  s.bgmVolume = num(s.bgmVolume, 0, 100, DEFAULTS.bgmVolume);
  s.sfxVolume = num(s.sfxVolume, 0, 100, DEFAULTS.sfxVolume);
  s.nickname = typeof s.nickname === 'string' ? s.nickname.slice(0, 12) : '';
  return s;
}
export const saveSettings = (s) => write('settings', s);

/** 最後に入った部屋と、その席の合鍵 */
export function loadRoom() {
  const r = read('room', null);
  return r && /^[A-Z0-9]{5}$/.test(r.code) && typeof r.token === 'string' ? r : null;
}
export const saveRoom = (room) => write('room', room);

export const SLOTS = 6;
export const loadAuto = () => read('auto', null);
export const saveAuto = (data) => write('auto', data);
export const loadSlots = () => {
  const s = read('slots', []);
  return Array.from({ length: SLOTS }, (_, i) => (Array.isArray(s) ? s[i] : null) ?? null);
};
export function saveSlot(i, data) {
  const s = loadSlots();
  s[i] = data;
  return write('slots', s);
}
