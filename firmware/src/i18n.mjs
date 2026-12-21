export const STORAGE_KEY = 'mappin_lang';

export const MESSAGES = {
  'zh-CN': {
    brand_subtitle: '定位盒',
    settings: '设置',
    lang_switch: 'EN',
    lang_switch_aria: 'Switch language to English',
    preview_badge: '交互预览',
    preview_notice: '地点搜索与地图为真实数据，定位操作仅演示，不会修改手机位置。',
    connecting: '连接中',
    online: '在线',
    offline: '离线',
    offline_default: '无法连接盒子，请检查供电和 Wi-Fi。',
    offline_unpaired: '先接入 iPhone，再使用定位。',
    offline_disconnected: '暂时无法连接盒子，请检查供电和连接。',
    pair_iphone: '接入 iPhone',
    reconnect: '重新连接',
    current_setting: '当前设置',
    reading: '读取中',
    connecting_title: '正在连接',
    reading_caption: '正在读取定位状态。',
    working_sr: '正在执行',
    elapsed_sec: '{n} 秒',
    restore_real: '恢复真实定位',
    restore_queued: '恢复已排队',
    restoring: '正在恢复…',
    status_unknown_title: '定位状态待确认',
    status_unknown_label: '待确认',
    status_offline_caption: '请重新连接盒子，再查看定位状态。',
    status_unpaired_title: '尚未接入 iPhone',
    status_unpaired_label: '未接入',
    status_pairing_title: '正在配对 iPhone',
    status_pairing_label: '配对中',
    status_network_title: '正在调整 Wi-Fi',
    status_network_label: '维护中',
    status_restoring_title: '正在恢复真实定位',
    status_setting_title: '正在设置：{label}',
    status_queued_label: '已排队',
    status_working_label: '执行中',
    caption_restore_queued: '当前操作结束后恢复真实定位。',
    caption_demo_working: '正在演示执行流程，不会修改手机位置。',
    caption_keep_unlocked: '保持 iPhone 解锁并与盒子连接。',
    status_applied_label: '已设置',
    status_real_title: '真实定位',
    status_real_label: '已恢复',
    caption_retry_hint: '上次操作未完成，请按下方提示重试。',
    activity_restore: '恢复真实定位',
    activity_set: '连接并设置位置',
    op_failed: '操作未完成',
    help_iphone_link: '接入或重新准备 iPhone',
    details: '详细信息',
    error_detail_fallback: '请保持 iPhone 解锁并与盒子连接后重试。',
    region_domestic: '国内',
    region_global: '国外',
    switching: '切换中…',
    search_placeholder: '搜索地点或地址',
    search_btn: '搜索',
    searching_btn: '搜索中',
    searching_msg: '正在搜索…',
    search_timeout: '搜索超时，请重试。',
    search_empty: '未找到地点，试试加上城市或完整地址。',
    search_results_title: '搜索结果',
    search_globally: '改用国外搜索',
    check_map_config: '检查地图配置',
    go_configure: '去配置',
    map_warning_default: '地图暂时无法加载，请检查互联网连接。',
    map_outside_amap: '此位置超出当前高德地图的显示范围。',
    retry: '重试',
    map_settings: '地图设置',
    reload_retry: '刷新重试',
    use_osm: '使用开源地图',
    use_global_map: '使用国外地图',
    dropped_pin: '地图选点',
    results_expired: '结果已过期，请重新搜索。',
    favorite: '收藏',
    favorited: '已收藏',
    saving: '保存中',
    apply_here: '定位到这里',
    reapply: '重新定位',
    working_ellipsis: '执行中…',
    selection_offline: '与盒子的连接已中断',
    selection_unpaired: '请先完成 iPhone 配对',
    tab_favorites: '常用地点',
    tab_recent: '最近使用',
    filter_favorites: '筛选常用地点',
    loading_favorites: '正在读取收藏…',
    clear_history: '清空记录',
    active_tag: '使用中',
    google_maps: 'Google 地图',
    favorites_unavailable: '收藏暂时无法读取',
    no_matching_place: '没有找到这个地点',
    try_other_name: '试试其他名称。',
    no_favorites: '暂无收藏',
    no_recent: '暂无记录',
    edit_favorite: '编辑收藏',
    place_name_label: '地点名称',
    max_64_chars: '最多64个字',
    save_changes: '保存修改',
    delete_favorite: '删除收藏',
    toast_connect_first: '请先连接盒子并完成 iPhone 配对',
    toast_busy: '正在执行上一项操作，请稍候',
    toast_saved_favorite: '已加入常用地点',
    toast_saving_wait: '正在保存地点，请稍候',
    toast_favorite_updated: '收藏已更新',
    toast_favorite_saved: '收藏已保存',
    confirm_delete_favorite: '删除收藏“{name}”？',
    toast_favorite_deleted: '已删除收藏',
    confirm_clear_history: '清空最近记录？BOOT 长按也将没有可用地点，直到下次定位成功。',
    toast_history_cleared: '最近使用记录已清空',
    noscript_hint: '请允许 Safari 运行 JavaScript，以使用控制页面。',
    admin_subtitle: '设置',
    admin_back: '返回定位',
    admin_refresh: '刷新状态',
    admin_export_diag: '导出诊断',
    admin_preview_notice: '预览中的系统、Wi-Fi 和定位为样例状态，不会操作盒子或手机。',
    admin_offline_notice: '无法连接盒子，请检查供电和 Wi-Fi。页面会自动重新连接。',
    nav_system: '系统信息',
    nav_network: 'Wi-Fi 连接',
    nav_maps: '地图服务',
    nav_location: '定位调试',
    nav_help: '使用帮助',
  },
  en: {
    brand_subtitle: 'Location Box',
    settings: 'Settings',
    lang_switch: '中文',
    lang_switch_aria: '切换语言为简体中文',
    preview_badge: 'Demo',
    preview_notice: 'Map tiles and place search use live data; location commands are simulated without modifying any phone.',
    connecting: 'Connecting',
    online: 'Online',
    offline: 'Offline',
    offline_default: 'Cannot reach MapPin-Box. Check power and connection.',
    offline_unpaired: 'Pair an iPhone before simulating location.',
    offline_disconnected: 'Cannot reach MapPin-Box. Check power and Bluetooth/Wi-Fi.',
    pair_iphone: 'Pair iPhone',
    reconnect: 'Reconnect',
    current_setting: 'Current Status',
    reading: 'Loading',
    connecting_title: 'Connecting',
    reading_caption: 'Reading location state.',
    working_sr: 'Working',
    elapsed_sec: '{n}s',
    restore_real: 'Restore Real GPS',
    restore_queued: 'Restore Queued',
    restoring: 'Restoring…',
    status_unknown_title: 'Location Status Pending',
    status_unknown_label: 'Pending',
    status_offline_caption: 'Reconnect to MapPin-Box to view location status.',
    status_unpaired_title: 'No iPhone Paired',
    status_unpaired_label: 'Unpaired',
    status_pairing_title: 'Pairing iPhone',
    status_pairing_label: 'Pairing',
    status_network_title: 'Updating Wi-Fi',
    status_network_label: 'Busy',
    status_restoring_title: 'Restoring Real GPS',
    status_setting_title: 'Setting: {label}',
    status_queued_label: 'Queued',
    status_working_label: 'Working',
    caption_restore_queued: 'Will restore real GPS after the current operation finishes.',
    caption_demo_working: 'Simulating workflow in demo mode; no phone is modified.',
    caption_keep_unlocked: 'Keep your iPhone unlocked and connected to the box.',
    status_applied_label: 'Active',
    status_real_title: 'Real GPS',
    status_real_label: 'Restored',
    caption_retry_hint: 'Last operation did not complete. Check the details below.',
    activity_restore: 'Restoring real GPS',
    activity_set: 'Connecting and setting location',
    op_failed: 'Operation Failed',
    help_iphone_link: 'Pair or Re-prepare iPhone',
    details: 'Details',
    error_detail_fallback: 'Keep your iPhone unlocked and connected, then retry.',
    region_domestic: 'China',
    region_global: 'Global',
    switching: 'Switching…',
    search_placeholder: 'Search place or address',
    search_btn: 'Search',
    searching_btn: 'Searching',
    searching_msg: 'Searching…',
    search_timeout: 'Search timed out. Please retry.',
    search_empty: 'No places found. Try adding a city or full address.',
    search_results_title: 'Results',
    search_globally: 'Search Globally Instead',
    check_map_config: 'Check map settings',
    go_configure: 'Configure',
    map_warning_default: 'Map failed to load. Please check Internet connectivity.',
    map_outside_amap: 'This coordinate is outside AMap coverage.',
    retry: 'Retry',
    map_settings: 'Map Settings',
    reload_retry: 'Reload',
    use_osm: 'Use OpenStreetMap',
    use_global_map: 'Switch to Global Map',
    dropped_pin: 'Dropped Pin',
    results_expired: 'Results expired. Please search again.',
    favorite: 'Save',
    favorited: 'Saved',
    saving: 'Saving',
    apply_here: 'Set Location',
    reapply: 'Apply Again',
    working_ellipsis: 'Working…',
    selection_offline: 'Disconnected from MapPin-Box',
    selection_unpaired: 'Pair your iPhone first',
    tab_favorites: 'Favorites',
    tab_recent: 'Recent',
    filter_favorites: 'Filter favorites',
    loading_favorites: 'Loading favorites…',
    clear_history: 'Clear',
    active_tag: 'Active',
    google_maps: 'Google Maps',
    favorites_unavailable: 'Favorites unavailable',
    no_matching_place: 'No matching places',
    try_other_name: 'Try a different keyword.',
    no_favorites: 'No saved places yet',
    no_recent: 'No recent locations',
    edit_favorite: 'Edit Favorite',
    place_name_label: 'Place Name',
    max_64_chars: 'Up to 64 chars',
    save_changes: 'Save',
    delete_favorite: 'Delete',
    toast_connect_first: 'Connect to MapPin-Box and pair an iPhone first',
    toast_busy: 'Another operation is in progress, please wait',
    toast_saved_favorite: 'Added to favorites',
    toast_saving_wait: 'Saving place, please wait',
    toast_favorite_updated: 'Favorite updated',
    toast_favorite_saved: 'Favorite saved',
    confirm_delete_favorite: 'Delete favorite "{name}"?',
    toast_favorite_deleted: 'Favorite deleted',
    confirm_clear_history: 'Clear recent history? Holding BOOT will have no location to replay until you set one again.',
    toast_history_cleared: 'Recent history cleared',
    noscript_hint: 'Please enable JavaScript in Safari to use MapPin-Box.',
    admin_subtitle: 'Settings',
    admin_back: 'Back to Map',
    admin_refresh: 'Refresh',
    admin_export_diag: 'Diagnostics',
    admin_preview_notice: 'System, Wi-Fi, and location data shown here are simulated demo values.',
    admin_offline_notice: 'Cannot reach MapPin-Box. Check power and Wi-Fi; retrying automatically.',
    nav_system: 'System',
    nav_network: 'Wi-Fi',
    nav_maps: 'Maps',
    nav_location: 'Location',
    nav_help: 'Help',
  },
};

