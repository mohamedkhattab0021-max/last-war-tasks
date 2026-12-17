'use strict';

var LS_TASKS = 'lw_tasks_v1';
var LS_SET = 'lw_settings_v1';

var DEFAULT_TASKS = [
  { name: 'الريست اليومي', time: '', repeatHours: 0, lead: 10 },
  { name: 'تجميع الطاقة', time: '', repeatHours: 0, lead: 10 },
  { name: 'مساعدة التحالف', time: '', repeatHours: 0, lead: 5 },
  { name: 'المهام اليومية', time: '', repeatHours: 0, lead: 10 },
  { name: 'حشود الزومبي / الوحوش', time: '', repeatHours: 0, lead: 5 }
];

var DEFAULT_SETTINGS = { resetHour: '00:00', dayKey: '', notified: {} };

var state = { tasks: [], settings: JSON.parse(JSON.stringify(DEFAULT_SETTINGS)) };
var editingId = null;
var deferredPrompt = null;

function uid() {
  return 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

function normalize(t) {
  var lead = Number(t.lead);
  return {
    id: t.id || uid(),
    name: String(t.name || 'مهمة').slice(0, 60),
    time: t.time && /^\d{2}:\d{2}$/.test(t.time) ? t.time : '',
    repeatHours: Math.max(0, Math.min(24, Number(t.repeatHours) || 0)),
    lead: isNaN(lead) ? 10 : lead,
    done: !!t.done,
    doneAt: t.doneAt || null
  };
}

function load() {
  try {
    var raw = JSON.parse(localStorage.getItem(LS_TASKS) || 'null');
    if (Array.isArray(raw)) state.tasks = raw.map(normalize);
  } catch (e) { state.tasks = []; }
  if (!state.tasks.length) {
    state.tasks = DEFAULT_TASKS.map(function (d) { var t = normalize(d); t.id = uid(); return t; });
  }
  try {
    var s = JSON.parse(localStorage.getItem(LS_SET) || 'null');
    if (s && typeof s === 'object') {
      state.settings = Object.assign(JSON.parse(JSON.stringify(DEFAULT_SETTINGS)), s);
      if (!state.settings.notified || typeof state.settings.notified !== 'object') state.settings.notified = {};
    }
  } catch (e) {}
}

function save() {
  try {
    localStorage.setItem(LS_TASKS, JSON.stringify(state.tasks));
    localStorage.setItem(LS_SET, JSON.stringify(state.settings));
  } catch (e) {}
}

/* ---------- daily reset ---------- */

function resetParts() {
  var p = String(state.settings.resetHour || '00:00').split(':');
  var h = parseInt(p[0], 10), m = parseInt(p[1], 10);
  return { h: isNaN(h) ? 0 : h, m: isNaN(m) ? 0 : m };
}

function dayKeyFor(d) {
  var p = resetParts();
  var x = new Date(d.getTime());
  if (x.getHours() < p.h || (x.getHours() === p.h && x.getMinutes() < p.m)) {
    x.setDate(x.getDate() - 1);
  }
  return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
}

function ensureDailyReset() {
  var key = dayKeyFor(new Date());
  if (state.settings.dayKey !== key) {
    state.settings.dayKey = key;
    state.tasks.forEach(function (t) { t.done = false; t.doneAt = null; });
    state.settings.notified = {};
    save();
    return true;
  }
  return false;
}

function nextResetAt(now) {
  var p = resetParts();
  var x = new Date(now.getTime());
  x.setHours(p.h, p.m, 0, 0);
  if (x.getTime() <= now.getTime()) x.setDate(x.getDate() + 1);
  return x;
}

/* ---------- countdowns ---------- */

function nextOccurrence(task, nowMs) {
  if (!task.time) return null;
  var parts = task.time.split(':');
  var h = parseInt(parts[0], 10), m = parseInt(parts[1], 10);
  if (isNaN(h) || isNaN(m)) return null;
  var base = new Date(nowMs);
  base.setHours(h, m, 0, 0);
  var repeat = Math.max(0, Number(task.repeatHours) || 0);
  if (repeat > 0) {
    var iv = repeat * 3600000;
    var occ = base.getTime();
    if (occ < nowMs) occ = base.getTime() + Math.ceil((nowMs - base.getTime()) / iv) * iv;
    return new Date(occ);
  }
  return new Date(base.getTime() > nowMs ? base.getTime() : base.getTime() + 86400000);
}

function fmtDur(ms) {
  var s = Math.max(0, Math.round(ms / 1000));
  var d = Math.floor(s / 86400);
  var h = Math.floor((s % 86400) / 3600);
  var mi = Math.floor((s % 3600) / 60);
  var se = s % 60;
  if (d > 0) return d + ' يوم و' + h + ' س';
  if (h > 0) return h + ' س و' + mi + ' د';
  if (mi > 0) return mi + ' د و' + se + ' ث';
  return se + ' ث';
}

/* ---------- render ---------- */

function el(tag, cls, text) {
  var n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

function rowFor(t) {
  var row = el('div', 'task' + (t.done ? ' done' : ''));
  row.dataset.id = t.id;

  var label = el('label', 'check');
  var cb = document.createElement('input');
  cb.type = 'checkbox';
  cb.checked = t.done;
  cb.setAttribute('aria-label', t.name);
  label.appendChild(cb);
  label.appendChild(el('span', 'box'));
  row.appendChild(label);

  var main = el('div', 'task-main');
  main.appendChild(el('div', 'task-name', t.name));

  var meta = el('div', 'task-meta');
  if (t.time) meta.appendChild(el('span', 'chip chip-time', '🕒 ' + t.time));
  if (Number(t.repeatHours) > 0) meta.appendChild(el('span', 'chip chip-rep', 'كل ' + t.repeatHours + ' س'));
  var left = el('span', 'chip chip-left', '--');
  left.id = 'left-' + t.id;
  meta.appendChild(left);
  main.appendChild(meta);
  row.appendChild(main);

  var actions = el('div', 'task-actions');
  var edit = el('button', 'icon-btn', '✏️');
  edit.type = 'button'; edit.dataset.act = 'edit'; edit.setAttribute('aria-label', 'تعديل');
  var del = el('button', 'icon-btn', '🗑️');
  del.type = 'button'; del.dataset.act = 'del'; del.setAttribute('aria-label', 'حذف');
  actions.appendChild(edit); actions.appendChild(del);
  row.appendChild(actions);

  return row;
}

function render() {
  var list = document.getElementById('list');
  list.innerHTML = '';
  if (!state.tasks.length) {
    list.appendChild(el('p', 'empty muted', 'مفيش مهام. اضغط «+ مهمة جديدة» وابدأ.'));
  }
  state.tasks.forEach(function (t) { list.appendChild(rowFor(t)); });
  updateSummary();
  tick();
}

function updateSummary() {
  var total = state.tasks.length;
  var done = state.tasks.filter(function (t) { return t.done; }).length;
  document.getElementById('doneCount').textContent = String(done);
  document.getElementById('totalCount').textContent = String(total);
  var pct = total ? Math.round((done / total) * 100) : 0;
  document.getElementById('barFill').style.width = pct + '%';
}

function todayLine() {
  try {
    var d = new Date();
    var txt = d.toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long' });
    document.getElementById('todayLine').textContent = txt;
  } catch (e) {}
}

function tick() {
  var now = new Date();
  var nowMs = now.getTime();
  state.tasks.forEach(function (t) {
    var chip = document.getElementById('left-' + t.id);
    if (!chip) return;
    chip.className = 'chip';
    if (!t.time) {
      chip.classList.add('chip-off');
      chip.textContent = 'بدون وقت';
      return;
    }
    if (t.done) {
      chip.classList.add('chip-neutral');
      chip.textContent = 'خلصت ✔';
      return;
    }
    var occ = nextOccurrence(t, nowMs);
    if (!occ) { chip.classList.add('chip-off'); chip.textContent = 'بدون وقت'; return; }
    var diff = occ.getTime() - nowMs;
    if (diff >= 0) {
      chip.classList.add(diff <= 15 * 60000 ? 'chip-soon' : 'chip-left');
      chip.textContent = 'فاضل ' + fmtDur(diff);
    } else {
      chip.classList.add('chip-over');
      chip.textContent = 'فاتت من ' + fmtDur(-diff);
    }
  });
  var rc = document.getElementById('resetCountdown');
  if (rc) rc.textContent = 'الريست بعد ' + fmtDur(nextResetAt(now).getTime() - nowMs);
}

/* ---------- notifications ---------- */

function notifSupported() { return typeof Notification !== 'undefined'; }

function refreshNotifState() {
  var p = document.getElementById('notifState');
  var btn = document.getElementById('btnNotif');
  if (!p || !btn) return;
  if (!notifSupported()) {
    p.textContent = 'المتصفح ده مش بيدعم الإشعارات. جرب Chrome على أندرويد.';
    btn.hidden = true;
    return;
  }
  if (Notification.permission === 'granted') {
    p.textContent = 'الإشعارات مفعّلة ✔ — تنبيه داخل التطبيق بأفضل مجهود: بيوصل والمتصفح مفتوح، حتى لو في الخلفية. لو قفلت المتصفح أو الموبايل قفل الشاشة ممكن مايجيش، فللحاجات اللي مش ينفع تفوتها استخدم منبه الموبايل كمان.';
    btn.hidden = true;
  } else if (Notification.permission === 'denied') {
    p.textContent = 'الإشعارات مرفوضة من إعدادات المتصفح. افتح إعدادات الموقع في المتصفح واسمح بالإشعارات.';
    btn.hidden = true;
  } else {
    p.textContent = 'الإشعارات لسه مش مفعّلة. دوس الزرار واسمح بالإشعارات.';
    btn.hidden = false;
  }
}

async function askNotif() {
  if (!notifSupported()) return;
  try { await Notification.requestPermission(); } catch (e) {}
  refreshNotifState();
}

function showNotif(title, body, tag) {
  var opts = {
    body: body, icon: 'icon-192.png', badge: 'icon-192.png', dir: 'rtl', lang: 'ar',
    tag: tag || ('lw-' + Date.now()), renotify: true, vibrate: [200, 100, 200]
  };
  if (navigator.serviceWorker && navigator.serviceWorker.ready) {
    navigator.serviceWorker.ready.then(function (reg) {
      try { reg.showNotification(title, opts); } catch (e) { try { new Notification(title, opts); } catch (e2) {} }
    }).catch(function () {
      try { new Notification(title, opts); } catch (e) {}
    });
  } else {
    try { new Notification(title, opts); } catch (e) {}
  }
}

function occurrenceBefore(task, nowMs) {
  var next = nextOccurrence(task, nowMs);
  if (!next) return null;
  var repeat = Math.max(0, Number(task.repeatHours) || 0);
  var step = repeat > 0 ? repeat * 3600000 : 86400000;
  return new Date(next.getTime() - step);
}

var LATE_WINDOW = 20 * 60000;

function notifyCheck() {
  if (!notifSupported() || Notification.permission !== 'granted') return;
  var nowMs = Date.now();
  var changed = false;
  state.tasks.forEach(function (t) {
    if (t.done) return;
    var occs = [nextOccurrence(t, nowMs), occurrenceBefore(t, nowMs)];
    var leadMs = (Number(t.lead) || 0) * 60000;
    for (var i = 0; i < occs.length; i++) {
      var occ = occs[i];
      if (!occ) continue;
      var occMs = occ.getTime();
      var key = t.id + '@' + occMs;
      if (state.settings.notified[key]) continue;
      if (nowMs < occMs - leadMs) continue;
      var late = nowMs - occMs;
      if (late > LATE_WINDOW) continue;
      state.settings.notified[key] = nowMs;
      changed = true;
      var when;
      if (late > 60000) when = 'فات ميعادها من ' + fmtDur(late);
      else if (late >= 0) when = 'دلوقتي';
      else when = 'بعد ' + fmtDur(-late);
      showNotif('⏰ ' + t.name, 'الميعاد ' + when + ' (' + t.time + ')', 'lw-task-' + t.id);
      break;
    }
  });
  if (changed) {
    var cutoff = nowMs - 2 * 86400000;
    Object.keys(state.settings.notified).forEach(function (k) {
      if (Number(state.settings.notified[k]) < cutoff) delete state.settings.notified[k];
    });
    save();
  }
}

/* ---------- task editor ---------- */

function openSheet(task) {
  editingId = task ? task.id : null;
  document.getElementById('sheetTitle').textContent = task ? 'تعديل المهمة' : 'مهمة جديدة';
  document.getElementById('fName').value = task ? task.name : '';
  document.getElementById('fTime').value = task ? task.time : '';
  document.getElementById('fRepeat').value = task ? String(task.repeatHours || 0) : '0';
  document.getElementById('fLead').value = task ? String(task.lead) : '10';
  var sheet = document.getElementById('sheet');
  sheet.hidden = false;
  setTimeout(function () { document.getElementById('fName').focus(); }, 60);
}

function closeSheet() {
  document.getElementById('sheet').hidden = true;
  editingId = null;
}

function submitTask(ev) {
  ev.preventDefault();
  var name = document.getElementById('fName').value.trim();
  if (!name) return;
  var data = {
    name: name,
    time: document.getElementById('fTime').value || '',
    repeatHours: Number(document.getElementById('fRepeat').value) || 0,
    lead: Number(document.getElementById('fLead').value) || 0
  };
  if (editingId) {
    var t = state.tasks.filter(function (x) { return x.id === editingId; })[0];
    if (t) { Object.assign(t, normalize(Object.assign({}, t, data))); }
  } else {
    var nt = normalize(data); nt.id = uid();
    state.tasks.push(nt);
  }
  save();
  closeSheet();
  render();
}

/* ---------- settings ---------- */

function openSettings() {
  document.getElementById('sReset').value = state.settings.resetHour || '00:00';
  refreshNotifState();
  document.getElementById('settings').hidden = false;
}

function closeSettings() {
  state.settings.resetHour = document.getElementById('sReset').value || '00:00';
  save();
  document.getElementById('settings').hidden = true;
  ensureDailyReset();
  render();
}

/* ---------- wiring ---------- */

function bind() {
  document.getElementById('btnAdd').addEventListener('click', function () { openSheet(null); });
  document.getElementById('btnCancel').addEventListener('click', closeSheet);
  document.getElementById('taskForm').addEventListener('submit', submitTask);
  document.getElementById('sheet').addEventListener('click', function (e) {
    if (e.target.id === 'sheet') closeSheet();
  });
  document.getElementById('btnSettings').addEventListener('click', openSettings);
  document.getElementById('btnCloseSettings').addEventListener('click', closeSettings);
  document.getElementById('settings').addEventListener('click', function (e) {
    if (e.target.id === 'settings') closeSettings();
  });
  document.getElementById('btnNotif').addEventListener('click', askNotif);
  document.getElementById('btnTestNotif').addEventListener('click', function () {
    if (notifSupported() && Notification.permission === 'granted') showNotif('⏰ تجربة', 'الإشعارات شغالة تمام.', 'lw-test');
    else askNotif();
  });
  document.getElementById('btnDefaults').addEventListener('click', function () {
    if (!confirm('نرجّع القايمة الافتراضية؟ المهام الحالية هتتغير.')) return;
    state.tasks = DEFAULT_TASKS.map(function (d) { var t = normalize(d); t.id = uid(); return t; });
    state.settings.notified = {};
    save(); closeSettings(); render();
  });
  document.getElementById('btnClear').addEventListener('click', function () {
    if (!confirm('نمسح كل المهام؟')) return;
    state.tasks = [];
    save(); closeSettings(); render();
  });
  document.getElementById('btnInstall').addEventListener('click', function () {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    deferredPrompt = null;
    document.getElementById('btnInstall').hidden = true;
  });
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferredPrompt = e;
    var b = document.getElementById('btnInstall');
    if (b) b.hidden = false;
  });

  document.getElementById('list').addEventListener('change', function (e) {
    var cb = e.target;
    if (cb.type !== 'checkbox') return;
    var row = cb.closest('.task');
    if (!row) return;
    var t = state.tasks.filter(function (x) { return x.id === row.dataset.id; })[0];
    if (!t) return;
    t.done = cb.checked;
    t.doneAt = cb.checked ? new Date().toISOString() : null;
    save();
    row.classList.toggle('done', t.done);
    updateSummary();
    tick();
  });

  document.getElementById('list').addEventListener('click', function (e) {
    var btn = e.target.closest('button[data-act]');
    if (!btn) return;
    var row = btn.closest('.task');
    if (!row) return;
    var id = row.dataset.id;
    var t = state.tasks.filter(function (x) { return x.id === id; })[0];
    if (!t) return;
    if (btn.dataset.act === 'edit') openSheet(t);
    if (btn.dataset.act === 'del') {
      if (!confirm('نحذف «' + t.name + '»؟')) return;
      state.tasks = state.tasks.filter(function (x) { return x.id !== id; });
      save(); render();
    }
  });

  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) { if (ensureDailyReset()) render(); tick(); notifyCheck(); }
  });
  ['focus', 'pageshow', 'online'].forEach(function (evt) {
    window.addEventListener(evt, function () { if (ensureDailyReset()) render(); tick(); notifyCheck(); });
  });
}

function start() {
  load();
  ensureDailyReset();
  bind();
  todayLine();
  render();
  refreshNotifState();

  setInterval(function () {
    if (ensureDailyReset()) render();
    tick();
  }, 1000);
  setInterval(notifyCheck, 15000);
  notifyCheck();

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    });
  }
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
else start();
