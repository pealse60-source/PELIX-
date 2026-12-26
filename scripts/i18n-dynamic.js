'use strict';
// i18n keys built from runtime values/constants (not literal in t('...') calls).
// Prefixes are matched with startsWith; extract-i18n.js validates them against locales.
module.exports = {
  prefixes: [
    'perf.',
    'hotkeys.group.',
    'hotkeys.action.',
    'settings.preset.',
    'settings.accentColor.',
    'settings.nav.',
    'settings.mod.',
    'toolbar.',
    'extensions.source.',
    'downloads.state.',
    'downloads.scanStatus.',
    'downloads.action.',
    'monitor.process.',
    'translate.lang.',
    'lang.',
    'pip.',
    'music.service.',
    'suggest.type.',
    'perm.title.',
    'perm.desc.',
    'settings.dataConfirm.',
    'settings.backupReason.',
    'settings.wp.',
    'error.reason.',
    'newtab.greet',
    'newtab.wx'
  ],
  // Concrete keys whose existence is required even if no literal call remains.
  required: [
    'perf.max.desc', 'perf.balanced.desc', 'perf.normal.desc', 'perf.custom.desc',
    'perm.title.camera+microphone', 'perm.desc.camera+microphone',
    'downloads.scanStatus.not_scanned', 'monitor.process.sandbox helper', 'monitor.process.pepper plugin broker',
    'settings.backupReason.before-restore', 'toolbar.split', 'toolbar.menu', 'toolbar.perfChip',
    // Keys passed through variables (settings.js / controller-actions.js / hotkeyCmd)
    'settings.dataCache', 'settings.dataCacheDesc', 'settings.dataCookies', 'settings.dataCookiesDesc',
    'settings.dataStorage', 'settings.dataStorageDesc', 'settings.dataHistory', 'settings.dataHistoryDesc',
    'settings.dataDownloads', 'settings.dataDownloadsDesc',
    'hotkeys.clearedToast', 'hotkeys.resetAllDone', 'hotkeys.savedToast',
    'translate.done', 'translate.donePartial',
    // Brand name and back-navigation label are resolved via variables/aria helpers
    'app.name', 'nav.back',
    // New tab left navigation rail is built from a table: [pageId, icon, labelKey]
    'nav.history', 'nav.bookmarks', 'nav.downloads', 'nav.monitor', 'nav.passwords',
    // New tab widgets and reserved hero subtitle
    'newtab.ringCpu', 'newtab.ringRam', 'newtab.ringGpu', 'newtab.gameProfile', 'newtab.bannerSub'
  ]
};