const listeners = new Set();

export function normalizeLang(value) {
  if (!value || typeof value !== 'string') return null;
  return /^zh/i.test(value.trim()) ? 'zh-CN' : 'en';
}

export function detectLanguage(stored, browserLang) {
  const fromStorage = normalizeLang(stored);
  if (fromStorage) return fromStorage;
  const fromBrowser = normalizeLang(browserLang);
  return fromBrowser || 'en';
}

function safeGetStorage(key) {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

let currentLang = detectLanguage(
  safeGetStorage(STORAGE_KEY),
  typeof navigator !== 'undefined' ? navigator.language : 'zh-CN',
);

export function getLanguage() {
  return currentLang;
}

export function t(key, vars = null, lang = currentLang) {
  const dict = MESSAGES[lang] || MESSAGES.en;
  let template = dict[key] ?? MESSAGES['zh-CN'][key] ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      template = template.replaceAll(`{${k}}`, String(v));
    }
  }
  return template;
}

export function applyTranslations(root = typeof document !== 'undefined' ? document : null) {
  if (!root) return;
  if (root.documentElement) root.documentElement.lang = currentLang;
  for (const el of root.querySelectorAll('[data-i18n]')) {
    el.textContent = t(el.dataset.i18n);
  }
  for (const el of root.querySelectorAll('[data-i18n-placeholder]')) {
    el.setAttribute('placeholder', t(el.dataset.i18nPlaceholder));
  }
  for (const el of root.querySelectorAll('[data-i18n-aria]')) {
    el.setAttribute('aria-label', t(el.dataset.i18nAria));
  }
  const toggle = root.getElementById?.('lang-toggle');
  if (toggle) {
    toggle.textContent = t('lang_switch');
    toggle.setAttribute('aria-label', t('lang_switch_aria'));
  }
}

export function setLanguage(lang) {
  const normalized = normalizeLang(lang) || 'en';
  currentLang = normalized;
  try {
    if (typeof window !== 'undefined' && window.localStorage) window.localStorage.setItem(STORAGE_KEY, normalized);
  } catch {}
  applyTranslations();
  for (const listener of listeners) listener(normalized);
  return normalized;
}

export function toggleLanguage() {
  return setLanguage(currentLang === 'zh-CN' ? 'en' : 'zh-CN');
}

export function onLanguageChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
