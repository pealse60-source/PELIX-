'use strict';
// In-app shortcut manager. Bindings are matched on before-input-event for every browser view,
// so they work identically in chrome UI, internal pages and website content without OS-level hooks.
const { EventEmitter } = require('events');

const HOTKEY_ACTIONS = [
  { id: 'newTab', default: 'Ctrl+T', group: 'tabs' },
  { id: 'closeTab', default: 'Ctrl+W', group: 'tabs' },
  { id: 'restoreTab', default: 'Ctrl+Shift+T', group: 'tabs' },
  { id: 'nextTab', default: 'Ctrl+Tab', group: 'tabs' },
  { id: 'prevTab', default: 'Ctrl+Shift+Tab', group: 'tabs' },
  { id: 'tab1', default: 'Ctrl+1', group: 'tabs' },
  { id: 'tab2', default: 'Ctrl+2', group: 'tabs' },
  { id: 'tab3', default: 'Ctrl+3', group: 'tabs' },
  { id: 'tab4', default: 'Ctrl+4', group: 'tabs' },
  { id: 'tab5', default: 'Ctrl+5', group: 'tabs' },
  { id: 'tab6', default: 'Ctrl+6', group: 'tabs' },
  { id: 'tab7', default: 'Ctrl+7', group: 'tabs' },
  { id: 'tab8', default: 'Ctrl+8', group: 'tabs' },
  { id: 'tab9', default: 'Ctrl+9', group: 'tabs' },
  { id: 'duplicateTab', default: '', group: 'tabs' },
  { id: 'muteTab', default: 'Ctrl+M', group: 'tabs' },
  { id: 'newWindow', default: 'Ctrl+N', group: 'window' },
  { id: 'newPrivate', default: 'Ctrl+Shift+N', group: 'window' },
  { id: 'focusAddress', default: 'Ctrl+L', group: 'navigation' },
  { id: 'reload', default: 'Ctrl+R', group: 'navigation' },
  { id: 'hardReload', default: 'Ctrl+Shift+R', group: 'navigation' },
  { id: 'back', default: 'Alt+Left', group: 'navigation' },
  { id: 'forward', default: 'Alt+Right', group: 'navigation' },
  { id: 'home', default: 'Alt+Home', group: 'navigation' },
  { id: 'zoomIn', default: 'Ctrl+=', group: 'navigation' },
  { id: 'zoomOut', default: 'Ctrl+-', group: 'navigation' },
  { id: 'zoomReset', default: 'Ctrl+0', group: 'navigation' },
  { id: 'bookmark', default: 'Ctrl+D', group: 'tools' },
  { id: 'history', default: 'Ctrl+H', group: 'tools' },
  { id: 'downloads', default: 'Ctrl+J', group: 'tools' },
  { id: 'bookmarksManager', default: 'Ctrl+Shift+O', group: 'tools' },
  { id: 'settings', default: 'Ctrl+,', group: 'tools' },
  { id: 'hotkeys', default: '', group: 'tools' },
  { id: 'musicBar', default: 'Ctrl+Shift+M', group: 'tools' },
  { id: 'screenshot', default: 'Ctrl+Shift+S', group: 'tools' },
  { id: 'pip', default: 'F9', group: 'tools' },
  { id: 'toggleSidebar', default: 'Ctrl+B', group: 'layout' },
  { id: 'bookmarksBar', default: 'Ctrl+Shift+B', group: 'layout' },
  { id: 'splitView', default: '', group: 'layout' },
  { id: 'fullscreen', default: 'F11', group: 'window' },
  { id: 'extensions', default: '', group: 'tools' }
];

const MOD_ORDER = ['Ctrl', 'Alt', 'Shift', 'Super'];
const KEY_ALIASES = {
  control: 'Ctrl', ctrl: 'Ctrl', alt: 'Alt', option: 'Alt', shift: 'Shift', meta: 'Super', super: 'Super', win: 'Super', cmd: 'Super', command: 'Super',
  esc: 'Escape', escape: 'Escape', space: 'Space', ' ': 'Space', spacebar: 'Space', enter: 'Enter', return: 'Enter', tab: 'Tab',
  backspace: 'Backspace', delete: 'Delete', del: 'Delete', insert: 'Insert', home: 'Home', end: 'End', pageup: 'PageUp', pagedown: 'PageDown',
  up: 'Up', arrowup: 'Up', down: 'Down', arrowdown: 'Down', left: 'Left', arrowleft: 'Left', right: 'Right', arrowright: 'Right',
  plus: '=', equal: '=', '=': '=', minus: '-', '-': '-', comma: ',', ',': ',', period: '.', '.': '.', slash: '/', '/': '/',
  backslash: '\\', '\\': '\\', semicolon: ';', ';': ';', quote: "'", "'": "'", backquote: '`', '`': '`', bracketleft: '[', bracketright: ']'
};

