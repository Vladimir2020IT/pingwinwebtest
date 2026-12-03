/* ============================================================================
   «ПИНГВИН» WEB — инициализация: сессия, события, опрос сервера, горячие клавиши.
   ========================================================================== */
'use strict';

(function (PG) {
  const U = PG.U;
  const S = PG.S;

  /* ------------------------ проверка наличия Bootstrap -------------------- */
  function detectBootstrap() {
    const probe = document.createElement('div');
    probe.className = 'd-none';
    probe.style.position = 'absolute';
    probe.style.left = '-9999px';
    document.body.appendChild(probe);
    const hidden = getComputedStyle(probe).display === 'none';
    probe.remove();
    if (!hidden) document.documentElement.classList.add('no-bs');
    else document.documentElement.classList.remove('no-bs');
    return hidden;
  }

  /* ------------------------------ вход в app ------------------------------ */
  function enter() {
    const auth = U.byId('authScreen');
    const app = U.byId('app');
    if (auth) auth.hidden = true;
    if (app) app.hidden = false;

    PG.applyTheme((S.user && S.user.theme) || PG.store.get('theme', 'dark'));
    PG.chats.paintMe();
    PG.chats.load(S.folder).catch(function (e) { PG.toast(e.message, 'err'); });
    startPolling();

    if (S.joinCode) {
      const code = S.joinCode;
      S.joinCode = '';
      history.replaceState(null, '', location.pathname + location.search.replace(/[?&]join=[^&]+/, '').replace(/^&/, '?'));
      PG.chats.joinByCode(code);
    }
    S.booted = true;
  }

  /* ------------------------------- опрос ---------------------------------- */
  function startPolling() {
    stopPolling();
    S.pollFast = setInterval(function () {
      if (!S.activeId) return;
      PG.messages.poll();
    }, 2000);

    S.pollType = setInterval(function () {
      if (!S.activeId) return;
      PG.messages.pollTyping();
    }, 3400);

    S.pollSlow = setInterval(function () {
      if (!S.user) return;
      PG.chats.load(S.folder).catch(function () {});
    }, 9000);
  }

  function stopPolling() {
    clearInterval(S.pollFast);
    clearInterval(S.pollType);
    clearInterval(S.pollSlow);
    S.pollFast = S.pollType = S.pollSlow = 0;
  }

  /* ------------------------------ главное меню ---------------------------- */
  function mainMenu(anchor) {
    const rect = anchor.getBoundingClientRect();
    PG.menu(rect.left, rect.bottom + 6, [
      { text: 'Новый чат', icon: 'i-plus', onClick: function () { PG.chats.newChatModal(); } },
      { text: 'Настройки', icon: 'i-settings', onClick: function () { PG.chats.profileModal(); } },
      {
        text: document.documentElement.getAttribute('data-theme') === 'light' ? 'Тёмная тема' : 'Светлая тема',
        icon: 'i-sun',
        onClick: function () {
          const next = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
          PG.applyTheme(next);
          if (S.user) { S.user.theme = next; PG.api('profile.php?action=theme', { body: { theme: next } }).catch(function () {}); }
        }
      },
      { sep: true },
      {
        text: 'Выйти', icon: 'i-logout', danger: true,
        onClick: function () {
          PG.api('profile.php?action=logout', { body: {} })
            .then(function () { PG.forceLogout(true); })
            .catch(function () { PG.forceLogout(true); });
        }
      }
    ]);
  }

  /* ------------------------------ меню скрепки ---------------------------- */
  function attachMenu(anchor) {
    const rect = anchor.getBoundingClientRect();
    PG.menu(rect.left, rect.top - 190, [
      { label: 'Вложение' },
      {
        text: 'Фото', icon: 'i-image',
        onClick: function () { U.byId('fileImage').click(); }
      },
      {
        text: 'Видео', icon: 'i-camera',
        onClick: function () { U.byId('fileVideo').click(); }
      },
      {
        text: 'Файл', icon: 'i-file',
        onClick: function () { U.byId('fileAny').click(); }
      },
      { sep: true },
      {
        text: 'Видеосообщение', icon: 'i-camera',
        onClick: function () { PG.messages.startRecording('video_note'); }
      }
    ]);
  }

  /* ------------------------------ сообщения ------------------------------- */
  function msgFromEvent(el) {
    const holder = el.closest('.msg');
    if (!holder) return null;
    const id = Number(holder.getAttribute('data-id'));
    return S.messages.filter(function (m) { return m.id === id; })[0] || null;
  }

  function wireMessages() {
    const list = U.byId('msgsList');
    const scroller = U.byId('msgsScroll');
    if (!list || !scroller) return;

    scroller.addEventListener('scroll', U.throttle(function () {
      PG.messages.updateJump(scroller);
      if (U.nearBottom(scroller, 160)) PG.messages.markReadLast();
      if (scroller.scrollTop < 40 && S.hasMore) {
        S.hasMore = false;
        PG.messages.loadMore();
      }
    }, 180), { passive: true });

    list.addEventListener('click', function (e) {
      const reactBtn = e.target.closest('[data-react]');
      if (reactBtn) {
        const msg = msgFromEvent(reactBtn);
        if (msg) {
          e.stopPropagation();
          const emo = reactBtn.getAttribute('data-react');
          PG.api('messages.php?action=react', { body: { message_id: msg.id, reaction: emo } })
            .then(function (data) {
              msg.reactions = data.reactions || [];
              PG.messages.replaceMessage(msg);
            })
            .catch(function (err) { PG.toast(err.message, 'err'); });
        }
        return;
      }

      const jump = e.target.closest('[data-jump]');
      if (jump) {
        e.stopPropagation();
        PG.messages.jumpTo(Number(jump.getAttribute('data-jump')));
        return;
      }

      const quick = e.target.closest('[data-quick]');
      if (quick) {
        const msg = msgFromEvent(quick);
        if (!msg) return;
        const kind = quick.getAttribute('data-quick');
        const rect = quick.getBoundingClientRect();
        if (kind === 'react') PG.messages.messageMenu(msg, rect.left - 120, rect.bottom + 4);
        else if (kind === 'reply') PG.messages.setReply(msg);
        else if (kind === 'del') PG.messages.deleteMessage(msg, false);
        else PG.messages.messageMenu(msg, rect.left, rect.bottom + 4);
      }
    });

    list.addEventListener('contextmenu', function (e) {
      const holder = e.target.closest('.msg');
      if (!holder) return;
      e.preventDefault();
      const msg = msgFromEvent(holder);
      if (msg) PG.messages.messageMenu(msg, e.clientX, e.clientY);
    });

    let pressTimer = 0;
    list.addEventListener('touchstart', function (e) {
      const holder = e.target.closest('.msg');
      if (!holder) return;
      const touched = e.touches[0];
      pressTimer = setTimeout(function () {
        const msg = msgFromEvent(holder);
        if (msg) PG.messages.messageMenu(msg, touched.clientX, touched.clientY);
      }, 520);
    }, { passive: true });
    ['touchend', 'touchmove', 'touchcancel'].forEach(function (ev) {
      list.addEventListener(ev, function () { clearTimeout(pressTimer); }, { passive: true });
    });
  }

  /* ------------------------------- compose -------------------------------- */
  function wireComposer() {
    const input = U.byId('msgInput');
    if (!input) return;

    input.addEventListener('input', function () {
      PG.chats.autoGrow(input);
      PG.messages.syncInputState();
      if (S.activeId) S.drafts[S.activeId] = input.value;
      PG.messages.sendTyping();
    });

    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        PG.messages.send();
      } else if (e.key === 'Escape') {
        if (S.editing) { PG.messages.clearEdit(); PG.messages.syncInputState(); }
        else if (S.replyTo) { PG.messages.clearReply(); }
      } else if (e.key === 'ArrowUp' && !input.value && !S.editing) {
        const mine = S.messages.filter(function (m) { return m.mine && m.type === 'text' && !m.deleted; });
        if (mine.length) {
          e.preventDefault();
          PG.messages.setEdit(mine[mine.length - 1]);
        }
      }
    });

    input.addEventListener('paste', function (e) {
      const items = e.clipboardData && e.clipboardData.items;
      if (!items) return;
      const files = [];
      for (let i = 0; i < items.length; i++) {
        if (items[i].kind === 'file') {
          const f = items[i].getAsFile();
          if (f) files.push(f);
        }
      }
      if (files.length) {
        e.preventDefault();
        PG.messages.attachFiles(files, null);
      }
    });

    U.byId('sendBtn').addEventListener('click', function () { PG.messages.send(); });
    U.byId('voiceBtn').addEventListener('click', function () { PG.messages.startRecording('voice'); });
    U.byId('emojiBtn').addEventListener('click', function (e) {
      PG.messages.emojiPicker(e.currentTarget);
    });
    U.byId('attachBtn').addEventListener('click', function (e) {
      attachMenu(e.currentTarget);
    });
    U.byId('replyCancel').addEventListener('click', function () { PG.messages.clearReply(); });
    U.byId('editCancel').addEventListener('click', function () {
      PG.messages.clearEdit();
      PG.messages.syncInputState();
    });

    U.byId('recCancel').addEventListener('click', function () { PG.messages.stopRecording(true); });
    U.byId('recSend').addEventListener('click', function () { PG.messages.stopRecording(false); });

    U.byId('fileImage').addEventListener('change', function (e) {
      PG.messages.attachFiles(e.target.files, 'image');
      e.target.value = '';
    });
    U.byId('fileVideo').addEventListener('change', function (e) {
      PG.messages.attachFiles(e.target.files, 'video');
      e.target.value = '';
    });
    U.byId('fileAny').addEventListener('change', function (e) {
      PG.messages.attachFiles(e.target.files, null);
      e.target.value = '';
    });

    /* drag & drop в ленту */
    const scroller = U.byId('msgsScroll');
    ['dragover', 'drop'].forEach(function (ev) {
      scroller.addEventListener(ev, function (e) {
        e.preventDefault();
        if (ev === 'drop' && e.dataTransfer && e.dataTransfer.files.length) {
          PG.messages.attachFiles(e.dataTransfer.files, null);
        }
      });
    });
  }

  /* ------------------------------- сайдбар -------------------------------- */
  function wireSidebar() {
    document.querySelectorAll('.folder').forEach(function (b) {
      b.addEventListener('click', function () { PG.chats.setFolder(b.getAttribute('data-folder')); });
    });

    const search = U.byId('globalSearch');
    const clear = U.byId('searchClear');
    const run = U.debounce(function () { PG.chats.runSearch(search.value.trim()); }, 300);

    search.addEventListener('input', function () {
      if (clear) clear.hidden = !search.value;
      run();
    });
    search.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { search.value = ''; if (clear) clear.hidden = true; PG.chats.render(); search.blur(); }
    });
    if (clear) {
      clear.addEventListener('click', function () {
        search.value = '';
        clear.hidden = true;
        PG.chats.render();
        search.focus();
      });
    }

    U.byId('newChatBtn').addEventListener('click', function () { PG.chats.newChatModal(); });
    U.byId('meBtn').addEventListener('click', function () { PG.chats.profileModal(); });
    U.byId('sbBurger').addEventListener('click', function (e) { mainMenu(e.currentTarget); });

    U.byId('chatBack').addEventListener('click', function () { PG.chats.closeChat(); });
    U.byId('chatInfoBtn').addEventListener('click', function () { PG.chats.infoModal(); });
    U.byId('chatMenuBtn').addEventListener('click', function (e) { PG.chats.headerMenu(e.currentTarget); });
    U.byId('chatSearchBtn').addEventListener('click', function () { PG.messages.toggleSearch(); });
    U.byId('chatSearchClose').addEventListener('click', function () { PG.messages.toggleSearch(false); });

    const chatSearch = U.byId('chatSearchInput');
    chatSearch.addEventListener('input', function () { PG.messages.searchDebounced(chatSearch.value.trim()); });

    U.byId('pinnedBar').addEventListener('click', function (e) {
      if (e.target.closest('#pinnedClose')) return;
      const chat = S.chat;
      if (chat && chat.pinned_message_id) PG.messages.jumpTo(chat.pinned_message_id);
    });
    U.byId('pinnedClose').addEventListener('click', function (e) {
      e.stopPropagation();
      const chat = S.chat;
      if (!chat || !chat.pinned_message_id) return;
      PG.api('messages.php?action=pin', { body: { message_id: chat.pinned_message_id, value: 0 } })
        .then(function () {
          chat.pinned_message_id = null;
          U.byId('pinnedBar').hidden = true;
        })
        .catch(function (err) { PG.toast(err.message, 'err'); });
    });

    U.byId('jumpBtn').addEventListener('click', function () {
      U.scrollToBottom(U.byId('msgsScroll'), true);
      const badge = U.byId('jumpBadge');
      if (badge) badge.hidden = true;
    });

    U.byId('loadMore').addEventListener('click', function () { PG.messages.loadMore(); });
  }

  /* ------------------------------- клавиши --------------------------------- */
  function wireKeys() {
    document.addEventListener('keydown', function (e) {
      const typingInField = /^(INPUT|TEXTAREA)$/.test((document.activeElement || {}).tagName || '');
      const mod = e.ctrlKey || e.metaKey;

      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        const s = U.byId('globalSearch');
        if (s) { s.focus(); s.select(); }
      } else if (mod && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        PG.chats.newChatModal();
      } else if (mod && e.key.toLowerCase() === 'f' && S.activeId) {
        e.preventDefault();
        PG.messages.toggleSearch(true);
      } else if (e.key === 'Escape') {
        PG.closeMenu();
        PG.messages.closeEmoji();
        if (!typingInField && window.innerWidth <= 820 && S.activeId) PG.chats.closeChat();
      } else if (e.key === 'ArrowDown' && !typingInField && S.activeId) {
        const scroller = U.byId('msgsScroll');
        if (scroller) U.scrollToBottom(scroller, true);
      }
    });
  }

  /* ------------------------------ служебное -------------------------------- */
  function wireNetwork() {
    window.addEventListener('offline', function () {
      S.online = false;
      PG.toast('Нет соединения с сетью', 'err');
    });
    window.addEventListener('online', function () {
      S.online = true;
      PG.toast('Соединение восстановлено', 'ok');
      if (S.activeId) { PG.messages.poll(); PG.messages.pollTyping(); }
    });

    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && S.activeId) { PG.messages.poll(); PG.messages.markReadLast(); }
    });

    window.addEventListener('resize', U.debounce(function () {
      if (window.innerWidth > 820) document.getElementById('app').classList.remove('is-chat-open');
      PG.messages.updateJump(U.byId('msgsScroll'));
      if (window.innerWidth <= 820 && !S.activeId) document.getElementById('app').classList.remove('is-chat-open');
    }, 200));
  }

  /* ------------------------------- запуск ---------------------------------- */
  function boot() {
    detectBootstrap();
    setTimeout(detectBootstrap, 2200);

    const params = new URLSearchParams(location.search);
    if (params.get('join')) S.joinCode = params.get('join');

    PG.applyTheme(PG.store.get('theme', 'dark'));
    PG.auth.init();
    wireSidebar();
    wireComposer();
    wireMessages();
    wireKeys();
    wireNetwork();

    const saved = PG.store.get('auth', null);
    if (!saved || !saved.token) return;

    S.token = saved.token;
    S.csrf = saved.csrf || '';

    PG.api('auth.php?action=me').then(function (data) {
      S.user = data.user;
      if (!S.token && data.user) { /* cookie-сессия */ }
      enter();
    }).catch(function () {
      PG.store.del('auth');
      S.token = '';
      S.csrf = '';
    });
  }

  PG.boot = { enter: enter, startPolling: startPolling, stopPolling: stopPolling, mainMenu: mainMenu };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})(window.PG);
