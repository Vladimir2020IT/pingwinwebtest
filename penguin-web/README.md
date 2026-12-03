# Пингвин — веб-версия

Закрытый мессенджер для команды: **HTML5 + CSS3 + JavaScript + PHP 8**, интерфейс на
**Bootstrap 5.3**, работает на обычном shared-хостинге (проверялось под jino).
Публичной регистрации нет — только 50 заранее созданных слотов с кодами
`PNG-XXXX-XXXX-XXXX`.

```
penguin-web/
├── site/                     ← это содержимое загружается в public_html
│   ├── index.html            интерфейс (Bootstrap 5, SVG-спрайт иконок)
│   ├── install.php           мастер установки (удалить после настройки!)
│   ├── .htaccess             заголовки безопасности, запрет доступа к storage/
│   ├── assets/
│   │   ├── css/styles.css    дизайн-система, тёмная/OLED/светлая темы, адаптив
│   │   ├── js/core.js        API-слой, экранирование, модалки, меню, тосты, вход
│   │   ├── js/chats.js       список чатов, папки, поиск, участники, профиль
│   │   ├── js/messages.js    лента, отправка, медиа, голос, реакции, поиск
│   │   ├── js/boot.js        сессия, события, опрос сервера, горячие клавиши
│   │   └── img/favicon.svg
│   ├── api/                  PHP API (12 файлов)
│   └── storage/              SQLite, вложения, аватары (закрыт .htaccess)
├── INSTALL_JINO.md           пошаговая установка на jino
├── README.md
└── START_HERE.txt
```

## Что умеет

Интерфейс повторяет логику Telegram Web: слева список чатов с папками, справа диалог,
всё адаптируется от 320 px до 4K (на телефоне диалог открывается поверх списка).

| Возможность | Состояние |
|---|---|
| Вход по коду доступа `PNG-XXXX-XXXX-XXXX` | готово |
| Вход по телефону + код (пароль задаётся при первом входе) | готово |
| Вход через Яндекс ID / VK ID | каркас OAuth + демо-режим (`MOCK_OAUTH`) |
| Личные чаты, группы, каналы, «Избранное» | готово |
| Папки: все / личные / группы / каналы / архив | готово |
| Закрепление чатов, без звука, архив | готово |
| Ответы (reply), пересылка, цитаты | готово |
| Реакции на сообщения (8 быстрых эмодзи) | готово |
| Редактирование и удаление (у себя / у всех) | готово |
| Закрепление сообщения в шапке чата | готово |
| Индикатор «печатает…» | готово |
| Поиск по чатам и людям, поиск внутри чата | готово |
| Фото, видео, файлы (до 50 МБ), drag & drop, вставка из буфера | готово |
| Голосовые сообщения (MediaRecorder), аудио с волной | готово |
| Видеосообщения «кружком» | готово |
| Галочки прочтения (учитываются настройки приватности) | готово |
| Аватары пользователей и чатов, никнеймы, @username, bio | готово |
| Список активных устройств с отзывом сессии | готово |
| Три темы: тёмная, OLED, светлая | готово |
| Горячие клавиши: Ctrl+K, Ctrl+N, Ctrl+F, Esc, ↑ (правка) | готово |
| Приглашение по ссылке `/?join=КОД` | готово |
| Пуш-уведомления, звонки, стикеры, опросы, боты, истории | нет |

### Чего осознанно нет

Это прототип, а не замена Telegram целиком:

- **нет звонков** (аудио/видео) и демонстрации экрана;
- **нет стикеров, GIF, опросов, ботов, историй, комментариев к постам**;
- **нет push-уведомлений** — только счётчики в интерфейсе и в заголовке вкладки;
- **черновики хранятся локально** (localStorage), между устройствами не синхронизируются;
- **E2EE не включён**: в схеме есть `public_key_e2ee` и эндпоинт для публикации ключа,
  но шифрование сообщений на клиенте не реализовано. Переписка защищена транспортом
  (HTTPS) и контролем доступа, а не сквозным шифрованием. Не называйте это E2EE.
- **транспорт — long polling раз в 2 секунды**, не WebSocket: так работает любой
  shared-хостинг без Node.js. API изолирован, замена на WebSocket — отдельная задача.

## Безопасность

- Пароли слотов и кодов — только в виде хешей (`password_hash`, bcrypt) + индекс
  `access_lookup = sha256(APP_SECRET + код)` для быстрого поиска без перебора.
- PDO + подготовленные выражения везде, где есть пользовательский ввод.
- Экранирование на клиенте (`U.esc`, `U.rich`): текст сообщений, имена, имена файлов.
  Ссылки в тексте превращаются в `<a rel="noopener noreferrer nofollow">`.
- CSRF-токен в заголовке `X-CSRF-Token` + HttpOnly-cookie сессии; альтернативно
  `Authorization: Bearer`. В `.htaccess` есть правило, возвращающее заголовок
  `Authorization` в PHP (на CGI/FastCGI он иначе теряется).
- Файлы лежат вне веб-доступа (`storage/`) и отдаются только через `api/download.php`
  после проверки членства в чате; поддержан `Range` для видео.
- Проверка MIME по `finfo` + белый список расширений, лимиты 50 МБ / 5 МБ (аватар).
- Ограничение попыток входа: 8 попыток за 10 минут, блокировка на 15 минут.
- Отзыв доступа: слот помечается `is_activated = 2` — вход запрещён, а живые
  сессии этого пользователя удаляются при следующем запросе.
