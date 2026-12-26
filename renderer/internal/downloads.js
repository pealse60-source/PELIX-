/* PELIX — downloads page: live download list, pause/resume/cancel/retry, scan, open folder. */
(function () {
  'use strict';
  const { h, t, icon, clear, call, btn, toast } = window.PU;
  const PG = window.PG;
  const $ = (id) => document.getElementById(id);
  const S = { data: null, loading: false, timer: null, lang: '' };
  const ACTIVE = ['queued', 'downloading', 'paused'];

  function dlIcon(mime) {
    const m = String(mime || '').toLowerCase();
    if (m.startsWith('audio/')) return 'music';
    if (m.startsWith('video/')) return 'play';
    if (m.startsWith('image/')) return 'image';
    if (/zip|rar|7z|tar|gzip|compressed/.test(m)) return 'database';
    if (m.startsWith('text/')) return 'file';
    return 'download';
  }

  function actionsFor(it) {
    const out = [];
    const act = (labelKey, ic, action, cls) => out.push(h('button', { class: `icon-btn ${cls || ''}`.trim(), type: 'button', title: t(labelKey), 'aria-label': t(labelKey), 'data-action': action, html: PG.icon(ic, 15), onClick: () => cmd(action, it.id) }));
    const textBtn = (labelKey, ic, action, cls) => out.push(btn(t(labelKey), `sm ${cls || ''}`.trim(), () => cmd(action, it.id), ic));
    if (it.state === 'downloading' || it.state === 'queued') {
      if (it.canPause) act('downloads.action.pause', 'pause', 'pause');
      act('downloads.action.cancel', 'x', 'cancel', 'danger');
    } else if (it.state === 'paused') {
      act('downloads.action.resume', 'play', 'resume');
      act('downloads.action.cancel', 'x', 'cancel', 'danger');
    } else if (it.state === 'cancelled' || it.state === 'interrupted') {
      act('downloads.action.retry', 'refresh', 'retry');
      act('downloads.action.remove', 'trash', 'remove', 'danger');
    } else if (it.state === 'completed') {
      if (it.savePath) act('downloads.action.openFile', 'external', 'openFile');
      textBtn('downloads.action.scan', 'shield', 'scan');
      act('downloads.action.openFolder', 'folder', 'openFolder');
      act('downloads.action.remove', 'trash', 'remove', 'danger');
    } else {
      act('downloads.action.remove', 'trash', 'remove', 'danger');
    }
    return h('div', { class: 'row-actions' }, out);
  }

  function render() {
    const d = S.data;
    if (!d) return;
    const items = Array.isArray(d.items) ? d.items.slice().sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0)) : [];
    // Banner
    const banner = clear($('dlBanner'));
    if (d.defenderAvailable === false) {
      banner.appendChild(h('div', { class: 'banner warn', html: `${PG.icon('shieldOff', 16)}<span class="grow">${PG.esc(t('downloads.defenderUnavailable'))}</span>` }));
    }
    // Directory
    const dir = clear($('dlDir'));
    if (d.directory) dir.appendChild(h('span', { html: `${PG.icon('folder', 13)} <b>${PG.esc(t('downloads.folderLabel'))}</b> ` }));
    if (d.directory) dir.appendChild(h('span', { class: 'mono', text: d.directory }));
    if (d.directory) dir.appendChild(document.createTextNode(' '));
    if (d.directory) { const openLink = h('button', { class: 'link-btn', type: 'button', text: t('downloads.openFolder'), onClick: () => cmd('openDir', '') }); dir.appendChild(openLink); }
    // List
    const list = clear($('dlList'));
    if (!items.length) {
      list.appendChild(h('div', { class: 'empty' },
        h('div', { class: 'big', html: PG.icon('download', 34) }),
        h('div', { text: t('downloads.empty') }),
        h('div', { class: 'hint', text: t('downloads.emptyHint') })
      ));
      return;
    }
    for (const it of items) {
      const total = Number(it.totalBytes) || 0;
      const recv = Number(it.receivedBytes) || 0;
      const pct = total > 0 ? Math.max(0, Math.min(100, Math.round((recv / total) * 100))) : (it.state === 'completed' ? 100 : 0);
      const meta = [h('span', { class: `dl-state ${it.state}`, text: t(`downloads.state.${it.state}`) })];
      if (it.scanStatus && it.scanStatus !== 'not_scanned') {
        meta.push(h('span', { class: `dl-scan ${it.scanStatus}`, text: t(`downloads.scanStatus.${it.scanStatus}`), title: it.scanDetail || '' }));
      }
      const sizeText = total > 0 ? `${PG.formatBytes(recv)} / ${PG.formatBytes(total)}` : PG.formatBytes(recv);
      meta.push(h('span', { text: sizeText }));
      if (it.state === 'downloading' && it.speed > 0) meta.push(h('span', { text: `↓ ${PG.formatSpeed(it.speed)}` }));
      if (it.state === 'downloading' && total > 0) meta.push(h('span', { text: `${pct}%` }));
      if (it.private) meta.push(h('span', { text: `· ${t('window.privateBadge')}` }));
      if (it.finishedAt) meta.push(h('span', { text: PG.formatDate(it.finishedAt) }));
      const row = h('div', { class: `dl-item${it.state === 'paused' ? ' paused' : ''}` },
        h('div', { class: 'ic-box', html: PG.icon(dlIcon(it.mime), 17) }),
        h('div', { class: 'dl-main' },
          h('div', { class: 'dl-name', text: it.filename || 'file', title: it.savePath || it.url || '' }),
          h('div', { class: 'dl-meta' }, meta),
          ACTIVE.includes(it.state) ? h('div', { class: `dl-progress progress${it.state === 'paused' ? ' paused' : ''}` }, h('i', { style: { width: `${it.state === 'queued' ? 0 : pct}%` } })) : null
        ),
        actionsFor(it)
      );
      list.appendChild(row);
    }
  }

  async function refresh() {
    if (S.loading) return;
    S.loading = true;
    try {
      const r = await call('downloads.list', {});
      if (r && r.ok) S.data = r;
    } catch (_) { /* ignore */ }
    S.loading = false;
    render();
  }
  async function cmd(action, id) {
    if (action === 'clearFinished') {
      const ok = await PG.confirmDialog({ title: t('downloads.clearFinished'), message: t('downloads.clearConfirm'), confirmLabel: t('downloads.clearFinished'), danger: true });
      if (!ok) return;
    }
    if (action === 'remove') {
      const ok = await PG.confirmDialog({ title: t('downloads.action.remove'), message: t('downloads.removeConfirm'), confirmLabel: t('downloads.action.remove'), danger: true });
      if (!ok) return;
    }
    if (action === 'cancel') {
      const ok = await PG.confirmDialog({ title: t('downloads.action.cancel'), message: t('downloads.cancelConfirm'), confirmLabel: t('downloads.action.cancel'), danger: true });
      if (!ok) return;
    }
    const r = await call('downloads.cmd', { action, id });
    if (!r || !r.ok) { toast((r && r.error) || t('toast.actionFailed'), 'error'); return; }
    if (r.result && r.result.ok === false && r.result.error) { toast(r.result.error, 'error'); return; }
    if (action === 'scan' && r.result) {
      if (r.result.status === 'clean') toast(t('downloads.scanClean'), 'ok');
      else if (r.result.status === 'threat') toast(t('downloads.scanThreat'), 'error');
      else toast(r.result.error || t('downloads.scanUnavailable'), 'error');
    }
    await refresh();
  }

  (async function main() {
    await PG.init({ active: 'downloads', titleKey: 'downloads.title' });
    S.lang = PG.lang;
    $('dlFolder').innerHTML = `${PG.icon('folder', 15)}<span>${PG.esc(t('downloads.openFolder'))}</span>`;
    $('dlFolder').addEventListener('click', async () => {
      const r = await call('downloads.cmd', { action: 'openDir' });
      if (r && r.result && r.result.ok === false) toast(r.result.error || t('toast.actionFailed'), 'error');
    });
    $('dlClear').addEventListener('click', () => cmd('clearFinished'));
    PG.onLang = () => {
      S.lang = PG.lang;
      $('dlFolder').innerHTML = `${PG.icon('folder', 15)}<span>${PG.esc(t('downloads.openFolder'))}</span>`;
      $('dlClear').textContent = t('downloads.clearFinished');
      render();
    };
    PG.onState = () => { refresh(); };
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
    await refresh();
    S.timer = setInterval(() => { if (!document.hidden) refresh(); }, 1200);
  })();
})();
