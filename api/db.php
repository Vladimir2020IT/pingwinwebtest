<?php
declare(strict_types=1);

require_once __DIR__ . '/config.php';

/**
 * «ПИНГВИН» WEB — ядро: PDO, сессии, безопасность, файлы, представления.
 */

function get_db(): PDO
{
    static $pdo = null;
    if ($pdo instanceof PDO) {
        return $pdo;
    }

    ensure_storage_dirs();

    if (DB_DRIVER === 'sqlite') {
        $pdo = new PDO('sqlite:' . SQLITE_PATH, null, null, [
            PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES   => false,
        ]);
        $pdo->exec('PRAGMA foreign_keys = ON');
        $pdo->exec('PRAGMA journal_mode = WAL');
        $pdo->exec('PRAGMA busy_timeout = 5000');
        init_sqlite_schema($pdo);
    } else {
        $dsn = 'mysql:host=' . MYSQL_HOST . ';port=' . MYSQL_PORT
            . ';dbname=' . MYSQL_DB . ';charset=utf8mb4';
        $pdo = new PDO($dsn, MYSQL_USER, MYSQL_PASS, [
            PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES   => false,
        ]);
    }

    return $pdo;
}

function ensure_storage_dirs(): void
{
    foreach ([STORAGE_DIR, UPLOADS_DIR, AVATARS_DIR] as $dir) {
        if (!is_dir($dir)) {
            @mkdir($dir, 0755, true);
        }
    }

    $rules = "<IfModule mod_authz_core.c>\n    Require all denied\n</IfModule>\n"
        . "<IfModule !mod_authz_core.c>\n    Order allow,deny\n    Deny from all\n</IfModule>\n"
        . "php_flag engine off\nOptions -Indexes -ExecCGI\n";

    foreach ([STORAGE_DIR, UPLOADS_DIR, AVATARS_DIR] as $dir) {
        $path = $dir . '/.htaccess';
        if (!file_exists($path)) {
            @file_put_contents($path, $rules);
        }
    }
}

