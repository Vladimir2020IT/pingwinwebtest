/* ============================================================================
   «ПИНГВИН» WEB — чаты: список, папки, поиск, шапка диалога, участники,
   информация о чате, создание групп/каналов, профиль и настройки.
   ========================================================================== */
'use strict';

(function (PG) {
  const U = PG.U;
  const S = PG.S;

  const TYPE_SUB = {
    direct: 'личный чат',
    group: 'группа',
    channel: 'канал',
    saved: 'избранное'
  };

  function chatById(id) {
    id = Number(id);
    for (let i = 0; i < S.chats.length; i++) if (S.chats[i].id === id) return S.chats[i];
    return S.chatMap[id] || null;
  }

  function remember(chat) {
    if (!chat) return;
    S.chatMap[chat.id] = chat;
  }

  /* ------------------------------ загрузка -------------------------------- */
  function load(folder) {
    const f = folder || S.folder || 'all';
    return PG.api('chats.php', { query: { folder: f } }).then(function (data) {
      S.chats = data.chats || [];
      S.chats.forEach(remember);
      render();
      updateBadge();
      return S.chats;
    });
  }

  function updateBadge() {
    let total = 0;
    S.chats.forEach(function (c) { if (!c.muted && !c.archived) total += c.unread || 0; });
    document.title = (total > 0 ? '(' + total + ') ' : '') + 'Пингвин — закрытый мессенджер';
  }

  /* ------------------------------- список --------------------------------- */
  function lastPreview(chat) {
    const m = chat.last_message;
    if (!m) return '<span class="bubble__text is-deleted">Нет сообщений</span>';
    const type = m.type || 'text';
    const who = chat.type === 'direct' || chat.type === 'saved'
      ? ''
      : (m.sender ? U.esc(m.sender) + ': ' : '');
    const mine = m.mine ? 'Вы: ' : '';

    if (type === 'image') return who + '<svg class="ico"><use href="#i-image"></use></svg>' + mine + 'Фото';
    if (type === 'video') return who + '<svg class="ico"><use href="#i-camera"></use></svg>' + mine + 'Видео';
    if (type === 'video_note') return who + '<svg class="ico"><use href="#i-camera"></use></svg>' + mine + 'Видеосообщение';
    if (type === 'voice') return who + '<svg class="ico"><use href="#i-mic"></use></svg>' + mine + 'Голосовое';
    if (type === 'audio') return who + '<svg class="ico"><use href="#i-music"></use></svg>' + mine + 'Аудио';
    if (type === 'file') return who + '<svg class="ico"><use href="#i-file"></use></svg>' + mine + (m.body || 'Файл');
    if (type === 'system') return '<i>' + U.esc(m.body || '') + '</i>';
    return who + mine + U.esc(m.body || '');
  }

  function chatRow(chat) {
    const active = chat.id === S.activeId ? ' is-active' : '';
    const arch = chat.archived ? ' chat-item--archived' : '';
    const unread = chat.unread > 0
      ? '<span class="chat-item__unread' + (chat.muted ? ' is-muted' : '') + '">'
        + (chat.unread > 99 ? '99+' : chat.unread) + '</span>'
      : '';
    const flags = (chat.muted ? '<svg class="ico" title="Без звука"><use href="#i-bell-off"></use></svg>' : '')
      + (chat.pinned ? '<svg class="ico" title="Закреплён"><use href="#i-pin"></use></svg>' : '');

    return '<button class="chat-item' + active + arch + '" type="button" data-chat="' + chat.id + '" role="listitem">'
      + U.avatar(chat, 'avatar--54')
      + '<span class="chat-item__body">'
      + '  <span class="chat-item__top">'
      + '    <span class="chat-item__name">' + U.esc(chat.title || 'Без названия') + '</span>'
      + '    <span class="chat-item__meta">' + U.shortStamp(chat.updated_at) + '</span>'
      + '  </span>'
      + '  <span class="chat-item__bottom">'
      + '    <span class="chat-item__last">' + lastPreview(chat) + '</span>'
      + '    <span class="chat-item__flags">' + flags + '</span>'
      + '    ' + unread
      + '  </span>'
      + '</span>'
      + '</button>';
  }

  function render() {
    const list = U.byId('chatList');
    const empty = U.byId('chatListEmpty');
    if (!list) return;

    if (!S.chats.length) {
      list.innerHTML = '';
      if (empty) {
        empty.hidden = false;
        const p = empty.querySelector('p');
        const sp = empty.querySelector('span');
        if (S.folder === 'archived') {
          if (p) p.textContent = 'Архив пуст';
          if (sp) sp.textContent = 'Сюда попадут чаты, которые вы отложили';
        } else {
          if (p) p.textContent = 'Пока пусто';
          if (sp) sp.textContent = 'Создайте чат или войдите по приглашению';
        }
      }
      return;
    }
    if (empty) empty.hidden = true;

    let html = '';
    const pinned = S.chats.filter(function (c) { return c.pinned; });
    const rest = S.chats.filter(function (c) { return !c.pinned; });

    if (pinned.length && S.folder !== 'archived') {
      html += '<div class="sb__section"><svg class="ico"><use href="#i-pin"></use></svg>Закреплённые</div>';
      html += pinned.map(chatRow).join('');
      if (rest.length) html += '<div class="sb__section">Все чаты</div>';
    }
    html += rest.map(chatRow).join('');
    list.innerHTML = html;

    list.querySelectorAll('[data-chat]').forEach(function (el) {
      const id = Number(el.getAttribute('data-chat'));

      el.addEventListener('click', function () { openChat(id); });
      el.addEventListener('contextmenu', function (e) {
        e.preventDefault();
        const chat = chatById(id);
        if (chat) itemMenu(e.clientX, e.clientY, chat);
      });
      let timer = 0;
      el.addEventListener('touchstart', function (e) {
        const t = e.touches[0];
        timer = setTimeout(function () {
          const chat = chatById(id);
          if (chat) itemMenu(t.clientX, t.clientY, chat);
        }, 520);
      }, { passive: true });
      ['touchend', 'touchmove', 'touchcancel'].forEach(function (ev) {
        el.addEventListener(ev, function () { clearTimeout(timer); }, { passive: true });
      });
    });
  }

  /* ------------------------------- папки ---------------------------------- */
  function setFolder(name) {
    S.folder = name;
    document.querySelectorAll('.folder').forEach(function (b) {
      b.classList.toggle('is-active', b.getAttribute('data-folder') === name);
    });
    load(name).catch(function (e) { PG.toast(e.message, 'err'); });
  }

  /* ------------------------------- поиск ---------------------------------- */
  function runSearch(q) {
    const list = U.byId('chatList');
    const empty = U.byId('chatListEmpty');
    if (!list) return;

    if (!q || q.length < 2) { render(); return; }

    PG.api('chats.php?action=search', { query: { q: q } }).then(function (data) {
      const chats = data.chats || [];
      const users = data.users || [];
      if (!chats.length && !users.length) {
        list.innerHTML = '<div class="sb__section">Ничего не найдено</div>';
        if (empty) empty.hidden = true;
        return;
      }
      let html = '';
      if (chats.length) {
        html += '<div class="sb__section">Чаты</div>' + chats.map(chatRow).join('');
        chats.forEach(remember);
      }
      if (users.length) {
        html += '<div class="sb__section">Люди</div>';
        html += users.map(function (u) {
          return '<button class="chat-item" type="button" data-user="' + u.id + '">'
            + U.avatar(u, 'avatar--54')
            + '<span class="chat-item__body"><span class="chat-item__top">'
            + '<span class="chat-item__name">' + U.esc(u.nickname) + '</span></span>'
            + '<span class="chat-item__bottom"><span class="chat-item__last">'
            + (u.username ? '@' + U.esc(u.username) : '<i>участник</i>')
            + (u.online ? ' · <b>в сети</b>' : '')
            + '</span></span></span></button>';
        }).join('');
      }
      list.innerHTML = html;
      if (empty) empty.hidden = true;

      list.querySelectorAll('[data-chat]').forEach(function (el) {
        el.addEventListener('click', function () { openChat(Number(el.getAttribute('data-chat'))); });
      });
      list.querySelectorAll('[data-user]').forEach(function (el) {
        el.addEventListener('click', function () {
          createDirect(Number(el.getAttribute('data-user')));
        });
      });
    }).catch(function (e) { PG.toast(e.message, 'err'); });
  }

  /* ---------------------------- новый диалог ------------------------------ */
  function createDirect(userId) {
    PG.api('chats.php?action=create_direct', { body: { user_id: userId } })
      .then(function (data) {
        remember(data.chat);
        return load(S.folder).then(function () { openChat(data.chat.id); });
      })
      .catch(function (e) { PG.toast(e.message, 'err'); });
  }

  /* ----------------------------- открытие чата ---------------------------- */
  function openChat(id) {
    id = Number(id);
    if (!id) return;
    S.activeId = id;
    S.replyTo = null;
    S.editing = null;
    S.messages = [];
    S.lastId = 0;
    S.oldestId = 0;
    S.hasMore = false;
    S.searchHits = [];

    document.getElementById('app').classList.add('is-chat-open');
    U.byId('chatEmpty').hidden = true;
    U.byId('chatView').hidden = false;
    U.byId('chatSearchBar').hidden = true;
    U.byId('pinnedBar').hidden = true;
    U.byId('msgsList').innerHTML = '';
    U.byId('loadMore').hidden = true;
    PG.messages.clearReply();
    PG.messages.clearEdit();
    PG.messages.clearPending();
    PG.messages.syncInputState();

    render();

    const chat = chatById(id);
    if (chat) paintHeader(chat);

    PG.api('chats.php?action=info', { query: { chat_id: id } })
      .then(function (data) {
        S.chat = data.chat;
        remember(data.chat);
        paintHeader(data.chat);
        paintPinned(data.chat);
        PG.messages.loadInitial();
        const input = U.byId('msgInput');
        const draft = S.drafts[id];
        if (input) {
          input.value = draft || '';
          autoGrow(input);
          PG.messages.syncInputState();
          if (window.innerWidth > 820) input.focus();
        }
      })
      .catch(function (e) {
        PG.toast(e.message, 'err');
        closeChat();
      });
  }

  function closeChat() {
    S.activeId = null;
    S.chat = null;
    S.messages = [];
    document.getElementById('app').classList.remove('is-chat-open');
    U.byId('chatView').hidden = true;
    U.byId('chatEmpty').hidden = false;
    render();
  }

  function paintHeader(chat) {
    if (!chat) return;
    const av = U.byId('chatAvatar');
    if (av) av.outerHTML = U.avatar(chat, 'avatar--40').replace('data-av', 'id="chatAvatar" data-av');
    const title = U.byId('chatTitle');
    if (title) title.textContent = chat.title || 'Без названия';
    paintSubtitle(chat);
  }

  function paintSubtitle(chat) {
    const sub = U.byId('chatSub');
    if (!sub || !chat) return;
    sub.classList.remove('is-typing', 'is-online');

    if (S.typingUsers.length) {
      sub.classList.add('is-typing');
      sub.textContent = S.typingUsers.length === 1
        ? S.typingUsers[0] + ' печатает…'
        : 'печатают несколько…';
      return;
    }

    if (chat.type === 'direct') {
      const peer = chat.peer;
      if (peer && peer.online) { sub.classList.add('is-online'); sub.textContent = 'в сети'; return; }
      if (peer && peer.last_seen_at) { sub.textContent = 'был(а) ' + U.shortStamp(peer.last_seen_at); return; }
      sub.textContent = 'личный чат';
      return;
    }
    if (chat.type === 'saved') { sub.textContent = 'личное хранилище'; return; }
    if (chat.type === 'channel') { sub.textContent = 'канал · ' + chat.members + ' подписчиков'; return; }
    sub.textContent = 'группа · ' + chat.members + ' участников';
  }

  function paintPinned(chat) {
    const bar = U.byId('pinnedBar');
    const text = U.byId('pinnedText');
    const pinnedId = chat && chat.pinned_message_id;
    if (!pinnedId) { bar.hidden = true; return; }
    const msg = S.messages.filter(function (m) { return m.id === pinnedId; })[0];
    bar.hidden = false;
    if (text) {
      text.textContent = msg
        ? PG.messages.previewText(msg)
        : 'Сообщение №' + pinnedId + ' — нажмите, чтобы перейти';
    }
  }

  /* ------------------------------- меню чата ------------------------------ */
  function headerMenu(anchor) {
    const chat = S.chat || chatById(S.activeId);
    if (!chat) return;
    const rect = anchor.getBoundingClientRect();
    const isAdmin = chat.role === 'owner' || chat.role === 'admin';
    const items = [
      { text: 'Информация', icon: 'i-info', onClick: function () { infoModal(); } },
      { text: 'Поиск в чате', icon: 'i-search', onClick: function () { PG.messages.toggleSearch(true); } },
      { sep: true },
      { text: chat.pinned ? 'Открепить чат' : 'Закрепить чат', icon: 'i-pin', onClick: function () { toggleFlag('pin_chat', !chat.pinned); } },
      { text: chat.muted ? 'Включить звук' : 'Без звука', icon: 'i-bell-off', onClick: function () { toggleFlag('mute_chat', !chat.muted); } },
      { text: chat.archived ? 'Вернуть из архива' : 'В архив', icon: 'i-archive', onClick: function () { toggleFlag('archive_chat', !chat.archived); } }
    ];

    if ((chat.type === 'group' || chat.type === 'channel') && isAdmin) {
      items.push({ sep: true });
      items.push({ text: 'Пригласить по ссылке', icon: 'i-link', onClick: function () { inviteModal(); } });
    }
    if (chat.type !== 'saved') {
      items.push({ sep: true });
      items.push({
        text: chat.type === 'direct' ? 'Удалить чат' : 'Выйти из чата',
        icon: 'i-logout',
        danger: true,
        onClick: function () { leaveChat(); }
      });
    }

    PG.menu(rect.right - 220, rect.bottom + 6, items);
  }

  function itemMenu(x, y, chat) {
    const items = [];
    if (chat.unread > 0) {
      items.push({
        text: 'Отметить прочитанным', icon: 'i-check2',
        onClick: function () { markRead(chat.id, 999999); }
      });
    }
    items.push({ text: 'Информация', icon: 'i-info', onClick: function () { openChat(chat.id); setTimeout(infoModal, 260); } });
    items.push({
      text: chat.pinned ? 'Открепить' : 'Закрепить',
      icon: 'i-pin',
      onClick: function () {
        PG.api('chats.php?action=pin_chat', { body: { chat_id: chat.id, value: chat.pinned ? 0 : 1 } })
          .then(function () { return load(S.folder); })
          .catch(function (e) { PG.toast(e.message, 'err'); });
      }
    });
    items.push({
      text: chat.muted ? 'Включить звук' : 'Без звука',
      icon: 'i-bell-off',
      onClick: function () {
        PG.api('chats.php?action=mute_chat', { body: { chat_id: chat.id, value: chat.muted ? 0 : 1 } })
          .then(function () { return load(S.folder); })
          .catch(function (e) { PG.toast(e.message, 'err'); });
      }
    });
    items.push({
      text: chat.archived ? 'Вернуть из архива' : 'В архив',
      icon: 'i-archive',
      onClick: function () {
        PG.api('chats.php?action=archive_chat', { body: { chat_id: chat.id, value: chat.archived ? 0 : 1 } })
          .then(function () { return load(S.folder); })
          .catch(function (e) { PG.toast(e.message, 'err'); });
      }
    });
    items.push({ sep: true });
    items.push({
      text: chat.type === 'direct' ? 'Удалить чат' : 'Выйти из чата',
      icon: 'i-logout', danger: true,
      onClick: function () {
        askLeave(chat);
      }
    });
    PG.menu(x, y, items);
  }

  function toggleFlag(action, value) {
    const chat = S.chat;
    if (!chat) return;
    PG.api('chats.php?action=' + action, { body: { chat_id: chat.id, value: value ? 1 : 0 } })
      .then(function () {
        if (action === 'pin_chat') chat.pinned = !!value;
        if (action === 'mute_chat') chat.muted = !!value;
        if (action === 'archive_chat') chat.archived = !!value;
        remember(chat);
        return load(S.folder);
      })
      .catch(function (e) { PG.toast(e.message, 'err'); });
  }

  function markRead(chatId, messageId) {
    PG.api('chats.php?action=mark_read', { body: { chat_id: chatId, message_id: messageId } })
      .then(function () {
        const c = chatById(chatId);
        if (c) { c.unread = 0; remember(c); }
        render(); updateBadge();
      })
      .catch(function () { /* тихо */ });
  }

  function leaveChat() {
    const chat = S.chat;
    if (!chat) return;
    askLeave(chat);
  }

  function askLeave(chat) {
    const isDirect = chat.type === 'direct';
    PG.confirm(
      isDirect ? 'Удалить чат?' : 'Выйти из чата?',
      isDirect
        ? 'Диалог исчезнет из вашего списка. Собеседник сможет написать снова.'
        : 'Вы перестанете получать сообщения «' + (chat.title || '') + '».',
      isDirect ? 'Удалить' : 'Выйти',
      true
    ).then(function (ok) {
      if (!ok) return;
      PG.api('chats.php?action=leave', { body: { chat_id: chat.id } })
        .then(function () {
          if (S.activeId === chat.id) closeChat();
          return load(S.folder);
        })
        .catch(function (e) { PG.toast(e.message, 'err'); });
    });
  }

  /* ----------------------------- информация ------------------------------- */
  /* ---------------------- аватар чата (с проверкой) ----------------------- */
  function pickChatAvatar(chat, onDone) {
    const input = U.byId('fileAvatar');
    if (!input) return;
    input.value = '';
    input.onchange = function () {
      const file = input.files && input.files[0];
      if (!file) return;
      if (file.size > 5 * 1024 * 1024) {
        PG.toast('Аватар больше 5 МБ — сожмите картинку', 'err');
        input.value = '';
        return;
      }
      const form = new FormData();
      form.append('file', file);
      form.append('chat_id', String(chat.id));

      PG.toast('Загружаем аватар…');
      PG.api('chats.php?action=set_avatar&chat_id=' + chat.id, { form: form })
        .then(function (data) {
          chat.avatar = data.avatar + '&v=' + Date.now();
          remember(chat);
          if (onDone) onDone();
          paintHeader(chat);
          load(S.folder);
          PG.toast('Аватар обновлён', 'ok');
        })
        .catch(function (e) { PG.toast('Аватар: ' + e.message, 'err'); });

      input.value = '';
    };
    input.click();
  }

  /* ------------------------------ участники ------------------------------- */
  function memberRowHtml(chat, u, me) {
    const badge = u.role === 'owner'
      ? '<span class="list__badge list__badge--owner">владелец</span>'
      : (u.role === 'admin' ? '<span class="list__badge">админ</span>' : '');
    const isMe = me && u.id === me.id;
    return '<button class="list__item" type="button" data-member="' + u.id + '">'
      + U.avatar(u, 'avatar--32')
      + '<span class="list__text"><b>' + U.esc(u.nickname) + (isMe ? ' (вы)' : '') + '</b>'
      + '<span>' + (u.username ? '@' + U.esc(u.username) : (u.online ? 'в сети' : 'не в сети')) + '</span></span>'
      + badge
      + '</button>';
  }

  function wireMemberRows(chat, box, all, opts) {
    opts = opts || {};
    const me = S.user;
    const canManage = chat.role === 'owner' || chat.role === 'admin';

    box.querySelectorAll('[data-member]').forEach(function (el) {
      el.addEventListener('click', function () {
        const uid = Number(el.getAttribute('data-member'));
        const user = all.filter(function (x) { return x.id === uid; })[0];
        if (!user) return;

        const isMe = me && uid === me.id;
        const items = [];

        if (!isMe) {
          items.push({
            text: 'Написать', icon: 'i-chat',
            onClick: function () {
              if (opts.onClose) opts.onClose();
              createDirect(uid);
            }
          });
        }

        if (chat.role === 'owner' && !isMe && user.role !== 'owner') {
          items.push({
            text: user.role === 'admin' ? 'Снять админа' : 'Сделать админом',
            icon: 'i-shield',
            onClick: function () {
              PG.api('chats.php?action=set_role', {
                body: { chat_id: chat.id, user_id: uid, role: user.role === 'admin' ? 'member' : 'admin' }
              }).then(function () { if (opts.onChange) opts.onChange(); })
                .catch(function (e) { PG.toast(e.message, 'err'); });
            }
          });
        }

        if (canManage && !isMe && user.role !== 'owner') {
          items.push({
            text: 'Удалить из чата', icon: 'i-trash', danger: true,
            onClick: function () {
              PG.api('chats.php?action=remove_member', { body: { chat_id: chat.id, user_id: uid } })
                .then(function () {
                  PG.toast(user.nickname + ' удалён из чата', 'ok');
                  if (opts.onChange) opts.onChange();
                  load(S.folder);
                })
                .catch(function (e) { PG.toast(e.message, 'err'); });
            }
          });
        }

        if (!items.length) return;

        const r = el.getBoundingClientRect();
        PG.menu(r.left + 40, r.bottom, items);
      });
    });
  }

  function loadMembers(chat, box, opts) {
    opts = opts || {};
    if (!box) return Promise.resolve([]);
    box.innerHTML = '<span class="modal-hint">Загрузка…</span>';

    return PG.api('chats.php?action=members', { query: { chat_id: chat.id } })
      .then(function (data) {
        const all = data.members || [];
        S.members = all;
        if (opts.onCount) opts.onCount(all.length);

        if (!all.length) {
          box.innerHTML = '<span class="modal-hint">В чате пока нет участников</span>';
          return all;
        }

        const shown = opts.limit ? all.slice(0, opts.limit) : all;
        box.innerHTML = shown.map(function (u) { return memberRowHtml(chat, u, S.user); }).join('');
        wireMemberRows(chat, box, all, opts);
        return all;
      })
      .catch(function (e) {
        box.innerHTML = '<span class="modal-hint">Не удалось загрузить участников: ' + U.esc(e.message) + '</span>';
        return [];
      });
  }

  /* --------------------------- информация о чате -------------------------- */
  function infoModal() {
    const chat = S.chat || chatById(S.activeId);
    if (!chat) return;

    const isAdmin = chat.role === 'owner' || chat.role === 'admin';
    const groupish = chat.type === 'group' || chat.type === 'channel';
    const editable = isAdmin && groupish;

    const body = document.createElement('div');
    body.className = 'd-flex flex-column gap-3';

    body.innerHTML = ''
      + '<div class="profile-head">'
      + '  <span data-avatar-slot>' + U.avatar(chat, 'avatar--72') + '</span>'
      + '  <div class="profile-head__meta">'
      + '    <b data-title>' + U.esc(chat.title || '') + '</b>'
      + '    <span data-sub>' + U.esc(TYPE_SUB[chat.type] || chat.type) + '</span>'
      + '  </div>'
      + (editable && groupish ? '' : '')
      + '</div>'
      + (editable
        ? '<div class="d-flex flex-wrap gap-2">'
          + '<button class="pg-btn pg-btn--sm" data-avatar-btn type="button">'
          + '<svg class="ico"><use href="#i-camera"></use></svg>Аватар</button>'
          + '<button class="pg-btn pg-btn--sm" data-rename-btn type="button">'
          + '<svg class="ico"><use href="#i-edit"></use></svg>Название</button>'
          + '<button class="pg-btn pg-btn--sm" data-descr-btn type="button">'
          + '<svg class="ico"><use href="#i-info"></use></svg>Описание</button>'
          + '<button class="pg-btn pg-btn--sm" data-invite-btn type="button">'
          + '<svg class="ico"><use href="#i-link"></use></svg>Пригласить</button>'
          + '</div>'
        : '')
      + '<p class="modal-hint" data-descr' + (chat.description ? '' : ' hidden') + '>'
      + U.esc(chat.description || '') + '</p>'
      + (groupish
        ? '<div class="d-flex align-items-center justify-content-between">'
          + '<span class="modal-hint">Участники <b data-count></b></span>'
          + '<button class="pg-btn pg-btn--sm" data-all type="button">Все участники</button>'
          + '</div>'
          + '<div class="list" data-members><span class="modal-hint">Загрузка…</span></div>'
        : '');

    const m = PG.modal({
      title: groupish ? 'Информация о чате' : 'Профиль',
      body: body,
      footer: null,
      size: 'narrow'
    });

    /* нижняя панель — создаётся ПОСЛЕ модалки, без обращения к m внутри onOpen */
    const foot = document.createElement('div');
    foot.className = 'd-flex gap-2';
    const closeBtn = document.createElement('button');
    closeBtn.className = 'pg-btn';
    closeBtn.type = 'button';
    closeBtn.textContent = 'Закрыть';
    closeBtn.addEventListener('click', function () { m.close(); });
    foot.appendChild(closeBtn);
    if (m.foot) m.foot.appendChild(foot);

    function setCount(n) {
      const el = m.body.querySelector('[data-count]');
      if (el) el.textContent = n ? '· ' + n : '';
      const sub = m.body.querySelector('[data-sub]');
      if (sub) {
        const label = TYPE_SUB[chat.type] || chat.type;
        sub.textContent = n && groupish
          ? label + ' · ' + n + (chat.type === 'channel' ? ' подписчиков' : ' участников')
          : label;
      }
    }

    const avatarBtn = m.body.querySelector('[data-avatar-btn]');
    if (avatarBtn) {
      avatarBtn.addEventListener('click', function () {
        pickChatAvatar(chat, function () {
          const slot = m.body.querySelector('[data-avatar-slot]');
          if (slot) slot.innerHTML = U.avatar(chat, 'avatar--72');
        });
      });
    }

    const renameBtn = m.body.querySelector('[data-rename-btn]');
    if (renameBtn) {
      renameBtn.addEventListener('click', function () {
        PG.prompt('Название чата', chat.title || '', 'Например: Проект «Пингвин»').then(function (v) {
          if (v === null) return;
          const title = String(v).trim();
          if (title.length < 2) { PG.toast('Название — минимум 2 символа', 'err'); return; }

          PG.api('chats.php?action=rename', { body: { chat_id: chat.id, title: title } })
            .then(function (data) {
              chat.title = data.title;
              remember(chat);
              paintHeader(chat);
              load(S.folder);
              const t = m.body.querySelector('[data-title]');
              if (t) t.textContent = chat.title;
              PG.toast('Название обновлено', 'ok');
            })
            .catch(function (e) { PG.toast('Переименование: ' + e.message, 'err'); });
        });
      });
    }

    const descrBtn = m.body.querySelector('[data-descr-btn]');
    if (descrBtn) {
      descrBtn.addEventListener('click', function () {
        PG.prompt('Описание чата', chat.description || '', 'О чём этот чат', true).then(function (v) {
          if (v === null) return;
          PG.api('chats.php?action=set_description', { body: { chat_id: chat.id, description: String(v) } })
            .then(function (data) {
              chat.description = data.description;
              remember(chat);
              const p = m.body.querySelector('[data-descr]');
              if (p) {
                p.textContent = chat.description || '';
                p.hidden = !chat.description;
              }
              PG.toast('Описание обновлено', 'ok');
            })
            .catch(function (e) { PG.toast('Описание: ' + e.message, 'err'); });
        });
      });
    }

    const inviteBtn = m.body.querySelector('[data-invite-btn]');
    if (inviteBtn) {
      inviteBtn.addEventListener('click', function () {
        S.chat = chat;
        inviteModal();
      });
    }

    const allBtn = m.body.querySelector('[data-all]');
    if (allBtn) {
      allBtn.addEventListener('click', function () {
        m.close();
        membersModal(chat);
      });
    }

    const membersBox = m.body.querySelector('[data-members]');
    if (membersBox) {
      const refresh = function () {
        loadMembers(chat, membersBox, {
          limit: 8,
          onCount: setCount,
          onClose: function () { m.close(); },
          onChange: refresh
        });
      };
      refresh();
    }
  }

  /* --------------------------- все участники ------------------------------ */
  function membersModal(chat) {
    const body = document.createElement('div');
    body.className = 'd-flex flex-column gap-3';
    body.innerHTML = '<div class="form-row">'
      + '<input class="input" data-q placeholder="Поиск участника" autocomplete="off"></div>'
      + '<div class="list" data-list><span class="modal-hint">Загрузка…</span></div>';

    const m = PG.modal({ title: 'Участники', body: body, footer: null, size: 'narrow' });

    const list = m.body.querySelector('[data-list]');
    const q = m.body.querySelector('[data-q]');
    const isAdmin = chat.role === 'owner' || chat.role === 'admin';

    const foot = document.createElement('div');
    foot.className = 'd-flex gap-2';

    if (isAdmin) {
      const addBtn = document.createElement('button');
      addBtn.className = 'pg-btn pg-btn--primary';
      addBtn.type = 'button';
      addBtn.innerHTML = '<svg class="ico"><use href="#i-plus"></use></svg>Добавить';
      addBtn.addEventListener('click', function () {
        addMemberModal(chat, function () { load(); });
      });
      foot.appendChild(addBtn);
    }

    const closeBtn = document.createElement('button');
    closeBtn.className = 'pg-btn';
    closeBtn.type = 'button';
    closeBtn.textContent = 'Закрыть';
    closeBtn.addEventListener('click', function () { m.close(); });
    foot.appendChild(closeBtn);
    if (m.foot) m.foot.appendChild(foot);

    let all = [];

    function draw() {
      const needle = (q.value || '').toLowerCase();
      const found = all.filter(function (u) {
        if (!needle) return true;
        return (u.nickname || '').toLowerCase().indexOf(needle) >= 0
          || (u.username || '').toLowerCase().indexOf(needle) >= 0;
      });

      if (!found.length) {
        list.innerHTML = '<span class="modal-hint">Никого не найдено</span>';
        return;
      }

      list.innerHTML = found.map(function (u) { return memberRowHtml(chat, u, S.user); }).join('');
      wireMemberRows(chat, list, all, {
        onClose: function () { m.close(); },
        onChange: load
      });
    }

    function load() {
      list.innerHTML = '<span class="modal-hint">Загрузка…</span>';
      PG.api('chats.php?action=members', { query: { chat_id: chat.id } })
        .then(function (data) {
          all = data.members || [];
          S.members = all;
          draw();
        })
        .catch(function (e) {
          list.innerHTML = '<span class="modal-hint">' + U.esc(e.message) + '</span>';
        });
    }

    q.addEventListener('input', draw);
    load();
  }

  /* --------------------------- приглашение -------------------------------- */
  function inviteModal() {
    const chat = S.chat;
    if (!chat) return;

    PG.api('chats.php?action=invite', { query: { chat_id: chat.id } }).then(function (data) {
      const link = data.link;
      const body = '<div class="form-row">'
        + '<label>Ссылка-приглашение</label>'
        + '<input class="input" readonly value="' + U.attr(link) + '" data-link>'
        + '<span class="modal-hint">Любой, кто войдёт по этой ссылке, попадёт в «'
        + U.esc(chat.title || '') + '». Ссылку можно отозвать, пересоздав её.</span>'
        + '</div>';

      const foot = document.createElement('div');
      foot.className = 'd-flex gap-2';
      foot.innerHTML = '<button class="pg-btn" data-copy type="button">'
        + '<svg class="ico"><use href="#i-copy"></use></svg>Копировать</button>'
        + '<button class="pg-btn pg-btn--primary" data-close2 type="button">Готово</button>';

      const m = PG.modal({ title: 'Приглашение', body: body, footer: foot, size: 'narrow' });

      m.foot.querySelector('[data-copy]').addEventListener('click', function () {
        PG.copy(link);
      });
      m.foot.querySelector('[data-close2]').addEventListener('click', m.close);
    }).catch(function (e) { PG.toast(e.message, 'err'); });
  }

  function addMemberModal(chat, onDone) {
    PG.api('users.php').then(function (data) {
      const users = data.users || [];
      const body = '<div class="form-row"><label>Найти человека</label>'
        + '<input class="input" data-q placeholder="Имя, @username или код"></div>'
        + '<div class="list" data-list></div>';

      const m = PG.modal({ title: 'Добавить участника', body: body, size: 'narrow', footer: false });

      const list = m.body.querySelector('[data-list]');
      const input = m.body.querySelector('[data-q]');

      function paint(filter) {
        const q = (filter || '').toLowerCase();
        const found = users.filter(function (u) {
          if (!q) return true;
          return (u.nickname || '').toLowerCase().indexOf(q) >= 0
            || (u.username || '').toLowerCase().indexOf(q) >= 0
            || (u.slot_code || '').toLowerCase().indexOf(q) >= 0;
        });
        if (!found.length) {
          list.innerHTML = '<span class="modal-hint">Никого не найдено</span>';
          return;
        }
        list.innerHTML = found.map(function (u) {
          return '<button class="list__item" type="button" data-add="' + u.id + '">'
            + U.avatar(u, 'avatar--32')
            + '<span class="list__text"><b>' + U.esc(u.nickname) + '</b>'
            + '<span>' + (u.username ? '@' + U.esc(u.username) : (u.online ? 'в сети' : 'не в сети')) + '</span></span>'
            + '<svg class="ico"><use href="#i-plus"></use></svg></button>';
        }).join('');

        list.querySelectorAll('[data-add]').forEach(function (el) {
          el.addEventListener('click', function () {
            const uid = Number(el.getAttribute('data-add'));
            PG.api('chats.php?action=add_member', { body: { chat_id: chat.id, user_id: uid } })
              .then(function () {
                PG.toast('Участник добавлен', 'ok');
                m.close();
                if (onDone) onDone();
              })
              .catch(function (e) { PG.toast(e.message, 'err'); });
          });
        });
      }

      paint('');
      input.addEventListener('input', function () { paint(input.value); });
      input.focus();
    }).catch(function (e) { PG.toast(e.message, 'err'); });
  }

  /* ---------------------- создание чата / группы / канала ----------------- */
  function newChatModal() {
    const body = document.createElement('div');
    body.className = 'd-flex flex-column gap-3';
    body.innerHTML = ''
      + '<div class="tabs-mini" data-tabs>'
      + '  <button class="is-active" data-mode="direct" type="button">Личный</button>'
      + '  <button data-mode="group" type="button">Группа</button>'
      + '  <button data-mode="channel" type="button">Канал</button>'
      + '</div>'
      + '<div class="form-row" data-title-row hidden>'
      + '  <label>Название</label>'
      + '  <input class="input" data-title placeholder="Например: Отдел разработки" maxlength="64">'
      + '</div>'
      + '<div class="form-row" data-descr-row hidden>'
      + '  <label>Описание <i class="field__opt">необязательно</i></label>'
      + '  <input class="input" data-descr placeholder="О чём чат" maxlength="190">'
      + '</div>'
      + '<div class="form-row"><label data-people-label>Кому написать</label>'
      + '  <input class="input" data-q placeholder="Имя, @username или код"></div>'
      + '<div class="list" data-list><span class="modal-hint">Загрузка…</span></div>';

    let mode = 'direct';
    let selected = {};

    const foot = document.createElement('div');
    foot.className = 'd-flex gap-2';
    foot.innerHTML = '<button class="pg-btn pg-btn--primary" data-go type="button">Создать</button>';

    const m = PG.modal({
      title: 'Новый чат', body: body, footer: foot,
      onOpen: function () { loadUsers(); }
    });

    function loadUsers() {
      PG.api('users.php').then(function (data) {
        const users = data.users || [];
        paint(users, '');
        m._users = users;
      }).catch(function (e) {
        m.body.querySelector('[data-list]').innerHTML = '<span class="modal-hint">' + U.esc(e.message) + '</span>';
      });
    }

    function paint(users, q) {
      const list = m.body.querySelector('[data-list]');
      const needle = (q || '').toLowerCase();
      const found = users.filter(function (u) {
        if (!needle) return true;
        return (u.nickname || '').toLowerCase().indexOf(needle) >= 0
          || (u.username || '').toLowerCase().indexOf(needle) >= 0
          || (u.slot_code || '').toLowerCase().indexOf(needle) >= 0;
      });
      if (!found.length) {
        list.innerHTML = '<span class="modal-hint">Никого не найдено</span>';
        return;
      }
      list.innerHTML = found.map(function (u) {
        const on = selected[u.id] ? ' style="background:var(--active)"' : '';
        return '<button class="list__item" type="button" data-pick="' + u.id + '"' + on + '>'
          + U.avatar(u, 'avatar--32')
          + '<span class="list__text"><b>' + U.esc(u.nickname) + '</b>'
          + '<span>' + (u.username ? '@' + U.esc(u.username) : '') + (u.online ? ' · в сети' : '') + '</span></span>'
          + '<svg class="ico"><use href="#i-check"></use></svg></button>';
      }).join('');

      list.querySelectorAll('[data-pick]').forEach(function (el) {
        el.addEventListener('click', function () {
          const uid = Number(el.getAttribute('data-pick'));
          if (mode === 'direct') { createDirect(uid); m.close(); return; }
          selected[uid] = !selected[uid];
          paint(users, m.body.querySelector('[data-q]').value);
        });
      });
    }

    m.body.querySelectorAll('[data-tabs] button').forEach(function (b) {
      b.addEventListener('click', function () {
        mode = b.getAttribute('data-mode');
        m.body.querySelectorAll('[data-tabs] button').forEach(function (x) {
          x.classList.toggle('is-active', x === b);
        });
        const groupish = mode !== 'direct';
        m.body.querySelector('[data-title-row]').hidden = !groupish;
        m.body.querySelector('[data-descr-row]').hidden = !groupish;
        m.body.querySelector('[data-people-label]').textContent =
          mode === 'direct' ? 'Кому написать' : 'Добавить участников';
        m.foot.querySelector('[data-go]').textContent = mode === 'direct' ? 'Написать' : 'Создать';
        if (mode === 'direct') { selected = {}; }
        paint(m._users || [], m.body.querySelector('[data-q]').value);
      });
    });

    m.body.querySelector('[data-q]').addEventListener('input', function (e) {
      paint(m._users || [], e.target.value);
    });

    m.foot.querySelector('[data-go]').addEventListener('click', function () {
      if (mode === 'direct') {
        const first = Object.keys(selected)[0];
        if (!first) { PG.toast('Выберите собеседника', 'err'); return; }
        createDirect(Number(first));
        m.close();
        return;
      }
      const title = (m.body.querySelector('[data-title]').value || '').trim();
      if (title.length < 2) { PG.toast('Введите название (минимум 2 символа)', 'err'); return; }
      const descr = (m.body.querySelector('[data-descr]').value || '').trim();
      const ids = Object.keys(selected).filter(function (k) { return selected[k]; }).map(Number);

      PG.api('chats.php?action=' + (mode === 'group' ? 'create_group' : 'create_channel'), {
        body: { title: title, description: descr, member_ids: ids }
      }).then(function (data) {
        remember(data.chat);
        m.close();
        return load(S.folder).then(function () { openChat(data.chat.id); });
      }).catch(function (e) { PG.toast(e.message, 'err'); });
    });
  }

  /* ------------------------------ профиль --------------------------------- */
  function profileModal() {
    const me = S.user;
    if (!me) return;

    const body = document.createElement('div');
    body.className = 'd-flex flex-column gap-3';
    body.innerHTML = ''
      + '<div class="profile-head">'
      + '  <span data-avatar-slot>' + U.avatar(me, 'avatar--72') + '</span>'
      + '  <div class="profile-head__meta">'
      + '    <b>' + U.esc(me.nickname) + '</b>'
      + '    <span>' + U.esc(me.slot_code || '') + '</span>'
      + '  </div>'
      + '  <button class="icon-btn" data-avatar-btn title="Сменить аватар" type="button">'
      + '    <svg class="ico"><use href="#i-camera"></use></svg></button>'
      + '</div>'
      + '<div class="form-row"><label>Никнейм</label>'
      + '  <input class="input" data-nick value="' + U.attr(me.nickname) + '" maxlength="32"></div>'
      + '<div class="form-row"><label>Username</label>'
      + '  <input class="input" data-user value="' + U.attr(me.username || '') + '" placeholder="nickname" maxlength="32"></div>'
      + '<div class="form-row"><label>О себе</label>'
      + '  <input class="input" data-bio value="' + U.attr(me.bio || '') + '" maxlength="190" placeholder="Пара слов"></div>'
      + '<div class="form-row"><label>Тема</label>'
      + '  <div class="themes" data-themes>'
      + '    <button class="theme-card" data-theme="dark" type="button"><span class="theme-card__prev theme-card__prev--dark"></span>Тёмная</button>'
      + '    <button class="theme-card" data-theme="oled" type="button"><span class="theme-card__prev theme-card__prev--oled"></span>OLED</button>'
      + '    <button class="theme-card" data-theme="light" type="button"><span class="theme-card__prev theme-card__prev--light"></span>Светлая</button>'
      + '  </div></div>'
      + '<div class="list__item list__item--static">'
      + '  <svg class="ico"><use href="#i-eye"></use></svg>'
      + '  <span class="list__text"><b>Отчёты о прочтении</b>'
      + '  <span>Показывать собеседникам, что вы прочитали</span></span>'
      + '  <span class="switch' + (me.read_receipts ? ' is-on' : '') + '" data-privacy role="switch"></span>'
      + '</div>'
      + '<div class="list__item list__item--static">'
      + '  <svg class="ico"><use href="#i-lock"></use></svg>'
      + '  <span class="list__text"><b>E2EE</b>'
      + '  <span>' + (me.e2ee_ready ? 'Ключ опубликован' : 'Ключ пока не создан') + '</span></span>'
      + '</div>'
      + '<div class="d-flex gap-2">'
      + '  <button class="pg-btn pg-btn--sm flex-grow-1" data-sessions type="button">'
      + '    <svg class="ico"><use href="#i-shield"></use></svg>Устройства</button>'
      + '  <button class="pg-btn pg-btn--sm pg-btn--danger flex-grow-1" data-logout type="button">'
      + '    <svg class="ico"><use href="#i-logout"></use></svg>Выйти</button>'
      + '</div>'
      + '<p class="modal-hint" data-stats>Загрузка статистики…</p>';

    const m = PG.modal({ title: 'Настройки', body: body, size: 'narrow', footer: false });

    m.body.querySelectorAll('[data-themes] [data-theme]').forEach(function (b) {
      b.classList.toggle('is-active', b.getAttribute('data-theme') === (me.theme || 'dark'));
      b.addEventListener('click', function () {
        const theme = b.getAttribute('data-theme');
        PG.applyTheme(theme);
        me.theme = theme;
        m.body.querySelectorAll('[data-themes] [data-theme]').forEach(function (x) {
          x.classList.toggle('is-active', x === b);
        });
        PG.api('profile.php?action=theme', { body: { theme: theme } }).catch(function () {});
      });
    });

    m.body.querySelector('[data-avatar-btn]').addEventListener('click', function () {
      const input = U.byId('fileAvatar');
      input.onchange = function () {
        if (!input.files || !input.files[0]) return;
        const form = new FormData();
        form.append('file', input.files[0]);
        PG.api('profile.php?action=avatar', { form: form }).then(function (data) {
          S.user = data.user;
          const slot = m.body.querySelector('[data-avatar-slot]');
          if (slot) slot.innerHTML = U.avatar(S.user, 'avatar--72');
          paintMe();
          PG.toast('Аватар обновлён', 'ok');
        }).catch(function (e) { PG.toast(e.message, 'err'); });
        input.value = '';
      };
      input.click();
    });

    const nick = m.body.querySelector('[data-nick]');
    const uname = m.body.querySelector('[data-user]');
    const bio = m.body.querySelector('[data-bio]');

    function save(action, payload) {
      return PG.api('profile.php?action=' + action, { body: payload });
    }

    nick.addEventListener('change', function () {
      if (nick.value.trim().length < 2) { PG.toast('Слишком короткий никнейм', 'err'); return; }
      save('nickname', { nickname: nick.value.trim() }).then(function (d) {
        S.user.nickname = d.nickname; paintMe(); PG.toast('Сохранено', 'ok');
      }).catch(function (e) { PG.toast(e.message, 'err'); });
    });

    uname.addEventListener('change', function () {
      save('username', { username: uname.value.trim() }).then(function (d) {
        S.user.username = d.username; PG.toast('Username обновлён', 'ok');
      }).catch(function (e) { PG.toast(e.message, 'err'); });
    });

    bio.addEventListener('change', function () {
      save('bio', { bio: bio.value }).then(function () {
        S.user.bio = bio.value; PG.toast('Сохранено', 'ok');
      }).catch(function (e) { PG.toast(e.message, 'err'); });
    });

    const sw = m.body.querySelector('[data-privacy]');
    sw.addEventListener('click', function () {
      const next = !sw.classList.contains('is-on');
      sw.classList.toggle('is-on', next);
      save('privacy', { read_receipts: next ? 1 : 0 })
        .then(function () { S.user.read_receipts = next; })
        .catch(function (e) { PG.toast(e.message, 'err'); });
    });

    m.body.querySelector('[data-sessions]').addEventListener('click', function () {
      m.close();
      sessionsModal();
    });

    m.body.querySelector('[data-logout]').addEventListener('click', function () {
      PG.confirm('Выйти?', 'Текущая сессия будет закрыта на этом устройстве.', 'Выйти', true)
        .then(function (ok) {
          if (!ok) return;
          PG.api('profile.php?action=logout', { body: {} })
            .then(function () { PG.forceLogout(true); m.close(); })
            .catch(function () { PG.forceLogout(true); m.close(); });
        });
    });

    PG.api('profile.php').then(function (data) {
      S.user = data.user;
      const st = data.stats || {};
      const el = m.body.querySelector('[data-stats]');
      if (el) el.textContent = 'Чатов: ' + (st.chats || 0) + ' · сообщений: ' + (st.messages || 0);
      if (data.user.username && !uname.value) uname.value = data.user.username;
    }).catch(function () {});
  }

  function sessionsModal() {
    const body = '<div class="list" data-sessions><span class="modal-hint">Загрузка…</span></div>'
      + '<p class="modal-hint">Завершите сессии на чужих устройствах — они потребуют повторного входа по коду.</p>';

    const m = PG.modal({ title: 'Активные устройства', body: body, size: 'narrow', footer: false });
    const box = m.body.querySelector('[data-sessions]');

    function load() {
      PG.api('profile.php?action=sessions').then(function (data) {
        const list = data.sessions || [];
        if (!list.length) {
          box.innerHTML = '<span class="modal-hint">Нет активных сессий</span>';
          return;
        }
        box.innerHTML = list.map(function (s) {
          const ua = (s.device || 'устройство').slice(0, 60);
          return '<div class="list__item list__item--static">'
            + '<svg class="ico"><use href="#i-phone"></use></svg>'
            + '<span class="list__text"><b>' + U.esc(ua) + '</b>'
            + '<span>' + U.esc(s.ip || '') + ' · ' + U.esc(U.shortStamp(s.last_active)) + '</span></span>'
            + (s.current
              ? '<span class="list__badge list__badge--me">это вы</span>'
              : '<button class="pg-btn pg-btn--sm pg-btn--danger" data-revoke="' + s.id + '" type="button">Завершить</button>')
            + '</div>';
        }).join('');

        box.querySelectorAll('[data-revoke]').forEach(function (b) {
          b.addEventListener('click', function () {
            PG.api('profile.php?action=revoke', { body: { session_id: Number(b.getAttribute('data-revoke')) } })
              .then(function () { PG.toast('Сессия завершена', 'ok'); load(); })
              .catch(function (e) { PG.toast(e.message, 'err'); });
          });
        });
      }).catch(function (e) {
        box.innerHTML = '<span class="modal-hint">' + U.esc(e.message) + '</span>';
      });
    }

    load();
  }

  function paintMe() {
    const av = U.byId('meAvatar');
    if (av && S.user) av.outerHTML = U.avatar(S.user, 'avatar--40').replace('data-av', 'id="meAvatar" data-av');
    const name = U.byId('meName');
    if (name && S.user) name.textContent = S.user.nickname;
    const st = U.byId('meStatus');
    if (st && S.user) {
      st.textContent = S.user.username ? '@' + S.user.username
        : (S.user.online ? 'в сети' : S.user.slot_code || '');
    }
  }

  /* --------------------------- вход по ссылке ----------------------------- */
  function joinByCode(code) {
    return PG.api('chats.php?action=join', { body: { invite: code } })
      .then(function (data) {
        remember(data.chat);
        PG.toast('Вы присоединились: ' + (data.chat.title || 'чат'), 'ok');
        return load(S.folder).then(function () { openChat(data.chat.id); });
      })
      .catch(function (e) { PG.toast(e.message, 'err'); });
  }

  /* ----------------------------- автопрокрутка ---------------------------- */
  function autoGrow(el) {
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 190) + 'px';
  }

  /* ------------------------------ экспорт --------------------------------- */
  PG.chats = {
    load: load,
    render: render,
    openChat: openChat,
    closeChat: closeChat,
    setFolder: setFolder,
    runSearch: runSearch,
    headerMenu: headerMenu,
    itemMenu: itemMenu,
    newChatModal: newChatModal,
    infoModal: infoModal,
    membersModal: membersModal,
    pickChatAvatar: pickChatAvatar,
    inviteModal: inviteModal,
    addMemberModal: addMemberModal,
    profileModal: profileModal,
    sessionsModal: sessionsModal,
    paintHeader: paintHeader,
    paintSubtitle: paintSubtitle,
    paintPinned: paintPinned,
    paintMe: paintMe,
    createDirect: createDirect,
    joinByCode: joinByCode,
    markRead: markRead,
    autoGrow: autoGrow,
    updateBadge: updateBadge,
    chatById: chatById,
    remember: remember
  };
})(window.PG);