function normalizeKey(rawKey) {
  if (rawKey === undefined || rawKey === null) return '';
  const key = String(rawKey);
  const low = key.toLowerCase();
  if (KEY_ALIASES[low]) return KEY_ALIASES[low];
  if (/^f([1-9]|1[0-2])$/i.test(key)) return key.toUpperCase();
  if (key.length === 1) return key.toUpperCase();
  if (key === '+') return '=';
  return '';
}

/** Parse "ctrl + shift + t" → "Ctrl+Shift+T". Returns '' if invalid. */
function normalizeAccelerator(accel) {
  if (!accel || typeof accel !== 'string') return '';
  const parts = accel.split('+').map((p) => p.trim()).filter(Boolean);
  // "Ctrl++" or "Ctrl+Plus" is handled by KEY_ALIASES only if tokenized properly; replace trailing bare '+' token.
  const mods = new Set();
  let key = '';
  for (let token of parts) {
    const low = token.toLowerCase();
    if (low === 'ctrl' || low === 'control') { mods.add('Ctrl'); continue; }
    if (low === 'alt' || low === 'option') { mods.add('Alt'); continue; }
    if (low === 'shift') { mods.add('Shift'); continue; }
    if (low === 'super' || low === 'meta' || low === 'win' || low === 'cmd') { mods.add('Super'); continue; }
    if (low === 'plus') { key = '='; continue; }
    key = normalizeKey(token);
  }
  if (!key) return '';
  const ordered = MOD_ORDER.filter((m) => mods.has(m));
  return [...ordered, key].join('+');
}

function isValidBinding(accel) {
  const norm = normalizeAccelerator(accel);
  if (!norm) return false;
  const parts = norm.split('+');
  const key = parts[parts.length - 1];
  const hasModifier = parts.length > 1;
  // Single keys are allowed only for function keys (F1–F12); everything else needs a modifier.
  if (!hasModifier && !/^F([1-9]|1[0-2])$/.test(key)) return false;
  return true;
}

/** Map a physical keyboard code to the logical key used by shortcuts, so layouts do not break bindings. */
function codeToKey(code) {
  if (typeof code !== 'string' || !code) return '';
  if (code.startsWith('Key') && code.length === 4) return code.charAt(3);
  if (code.startsWith('Digit') && code.length === 6) return code.charAt(5);
  const map = {
    Space: 'Space', Equal: '=', Minus: '-', Comma: ',', Period: '.', Slash: '/', Backslash: '\\',
    Semicolon: ';', Quote: "'", Backquote: '`', BracketLeft: '[', BracketRight: ']',
    Enter: 'Enter', Tab: 'Tab', Backspace: 'Backspace', Delete: 'Delete', Insert: 'Insert',
    Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown',
    ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
    Escape: 'Escape'
  };
  if (map[code]) return map[code];
  if (/^F([1-9]|1[0-2])$/.test(code)) return code.toUpperCase();
  if (code.startsWith('Numpad') && code.length === 7) return code.charAt(6);
  return '';
}

/** Convert before-input-event `input` into canonical accelerator, or '' if only modifiers are pressed. */
function eventToAccelerator(input) {
  if (!input || input.type !== 'keyDown') return '';
  const codeKey = codeToKey(input.code);
  const key = normalizeKey(codeKey || input.key);
  if (!key) return '';
  if (['Control', 'Alt', 'Shift', 'Super'].includes(String(input.key))) return '';
  const mods = [];
  if (input.control) mods.push('Ctrl');
  if (input.alt) mods.push('Alt');
  if (input.shift) mods.push('Shift');
  if (input.meta) mods.push('Super');
  return [...mods, key].join('+');
}

class HotkeyManager extends EventEmitter {
  constructor(ctx) {
    super();
    this.ctx = ctx;
    this.captureWcId = null;
    this.rebuild();
  }