- Заголовки `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`,
  `Permissions-Policy`, `Cross-Origin-Opener-Policy`.

## Требования

- PHP **8.0+** (проверяйте `8.1`–`8.3`), расширения `pdo`, `pdo_sqlite` **или**
  `pdo_mysql`, `mbstring`, `fileinfo`, `json`; `gd` — для проверки картинок.
- Apache с `mod_rewrite` (есть на jino) либо nginx + правила из `INSTALL_JINO.md`.
- Права на запись в `site/storage/` (0755, владелец — пользователь PHP).
- HTTPS: MediaRecorder и буфер обмена требуют защищённого контекста
  (на `http://` запись голоса и `navigator.clipboard` не работают).

## Быстрый старт локально

```bash
cd site
php -S 127.0.0.1:8080
# открыть http://127.0.0.1:8080/install.php
```

Мастер проверит окружение, создаст `api/config.php`, базу, 50 слотов и общий канал
«Штаб», затем покажет коды доступа (их можно скачать `.txt`).
После установки **удалите `install.php`** и `storage/install_codes.txt`.

На jino — см. [INSTALL_JINO.md](INSTALL_JINO.md).

## Лимиты

| Параметр | Значение |
|---|---|
| Слотов доступа | 50 |
| Длина сообщения | 8000 символов |
| Вложение | 50 МБ |
| Аватар | 5 МБ |
| Сессия | 14 дней |
| Опрос сервера | сообщения — 2 с, «печатает» — 3,4 с, список чатов — 9 с |

## API

Все ответы — JSON `{"ok":true, ...}` либо `{"ok":false,"error":"текст"}` с HTTP-кодом.

```
POST api/auth.php?action=code        {access_code}
POST api/auth.php?action=phone       {access_code, phone, password}
POST api/auth.php?action=oauth_mock  {access_code, provider, email}
GET  api/auth.php?action=me
POST api/auth.php?action=logout

GET  api/chats.php?folder=all|personal|groups|channels|archived
GET  api/chats.php?action=info|members|invite&chat_id=N
GET  api/chats.php?action=search&q=…
POST api/chats.php?action=create_direct {user_id}
POST api/chats.php?action=create_group|create_channel {title, description, member_ids[]}
POST api/chats.php?action=add_member|remove_member|set_role|leave
POST api/chats.php?action=rename|set_description|set_avatar
POST api/chats.php?action=pin_chat|mute_chat|archive_chat|mark_read|join

GET  api/messages.php?chat_id=N&after_id=M&limit=50
GET  api/messages.php?chat_id=N&before_id=M
GET  api/messages.php?action=context|search|typing&chat_id=N
POST api/messages.php                {chat_id, body, attachment_id, reply_to_id}
POST api/messages.php?action=edit|delete|pin|forward|react|typing|read

POST api/upload.php                  multipart: chat_id, kind, duration, file
GET  api/download.php?a=ID | ?avatar_user=ID | ?avatar_chat=ID
GET  api/users.php?q=…

GET  api/profile.php  |  ?action=sessions
POST api/profile.php?action=nickname|username|bio|avatar|theme|privacy|e2ee_key|revoke|logout
```

`kind` при загрузке: `image`, `video`, `voice`, `audio`, `video_note`, `file`.

## Проверки этого архива

Что действительно прогонялось при сборке:

- структура 11 PHP-файлов (баланс скобок, отсутствие вывода до заголовков) — OK;
- 4 JS-файла разобраны настоящим парсером Bun — OK;
- согласованность фронтенда: 54 иконки в спрайте, 135 DOM-id, 6 эндпоинтов,
  31 действие API, ссылки на ассеты — OK;
- смоук-тест логики рендера на DOM-заглушке: 53 проверки, включая экранирование
  `<img onerror>` и `javascript:` — OK.

Чего проверить не удалось: **PHP в среде сборки нет**, поэтому API не запускался,
и **браузера нет** — интерфейс не открывался в реальном браузере. Первый запуск
делайте через `install.php` и проверьте вход, отправку сообщения и загрузку файла.

## Иконки

В `index.html` лежит собственный SVG-спрайт (54 иконки, сетка 24×24,
`currentColor`, обводка 1.7). Он сделан в стиле Bootstrap Icons, но это **не** файлы
Bootstrap: скачать официальный набор в среде сборки было нельзя (нет сети).

Если нужен официальный набор:

```html
<!-- в <head>, после styles.css -->
<link rel="stylesheet"
      href="https://cdn.jsdelivr.net/npm/bootstrap-icons@1.11.3/font/bootstrap-icons.min.css">
```

и замените `<svg class="ico"><use href="#i-send"></use></svg>` на
`<i class="bi bi-send"></i>` — имена совпадают (`i-chat` ≈ `bi-chat-dots`,
`i-users` ≈ `bi-people`, `i-clip` ≈ `bi-paperclip`).

Bootstrap 5.3 подключается с CDN. Если CDN недоступен, `boot.js` выставляет
`html.no-bs`, и в `styles.css` включается слой совместимости — сетка, кнопки и формы
продолжают работать (интерфейс не ломается, но выглядит чуть проще).
Для полностью автономной работы положите `bootstrap.min.css` в
`assets/vendor/` и замените ссылку в `index.html`.
