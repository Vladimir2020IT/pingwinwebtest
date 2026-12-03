/* ============================================================================
   «ПИНГВИН» WEB — ядро клиента
   API-слой, безопасный рендеринг, модалки, контекстные меню, тосты, вход.
   ========================================================================== */
'use strict';

window.PG = window.PG || {};

PG.API = 'api/';

/* ------------------------------- состояние ------------------------------- */
PG.S = {
  user: null,
  token: '',
  csrf: '',
  chats: [],
  chatMap: {},
  folder: 'all',
  query: '',
  activeId: null,
  chat: null,
  members: [],
  messages: [],
  lastId: 0,
  oldestId: 0,
  hasMore: false,
  replyTo: null,
  editing: null,
  pending: [],          // вложения, ожидающие отправки
  drafts: {},
  typingUsers: [],
  typingTimer: 0,
  searchHits: [],
  online: navigator.onLine !== false,
  booted: false,
  joinCode: '',
  pollFast: 0,
  pollSlow: 0,
  pollType: 0,
  audio: null,          // текущий проигрываемый элемент
  recorder: null,
  recChunks: [],
  recStream: null,
  recStartedAt: 0,
  recKind: 'voice',
  emojiOpen: false
};

/* -------------------------------- утилиты -------------------------------- */
PG.U = (function () {
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return ESC[c]; });
  }

  function attr(v) { return esc(v); }

  /** Экранирование + автоссылки + переносы строк. */
  function rich(text) {
    let out = esc(text);
    out = out.replace(/((?:https?:\/\/|www\.)[^\s<]+)/gi, function (m) {
      const href = m.indexOf('http') === 0 ? m : 'https://' + m;
      return '<a href="' + href + '" target="_blank" rel="noopener noreferrer nofollow">' + m + '</a>';
    });
    return out;
  }

  function pad(n) { return n < 10 ? '0' + n : '' + n; }

  function parseDate(s) {
    if (!s) return null;
    // SQLite: "2026-12-01 14:05:00" — трактуем как UTC+0? Сервер пишет локальное время.
    const iso = String(s).replace(' ', 'T');
    const d = new Date(iso);
    return isNaN(d.getTime()) ? null : d;
  }

  function hhmm(s) {
    const d = parseDate(s);
    if (!d) return '';
    return pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
    'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
  const WD = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];

  function dayKey(s) {
    const d = parseDate(s);
    if (!d) return '';
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function dayLabel(s) {
    const d = parseDate(s);
    if (!d) return '';
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const that = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const diff = Math.round((today - that) / 86400000);
    if (diff === 0) return 'Сегодня';
    if (diff === 1) return 'Вчера';
    if (diff > 1 && diff < 7) return WD[d.getDay()] + ', ' + d.getDate() + ' ' + MONTHS[d.getMonth()];
    if (d.getFullYear() === now.getFullYear()) return d.getDate() + ' ' + MONTHS[d.getMonth()];
    return pad(d.getDate()) + '.' + pad(d.getMonth() + 1) + '.' + d.getFullYear();
  }

  function shortStamp(s) {
    const d = parseDate(s);
    if (!d) return '';
    const now = new Date();
    const sameDay = dayKey(s) === dayKey(now.toISOString());
    if (sameDay) return hhmm(s);
    const diff = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate())
      - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
    if (diff === 1) return 'вчера';
    if (diff < 7 && diff > 1) return WD[d.getDay()];
    return pad(d.getDate()) + '.' + pad(d.getMonth() + 1) + '.' + (d.getFullYear() % 100);
  }

  function size(bytes) {
    const b = Number(bytes) || 0;
    if (b < 1024) return b + ' Б';
    if (b < 1048576) return (b / 1024).toFixed(b < 10240 ? 1 : 0) + ' КБ';
    if (b < 1073741824) return (b / 1048576).toFixed(b < 10485760 ? 1 : 0) + ' МБ';
    return (b / 1073741824).toFixed(2) + ' ГБ';
  }

  function dur(sec) {
    const s = Math.max(0, Math.round(Number(sec) || 0));
    return Math.floor(s / 60) + ':' + pad(s % 60);
  }

  function initials(name) {
    const n = String(name || '?').trim();
    if (!n) return '?';
    const parts = n.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return n.slice(0, 2).toUpperCase();
  }

  function colorOf(id) {
    const n = Math.abs(parseInt(id, 10) || String(id || '').length);
    return 'avatar--c' + ((n % 8) + 1);
  }

  function isGroup(type) { return type === 'group' || type === 'channel'; }

  /** Карточка сущности → HTML аватара (аватар из API или инициалы). */
  function avatar(entity, sizeClass, extraClass) {
    const e = entity || {};
    const cls = 'avatar ' + (sizeClass || '') + ' ' + (extraClass || '');
    const rounded = isGroup(e.type) || e.type === 'saved';
    if (e.type === 'saved') {
      return '<span class="' + cls + ' avatar--group avatar--c1" data-av><svg class="ico" style="width:45%;height:45%">'
        + '<use href="#i-bookmark"></use></svg></span>';
    }
    if (e.avatar) {
      return '<span class="' + cls + (rounded ? ' avatar--group' : '') + '" data-av>'
        + '<img src="' + attr(PG.API + e.avatar) + '" alt="" loading="lazy" onerror="this.remove()"></span>';
    }
    const name = e.title || e.nickname || '?';
    const color = e.id ? colorOf(e.id) : 'avatar--c1';
    return '<span class="' + cls + (rounded ? ' avatar--group' : '') + ' ' + color + '" data-av>'
      + esc(initials(name)) + '</span>';
  }

  function fmtCode(value) {
    let s = String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 15);
    let out = s.slice(0, 3);
    for (let i = 3; i < s.length; i += 4) out += '-' + s.slice(i, i + 4);
    return out;
  }

  function debounce(fn, ms) {
    let t = 0;
    return function () {
      const args = arguments, self = this;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(self, args); }, ms);
    };
  }

  function throttle(fn, ms) {
    let last = 0, timer = 0;
    return function () {
      const now = Date.now(), args = arguments, self = this;
      const wait = ms - (now - last);
      if (wait <= 0) { last = now; fn.apply(self, args); }
      else if (!timer) {
        timer = setTimeout(function () { timer = 0; last = Date.now(); fn.apply(self, args); }, wait);
      }
    };
  }

  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
  function byId(id) { return document.getElementById(id); }

  function nearBottom(el, gap) { return el.scrollHeight - el.scrollTop - el.clientHeight < (gap || 120); }

  function scrollToBottom(el, smooth) {
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
  }

  function escapeReg(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

  return {
    esc: esc, attr: attr, rich: rich, hhmm: hhmm, dayKey: dayKey, dayLabel: dayLabel,
    shortStamp: shortStamp, size: size, dur: dur, initials: initials, colorOf: colorOf,
    isGroup: isGroup, avatar: avatar, fmtCode: fmtCode, debounce: debounce, throttle: throttle,
    clamp: clamp, byId: byId, nearBottom: nearBottom, scrollToBottom: scrollToBottom,
    escapeReg: escapeReg, pad: pad, parseDate: parseDate
  };
})();

