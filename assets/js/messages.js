/* ============================================================================
   «ПИНГВИН» WEB — сообщения: лента, отправка, медиа, голос, реакции, поиск.
   ========================================================================== */
'use strict';

(function (PG) {
  const U = PG.U;
  const S = PG.S;
  const EMOJI = ['👍', '❤️', '🔥', '😂', '😮', '😢', '🙏', '👌'];

  /* --------------------------- вспомогательное ---------------------------- */
  function activeChat() { return S.chat; }

  function previewText(msg) {
    if (!msg) return '';
    if (msg.deleted) return 'Сообщение удалено';
    if (msg.body) return msg.body;
    const a = msg.attachment;
    if (!a) return 'Вложение';
    if (a.kind === 'image') return 'Фото';
    if (a.kind === 'video') return 'Видео';
    if (a.kind === 'video_note') return 'Видеосообщение';
    if (a.kind === 'voice') return 'Голосовое сообщение';
    if (a.kind === 'audio') return 'Аудио';
    return a.name || 'Файл';
  }

  function fileIcon(mime, name) {
    const m = (mime || '').toLowerCase();
    const ext = (name || '').split('.').pop().toLowerCase();
    if (m.indexOf('pdf') >= 0 || ext === 'pdf') return 'i-file';
    if (m.indexOf('zip') >= 0 || ['zip', 'rar', '7z', 'tar', 'gz'].indexOf(ext) >= 0) return 'i-archive';
    if (m.indexOf('audio') >= 0) return 'i-music';
    if (m.indexOf('video') >= 0) return 'i-camera';
    if (m.indexOf('image') >= 0) return 'i-image';
    return 'i-file';
  }

  function waveBars(seed, count) {
    let h = 0;
    const s = String(seed || 'x');
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 100000;
    let html = '';
    for (let i = 0; i < (count || 28); i++) {
      h = (h * 1103515245 + 12345) % 2147483648;
      const px = 4 + (h % 22);
      html += '<i style="height:' + px + 'px"></i>';
    }
    return html;
  }

  function downloadUrl(att) { return PG.API + att.url; }

  /* ------------------------------- рендер --------------------------------- */
  function messageNode(msg, prev, next) {
    const chat = activeChat() || {};
    const isGroup = chat.type === 'group' || chat.type === 'channel';
    const mine = !!msg.mine;
    const grouped = prev && prev.sender && msg.sender && prev.sender.id === msg.sender.id
      && prev.type !== 'system' && msg.type !== 'system'
      && (U.dayKey(prev.created_at) === U.dayKey(msg.created_at))
      && (U.parseDate(msg.created_at) - U.parseDate(prev.created_at) < 6 * 60000);

    const cls = ['msg', mine ? 'msg--out' : 'msg--in'];
    if (grouped) cls.push('msg--grouped');

    if (msg.type === 'system' || msg.deleted) {
      return '<div class="sys" data-id="' + msg.id + '">' + U.esc(msg.body || '') + '</div>';
    }

    const senderLabel = msg.sender && msg.sender.nickname ? msg.sender.nickname : '';
    let html = '<div class="' + cls.join(' ') + '" data-id="' + msg.id + '"'
      + (senderLabel ? ' data-sender="' + U.attr(senderLabel) + '" title="' + U.attr(senderLabel) + '"' : '')
      + '>';

    if (!mine && isGroup) {
      html += '<div class="msg__ava">' + U.avatar({ id: msg.sender.id, nickname: msg.sender.nickname, avatar: msg.sender.avatar }, 'avatar--32') + '</div>';
    }

    html += '<div class="msg__body">';

    /* Подпись автора: в группах и каналах — у каждого входящего сообщения,
       чтобы было видно, кто именно пишет. У повторных сообщений подряд
       подпись приглушена, но остаётся. */
    if (!mine && isGroup) {
      const sender = msg.sender || {};
      const label = String(sender.nickname || '').trim() || ('Участник #' + (sender.id || '?'));
      const colorIdx = ((Number(sender.id) || 1) % 8) + 1;
      html += '<div class="msg__name msg__name--c' + colorIdx + (grouped ? ' msg__name--repeat' : '') + '">'
        + U.esc(label) + '</div>';
    }

    html += '<div class="bubble">';

    if (msg.forwarded) {
      html += '<div class="bubble__fwd"><svg class="ico"><use href="#i-forward"></use></svg>Переслано'
        + (msg.forwarded_from ? ' от ' + U.esc(msg.forwarded_from) : '') + '</div>';
    }

    if (msg.reply) {
      html += '<div class="bubble__reply" data-jump="' + msg.reply.id + '">'
        + '<span class="bubble__replyBody">'
        + '<span class="bubble__replyName">' + U.esc(msg.reply.nickname || '') + '</span>'
        + '<span class="bubble__replyText">'
        + U.esc(msg.reply.type === 'image' ? 'Фото' : (msg.reply.type === 'voice' ? 'Голосовое' : (msg.reply.body || 'Вложение')))
        + '</span></span></div>';
    }

    if (msg.attachment) html += renderAttachment(msg.attachment, msg);

    if (msg.body) {
      html += '<div class="bubble__text">' + U.rich(msg.body) + '</div>';
    }

    html += '<span class="bubble__meta">'
      + (msg.edited_at ? '<span class="bubble__edited">изм.</span>' : '')
      + U.hhmm(msg.created_at)
      + (mine ? (msg.read
        ? '<svg class="ico is-read"><use href="#i-check2"></use></svg>'
        : '<svg class="ico"><use href="#i-check"></use></svg>') : '')
      + '</span>';

    if (msg.reactions && msg.reactions.length) html += renderReactions(msg);

    html += '</div>'; // bubble

    html += '<div class="msg__quick">'
      + '<button type="button" data-quick="react" title="Реакция">👍</button>'
      + '<button type="button" data-quick="reply" title="Ответить"><svg class="ico"><use href="#i-reply"></use></svg></button>'
      + (mine ? '<button type="button" data-quick="del" title="Удалить у себя"><svg class="ico"><use href="#i-trash"></use></svg></button>' : '')
      + '<button type="button" data-quick="menu" title="Ещё"><svg class="ico"><use href="#i-dots"></use></svg></button>'
      + '</div>';

    html += '</div></div>';
    return html;
  }

  function renderReactions(msg) {
    return '<div class="reacts">' + msg.reactions.map(function (r) {
      return '<button class="react' + (r.mine ? ' is-mine' : '') + '" type="button" data-react="'
        + U.attr(r.reaction) + '">' + U.esc(r.reaction) + '<b>' + r.count + '</b></button>';
    }).join('') + '</div>';
  }

  function renderAttachment(att, msg) {
    const url = downloadUrl(att);
    const kind = att.kind;

    if (kind === 'image') {
      return '<div class="att"><button class="att att--imgbtn" type="button" data-lightbox="' + U.attr(url) + '" data-title="'
        + U.attr(att.name || 'Изображение') + '">'
        + '<img src="' + U.attr(url) + '" alt="' + U.attr(att.name || '') + '" loading="lazy"></button></div>';
    }

    if (kind === 'video') {
      return '<div class="att"><div class="att--video" data-lightbox="' + U.attr(url) + '" data-title="'
        + U.attr(att.name || 'Видео') + '" data-video="1">'
        + '<video preload="metadata" src="' + U.attr(url) + '#t=0.1"></video>'
        + '<span class="att__play"><span><svg class="ico"><use href="#i-play"></use></svg></span></span>'
        + '</div></div>';
    }

    if (kind === 'video_note') {
      return '<div class="att"><div class="note" data-lightbox="' + U.attr(url) + '" data-title="Видеосообщение" data-video="1">'
        + '<video preload="metadata" src="' + U.attr(url) + '#t=0.1" playsinline></video>'
        + '<span class="note__ring"></span></div></div>';
    }

    if (kind === 'voice') {
      return '<div class="voice" data-audio="' + U.attr(url) + '" data-dur="' + (att.duration || 0) + '">'
        + '<button class="voice__btn" type="button" data-play><svg class="ico"><use href="#i-play"></use></svg></button>'
        + '<span class="voice__wave" data-wave>' + waveBars(att.id || msg.id) + '</span>'
        + '<span class="voice__time"><b data-cur>0:00</b> / ' + U.dur(att.duration || 0) + '</span>'
        + '</div>';
    }

    if (kind === 'audio') {
      return '<div class="voice" data-audio="' + U.attr(url) + '" data-dur="' + (att.duration || 0) + '">'
        + '<button class="voice__btn" type="button" data-play><svg class="ico"><use href="#i-play"></use></svg></button>'
        + '<span class="voice__wave" data-wave>' + waveBars(att.id || msg.id, 20) + '</span>'
        + '<span class="voice__time"><b data-cur>0:00</b> / ' + U.dur(att.duration || 0) + '</span>'
        + '</div>';
    }

    return '<a class="att--file" href="' + U.attr(url) + '" download="' + U.attr(att.name || 'file') + '">'
      + '<span class="att__fileIco"><svg class="ico"><use href="#' + fileIcon(att.mime, att.name) + '"></use></svg></span>'
      + '<span class="att__fileText"><b>' + U.esc(att.name || 'Файл') + '</b>'
      + '<span>' + U.size(att.size) + '</span></span>'
      + '<span class="att__dl"><svg class="ico"><use href="#i-download"></use></svg></span>'
      + '</a>';
  }

  /* ------------------------------ отрисовка -------------------------------- */
  function renderAll(keepScroll) {
    const box = U.byId('msgsList');
    const scroller = U.byId('msgsScroll');
    if (!box) return;

    let html = '';
    let lastDay = '';

    S.messages.forEach(function (msg, i) {
      const day = U.dayKey(msg.created_at);
      if (day && day !== lastDay && msg.type !== 'system') {
        html += '<div class="day">' + U.esc(U.dayLabel(msg.created_at)) + '</div>';
        lastDay = day;
      }
      html += messageNode(msg, S.messages[i - 1], S.messages[i + 1]);
    });

    box.innerHTML = html;
    wireMedia(box);

    if (scroller && !keepScroll) U.scrollToBottom(scroller, false);
    updateJump(scroller);
  }

  function appendMessages(list) {
    if (!list.length) return;
    const box = U.byId('msgsList');
    const scroller = U.byId('msgsScroll');
    if (!box) return;

    const near = scroller ? U.nearBottom(scroller, 220) : true;
    const prev = S.messages[S.messages.length - 1];
    const prevDay = prev ? U.dayKey(prev.created_at) : '';

    let html = '';
    let lastDay = prevDay;

    list.forEach(function (msg) {
      S.messages.push(msg);
      S.lastId = Math.max(S.lastId, msg.id);
      const day = U.dayKey(msg.created_at);
      if (day && day !== lastDay && msg.type !== 'system') {
        html += '<div class="day">' + U.esc(U.dayLabel(msg.created_at)) + '</div>';
        lastDay = day;
      }
      html += messageNode(msg, S.messages[S.messages.length - 2], null);
    });

    box.insertAdjacentHTML('beforeend', html);
    wireMedia(box);

    if (near && scroller) U.scrollToBottom(scroller, true);
    else if (scroller) {
      const badge = U.byId('jumpBadge');
      const n = list.filter(function (m) { return !m.mine; }).length;
      if (n > 0 && badge) { badge.hidden = false; badge.textContent = n; }
    }
    updateJump(scroller);
    if (S.chat) PG.chats.paintPinned(S.chat);
  }

  function replaceMessage(msg) {
    const idx = S.messages.findIndex(function (m) { return m.id === msg.id; });
    if (idx < 0) return;
    S.messages[idx] = Object.assign({}, S.messages[idx], msg);
    const el = document.querySelector('.msg[data-id="' + msg.id + '"]');
    if (el) {
      const tmp = document.createElement('div');
      tmp.innerHTML = messageNode(S.messages[idx], S.messages[idx - 1], S.messages[idx + 1]);
      const fresh = tmp.firstElementChild;
      el.replaceWith(fresh);
      wireMedia(fresh);
    }
  }

  function wireMedia(scope) {
    (scope || document).querySelectorAll('[data-play]:not([data-wired])').forEach(function (btn) {
      btn.setAttribute('data-wired', '1');
      btn.addEventListener('click', function (e) {
        e.stopPropagation();
        toggleAudio(btn.closest('.voice'));
      });
    });

    (scope || document).querySelectorAll('.voice__wave:not([data-wired])').forEach(function (wave) {
      wave.setAttribute('data-wired', '1');
      wave.addEventListener('click', function (e) {
        const holder = wave.closest('.voice');
        const audio = S.audio;
        if (audio && audio.dataset.url === holder.getAttribute('data-audio')) {
          seekAudio(holder, e.clientX);
        } else {
          toggleAudio(holder);
        }
      });
    });

    (scope || document).querySelectorAll('[data-lightbox]:not([data-wired])').forEach(function (el) {
      el.setAttribute('data-wired', '1');
      el.addEventListener('click', function (e) {
        e.preventDefault();
        openLightbox(el.getAttribute('data-lightbox'), el.getAttribute('data-title'), el.getAttribute('data-video') === '1');
      });
    });
  }

  /* -------------------------------- аудио --------------------------------- */
  function toggleAudio(holder) {
    if (!holder) return;
    const url = holder.getAttribute('data-audio');
    if (S.audio && S.audio.dataset.url === url) {
      if (S.audio.paused) { S.audio.play(); setPlayIcon(holder, true); }
      else { S.audio.pause(); setPlayIcon(holder, false); }
      return;
    }
    stopAudio();
    const audio = new Audio(url);
    audio.dataset.url = url;
    S.audio = audio;
    S.audioHolder = holder;

    audio.addEventListener('timeupdate', function () { paintProgress(holder, audio); });
    audio.addEventListener('ended', function () {
      setPlayIcon(holder, false);
      paintProgress(holder, audio, true);
    });
    audio.addEventListener('error', function () { PG.toast('Не удалось воспроизвести файл', 'err'); });

    audio.play().then(function () { setPlayIcon(holder, true); }).catch(function () {
      PG.toast('Браузер заблокировал воспроизведение', 'err');
    });
  }

  function setPlayIcon(holder, playing) {
    const btn = holder.querySelector('[data-play]');
    if (!btn) return;
    btn.innerHTML = '<svg class="ico"><use href="#' + (playing ? 'i-pause' : 'i-play') + '"></use></svg>';
  }

  function paintProgress(holder, audio, ended) {
    const bars = holder.querySelectorAll('.voice__wave i');
    const cur = holder.querySelector('[data-cur]');
    const total = audio.duration || Number(holder.getAttribute('data-dur')) || 1;
    const ratio = ended ? 1 : U.clamp(audio.currentTime / (isFinite(total) ? total : 1), 0, 1);
    const on = Math.round(bars.length * ratio);
    bars.forEach(function (bar, i) { bar.classList.toggle('is-on', i < on); });
    if (cur) cur.textContent = U.dur(ended ? total : audio.currentTime);
  }

  function seekAudio(holder, x) {
    const wave = holder.querySelector('.voice__wave');
    if (!wave || !S.audio || S.audio.dataset.url !== holder.getAttribute('data-audio')) return;
    const rect = wave.getBoundingClientRect();
    const ratio = U.clamp((x - rect.left) / rect.width, 0, 1);
    if (isFinite(S.audio.duration)) S.audio.currentTime = S.audio.duration * ratio;
  }

  function stopAudio() {
    if (S.audio) {
      try { S.audio.pause(); } catch (e) { /* ignore */ }
      if (S.audioHolder) {
        setPlayIcon(S.audioHolder, false);
        const bars = S.audioHolder.querySelectorAll('.voice__wave i');
        bars.forEach(function (b) { b.classList.remove('is-on'); });
      }
      S.audio = null;
      S.audioHolder = null;
    }
  }

  /* ------------------------------- лайтбокс -------------------------------- */
  function openLightbox(url, title, isVideo) {
    const lb = U.byId('lightbox');
    const stage = U.byId('lbStage');
    if (!lb || !stage) return;
    U.byId('lbTitle').textContent = title || '';
    const dl = U.byId('lbDownload');
    if (dl) { dl.href = url; dl.setAttribute('download', title || 'file'); }

    stage.innerHTML = isVideo
      ? '<video src="' + U.attr(url) + '" controls autoplay playsinline></video>'
      : '<img src="' + U.attr(url) + '" alt="">';
    lb.hidden = false;

    function esc(e) { if (e.key === 'Escape') close(); }
    function close() {
      lb.hidden = true;
      stage.innerHTML = '';
      document.removeEventListener('keydown', esc);
    }
    U.byId('lbClose').onclick = close;
    document.addEventListener('keydown', esc);
    lb.onclick = function (e) { if (e.target === lb || e.target === stage) close(); };
  }

  /* ------------------------------ жизненный ------------------------------- */
  function loadInitial() {
    const chat = activeChat();
    if (!chat) return;
    PG.api('messages.php', { query: { chat_id: chat.id, limit: 60 } }).then(function (data) {
      S.messages = data.messages || [];
      S.lastId = data.last_id || 0;
      S.oldestId = S.messages.length ? S.messages[0].id : 0;
      S.hasMore = !!data.more;

      const more = U.byId('loadMore');
      if (more) more.hidden = !S.hasMore;

      renderAll(false);
      markReadLast();
      if (S.chat) PG.chats.paintPinned(S.chat);
      if (window.innerWidth > 820) {
        const input = U.byId('msgInput');
        if (input) input.focus();
      }
    }).catch(function (e) { PG.toast(e.message, 'err'); });
  }

  function loadMore() {
    const chat = activeChat();
    if (!chat || !S.oldestId) return;
    const scroller = U.byId('msgsScroll');
    const beforeHeight = scroller ? scroller.scrollHeight : 0;
    const beforeTop = scroller ? scroller.scrollTop : 0;

    PG.api('messages.php', { query: { chat_id: chat.id, before_id: S.oldestId, limit: 60 } }).then(function (data) {
      const list = data.messages || [];
      if (!list.length) {
        S.hasMore = false;
        const more = U.byId('loadMore');
        if (more) more.hidden = true;
        return;
      }
      S.messages = list.concat(S.messages);
      S.oldestId = list[0].id;
      S.hasMore = list.length >= 60;

      const more = U.byId('loadMore');
      if (more) more.hidden = !S.hasMore;

      renderAll(true);
      if (scroller) scroller.scrollTop = scroller.scrollHeight - beforeHeight + beforeTop;
    }).catch(function (e) { PG.toast(e.message, 'err'); });
  }

  function poll() {
    const chat = activeChat();
    if (!chat || document.hidden || S.searchActive) return;
    PG.api('messages.php', { query: { chat_id: chat.id, after_id: S.lastId, limit: 100 } })
      .then(function (data) {
        const list = data.messages || [];
        if (list.length) {
          appendMessages(list);
          markReadLast();
        }
        if (S.chat && (S.chat.pinned_message_id || (S.chat.type === 'direct' && S.chat.peer))) {
          PG.chats.paintSubtitle(S.chat);
        }
      })
      .catch(function (e) {
        if (e.status === 403 || e.status === 404) { /* чат удалён */ }
      });
  }

  function pollTyping() {
    const chat = activeChat();
    if (!chat || document.hidden) return;
    PG.api('messages.php?action=typing', { query: { chat_id: chat.id } })
      .then(function (data) {
        const list = data.typing || [];
        const changed = list.join(',') !== S.typingUsers.join(',');
        S.typingUsers = list;
        if (changed && S.chat) PG.chats.paintSubtitle(S.chat);
      })
      .catch(function () { /* тихо */ });
  }

  let typingSent = 0;
  function sendTyping() {
    const chat = activeChat();
    if (!chat) return;
    const now = Date.now();
    if (now - typingSent < 3200) return;
    typingSent = now;
    PG.api('messages.php?action=typing', { body: { chat_id: chat.id } }).catch(function () {});
  }

  let readSentFor = 0;
  function markReadLast() {
    const chat = activeChat();
    if (!chat || !S.lastId) return;
    if (readSentFor === S.lastId) return;
    readSentFor = S.lastId;
    PG.api('messages.php?action=read', { body: { chat_id: chat.id, message_id: S.lastId } })
      .then(function () {
        const c = PG.chats.chatById(chat.id);
        if (c && c.unread) { c.unread = 0; PG.chats.remember(c); PG.chats.render(); PG.chats.updateBadge(); }
      })
      .catch(function () {});
  }

  function updateJump(scroller) {
    const btn = U.byId('jumpBtn');
    if (!btn || !scroller) return;
    const distance = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
    btn.hidden = distance < 320;
    if (btn.hidden) {
      const badge = U.byId('jumpBadge');
      if (badge) badge.hidden = true;
    }
  }

  /* ------------------------------- отправка -------------------------------- */
  function syncInputState() {
    const input = U.byId('msgInput');
    const send = U.byId('sendBtn');
    const voice = U.byId('voiceBtn');
    if (!input || !send || !voice) return;
    const hasText = input.value.trim().length > 0;
    const hasMedia = S.pending.length > 0;
    send.hidden = !(hasText || hasMedia);
    voice.hidden = hasText || hasMedia;
  }

  function send() {
    const chat = activeChat();
    const input = U.byId('msgInput');
    if (!chat || !input) return;

    if (S.editing) { commitEdit(); return; }

    const body = input.value.trim();
    const busy = S.pending.filter(function (p) { return p.uploading; });
    if (busy.length) { PG.toast('Дождитесь загрузки вложения', 'err'); return; }
    const attachment = S.pending.filter(function (p) { return p.attachment; })[0];
    if (!body && !attachment) return;

    if (S.chat && S.chat.can_post === false) {
      PG.toast('В этом канале писать могут только администраторы', 'err');
      return;
    }

    const payload = {
      chat_id: chat.id,
      body: body,
      attachment_id: attachment ? attachment.attachment.id : 0,
      reply_to_id: S.replyTo ? S.replyTo.id : 0
    };

    const btn = U.byId('sendBtn');
    if (btn) btn.disabled = true;

    PG.api('messages.php', { body: payload }).then(function (data) {
      input.value = '';
      input.style.height = 'auto';
      delete S.drafts[chat.id];
      clearPending();
      clearReply();
      syncInputState();
      readSentFor = 0;
      appendMessages([data.message]);
      U.scrollToBottom(U.byId('msgsScroll'), true);
      markReadLast();
      PG.chats.load(S.folder);
    }).catch(function (e) {
      PG.toast(e.message, 'err');
    }).then(function () {
      if (btn) btn.disabled = false;
      if (window.innerWidth > 820) input.focus();
    });
  }

  function commitEdit() {
    const input = U.byId('msgInput');
    const msg = S.editing;
    if (!input || !msg) return;
    const body = input.value.trim();
    if (!body) { PG.toast('Текст не может быть пустым', 'err'); return; }

    PG.api('messages.php?action=edit', { body: { message_id: msg.id, body: body } })
      .then(function (data) {
        replaceMessage(data.message);
        input.value = '';
        input.style.height = 'auto';
        clearEdit();
        syncInputState();
        PG.toast('Сообщение изменено', 'ok');
      })
      .catch(function (e) { PG.toast(e.message, 'err'); });
  }

  /* ------------------------------- вложения -------------------------------- */
  function clearPending() {
    S.pending = [];
    const box = U.byId('attachPreview');
    if (box) { box.hidden = true; box.innerHTML = ''; }
  }

  function paintPending() {
    const box = U.byId('attachPreview');
    if (!box) return;
    if (!S.pending.length) { box.hidden = true; box.innerHTML = ''; return; }
    box.hidden = false;
    box.innerHTML = S.pending.map(function (p, i) {
      const thumb = p.preview
        ? '<img src="' + U.attr(p.preview) + '" alt="">'
        : '<span class="chip__ico"><svg class="ico"><use href="#i-file"></use></svg></span>';
      return '<div class="chip">' + thumb
        + '<span class="chip__text"><b>' + U.esc(p.file.name) + '</b>'
        + '<span>' + (p.uploading ? 'загрузка…' : (p.error ? 'ошибка' : U.size(p.file.size))) + '</span></span>'
        + '<button class="chip__x" data-drop="' + i + '" type="button" aria-label="Убрать">'
        + '<svg class="ico"><use href="#i-close"></use></svg></button></div>';
    }).join('');

    box.querySelectorAll('[data-drop]').forEach(function (b) {
      b.addEventListener('click', function () {
        const i = Number(b.getAttribute('data-drop'));
        S.pending.splice(i, 1);
        paintPending();
        syncInputState();
      });
    });
  }

  function kindFor(file) {
    const mime = (file.type || '').toLowerCase();
    if (mime.indexOf('image/') === 0) return 'image';
    if (mime.indexOf('video/') === 0) return 'video';
    if (mime.indexOf('audio/') === 0) return 'audio';
    return 'file';
  }

  function attachFiles(files, forceKind) {
    const chat = activeChat();
    if (!chat || !files || !files.length) return;

    Array.prototype.forEach.call(files, function (file) {
      const kind = forceKind || kindFor(file);
      const item = { file: file, kind: kind, uploading: true, preview: '' };

      if (kind === 'image') {
        const reader = new FileReader();
        reader.onload = function () {
          item.preview = String(reader.result || '');
          paintPending();
        };
        reader.readAsDataURL(file);
      }

      S.pending.push(item);
      paintPending();
      syncInputState();

      const form = new FormData();
      form.append('chat_id', String(chat.id));
      form.append('kind', kind);
      form.append('file', file);
      if (kind === 'voice' || kind === 'audio' || kind === 'video' || kind === 'video_note') {
        form.append('duration', '0');
      }

      PG.api('upload.php', { form: form }).then(function (data) {
        item.uploading = false;
        item.attachment = data.attachment;
        paintPending();
        syncInputState();
      }).catch(function (e) {
        item.uploading = false;
        item.error = e.message;
        paintPending();
        PG.toast('Файл «' + file.name + '»: ' + e.message, 'err');
      });
    });
  }

  function uploadBlob(blob, name, kind, duration) {
    const chat = activeChat();
    if (!chat) return Promise.reject(new Error('Чат не выбран'));

    const file = new File([blob], name, { type: blob.type || 'application/octet-stream' });
    const form = new FormData();
    form.append('chat_id', String(chat.id));
    form.append('kind', kind);
    form.append('duration', String(Math.round(duration || 0)));
    form.append('file', file);
    return PG.api('upload.php', { form: form }).then(function (d) { return d.attachment; });
  }

  /* ------------------------------ запись ---------------------------------- */
  function pickRecorderMime(kind) {
    const list = kind === 'voice'
      ? ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4']
      : ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
    for (let i = 0; i < list.length; i++) {
      if (window.MediaRecorder && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(list[i])) return list[i];
    }
    return '';
  }

  function startRecording(kind) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) {
      PG.toast('Браузер не поддерживает запись с микрофона', 'err');
      return;
    }
    if (S.recorder) return;

    const constraints = kind === 'voice'
      ? { audio: true }
      : { audio: true, video: { facingMode: 'user', width: { ideal: 480 }, height: { ideal: 480 } } };

    navigator.mediaDevices.getUserMedia(constraints).then(function (stream) {
      S.recStream = stream;
      S.recChunks = [];
      S.recKind = kind;
      S.recStartedAt = Date.now();

      const mime = pickRecorderMime(kind);
      const rec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      S.recorder = rec;

      rec.ondataavailable = function (e) { if (e.data && e.data.size) S.recChunks.push(e.data); };
      rec.onstop = function () { finishRecording(); };
      rec.start(250);

      const panel = U.byId('recPanel');
      if (panel) panel.hidden = false;
      const hint = U.byId('recHint');
      if (hint) hint.textContent = kind === 'voice' ? 'Идёт запись голосового…' : 'Идёт запись видеосообщения…';

      tickRec();
    }).catch(function () {
      PG.toast('Нет доступа к микрофону или камере', 'err');
    });
  }

  let recTimer = 0;
  function tickRec() {
    clearInterval(recTimer);
    recTimer = setInterval(function () {
      const el = U.byId('recTimer');
      if (el) el.textContent = U.dur((Date.now() - S.recStartedAt) / 1000);
      if (Date.now() - S.recStartedAt > 300000) stopRecording(false);
    }, 400);
  }

  function stopRecording(cancel) {
    const rec = S.recorder;
    if (!rec) return;
    S.recCancel = !!cancel;
    try { rec.stop(); } catch (e) { /* ignore */ }
    clearInterval(recTimer);
    if (S.recStream) {
      S.recStream.getTracks().forEach(function (t) { t.stop(); });
      S.recStream = null;
    }
    const panel = U.byId('recPanel');
    if (panel) panel.hidden = true;
  }

  function finishRecording() {
    const chunks = S.recChunks.slice();
    const kind = S.recKind;
    const duration = (Date.now() - S.recStartedAt) / 1000;
    const cancel = S.recCancel;

    S.recorder = null;
    S.recChunks = [];
    S.recCancel = false;

    if (cancel || duration < 1 || !chunks.length) {
      if (!cancel && duration < 1) PG.toast('Слишком короткая запись', 'err');
      return;
    }

    const mime = chunks[0].type || (kind === 'voice' ? 'audio/webm' : 'video/webm');
    const ext = mime.indexOf('mp4') >= 0 ? 'mp4' : (mime.indexOf('ogg') >= 0 ? 'ogg' : 'webm');
    const name = (kind === 'voice' ? 'voice-' : 'note-') + Date.now() + '.' + ext;
    const blob = new Blob(chunks, { type: mime });

    PG.toast('Отправляем…', 'ok');
    uploadBlob(blob, name, kind, duration).then(function (att) {
      const chat = activeChat();
      if (!chat) return;
      return PG.api('messages.php', {
        body: { chat_id: chat.id, body: '', attachment_id: att.id, reply_to_id: S.replyTo ? S.replyTo.id : 0 }
      });
    }).then(function (data) {
      if (!data) return;
      clearReply();
      appendMessages([data.message]);
      U.scrollToBottom(U.byId('msgsScroll'), true);
      PG.chats.load(S.folder);
    }).catch(function (e) {
      PG.toast(e.message || 'Не удалось отправить', 'err');
    });
  }

  /* -------------------------------- ответ --------------------------------- */
  function setReply(msg) {
    S.replyTo = msg;
    const bar = U.byId('replyBar');
    const name = U.byId('replyName');
    const body = U.byId('replyBody');
    if (!bar) return;
    bar.hidden = false;
    if (name) name.textContent = msg.mine ? 'Вы' : (msg.sender ? msg.sender.nickname : '');
    if (body) body.textContent = previewText(msg);
    const input = U.byId('msgInput');
    if (input) input.focus();
  }

  function clearReply() {
    S.replyTo = null;
    const bar = U.byId('replyBar');
    if (bar) bar.hidden = true;
  }

  function setEdit(msg) {
    S.editing = msg;
    const bar = U.byId('editBar');
    const body = U.byId('editBody');
    const input = U.byId('msgInput');
    if (bar) bar.hidden = false;
    if (body) body.textContent = msg.body || '';
    if (input) {
      input.value = msg.body || '';
      PG.chats.autoGrow(input);
      input.focus();
    }
    syncInputState();
  }

  function clearEdit() {
    S.editing = null;
    const bar = U.byId('editBar');
    if (bar) bar.hidden = true;
    const input = U.byId('msgInput');
    if (input) { input.value = ''; PG.chats.autoGrow(input); }
  }

  /* ------------------------------- действия -------------------------------- */
  function react(msg, emoji) {
    PG.api('messages.php?action=react', { body: { message_id: msg.id, reaction: emoji } })
      .then(function (data) {
        msg.reactions = data.reactions || [];
        const el = document.querySelector('.msg[data-id="' + msg.id + '"] .bubble');
        if (el) {
          const old = el.querySelector('.reacts');
          if (old) old.remove();
          if (msg.reactions.length) {
            el.insertAdjacentHTML('beforeend', renderReactions(msg));
            wireReactions(el, msg);
          }
        }
      })
      .catch(function (e) { PG.toast(e.message, 'err'); });
  }

  function wireReactions(scope, msg) {
    scope.querySelectorAll('[data-react]').forEach(function (b) {
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        react(msg, b.getAttribute('data-react'));
      });
    });
  }

  function deleteMessage(msg, forAll) {
    PG.api('messages.php?action=delete', { body: { message_id: msg.id, for_all: forAll ? 1 : 0 } })
      .then(function () {
        if (forAll) {
          msg.deleted = true;
          msg.body = 'Сообщение удалено';
          msg.type = 'system';
          replaceMessage(msg);
        } else {
          S.messages = S.messages.filter(function (m) { return m.id !== msg.id; });
          const el = document.querySelector('.msg[data-id="' + msg.id + '"]');
          if (el) el.remove();
        }
        PG.toast(forAll ? 'Удалено у всех' : 'Удалено у вас', 'ok');
        PG.chats.load(S.folder);
      })
      .catch(function (e) { PG.toast(e.message, 'err'); });
  }

  function pinMessage(msg, value) {
    PG.api('messages.php?action=pin', { body: { message_id: msg.id, value: value ? 1 : 0 } })
      .then(function () {
        if (S.chat) {
          S.chat.pinned_message_id = value ? msg.id : null;
          PG.chats.paintPinned(S.chat);
        }
        PG.toast(value ? 'Закреплено' : 'Откреплено', 'ok');
      })
      .catch(function (e) { PG.toast(e.message, 'err'); });
  }

  function messageMenu(msg, x, y) {
    const chat = activeChat() || {};
    const isAdmin = chat.role === 'owner' || chat.role === 'admin';
    const items = [
      { react: EMOJI, onPick: function (emo) { react(msg, emo); } },
      { text: 'Ответить', icon: 'i-reply', onClick: function () { setReply(msg); } },
      { text: 'Переслать', icon: 'i-forward', onClick: function () { forwardModal(msg); } },
      { text: 'Копировать текст', icon: 'i-copy', onClick: function () { PG.copy(msg.body || previewText(msg)); } }
    ];

    if (msg.mine && msg.type === 'text' && !msg.deleted) {
      items.push({ text: 'Изменить', icon: 'i-edit', onClick: function () { setEdit(msg); } });
    }
    if (isAdmin || msg.mine) {
      items.push({
        text: msg.pinned ? 'Открепить' : 'Закрепить',
        icon: 'i-pin',
        onClick: function () { pinMessage(msg, !msg.pinned); }
      });
    }
    items.push({ sep: true });
    items.push({
      text: 'Удалить у себя', icon: 'i-broom', danger: true,
      onClick: function () { deleteMessage(msg, false); }
    });
    if (msg.mine || isAdmin) {
      items.push({
        text: 'Удалить у всех', icon: 'i-trash', danger: true,
        onClick: function () {
          PG.confirm('Удалить у всех?', 'Сообщение исчезнет у всех участников чата.', 'Удалить', true)
            .then(function (ok) { if (ok) deleteMessage(msg, true); });
        }
      });
    }

    PG.menu(x, y, items);
    wireReactions(U.byId('ctxRoot'), msg);
  }

  function forwardModal(msg) {
    const body = '<div class="form-row"><label>Куда переслать</label>'
      + '<input class="input" data-q placeholder="Поиск чата"></div>'
      + '<div class="list" data-list></div>';

    const m = PG.modal({ title: 'Переслать сообщение', body: body, size: 'narrow', footer: false });
    const list = m.body.querySelector('[data-list]');
    const input = m.body.querySelector('[data-q]');

    function paint(q) {
      const needle = (q || '').toLowerCase();
      const chats = S.chats.filter(function (c) {
        return !needle || (c.title || '').toLowerCase().indexOf(needle) >= 0;
      });
      if (!chats.length) { list.innerHTML = '<span class="modal-hint">Нет чатов</span>'; return; }
      list.innerHTML = chats.map(function (c) {
        return '<button class="list__item" type="button" data-go="' + c.id + '">'
          + U.avatar(c, 'avatar--32')
          + '<span class="list__text"><b>' + U.esc(c.title) + '</b>'
          + '<span>' + (c.type === 'group' ? 'группа' : (c.type === 'channel' ? 'канал' : 'личный')) + '</span></span>'
          + '<svg class="ico"><use href="#i-forward"></use></svg></button>';
      }).join('');

      list.querySelectorAll('[data-go]').forEach(function (b) {
        b.addEventListener('click', function () {
          const target = Number(b.getAttribute('data-go'));
          PG.api('messages.php?action=forward', { body: { message_id: msg.id, chat_id: target } })
            .then(function () {
              m.close();
              PG.toast('Переслано', 'ok');
              PG.chats.load(S.folder);
              if (S.activeId === target) { readSentFor = 0; poll(); }
            })
            .catch(function (e) { PG.toast(e.message, 'err'); });
        });
      });
    }

    paint('');
    input.addEventListener('input', function () { paint(input.value); });
    input.focus();
  }

  function jumpTo(id) {
    const el = document.querySelector('.msg[data-id="' + id + '"]');
    if (el) {
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      el.style.transition = 'background .3s';
      const bubble = el.querySelector('.bubble');
      if (bubble) {
        bubble.style.boxShadow = '0 0 0 2px var(--accent)';
        setTimeout(function () { bubble.style.boxShadow = ''; }, 1200);
      }
      return;
    }
    const chat = activeChat();
    if (!chat) return;
    PG.api('messages.php?action=context', { query: { chat_id: chat.id, message_id: id } })
      .then(function (data) {
        const list = data.messages || [];
        if (!list.length) { PG.toast('Сообщение не найдено', 'err'); return; }
        S.messages = list;
        S.oldestId = list[0].id;
        S.lastId = list[list.length - 1].id;
        renderAll(true);
        setTimeout(function () { jumpTo(id); }, 60);
      })
      .catch(function (e) { PG.toast(e.message, 'err'); });
  }

  /* -------------------------------- поиск ---------------------------------- */
  function toggleSearch(show) {
    const bar = U.byId('chatSearchBar');
    const input = U.byId('chatSearchInput');
    if (!bar) return;
    const willShow = typeof show === 'boolean' ? show : bar.hidden;
    S.searchActive = willShow;
    bar.hidden = !willShow;
    if (willShow && input) input.focus();
    if (!willShow) {
      const count = U.byId('chatSearchCount');
      if (count) count.textContent = '';
      if (input) input.value = '';
      loadInitial();
    }
  }

  const searchDebounced = U.debounce(function (q) {
    const chat = activeChat();
    if (!chat) return;
    const count = U.byId('chatSearchCount');
    if (!q || q.length < 2) {
      if (count) count.textContent = '';
      return;
    }
    PG.api('messages.php?action=search', { query: { chat_id: chat.id, q: q } }).then(function (data) {
      const list = data.messages || [];
      if (count) count.textContent = list.length ? 'найдено: ' + list.length : 'ничего';
      if (!list.length) return;

      S.messages = list.slice().reverse();
      S.oldestId = S.messages[0].id;
      S.lastId = S.messages[S.messages.length - 1].id;
      const box = U.byId('msgsList');
      if (!box) return;
      box.innerHTML = S.messages.map(function (msg, i) {
        return messageNode(msg, S.messages[i - 1], S.messages[i + 1]);
      }).join('');
      wireMedia(box);
    }).catch(function () {});
  }, 380);

  /* --------------------------- эмодзи-пикер -------------------------------- */
  const EMOJI_SETS = {
    '😀': ['😀', '😃', '😄', '😁', '😆', '😅', '😂', '🤣', '😊', '😇', '🙂', '🙃', '😉', '😌', '😍', '🥰', '😘', '😗', '😙', '😚', '😋', '😛', '😝', '😜', '🤪', '🤨', '🧐', '🤓', '😎', '🥳', '😏', '😒', '😞', '😔', '😟', '😕', '🙁', '😣', '😖', '😫', '😩', '🥺', '😢', '😭', '😤', '😠', '😡', '🤬', '🤯', '😳', '🥵', '🥶', '😱', '😨', '😰', '😥', '😓', '🤗', '🤔', '🤭', '🤫', '🤥', '😶', '😐', '😑', '😬', '🙄', '😯', '😴', '🤤', '😪'],
    '👍': ['👍', '👎', '👌', '🤌', '✌️', '🤞', '🤟', '🤘', '🤙', '👈', '👉', '👆', '👇', '☝️', '✋', '🤚', '🖐️', '🖖', '👋', '🤝', '🙏', '💪', '🦾', '✍️', '🤳', '💅'],
    '❤️': ['❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '🤍', '🤎', '💔', '❣️', '💕', '💞', '💓', '💗', '💖', '💘', '💝', '🔥', '⭐', '✨', '💫', '⚡', '💥', '💯'],
    '🐧': ['🐧', '🐦', '🦅', '🦉', '🐺', '🦊', '🐻', '🐼', '🐨', '🦁', '🐯', '🐮', '🐷', '🐸', '🐵', '🐔', '🦄', '🐝', '🦋', '🐬', '🐳', '🌊', '🌲', '🌍'],
    '🍕': ['🍕', '🍔', '🍟', '🌭', '🥪', '🌮', '🌯', '🥗', '🍝', '🍜', '🍲', '🍣', '🍱', '🍰', '🎂', '🍪', '🍩', '🍫', '🍿', '☕', '🍵', '🧃', '🍺', '🥂'],
    '⚽': ['⚽', '🏀', '🏈', '🎾', '🏐', '🎱', '🏓', '🏸', '🥊', '🎯', '🎮', '🎲', '🎸', '🎹', '🎤', '🎧', '🎬', '📷', '🚀', '✈️', '🚗', '🏆', '🥇', '🎉']
  };

  function emojiPicker(anchor) {
    if (document.querySelector('.emoji-pop')) { closeEmoji(); return; }
    const pop = document.createElement('div');
    pop.className = 'emoji-pop';

    const keys = Object.keys(EMOJI_SETS);
    pop.innerHTML = '<div class="emoji-pop__head">'
      + keys.map(function (k, i) {
        return '<button class="emoji-pop__tab' + (i === 0 ? ' is-active' : '') + '" data-cat="' + k + '" type="button">' + k + '</button>';
      }).join('')
      + '</div><div class="emoji-pop__grid" data-grid>'
      + EMOJI_SETS[keys[0]].map(function (e) { return '<button type="button">' + e + '</button>'; }).join('')
      + '</div>';

    document.body.appendChild(pop);

    const rect = anchor.getBoundingClientRect();
    const pw = pop.offsetWidth || 320;
    let left = Math.min(rect.left, window.innerWidth - pw - 12);
    let top = rect.top - pop.offsetHeight - 10;
    if (top < 10) top = rect.bottom + 10;
    pop.style.left = Math.max(8, left) + 'px';
    pop.style.top = Math.max(8, top) + 'px';

    pop.querySelectorAll('[data-cat]').forEach(function (b) {
      b.addEventListener('click', function () {
        pop.querySelectorAll('[data-cat]').forEach(function (x) { x.classList.toggle('is-active', x === b); });
        const grid = pop.querySelector('[data-grid]');
        grid.innerHTML = EMOJI_SETS[b.getAttribute('data-cat')].map(function (e) {
          return '<button type="button">' + e + '</button>';
        }).join('');
        wire();
      });
    });

    function wire() {
      pop.querySelectorAll('[data-grid] button').forEach(function (b) {
        b.addEventListener('click', function () { insertAtCursor(b.textContent); });
      });
    }
    wire();

    setTimeout(function () {
      document.addEventListener('mousedown', outside, true);
    }, 0);

    function outside(e) {
      if (!pop.contains(e.target) && e.target !== anchor) closeEmoji();
    }
    pop._cleanup = function () { document.removeEventListener('mousedown', outside, true); };
    S.emojiOpen = true;
  }

  function closeEmoji() {
    const pop = document.querySelector('.emoji-pop');
    if (pop) {
      if (pop._cleanup) pop._cleanup();
      pop.remove();
    }
    S.emojiOpen = false;
  }

  function insertAtCursor(text) {
    const input = U.byId('msgInput');
    if (!input) return;
    const start = input.selectionStart || 0;
    const end = input.selectionEnd || 0;
    input.value = input.value.slice(0, start) + text + input.value.slice(end);
    input.selectionStart = input.selectionEnd = start + text.length;
    input.focus();
    PG.chats.autoGrow(input);
    syncInputState();
    const chat = activeChat();
    if (chat) S.drafts[chat.id] = input.value;
  }

  /* -------------------------------- копия ---------------------------------- */
  PG.copy = function (text) {
    const value = String(text == null ? '' : text);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(value).then(function () {
        PG.toast('Скопировано', 'ok');
      }).catch(fallback);
    } else fallback();

    function fallback() {
      const ta = document.createElement('textarea');
      ta.value = value;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); PG.toast('Скопировано', 'ok'); }
      catch (e) { PG.toast('Не удалось скопировать', 'err'); }
      ta.remove();
    }
  };

  /* ------------------------------- экспорт --------------------------------- */
  PG.messages = {
    loadInitial: loadInitial,
    loadMore: loadMore,
    poll: poll,
    pollTyping: pollTyping,
    send: send,
    sendTyping: sendTyping,
    syncInputState: syncInputState,
    attachFiles: attachFiles,
    startRecording: startRecording,
    stopRecording: stopRecording,
    finishRecording: finishRecording,
    setReply: setReply,
    clearReply: clearReply,
    setEdit: setEdit,
    clearEdit: clearEdit,
    clearPending: clearPending,
    messageMenu: messageMenu,
    deleteMessage: deleteMessage,
    messageNode: messageNode,
    previewText: previewText,
    jumpTo: jumpTo,
    toggleSearch: toggleSearch,
    searchDebounced: searchDebounced,
    emojiPicker: emojiPicker,
    closeEmoji: closeEmoji,
    openLightbox: openLightbox,
    stopAudio: stopAudio,
    updateJump: updateJump,
    markReadLast: markReadLast,
    replaceMessage: replaceMessage,
    renderAll: renderAll
  };
})(window.PG);