  rebuild() {
    const store = this.ctx.settings;
    const overrides = store.get('hotkeys.overrides', {}) || {};
    const disabled = new Set(store.get('hotkeys.disabled', []) || []);
    this.bindings = HOTKEY_ACTIONS.map((a) => {
      const hasOverride = Object.prototype.hasOwnProperty.call(overrides, a.id);
      const custom = hasOverride ? overrides[a.id] : a.default;
      const isDisabled = disabled.has(a.id);
      return {
        id: a.id, group: a.group, default: a.default, accelerator: isDisabled ? '' : (normalizeAccelerator(custom) || ''),
        enabled: !isDisabled, isCustom: hasOverride || isDisabled, raw: isDisabled ? '' : (custom || '')
      };
    });
    this.map = new Map();
    for (const b of this.bindings) if (b.enabled && b.accelerator) {
      if (this.map.has(b.accelerator)) b.conflictWith = this.map.get(b.accelerator).id;
      else this.map.set(b.accelerator, b);
    }
    this.conflicts = [];
    for (const b of this.bindings) if (b.enabled && b.accelerator && this.map.get(b.accelerator) && this.map.get(b.accelerator).id !== b.id) {
      this.conflicts.push({ a: this.map.get(b.accelerator).id, b: b.id, accelerator: b.accelerator });
    }
  }

  list() {
    return {
      actions: this.bindings.map((b) => {
        const meta = HOTKEY_ACTIONS.find((a) => a.id === b.id);
        return { id: b.id, group: meta.group, default: meta.default, accelerator: b.accelerator, enabled: b.enabled, isCustom: b.isCustom, conflict: !!b.conflictWith };
      }),
      conflicts: this.conflicts
    };
  }

  setCapture(wcId) { this.captureWcId = wcId; }

  setBinding(actionId, accelerator, { force = false } = {}) {
    const meta = HOTKEY_ACTIONS.find((a) => a.id === actionId);
    if (!meta) return { ok: false, error: 'Неизвестное действие' };
    const overrides = { ...(this.ctx.settings.get('hotkeys.overrides', {}) || {}) };
    let disabled = (this.ctx.settings.get('hotkeys.disabled', []) || []).slice();
    if (accelerator === null || accelerator === undefined || accelerator === '') {
      // Disable action.
      if (!disabled.includes(actionId)) disabled.push(actionId);
      this.ctx.settings.set('hotkeys.overrides', overrides);
      this.ctx.settings.set('hotkeys.disabled', disabled, { immediate: true });
      this.rebuild(); this.emit('changed');
      return { ok: true, disabled: true };
    }
    if (!isValidBinding(accelerator)) return { ok: false, error: 'Некорректная комбинация. Нужен модификатор (Ctrl/Alt/Shift) или функциональная клавиша F1–F12.' };
    const norm = normalizeAccelerator(accelerator);
    // Conflict check against other enabled actions (using current overrides, ignoring this action).
    const conflict = this.bindings.find((b) => b.id !== actionId && b.enabled && b.accelerator === norm);
    if (conflict && !force) return { ok: false, conflict: conflict.id, accelerator: norm, error: 'Комбинация уже назначена' };
    if (conflict && force) disabled = disabled.filter((id) => id !== conflict.id);
    disabled = disabled.filter((id) => id !== actionId);
    if (norm === meta.default) delete overrides[actionId]; else overrides[actionId] = norm;
    this.ctx.settings.set('hotkeys.overrides', overrides);
    this.ctx.settings.set('hotkeys.disabled', disabled, { immediate: true });
    this.rebuild(); this.emit('changed');
    return { ok: true, accelerator: norm };
  }

  disable(actionId, disabled) {
    let list = (this.ctx.settings.get('hotkeys.disabled', []) || []).slice();
    if (disabled) { if (!list.includes(actionId)) list.push(actionId); }
    else list = list.filter((id) => id !== actionId);
    this.ctx.settings.set('hotkeys.disabled', list, { immediate: true });
    this.rebuild(); this.emit('changed');
    return { ok: true };
  }

  resetOne(actionId) {
    const overrides = { ...(this.ctx.settings.get('hotkeys.overrides', {}) || {}) };
    delete overrides[actionId];
    const disabled = (this.ctx.settings.get('hotkeys.disabled', []) || []).filter((id) => id !== actionId);
    this.ctx.settings.set('hotkeys.overrides', overrides);
    this.ctx.settings.set('hotkeys.disabled', disabled, { immediate: true });
    this.rebuild(); this.emit('changed');
    return { ok: true };
  }

  resetAll() {
    this.ctx.settings.set('hotkeys.overrides', {});
    this.ctx.settings.set('hotkeys.disabled', [], { immediate: true });
    this.rebuild(); this.emit('changed');
    return { ok: true };
  }

  /** Returns actionId if the input matches an enabled binding, else null. */
  match(input) {
    if (!input || input.type !== 'keyDown') return null;
    const accel = eventToAccelerator(input);
    if (!accel) return null;
    const b = this.map.get(accel);
    return b && !b.conflictWith ? b.id : null;
  }
}

module.exports = { HotkeyManager, HOTKEY_ACTIONS, normalizeAccelerator, isValidBinding, eventToAccelerator };