/* --------------------------------- API ---------------------------------- */
PG.api = function (path, opts) {
  opts = opts || {};
  let url = PG.API + path;
  if (opts.query) {
    const qs = new URLSearchParams();
    Object.keys(opts.query).forEach(function (k) {
      if (opts.query[k] !== undefined && opts.query[k] !== null) qs.append(k, opts.query[k]);
    });
    url += (url.indexOf('?') >= 0 ? '&' : '?') + qs.toString();
  }

  const headers = { 'Accept': 'application/json' };
  let body;
  if (PG.S.token) headers['Authorization'] = 'Bearer ' + PG.S.token;
  if (PG.S.csrf) headers['X-CSRF-Token'] = PG.S.csrf;

  if (opts.form) {
    body = opts.form;
  } else if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body || {});
  }

  return fetch(url, {
    method: opts.method || (opts.body || opts.form ? 'POST' : 'GET'),
    headers: headers,
    body: body,
    credentials: 'same-origin',
    cache: 'no-store'
  }).then(function (res) {
    return res.text().then(function (text) {
      let data = null;
      try { data = text ? JSON.parse(text) : null; } catch (e) {
        const err = new Error('Сервер вернул не JSON (HTTP ' + res.status + ')');
        err.status = res.status; err.raw = text; throw err;
      }
      if (!res.ok || !data || data.ok === false) {
        const err = new Error((data && data.error) || ('HTTP ' + res.status));
        err.status = res.status;
        err.data = data;
        if (res.status === 401 && PG.S.user) PG.forceLogout();
        throw err;
      }
      return data;
    });
  });
};

