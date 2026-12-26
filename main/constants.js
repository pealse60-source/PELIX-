'use strict';
const pkg = require('../package.json');

const APP_NAME = 'PELIX';
const VERSION = pkg.version;
const APP_ID = 'com.pelix.browser';

// Default start-page tiles (reference set): 11 sites + the built-in "Add site" card fill two rows of six columns.
const DEFAULT_TILES = [
  { id: 'tile-youtube', title: 'YouTube', url: 'https://www.youtube.com/', icon: '', size: 'm' },
  { id: 'tile-discord', title: 'Discord', url: 'https://discord.com/', icon: '', size: 'm' },
  { id: 'tile-steam', title: 'Steam', url: 'https://store.steampowered.com/', icon: '', size: 'm' },
  { id: 'tile-twitch', title: 'Twitch', url: 'https://www.twitch.tv/', icon: '', size: 'm' },
  { id: 'tile-vk', title: 'VK', url: 'https://vk.com/', icon: '', size: 'm' },
  { id: 'tile-spotify', title: 'Spotify', url: 'https://open.spotify.com/', icon: '', size: 'm' },
  { id: 'tile-yandex', title: 'Яндекс', url: 'https://ya.ru/', icon: '', size: 'm' },
  { id: 'tile-google', title: 'Google', url: 'https://www.google.com/', icon: '', size: 'm' },
  { id: 'tile-github', title: 'GitHub', url: 'https://github.com/', icon: '', size: 'm' },
  { id: 'tile-minecraft', title: 'Minecraft', url: 'https://www.minecraft.net/', icon: '', size: 'm' },
  { id: 'tile-netflix', title: 'Netflix', url: 'https://www.netflix.com/', icon: '', size: 'm' }
];

const DEFAULT_TOOLBAR_LEFT = ['back', 'forward', 'reload', 'home'];
const DEFAULT_TOOLBAR_ITEMS = [
  'sidebar', 'music', 'screenshot', 'downloads', 'extensions', 'menu'
];
const DEFAULT_NEWTAB_MAIN = ['newtab', 'history', 'bookmarks', 'downloads', 'passwords'];
const DEFAULT_NEWTAB_FOOT = ['settings', 'more'];

