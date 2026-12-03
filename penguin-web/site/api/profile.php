<?php
declare(strict_types=1);

require_once __DIR__ . '/db.php';

/**
 * ПРОФИЛЬ И НАСТРОЙКИ.
 *
 * GET  profile.php                      — профиль + статистика
 * GET  profile.php?action=sessions      — активные устройства
 * POST profile.php?action=nickname      {nickname}
 * POST profile.php?action=username      {username}
 * POST profile.php?action=bio           {bio}
 * POST profile.php?action=avatar        multipart(file)
 * POST profile.php?action=theme         {theme: dark|oled|light}
 * POST profile.php?action=privacy       {read_receipts: 0|1}
 * POST profile.php?action=e2ee_key      {public_key}
 * POST profile.php?action=revoke        {session_id}
 * POST profile.php?action=logout
 */

setup_api_headers();

$pdo = get_db();
$action = isset($_GET['action']) ? (string) $_GET['action'] : '';
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

try {
    $me = require_auth($pdo, true);
    $meId = (int) $me['id'];

    if ($method === 'GET' && $action === '') {
        $chats = $pdo->prepare('SELECT COUNT(*) FROM chat_members WHERE user_id = :u');
        $chats->execute([':u' => $meId]);

        $msgs = $pdo->prepare('SELECT COUNT(*) FROM messages WHERE sender_id = :u AND deleted_at IS NULL');
        $msgs->execute([':u' => $meId]);

        json_response([
            'ok'    => true,
            'user'  => public_user($me),
            'stats' => [
                'chats'    => (int) $chats->fetchColumn(),
                'messages' => (int) $msgs->fetchColumn(),
            ],
        ]);
    }

    if ($method === 'GET' && $action === 'sessions') {
        $stmt = $pdo->prepare(
            'SELECT id, device_info, ip_address, last_active, created_at, expires_at
             FROM sessions WHERE user_id = :u AND expires_at > :now ORDER BY last_active DESC'
        );
        $stmt->execute([':u' => $meId, ':now' => date('Y-m-d H:i:s')]);

        $sessions = [];
        foreach ($stmt->fetchAll() as $row) {
            $sessions[] = [
                'id'          => (int) $row['id'],
                'device'      => $row['device_info'],
                'ip'          => $row['ip_address'],
                'last_active' => $row['last_active'],
                'created_at'  => $row['created_at'],
                'current'     => (int) $row['id'] === (int) $me['session_id'],
            ];
        }
        json_response(['ok' => true, 'sessions' => $sessions]);
    }

    if ($method !== 'POST') {
        json_error('Метод не поддерживается', 405);
    }

    if ($action === 'nickname') {
        $nick = sanitize_text(input_str('nickname'), 32);
        if (mb_strlen($nick) < 2) {
            json_error('Никнейм должен быть не короче 2 символов', 422);
        }
        $upd = $pdo->prepare('UPDATE users SET nickname = :n, updated_at = :t WHERE id = :id');
        $upd->execute([':n' => $nick, ':t' => date('Y-m-d H:i:s'), ':id' => $meId]);
        json_response(['ok' => true, 'nickname' => $nick]);
    }

    if ($action === 'username') {
        $username = sanitize_username(input_str('username'));
        if ($username !== '' && mb_strlen($username) < 4) {
            json_error('Username — минимум 4 символа: латиница, цифры, _', 422);
        }
        if ($username !== '') {
            $check = $pdo->prepare('SELECT id FROM users WHERE username = :u AND id <> :id LIMIT 1');
            $check->execute([':u' => $username, ':id' => $meId]);
            if ($check->fetch()) {
                json_error('Этот username уже занят', 409);
            }
        }
        $upd = $pdo->prepare('UPDATE users SET username = :u, updated_at = :t WHERE id = :id');
        $upd->execute([':u' => $username !== '' ? $username : null, ':t' => date('Y-m-d H:i:s'), ':id' => $meId]);
        json_response(['ok' => true, 'username' => $username]);
    }

    if ($action === 'bio') {
        $bio = mb_substr(trim((string) input_str('bio')), 0, 190);
        $upd = $pdo->prepare('UPDATE users SET bio = :b, updated_at = :t WHERE id = :id');
        $upd->execute([':b' => $bio !== '' ? $bio : null, ':t' => date('Y-m-d H:i:s'), ':id' => $meId]);
        json_response(['ok' => true, 'bio' => $bio]);
    }

    if ($action === 'avatar') {
        if (!isset($_FILES['file'])) {
            json_error('Файл аватара не передан', 400);
        }
        $saved = save_uploaded_file($_FILES['file'], 'avatar', MAX_AVATAR_BYTES);

        $upd = $pdo->prepare('UPDATE users SET avatar_file = :f, updated_at = :t WHERE id = :id');
        $upd->execute([':f' => $saved['stored_name'], ':t' => date('Y-m-d H:i:s'), ':id' => $meId]);

        $fresh = $pdo->prepare('SELECT * FROM users WHERE id = :id');
        $fresh->execute([':id' => $meId]);
        json_response(['ok' => true, 'user' => public_user($fresh->fetch())]);
    }

    if ($action === 'theme') {
        $theme = input_str('theme', 'dark');
        if (!in_array($theme, ['dark', 'oled', 'light'], true)) {
            json_error('Неизвестная тема', 422);
        }
        $upd = $pdo->prepare('UPDATE users SET theme = :t WHERE id = :id');
        $upd->execute([':t' => $theme, ':id' => $meId]);
        json_response(['ok' => true, 'theme' => $theme]);
    }

    if ($action === 'privacy') {
        $value = input_int('read_receipts', 1) ? 1 : 0;
        $upd = $pdo->prepare('UPDATE users SET read_receipts = :v WHERE id = :id');
        $upd->execute([':v' => $value, ':id' => $meId]);
        json_response(['ok' => true, 'read_receipts' => (bool) $value]);
    }

    if ($action === 'e2ee_key') {
        $key = input_str('public_key');
        if ($key === '' || strlen($key) > 8192) {
            json_error('Некорректный публичный ключ', 422);
        }
        $upd = $pdo->prepare('UPDATE users SET public_key_e2ee = :k WHERE id = :id');
        $upd->execute([':k' => $key, ':id' => $meId]);
        json_response(['ok' => true]);
    }

    if ($action === 'revoke') {
        $sessionId = input_int('session_id');
        $del = $pdo->prepare('DELETE FROM sessions WHERE id = :id AND user_id = :u');
        $del->execute([':id' => $sessionId, ':u' => $meId]);
        json_response(['ok' => true]);
    }

    if ($action === 'logout') {
        $del = $pdo->prepare('DELETE FROM sessions WHERE id = :id');
        $del->execute([':id' => (int) $me['session_id']]);
        setcookie(SESSION_COOKIE_NAME, '', ['expires' => time() - 3600, 'path' => '/']);
        json_response(['ok' => true]);
    }

    json_error('Неизвестное действие: ' . $action, 404);
} catch (Throwable $e) {
    json_error('Ошибка сервера: ' . $e->getMessage(), 500);
}