/* -------------------------------- тосты --------------------------------- */
PG.toast = function (message, type) {
  const root = PG.U.byId('toastRoot');
  if (!root) return;
  const el = document.createElement('div');
  el.className = 'toast' + (type ? ' toast--' + type : '');
  const icon = type === 'err' ? 'i-info' : (type === 'ok' ? 'i-check' : 'i-info');
  el.innerHTML = '<svg class="ico"><use href="#' + icon + '"></use></svg><span>' + PG.U.esc(message) + '</span>';
  root.appendChild(el);
  setTimeout(function () {
    el.style.opacity = '0';
    el.style.transform = 'translateY(8px)';
    el.style.transition = 'opacity .2s, transform .2s';
    setTimeout(function () { el.remove(); }, 220);
  }, type === 'err' ? 4200 : 2600);
};

/* ------------------------------- модалки -------------------------------- */
PG.modal = function (cfg) {
  const root = PG.U.byId('modalRoot');
  const back = document.createElement('div');
  back.className = 'modal-back';
  back.innerHTML = ''
    + '<div class="modal-box ' + (cfg.size ? 'modal-box--' + cfg.size : '') + '" role="dialog" aria-modal="true">'
    + '  <div class="modal-head">'
    + '    <h3>' + PG.U.esc(cfg.title || '') + '</h3>'
    + '    <button class="icon-btn icon-btn--sm" data-close type="button" aria-label="Закрыть">'
    + '      <svg class="ico"><use href="#i-close"></use></svg></button>'
    + '  </div>'
    + '  <div class="modal-body" data-body></div>'
    + (cfg.footer === false ? '' : '<div class="modal-foot" data-foot></div>')
    + '</div>';

  const box = back.querySelector('.modal-box');
  const bodyEl = back.querySelector('[data-body]');
  const footEl = back.querySelector('[data-foot]');

  if (typeof cfg.body === 'string') bodyEl.innerHTML = cfg.body;
  else if (cfg.body) bodyEl.appendChild(cfg.body);

  if (cfg.footer && footEl) {
    if (typeof cfg.footer === 'string') footEl.innerHTML = cfg.footer;
    else footEl.appendChild(cfg.footer);
  }

  function close() {
    back.remove();
    document.removeEventListener('keydown', onKey);
    if (cfg.onClose) cfg.onClose();
  }

  function onKey(e) {
    if (e.key === 'Escape') { e.stopPropagation(); close(); }
  }

  back.addEventListener('mousedown', function (e) {
    if (e.target === back && cfg.dismissible !== false) close();
  });
  back.querySelectorAll('[data-close]').forEach(function (b) {
    b.addEventListener('click', close);
  });
  document.addEventListener('keydown', onKey);
  root.appendChild(back);

  const api = { el: back, box: box, body: bodyEl, foot: footEl, close: close };
  if (cfg.onOpen) cfg.onOpen(api);
  return api;
};

PG.confirm = function (title, text, okLabel, danger) {
  return new Promise(function (resolve) {
    const foot = document.createElement('div');
    foot.className = 'd-flex gap-2';
    const cancel = document.createElement('button');
    cancel.className = 'pg-btn';
    cancel.type = 'button';
    cancel.textContent = 'Отмена';
    const ok = document.createElement('button');
    ok.className = 'pg-btn ' + (danger ? 'pg-btn--danger' : 'pg-btn--primary');
    ok.type = 'button';
    ok.textContent = okLabel || 'Подтвердить';

    foot.appendChild(cancel);
    foot.appendChild(ok);

    const m = PG.modal({
      title: title,
      size: 'narrow',
      body: '<p class="modal-hint">' + PG.U.esc(text || '') + '</p>',
      footer: foot,
      onClose: function () { resolve(false); }
    });

    cancel.addEventListener('click', function () { resolve(false); m.close(); });
    ok.addEventListener('click', function () { resolve(true); m.close(); });
  });
};