const DEFAULT_SETTINGS = {
  language: 'ru',
  search: {
    engine: 'google',
    customName: '',
    customUrl: ''
  },
  privacy: {
    adblockEnabled: true,
    cosmetic: true,
    autoUpdateLists: true,
    lastFilterUpdate: 0,
    whitelist: [],
    blocklistEnabled: true,
    lastBlocklistUpdate: 0,
    cookiesPolicy: 'allow',
    sitePermissions: {},
    notificationsEnabled: true,
    notificationSound: true,
    thirdPartyBlocked: false
  },
  downloads: {
    directory: '',
    askWhereToSave: false,
    maxConcurrent: 3,
    autoScan: true
  },
  startup: {
    restoreSession: true,
    restoreOnCrash: true,
    homepage: 'pelix://newtab'
  },
  performance: {
    activeProfile: 'normal',
    memoryGuard: true,
    gameBindings: [],
    profiles: {
      max: { titleKey: 'perf.max', sleepAfterMinutes: 0, backgroundThrottling: false, sleepOnMemoryPercent: 0, maxBackgroundTabs: 0, gameExtraSleep: true },
      balanced: { titleKey: 'perf.balanced', sleepAfterMinutes: 30, backgroundThrottling: true, sleepOnMemoryPercent: 80, maxBackgroundTabs: 0, gameExtraSleep: true },
      normal: { titleKey: 'perf.normal', sleepAfterMinutes: 60, backgroundThrottling: true, sleepOnMemoryPercent: 92, maxBackgroundTabs: 0, gameExtraSleep: false },
      custom: { titleKey: 'perf.custom', sleepAfterMinutes: 20, backgroundThrottling: true, sleepOnMemoryPercent: 85, maxBackgroundTabs: 0, gameExtraSleep: true }
    }
  },
  gameMode: {
    defaultProfile: 'max',
    useProfileFromBinding: true,
    pauseWallpaper: true,
    suspendNotifications: true,
    extraSleep: true
  },
  workspaces: {
    activeId: 'default',
    list: [{ id: 'default', name: 'Основное', color: '#ff2a3d', icon: 'diamond' }]
  },
  tabs: {
    groups: []
  },
  hotkeys: {
    overrides: {},
    disabled: []
  },
  sounds: {
    enabled: true,
    volume: 0.6,
    groups: { interface: true, tabs: true, notifications: true, downloads: true, errors: true, game: true }
  },
  theme: {
    mode: 'dark',
    accent: '#ff2a3d',
    accent2: '#ff6372',
    bg: '#07070a',
    surface: '#111015',
    surface2: '#1a1820',
    text: '#f3eef0',
    muted: '#9f959b',
    glow: '#ff1f3d',
    glowStrength: 0.55,
    opacity: 0.94,
    blur: true,
    animations: 'full',
    radius: 10,
    uiScale: 1.0,
    tabStyle: 'rounded',
    density: 'comfortable'
  },
  layout: {
    tabPosition: 'top',
    verticalTabsWidth: 240,
    sidebar: {
      visible: true,
      pinned: true,
      width: 216,
      position: 'left',
      sites: []
    },
    bookmarksBar: true,
    musicBar: true,
    autoGroupBySite: false,
    toolbarLeft: DEFAULT_TOOLBAR_LEFT.slice(),
    toolbarItems: DEFAULT_TOOLBAR_ITEMS.slice(),
    toolbarSizes: {},
    toolbarSize: 32,
    toolbarLayoutVersion: 2,
    newtabMain: DEFAULT_NEWTAB_MAIN.slice(),
    newtabFoot: DEFAULT_NEWTAB_FOOT.slice(),
    newtabSizes: {},
    newtabSize: 44,
    newtabFree: {},
    newtabLayoutVersion: 1
  },
  modules: {
    wallpaper: true,
    animations: true,
    music: true,
    monitor: true,
    weather: true,
    effects: true,
    translator: true,
    sounds: true,
    notifications: true
  },
  personalization: {
    soundPack: 'classic',
    cursor: 'system',
    customThemes: [],
    customWallpapers: [],
    customSounds: [],
    customCursors: [],
    animationPreset: 'smooth',
    effectPreset: 'glow'
  },
  startPage: {
    columns: 6,
    tiles: DEFAULT_TILES,
    tileShape: 'cut',
    tileSize: 100,
    panelShape: 'cut',
    panelSize: 100,
    showAddTile: true,
    showBanner: true,
    showSearch: true,
    showMusic: true,
    showTop: true,
    showClock: true,
    showDate: true,
    showWeather: true,
    weatherCity: 'Москва',
    weatherLat: 55.7558,
    weatherLon: 37.6173,
    weatherUnit: 'celsius',
    showWorkspaces: true,
    wallpaper: {
      type: 'builtin',
      value: 'crimson-abyss',
      fps: 30,
      volume: 0,
      muted: true,
      dim: 0.42,
      tint: '#ff2a3d'
    },
    effects: { glow: true, particles: false }
  },
  backups: {
    intervalMinutes: 5,
    keep: 12,
    auto: true
  },
  updates: {
    feedUrl: '',
    autoCheck: false,
    skippedVersion: '',
    lastCheck: 0
  },
  screenshot: { directory: '' },
  passwords: { autoLockMinutes: 10 },
  extensions: { privateAllowed: [] },
  window: { width: 1440, height: 900 }
};

module.exports = { APP_NAME, VERSION, APP_ID, DEFAULT_SETTINGS, DEFAULT_TOOLBAR_LEFT, DEFAULT_TOOLBAR_ITEMS, DEFAULT_NEWTAB_MAIN, DEFAULT_NEWTAB_FOOT, DEFAULT_TILES };