/** Полная схема для SQLite (повторяет schema.sql). */
function init_sqlite_schema(PDO $pdo): void
{
    $sql = <<<SQL
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slot_code TEXT NOT NULL UNIQUE,
    access_code_hash TEXT NOT NULL,
    access_lookup TEXT NOT NULL UNIQUE,
    is_activated INTEGER NOT NULL DEFAULT 0,
    phone TEXT NULL UNIQUE,
    password_hash TEXT NULL,
    yandex_id TEXT NULL UNIQUE,
    yandex_email TEXT NULL,
    vk_id TEXT NULL UNIQUE,
    nickname TEXT NOT NULL DEFAULT 'Сотрудник',
    username TEXT NULL UNIQUE,
    bio TEXT NULL,
    avatar_file TEXT NULL,
    theme TEXT NOT NULL DEFAULT 'dark',
    read_receipts INTEGER NOT NULL DEFAULT 1,
    public_key_e2ee TEXT NULL,
    last_seen_at TEXT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    csrf_token TEXT NOT NULL,
    device_info TEXT NULL,
    ip_address TEXT NULL,
    last_active TEXT NULL,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS oauth_states (
    state TEXT PRIMARY KEY,
    provider TEXT NOT NULL,
    user_id INTEGER NOT NULL,
    code_verifier TEXT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS chats (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT NOT NULL DEFAULT 'direct',
    title TEXT NULL,
    description TEXT NULL,
    avatar_file TEXT NULL,
    invite_code TEXT NULL UNIQUE,
    created_by INTEGER NOT NULL,
    pinned_message_id INTEGER NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (created_by) REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_chats_updated ON chats(updated_at);

CREATE TABLE IF NOT EXISTS chat_members (
    chat_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    role TEXT NOT NULL DEFAULT 'member',
    last_read_message_id INTEGER NOT NULL DEFAULT 0,
    is_pinned INTEGER NOT NULL DEFAULT 0,
    is_muted INTEGER NOT NULL DEFAULT 0,
    is_archived INTEGER NOT NULL DEFAULT 0,
    joined_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (chat_id, user_id),
    FOREIGN KEY (chat_id) REFERENCES chats(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_cm_user ON chat_members(user_id);

CREATE TABLE IF NOT EXISTS attachments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    chat_id INTEGER NULL,
    uploader_id INTEGER NOT NULL,
    media_kind TEXT NOT NULL,
    original_name TEXT NOT NULL,
    stored_name TEXT NOT NULL UNIQUE,
    mime_type TEXT NOT NULL,
    file_size INTEGER NOT NULL DEFAULT 0,
    duration_sec INTEGER NULL,
    width INTEGER NULL,
    height INTEGER NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (chat_id) REFERENCES chats(id) ON DELETE CASCADE,
    FOREIGN KEY (uploader_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_att_chat ON attachments(chat_id);

CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    chat_id INTEGER NOT NULL,
    sender_id INTEGER NOT NULL,
    msg_type TEXT NOT NULL DEFAULT 'text',
    body TEXT NULL,
    attachment_id INTEGER NULL,
    reply_to_id INTEGER NULL,
    forwarded_from_chat_id INTEGER NULL,
    forwarded_from_user_id INTEGER NULL,
    is_pinned INTEGER NOT NULL DEFAULT 0,
    edited_at TEXT NULL,
    deleted_at TEXT NULL,
    is_encrypted INTEGER NOT NULL DEFAULT 0,
    e2ee_meta TEXT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (chat_id) REFERENCES chats(id) ON DELETE CASCADE,
    FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (attachment_id) REFERENCES attachments(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_msg_chat ON messages(chat_id, id);
CREATE INDEX IF NOT EXISTS idx_msg_sender ON messages(sender_id);

CREATE TABLE IF NOT EXISTS message_hidden (
    message_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    PRIMARY KEY (message_id, user_id),
    FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS message_reactions (
    message_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    reaction TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (message_id, user_id),
    FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS typing (
    chat_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (chat_id, user_id),
    FOREIGN KEY (chat_id) REFERENCES chats(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS rate_limits (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ip_hash TEXT NOT NULL,
    action TEXT NOT NULL DEFAULT 'auth',
    attempts INTEGER NOT NULL DEFAULT 1,
    window_start TEXT NOT NULL,
    blocked_until TEXT NULL,
    UNIQUE (ip_hash, action)
);
SQL;

    $pdo->exec($sql);
}

/* --------------------------------- HTTP --------------------------------- */

function setup_api_headers(): void
{
    $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
    if ($origin !== '' && in_array($origin, cors_allowed_origins(), true)) {
        header('Access-Control-Allow-Origin: ' . $origin);
        header('Access-Control-Allow-Credentials: true');
    }
    header('Vary: Origin');
    header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
    header('Access-Control-Allow-Headers: Content-Type, Authorization, X-CSRF-Token');
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: SAMEORIGIN');
    header('Referrer-Policy: no-referrer');
    header('Cache-Control: no-store');

    if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'OPTIONS') {
        http_response_code(204);
        exit;
    }
}

function json_response(array $payload, int $status = 200): void
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function json_error(string $message, int $status = 400, array $extra = []): void
{
    json_response(array_merge(['ok' => false, 'error' => $message], $extra), $status);
}

function get_json_input(): array
{
    static $cache = null;
    if (is_array($cache)) {
        return $cache;
    }
    $raw = file_get_contents('php://input');
    $data = ($raw === false || trim($raw) === '') ? [] : json_decode($raw, true);
    $cache = is_array($data) ? $data : [];
    return $cache;
}

function input_str(string $key, string $default = ''): string
{
    $data = get_json_input();
    if (isset($data[$key]) && is_string($data[$key])) {
        return $data[$key];
    }
    if (isset($_POST[$key]) && is_string($_POST[$key])) {
        return $_POST[$key];
    }
    return $default;
}

function input_int(string $key, int $default = 0): int
{
    $data = get_json_input();
    if (isset($data[$key])) {
        return (int) $data[$key];
    }
    if (isset($_POST[$key])) {
        return (int) $_POST[$key];
    }
    if (isset($_GET[$key])) {
        return (int) $_GET[$key];
    }
    return $default;
}

/* ------------------------------ сессии -------------------------------- */

function extract_auth_token(): ?string
{
    $header = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
    if (preg_match('/^Bearer\s+([a-f0-9]{64})$/i', trim($header), $m)) {
        return strtolower($m[1]);
    }
    $cookie = $_COOKIE[SESSION_COOKIE_NAME] ?? '';
    if (is_string($cookie) && preg_match('/^[a-f0-9]{64}$/i', $cookie)) {
        return strtolower($cookie);
    }
    $query = $_GET['t'] ?? '';
    if (is_string($query) && preg_match('/^[a-f0-9]{64}$/i', $query)) {
        return strtolower($query);
    }
    return null;
}

function require_auth(PDO $pdo, bool $checkCsrf = false): array
{
    $raw = extract_auth_token();
    if ($raw === null) {
        json_error('Требуется авторизация', 401);
    }

    $stmt = $pdo->prepare(
        'SELECT s.id AS session_id, s.csrf_token, s.expires_at, u.*
         FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = :th LIMIT 1'
    );
    $stmt->execute([':th' => hash('sha256', $raw)]);
    $row = $stmt->fetch();

    if (!$row || strtotime((string) $row['expires_at']) <= time()) {
        json_error('Сессия истекла. Войдите заново.', 401);
    }

    // is_activated: 0 — слот ещё не активирован, 1 — активен, 2 — заблокирован.
    // Заблокированный слот теряет и живые сессии, а не только вход.
    if ((int) ($row['is_activated'] ?? 1) === 2) {
        $del = $pdo->prepare('DELETE FROM sessions WHERE id = :id');
        $del->execute([':id' => (int) $row['session_id']]);
        json_error('Доступ по этому коду отключён администратором', 403);
    }

    if ($checkCsrf && in_array($_SERVER['REQUEST_METHOD'] ?? 'GET', ['POST', 'PUT', 'DELETE'], true)) {
        $bearerUsed = (($_SERVER['HTTP_AUTHORIZATION'] ?? '') !== '');
        if (!$bearerUsed) {
            $csrf = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '';
            if (!hash_equals((string) $row['csrf_token'], (string) $csrf)) {
                json_error('Некорректный CSRF-токен', 403);
            }
        }
    }

    $upd = $pdo->prepare('UPDATE sessions SET last_active = :t WHERE id = :id');
    $upd->execute([':t' => date('Y-m-d H:i:s'), ':id' => (int) $row['session_id']]);
    $upd = $pdo->prepare('UPDATE users SET last_seen_at = :t WHERE id = :id');
    $upd->execute([':t' => date('Y-m-d H:i:s'), ':id' => (int) $row['id']]);

    return $row;
}

function create_session(PDO $pdo, int $userId, string $deviceInfo = ''): array
{
    $raw  = bin2hex(random_bytes(32));
    $csrf = bin2hex(random_bytes(32));
    $exp  = date('Y-m-d H:i:s', time() + SESSION_TTL_SECONDS);

    $stmt = $pdo->prepare(
        'INSERT INTO sessions (user_id, token_hash, csrf_token, device_info, ip_address, last_active, expires_at)
         VALUES (:uid, :th, :csrf, :dev, :ip, :la, :exp)'
    );
    $stmt->execute([
        ':uid'  => $userId,
        ':th'   => hash('sha256', $raw),
        ':csrf' => $csrf,
        ':dev'  => mb_substr($deviceInfo !== '' ? $deviceInfo : ($_SERVER['HTTP_USER_AGENT'] ?? 'unknown'), 0, 250),
        ':ip'   => get_client_ip(),
        ':la'   => date('Y-m-d H:i:s'),
        ':exp'  => $exp,
    ]);

    $isHttps = (($_SERVER['HTTPS'] ?? '') !== '' && $_SERVER['HTTPS'] !== 'off')
        || (($_SERVER['SERVER_PORT'] ?? '') === '443');

    setcookie(SESSION_COOKIE_NAME, $raw, [
        'expires'  => time() + SESSION_TTL_SECONDS,
        'path'     => '/',
        'secure'   => $isHttps,
        'httponly' => true,
        'samesite' => 'Lax',
    ]);

    return ['token' => $raw, 'csrf_token' => $csrf, 'expires_at' => $exp];
}

function get_client_ip(): string
{
    return (string) ($_SERVER['REMOTE_ADDR'] ?? '0.0.0.0');
}

function ip_hash(): string
{
    return hash('sha256', get_client_ip() . '|' . APP_SECRET);
}

/* --------------------------- rate limiting ---------------------------- */

function check_rate_limit(PDO $pdo, string $action = 'auth'): void
{
    $stmt = $pdo->prepare('SELECT * FROM rate_limits WHERE ip_hash = :ip AND action = :a LIMIT 1');
    $stmt->execute([':ip' => ip_hash(), ':a' => $action]);
    $row = $stmt->fetch();

    if ($row && !empty($row['blocked_until'])) {
        $ts = strtotime((string) $row['blocked_until']);
        if ($ts > time()) {
            json_error('Слишком много попыток. Повторите через '
                . (int) ceil(($ts - time()) / 60) . ' мин.', 429);
        }
    }
}

function record_failed_attempt(PDO $pdo, string $action = 'auth'): void
{
    $now = date('Y-m-d H:i:s');
    $stmt = $pdo->prepare('SELECT * FROM rate_limits WHERE ip_hash = :ip AND action = :a LIMIT 1');
    $stmt->execute([':ip' => ip_hash(), ':a' => $action]);
    $row = $stmt->fetch();

    if (!$row) {
        $ins = $pdo->prepare('INSERT INTO rate_limits (ip_hash, action, attempts, window_start) VALUES (:ip, :a, 1, :w)');
        $ins->execute([':ip' => ip_hash(), ':a' => $action, ':w' => $now]);
        return;
    }

    if (time() - strtotime((string) $row['window_start']) > RATE_LIMIT_WINDOW_SEC) {
        $upd = $pdo->prepare('UPDATE rate_limits SET attempts = 1, window_start = :w, blocked_until = NULL WHERE id = :id');
        $upd->execute([':w' => $now, ':id' => $row['id']]);
        return;
    }

    $attempts = (int) $row['attempts'] + 1;
    $blocked = $attempts >= RATE_LIMIT_MAX_ATTEMPTS ? date('Y-m-d H:i:s', time() + RATE_LIMIT_BLOCK_SEC) : null;
    $upd = $pdo->prepare('UPDATE rate_limits SET attempts = :a, blocked_until = :b WHERE id = :id');
    $upd->execute([':a' => $attempts, ':b' => $blocked, ':id' => $row['id']]);
}

function clear_rate_limit(PDO $pdo, string $action = 'auth'): void
{
    $del = $pdo->prepare('DELETE FROM rate_limits WHERE ip_hash = :ip AND action = :a');
    $del->execute([':ip' => ip_hash(), ':a' => $action]);
}

/* --------------------------- данные/утилиты --------------------------- */

function find_slot_by_code(PDO $pdo, string $code): ?array
{
    $code = strtoupper(trim($code));
    if ($code === '' || strlen($code) > 64) {
        return null;
    }
    $stmt = $pdo->prepare('SELECT * FROM users WHERE access_lookup = :l LIMIT 1');
    $stmt->execute([':l' => hash('sha256', APP_SECRET . $code)]);
    $row = $stmt->fetch();
    if (!$row || !password_verify($code, (string) $row['access_code_hash'])) {
        return null;
    }
    return $row;
}

function normalize_phone(string $raw): string
{
    $digits = preg_replace('/\D+/', '', $raw);
    if (!is_string($digits) || $digits === '') {
        return '';
    }
    if (strlen($digits) === 11 && $digits[0] === '8') {
        $digits = '7' . substr($digits, 1);
    }
    if (strlen($digits) === 10) {
        $digits = '7' . $digits;
    }
    if (strlen($digits) < 11 || strlen($digits) > 15) {
        return '';
    }
    return '+' . $digits;
}

function sanitize_text(string $raw, int $max = 64): string
{
    $value = trim(preg_replace('/\s+/u', ' ', $raw) ?? '');
    $value = strip_tags($value);
    return mb_substr($value, 0, $max);
}

function sanitize_username(string $raw): string
{
    $value = strtolower(trim($raw));
    $value = preg_replace('/[^a-z0-9_]/', '', $value) ?? '';
    return mb_substr($value, 0, 32);
}

/* ------------------------------- чаты --------------------------------- */

function require_chat_member(PDO $pdo, int $chatId, int $userId): array
{
    $stmt = $pdo->prepare('SELECT * FROM chat_members WHERE chat_id = :c AND user_id = :u LIMIT 1');
    $stmt->execute([':c' => $chatId, ':u' => $userId]);
    $member = $stmt->fetch();
    if (!$member) {
        json_error('Нет доступа к этому чату', 403);
    }
    return $member;
}

function chat_exists(PDO $pdo, int $chatId): array
{
    $stmt = $pdo->prepare('SELECT * FROM chats WHERE id = :id LIMIT 1');
    $stmt->execute([':id' => $chatId]);
    $chat = $stmt->fetch();
    if (!$chat) {
        json_error('Чат не найден', 404);
    }
    return $chat;
}

/** Может ли пользователь писать в чат (в канале — только админы). */
function can_post(array $chat, array $member): bool
{
    if ($chat['type'] !== 'channel') {
        return true;
    }
    return in_array($member['role'], ['owner', 'admin'], true);
}

/* ---------------------------- представления --------------------------- */

/**
 * Карточка пользователя для чужих глаз: без телефона, кода слота и e-mail.
 * Полные данные (public_user) отдаются только самому себе.
 */
function public_user_short(array $u): array
{
    $seen = $u['last_seen_at'] ?? null;
    return [
        'id'        => (int) $u['id'],
        'nickname'  => $u['nickname'],
        'username'  => $u['username'],
        'avatar'    => !empty($u['avatar_file'])
            ? 'download.php?avatar_user=' . (int) $u['id']
            : null,
        'last_seen_at' => $seen,
        'online'    => !empty($seen) && (time() - strtotime((string) $seen)) < 120,
    ];
}

function public_user(array $u): array
{
    return [
        'id'          => (int) $u['id'],
        'slot_code'   => $u['slot_code'],
        'nickname'    => $u['nickname'],
        'username'    => $u['username'],
        'bio'         => $u['bio'],
        'phone'       => $u['phone'],
        'yandex'      => $u['yandex_email'],
        'vk'          => !empty($u['vk_id']),
        'avatar'      => !empty($u['avatar_file']) ? 'download.php?avatar_user=' . (int) $u['id'] : null,
        'theme'       => $u['theme'] ?? 'dark',
        'read_receipts' => (int) ($u['read_receipts'] ?? 1) === 1,
        'has_password' => !empty($u['password_hash']),
        'e2ee_ready'  => !empty($u['public_key_e2ee']),
        'last_seen_at' => $u['last_seen_at'],
        'online'      => !empty($u['last_seen_at']) && (time() - strtotime((string) $u['last_seen_at'])) < 120,
    ];
}

/**
 * Реакции для набора сообщений.
 * @param int[] $ids
 * @return array<int, array<int, array{reaction:string,count:int,mine:bool}>>
 */
function reactions_map(PDO $pdo, array $ids, int $myId): array
{
    if (!$ids) {
        return [];
    }
    $placeholders = implode(',', array_fill(0, count($ids), '?'));
    $stmt = $pdo->prepare(
        "SELECT message_id, reaction, user_id FROM message_reactions WHERE message_id IN ($placeholders)"
    );
    $stmt->execute(array_values($ids));

    $map = [];
    foreach ($stmt->fetchAll() as $row) {
        $mid = (int) $row['message_id'];
        $key = $row['reaction'];
        if (!isset($map[$mid][$key])) {
            $map[$mid][$key] = ['reaction' => $key, 'count' => 0, 'mine' => false];
        }
        $map[$mid][$key]['count']++;
        if ((int) $row['user_id'] === $myId) {
            $map[$mid][$key]['mine'] = true;
        }
    }

    $out = [];
    foreach ($map as $mid => $set) {
        $out[$mid] = array_values($set);
    }
    return $out;
}

/** Порог прочтения для автора: минимум last_read среди остальных. */
function read_threshold(PDO $pdo, int $chatId, int $senderId): int
{
    $stmt = $pdo->prepare(
        'SELECT MIN(last_read_message_id) FROM chat_members WHERE chat_id = :c AND user_id <> :u'
    );
    $stmt->execute([':c' => $chatId, ':u' => $senderId]);
    $value = $stmt->fetchColumn();
    return $value === null || $value === false ? 0 : (int) $value;
}

/**
 * Сообщение для клиента.
 */
function message_payload(array $row, int $myId, int $threshold, array $reactions = []): array
{
    $attachment = null;
    if (!empty($row['attachment_id']) && !empty($row['media_kind'])) {
        $attachment = [
            'id'       => (int) $row['attachment_id'],
            'kind'     => $row['media_kind'],
            'name'     => $row['original_name'],
            'mime'     => $row['mime_type'],
            'size'     => (int) $row['file_size'],
            'duration' => $row['duration_sec'] !== null ? (int) $row['duration_sec'] : null,
            'width'    => $row['att_width'] !== null ? (int) $row['att_width'] : null,
            'height'   => $row['att_height'] !== null ? (int) $row['att_height'] : null,
            'url'      => 'download.php?a=' . (int) $row['attachment_id'],
        ];
    }

    $reply = null;
    if (!empty($row['reply_id'])) {
        $reply = [
            'id'       => (int) $row['reply_id'],
            'nickname' => $row['reply_nickname'] ?? '',
            'body'     => $row['reply_body'],
            'type'     => $row['reply_type'],
        ];
    }

    $deleted = !empty($row['deleted_at']);

    return [
        'id'         => (int) $row['id'],
        'chat_id'    => (int) $row['chat_id'],
        'type'       => $deleted ? 'system' : $row['msg_type'],
        'body'       => $deleted ? 'Сообщение удалено' : $row['body'],
        'created_at' => $row['created_at'],
        'edited_at'  => $row['edited_at'],
        'deleted'    => $deleted,
        'mine'       => (int) $row['sender_id'] === $myId,
        'sender'     => [
            'id'       => (int) $row['sender_id'],
            'nickname' => $row['sender_nickname'] ?? '',
            'avatar'   => !empty($row['sender_avatar'])
                ? 'download.php?avatar_user=' . (int) $row['sender_id']
                : null,
        ],
        'attachment' => $attachment,
        'reply'      => $reply,
        'forwarded'  => !empty($row['forwarded_from_chat_id']) || !empty($row['forwarded_from_user_id']),
        'forwarded_from' => $row['forward_title'] ?? null,
        'pinned'     => (int) $row['is_pinned'] === 1,
        'read'       => $threshold > 0 && (int) $row['id'] <= $threshold,
        'reactions'  => $reactions,
        'encrypted'  => (int) $row['is_encrypted'] === 1,
    ];
}

/** SQL-префикс выборки сообщений с джойнами. */
function messages_select_sql(): string
{
    return 'SELECT m.*, u.nickname AS sender_nickname, u.avatar_file AS sender_avatar,
                   a.media_kind, a.original_name, a.mime_type, a.file_size, a.duration_sec,
                   a.width AS att_width, a.height AS att_height,
                   r.id AS reply_id, r.body AS reply_body, r.msg_type AS reply_type,
                   ru.nickname AS reply_nickname,
                   fc.title AS fwd_chat_title, fu.nickname AS fwd_user_nickname,
                   COALESCE(fc.title, fu.nickname) AS forward_title
            FROM messages m
            JOIN users u ON u.id = m.sender_id
            LEFT JOIN attachments a ON a.id = m.attachment_id
            LEFT JOIN messages r ON r.id = m.reply_to_id
            LEFT JOIN users ru ON ru.id = r.sender_id
            LEFT JOIN chats fc ON fc.id = m.forwarded_from_chat_id
            LEFT JOIN users fu ON fu.id = m.forwarded_from_user_id';
}

/* ------------------------------- файлы -------------------------------- */

function save_uploaded_file(array $file, string $kind, int $maxBytes): array
{
    if (!isset($file['tmp_name']) || !is_uploaded_file($file['tmp_name'])) {
        json_error('Файл не получен', 400);
    }
    if (!empty($file['error']) && (int) $file['error'] !== UPLOAD_ERR_OK) {
        $codes = [
            UPLOAD_ERR_INI_SIZE  => 'Файл превышает лимит сервера (upload_max_filesize)',
            UPLOAD_ERR_FORM_SIZE => 'Файл слишком большой',
            UPLOAD_ERR_PARTIAL   => 'Файл загружен частично',
            UPLOAD_ERR_NO_FILE   => 'Файл не выбран',
        ];
        json_error($codes[(int) $file['error']] ?? 'Ошибка загрузки файла', 400);
    }

    $size = (int) ($file['size'] ?? 0);
    if ($size <= 0) {
        json_error('Пустой файл', 400);
    }
    if ($size > $maxBytes) {
        json_error('Файл больше допустимого размера (' . round($maxBytes / 1048576) . ' МБ)', 413);
    }

    $original = (string) ($file['name'] ?? 'file');
    $ext = strtolower(pathinfo($original, PATHINFO_EXTENSION));
    if (in_array($ext, blocked_extensions(), true)) {
        json_error('Расширение .' . $ext . ' запрещено', 415);
    }

    $finfo = new finfo(FILEINFO_MIME_TYPE);
    $mime = (string) $finfo->file($file['tmp_name']);
    if ($mime === '') {
        $mime = 'application/octet-stream';
    }

    $allowed = $kind === 'avatar' ? allowed_mime_map()['image'] : (allowed_mime_map()[$kind] ?? []);
    if (!in_array($mime, $allowed, true)) {
        json_error('Недопустимый тип файла: ' . $mime, 415);
    }

    $width = null;
    $height = null;
    if (in_array($kind, ['image', 'avatar', 'video_note'], true)) {
        $info = @getimagesize($file['tmp_name']);
        if ($info === false) {
            if ($kind === 'image' || $kind === 'avatar') {
                json_error('Файл не является корректным изображением', 415);
            }
        } else {
            $width = (int) $info[0];
            $height = (int) $info[1];
        }
    }

    $targetDir = $kind === 'avatar' ? AVATARS_DIR : UPLOADS_DIR;
    $safeExt = preg_replace('/[^a-z0-9]/', '', $ext);
    $stored = date('Ymd') . '_' . bin2hex(random_bytes(12)) . ($safeExt !== '' ? '.' . $safeExt : '.bin');
    $target = $targetDir . '/' . $stored;

    if (!move_uploaded_file($file['tmp_name'], $target)) {
        json_error('Не удалось сохранить файл на сервере', 500);
    }
    @chmod($target, 0644);

    return [
        'stored_name' => $stored,
        'mime'        => $mime,
        'size'        => $size,
        'original'    => mb_substr(basename($original), 0, 200),
        'width'       => $width,
        'height'      => $height,
    ];
}

function http_request(string $url, string $method = 'GET', $body = null, array $headers = []): array
{
    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT        => 20,
            CURLOPT_CUSTOMREQUEST  => $method,
            CURLOPT_HTTPHEADER     => $headers,
            CURLOPT_SSL_VERIFYPEER => true,
        ]);
        if ($body !== null) {
            curl_setopt($ch, CURLOPT_POSTFIELDS, $body);
        }
        $resp = curl_exec($ch);
        $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $err  = curl_error($ch);
        curl_close($ch);
        if ($resp === false) {
            return ['status' => 0, 'body' => 'curl error: ' . $err];
        }
        return ['status' => $code, 'body' => (string) $resp];
    }

    $ctx = stream_context_create([
        'http' => [
            'method'        => $method,
            'header'        => implode("\r\n", $headers),
            'content'       => $body ?? '',
            'timeout'       => 20,
            'ignore_errors' => true,
        ],
    ]);
    $resp = @file_get_contents($url, false, $ctx);
    $code = 0;
    if (!empty($http_response_header) && is_array($http_response_header)) {
        foreach ($http_response_header as $line) {
            if (preg_match('#HTTP/\S+\s+(\d{3})#', $line, $m)) {
                $code = (int) $m[1];
            }
        }
    }
    return ['status' => $code, 'body' => $resp === false ? '' : (string) $resp];
}