PG.prompt = function (title, value, placeholder, multiline) {
  return new Promise(function (resolve) {
    const foot = document.createElement('div');
    foot.className = 'd-flex gap-2';
    const cancel = document.createElement('button');
    cancel.className = 'pg-btn'; cancel.type = 'button'; cancel.textContent = 'Отмена';
    const ok = document.createElement('button');
    ok.className = 'pg-btn pg-btn--primary'; ok.type = 'button'; ok.textContent = 'Сохранить';
    foot.appendChild(cancel); foot.appendChild(ok);

    const input = multiline
      ? '<textarea class="input" rows="3" data-in placeholder="' + PG.U.attr(placeholder || '') + '">' + PG.U.esc(value || '') + '</textarea>'
      : '<input class="input" data-in value="' + PG.U.attr(value || '') + '" placeholder="' + PG.U.attr(placeholder || '') + '">';

    let settled = false;
    const m = PG.modal({
      title: title, size: 'narrow',
      body: '<div class="form-row">' + input + '</div>',
      footer: foot,
      onOpen: function (api) {
        const field = api.body.querySelector('[data-in]');
        field.focus();
        field.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' && !multiline) { e.preventDefault(); done(field.value); }
        });
      },
      onClose: function () { if (!settled) resolve(null); }
    });

    function done(v) { settled = true; resolve(v); m.close(); }
    cancel.addEventListener('click', function () { settled = true; resolve(null); m.close(); });
    ok.addEventListener('click', function () {
      const field = m.body.querySelector('[data-in]');
      done(field.value);
    });
  });
};

/* --------------------------- контекстное меню ---------------------------- */
PG.menu = function (x, y, items) {
  PG.closeMenu();
  const root = PG.U.byId('ctxRoot');
  const el = document.createElement('div');
  el.className = 'ctx';

  items.forEach(function (item) {
    if (item.sep) { el.insertAdjacentHTML('beforeend', '<div class="ctx__sep"></div>'); return; }
    if (item.label) { el.insertAdjacentHTML('beforeend', '<div class="ctx__label">' + PG.U.esc(item.label) + '</div>'); return; }
    if (item.react) {
      const wrap = document.createElement('div');
      wrap.className = 'ctx__react';
      item.react.forEach(function (emo) {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = em;
        b.addEventListener('click', function () { PG.closeMenu(); item.onPick(emo); });
        wrap.appendChild(b);
      });
      el.appendChild(wrap);
      return;
    }
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'ctx__item' + (item.danger ? ' ctx__item--danger' : '');
    b.innerHTML = (item.icon ? '<svg class="ico"><use href="#' + item.icon + '"></use></svg>' : '')
      + '<span>' + PG.U.esc(item.text) + '</span>';
    b.addEventListener('click', function () {
      PG.closeMenu();
      if (item.onClick) item.onClick();
    });
    el.appendChild(b);
  });

  root.appendChild(el);

  const rect = el.getBoundingClientRect();
  const vw = window.innerWidth, vh = window.innerHeight;
  let left = x, top = y;
  if (left + rect.width > vw - 8) left = Math.max(8, vw - rect.width - 8);
  if (top + rect.height > vh - 8) top = Math.max(8, y - rect.height);
  el.style.left = left + 'px';
  el.style.top = top + 'px';

  setTimeout(function () {
    document.addEventListener('mousedown', outside, true);
    document.addEventListener('keydown', escKey, true);
  }, 0);

  function outside(e) {
    if (!el.contains(e.target)) PG.closeMenu();
  }
  function escKey(e) {
    if (e.key === 'Escape') PG.closeMenu();
  }
  el._cleanup = function () {
    document.removeEventListener('mousedown', outside, true);
    document.removeEventListener('keydown', escKey, true);
  };
  PG._menu = el;
  return el;
};

PG.closeMenu = function () {
  if (PG._menu) {
    if (PG._menu._cleanup) PG._menu._cleanup();
    PG._menu.remove();
    PG._menu = null;
  }
};

/* -------------------------------- тема ---------------------------------- */
PG.applyTheme = function (theme) {
  const t = ['dark', 'oled', 'light'].indexOf(theme) >= 0 ? theme : 'dark';
  document.documentElement.setAttribute('data-theme', t);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', t === 'light' ? '#EEF1F6' : (t === 'oled' ? '#000000' : '#07090C'));
  try { localStorage.setItem('pg_theme', t); } catch (e) { /* ignore */ }
};

/* ------------------------------ хранилище -------------------------------- */
PG.store = {
  get: function (k, def) {
    try {
      const v = localStorage.getItem('pg_' + k);
      return v === null ? def : JSON.parse(v);
    } catch (e) { return def; }
  },
  set: function (k, v) {
    try { localStorage.setItem('pg_' + k, JSON.stringify(v)); } catch (e) { /* ignore */ }
  },
  del: function (k) {
    try { localStorage.removeItem('pg_' + k); } catch (e) { /* ignore */ }
  }
};

