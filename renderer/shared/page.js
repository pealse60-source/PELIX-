/* PELIX — shared DOM/control helpers for internal pages (loaded after pelix://shared/ui.js). */
(function () {
  'use strict';
  const PG = window.PG;

  function h() { return PG.h.apply(PG, arguments); }
  function t(key, vars) { return PG.t(key, vars); }
  function esc(s) { return PG.esc(s); }
  function icon(name, size, cls) { return h('span', { class: cls || 'ic', html: PG.icon(name, size || 16) }); }
  function clear(node) { while (node && node.firstChild) node.removeChild(node.firstChild); return node; }
  function call(method, payload) { return PG.call(method, payload); }

  function btn(label, cls, onClick, iconName, title) {
    const kids = [];
    if (iconName) kids.push(icon(iconName, 14));
    kids.push(h('span', { text: label }));
    return h('button', { class: `btn ${cls || ''}`.trim(), type: 'button', title: title || undefined, onClick }, kids);
  }
  function ibtn(iconName, title, cls, onClick) {
    return h('button', { class: `icon-btn ${cls || ''}`.trim(), type: 'button', title: title || '', 'aria-label': title || '', onClick, html: PG.icon(iconName, 16) });
  }
  function pageHead(title, sub, actions) {
    return h('div', { class: 'page-head' },
      h('div', { class: 'grow' }, h('h1', { text: title }), sub ? h('div', { class: 'sub', text: sub }) : null),
      ...(actions || [])
    );
  }
  function card(opts, ...kids) {
    const o = typeof opts === 'string' ? { title: opts } : (opts || {});
    const head = o.title ? h('h2', null, o.icon ? icon(o.icon, 17) : null, h('span', { text: o.title })) : null;
    return h('section', { class: `card ${o.cls || ''}`.trim() },
      head,
      o.desc ? h('div', { class: 'desc', text: o.desc }) : null,
      ...kids
    );
  }
  function setting(name, sub, ctrl, cls) {
    return h('div', { class: `setting ${cls || ''}`.trim() },
      h('div', { class: 'meta' }, h('div', { class: 'name', text: name }), sub ? h('div', { class: 'sub', text: sub }) : null),
      h('div', { class: `ctrl ${cls === 'col' ? '' : ''}`.trim() }, ctrl)
    );
  }
  function switchInput(checked, onChange, disabled) {
    const input = h('input', { type: 'checkbox', checked: !!checked, disabled: !!disabled });
    input.addEventListener('change', () => onChange(input.checked));
    return h('label', { class: 'switch' }, input, h('span', { class: 'track' }));
  }
  function toggleRow(name, sub, checked, onChange, disabled) {
    return setting(name, sub, switchInput(checked, onChange, disabled));
  }
  function selectRow(name, sub, value, options, onChange, disabled) {
    const sel = h('select', { class: 'input', disabled: !!disabled },
      ...options.map((o) => h('option', { value: o.value, selected: String(o.value) === String(value), text: o.label }))
    );
    sel.addEventListener('change', () => onChange(sel.value));
    return setting(name, sub, sel);
  }
  function inputRow(name, sub, value, placeholder, onCommit, opts) {
    const o = opts || {};
    const input = h('input', { class: `input ${o.mono ? 'mono' : ''}`.trim(), type: o.type || 'text', value: value === undefined || value === null ? '' : String(value), placeholder: placeholder || '', min: o.min, max: o.max, step: o.step, spellcheck: 'false' });
    let timer = null;
    if (o.live) input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => onCommit(input.value, input), o.liveMs || 280); });
    else input.addEventListener('change', () => onCommit(input.value, input));
    return setting(name, sub, o.action ? h('div', { class: 'row' }, input, o.action) : input);
  }
  function rangeRow(name, sub, value, min, max, step, onChange, format) {
    const label = h('span', { class: 'mono', text: format ? format(value) : String(value) });
    const input = h('input', { type: 'range', min, max, step, value: Number(value) || 0 });
    input.addEventListener('input', () => { label.textContent = format ? format(Number(input.value)) : String(input.value); });
    input.addEventListener('change', () => onChange(Number(input.value)));
    return setting(name, sub, h('div', { class: 'row' }, input, label));
  }
  function colorRow(name, sub, value, onChange) {
    const cur = /^#[0-9a-f]{6}$/i.test(String(value || '')) ? String(value) : '#ff2a3d';
    const picker = h('input', { type: 'color', class: 'input', value: cur, title: name });
    const hex = h('input', { type: 'text', class: 'input hex mono', value: cur, maxlength: '7', spellcheck: 'false' });
    let saveTimer = null;
    const commit = (v) => { clearTimeout(saveTimer); saveTimer = setTimeout(() => onChange(v), 180); };
    picker.addEventListener('input', () => { hex.value = picker.value; commit(picker.value); });
    hex.addEventListener('change', () => {
      let v = hex.value.trim(); if (v && v[0] !== '#') v = `#${v}`;
      if (!/^#[0-9a-f]{6}$/i.test(v)) { hex.value = picker.value; return; }
      picker.value = v; hex.value = v.toLowerCase(); onChange(v.toLowerCase());
    });
    return setting(name, sub, h('div', { class: 'color-row' }, picker, hex));
  }

  function promptForm(opts) {
    const o = opts || {};
    return new Promise((resolve) => {
      const back = h('div', { class: 'modal-back' });
      const form = h('form', { class: 'modal prompt-form', novalidate: 'novalidate' });
      form.appendChild(h('h3', { text: o.title || '' }));
      if (o.message) form.appendChild(h('p', { text: o.message }));
      const fields = o.fields || [];
      const inputs = {};
      for (const f of fields) {
        const id = `pf-${f.name}-${Math.random().toString(36).slice(2, 6)}`;
        let ctrl;
        if (f.type === 'textarea') ctrl = h('textarea', { class: 'input', id, placeholder: f.placeholder || '' });
        else if (f.type === 'select') ctrl = h('select', { class: 'input', id }, ...(f.options || []).map((x) => h('option', { value: x.value, text: x.label, selected: String(x.value) === String(f.value === undefined ? '' : f.value) })));
        else ctrl = h('input', { class: 'input', id, type: f.type || 'text', value: f.value === undefined || f.value === null ? '' : String(f.value), placeholder: f.placeholder || '', maxlength: f.maxLength || 300, spellcheck: 'false', autocomplete: 'off' });
        if (f.type !== 'select') ctrl.value = f.value === undefined || f.value === null ? '' : String(f.value);
        inputs[f.name] = ctrl;
        form.appendChild(h('div', { class: 'field' }, h('label', { for: id, text: f.label || '' }), ctrl));
      }
      form.appendChild(h('div', { class: 'actions' },
        h('button', { class: 'btn', type: 'button', text: o.cancelLabel || t('dialog.cancel'), onClick: () => done(null) }),
        h('button', { class: `btn ${o.danger ? 'danger' : 'primary'}`, type: 'submit', text: o.submitLabel || t('dialog.ok') })
      ));
      const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(null); } };
      function done(v) {
        try { back.remove(); } catch (_) {}
        document.removeEventListener('keydown', onKey, true);
        resolve(v);
      }
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const out = {};
        for (const f of fields) out[f.name] = inputs[f.name].value;
        done(out);
      });
      back.addEventListener('mousedown', (e) => { if (e.target === back) done(null); });
      document.addEventListener('keydown', onKey, true);
      back.appendChild(form);
      document.body.appendChild(back);
      const first = inputs[fields[0] && fields[0].name];
      if (first) { try { first.focus(); if (first.select) first.select(); } catch (_) {} }
    });
  }

  function fillIcons(root) {
    (root || document).querySelectorAll('[data-icon]').forEach((el) => { el.innerHTML = PG.icon(el.getAttribute('data-icon'), Number(el.getAttribute('data-size')) || 16); });
  }
  function toast(text, kind) { PG.toast(text, kind); }
  function errToast(res) { toast((res && res.error) || t('toast.actionFailed'), 'error'); }
  if (document.readyState !== 'loading') fillIcons(document); else document.addEventListener('DOMContentLoaded', () => fillIcons(document));

  window.PU = {
    h, t, esc, icon, clear, call, btn, ibtn, pageHead, card, setting, switchInput, toggleRow, selectRow, inputRow, rangeRow, colorRow, promptForm, toast, errToast, fillIcons
  };
})();