/* -------------------------------- выход --------------------------------- */
PG.forceLogout = function (silent) {
  PG.S.user = null;
  PG.S.token = '';
  PG.S.csrf = '';
  PG.store.del('auth');
  if (PG.boot && PG.boot.stopPolling) PG.boot.stopPolling();
  PG.messages && PG.messages.stopAudio && PG.messages.stopAudio();
  const app = PG.U.byId('app');
  const auth = PG.U.byId('authScreen');
  if (app) app.hidden = true;
  if (auth) auth.hidden = false;
  if (!silent) PG.toast('Сессия завершена. Войдите заново.', 'err');
};

/* ============================== ЭКРАН ВХОДА ============================== */
PG.auth = (function () {
  let method = 'code';

  const PANE_INPUT = {
    code: 'codeInput',
    phone: 'phoneCode',
    yandex: 'yaCode',
    vk: 'vkCode'
  };

  function setMethod(next) {
    method = next;
    document.querySelectorAll('.auth__tab').forEach(function (tab) {
      tab.classList.toggle('is-active', tab.getAttribute('data-method') === next);
    });
    document.querySelectorAll('.auth__pane').forEach(function (pane) {
      pane.classList.toggle('is-active', pane.getAttribute('data-pane') === next);
    });
    const input = PG.U.byId(PANE_INPUT[next]);
    if (input) setTimeout(function () { input.focus(); }, 30);
    hideError();
  }

  function showError(text) {
    const box = PG.U.byId('authError');
    if (!box) return;
    box.textContent = text;
    box.hidden = false;
  }

  function hideError() {
    const box = PG.U.byId('authError');
    if (box) box.hidden = true;
  }

  function payload() {
    if (method === 'code') {
      return { action: 'code', body: { access_code: PG.U.fmtCode(PG.U.byId('codeInput').value) } };
    }
    if (method === 'phone') {
      return {
        action: 'phone',
        body: {
          access_code: PG.U.fmtCode(PG.U.byId('phoneCode').value),
          phone: PG.U.byId('phoneNumber').value,
          password: PG.U.byId('phonePass').value
        }
      };
    }
    if (method === 'yandex') {
      return {
        action: 'oauth_mock',
        body: {
          access_code: PG.U.fmtCode(PG.U.byId('yaCode').value),
          provider: 'yandex',
          email: PG.U.byId('yaEmail').value
        }
      };
    }
    return {
      action: 'oauth_mock',
      body: { access_code: PG.U.fmtCode(PG.U.byId('vkCode').value), provider: 'vk' }
    };
  }

  function submit(ev) {
    if (ev) ev.preventDefault();
    hideError();

    const p = payload();
    const code = p.body.access_code;
    if (!code || code.replace(/-/g, '').length < 6) {
      showError('Введите код доступа в формате PNG-XXXX-XXXX-XXXX');
      return;
    }

    const btn = PG.U.byId('authSubmit');
    const label = btn.querySelector('span');
    const oldLabel = label.textContent;
    btn.disabled = true;
    label.textContent = 'Проверяем…';

    PG.api('auth.php?action=' + p.action, { body: p.body })
      .then(function (data) {
        if (data.redirect) { window.location.href = data.redirect; return; }
        applyAuth(data);
        PG.boot.enter();
      })
      .catch(function (err) {
        showError(err.message || 'Не удалось войти');
      })
      .then(function () {
        btn.disabled = false;
        label.textContent = oldLabel;
      });
  }

  function applyAuth(data) {
    PG.S.user = data.user;
    PG.S.token = data.token || '';
    PG.S.csrf = data.csrf || '';
    PG.store.set('auth', { token: PG.S.token, csrf: PG.S.csrf });
    PG.applyTheme(data.user.theme || 'dark');
  }

  function init() {
    document.querySelectorAll('.auth__tab').forEach(function (tab) {
      tab.addEventListener('click', function () { setMethod(tab.getAttribute('data-method')); });
    });

    ['codeInput', 'phoneCode', 'yaCode', 'vkCode'].forEach(function (id) {
      const el = PG.U.byId(id);
      if (!el) return;
      el.addEventListener('input', function () {
        const pos = el.selectionStart === el.value.length;
        el.value = PG.U.fmtCode(el.value);
        if (pos) el.setSelectionRange(el.value.length, el.value.length);
      });
      el.addEventListener('paste', function () {
        setTimeout(function () { el.value = PG.U.fmtCode(el.value); }, 0);
      });
    });

    const form = PG.U.byId('authForm');
    if (form) form.addEventListener('submit', submit);
  }

  return { init: init, setMethod: setMethod, applyAuth: applyAuth, showError: showError };
})();
