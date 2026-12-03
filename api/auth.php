<?php
declare(strict_types=1);

require_once __DIR__ . '/db.php';

/**
 * АВТОРИЗАЦИЯ.
 *
 * POST auth.php?action=code        {access_code}
 * POST auth.php?action=phone       {access_code, phone, password?}
 * POST auth.php?action=oauth_mock  {access_code, provider, email?}
 * GET  auth.php?action=oauth_start&provider=yandex|vk&access_code=...
 * GET  auth.php?action=me
 * POST auth.php?action=logout
 */

setup_api_headers();

$pdo = get_db();
$action = isset($_GET['action']) ? (string) $_GET['action'] : 'code';
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

/** Обновление полей слота. */
function slot_update(PDO $pdo, int $userId, array $fields): void
{
    $sets = ['updated_at = :now'];
    $params = [':id' => $userId, ':now' => date('Y-m-d H:i:s')];

    foreach ($fields as $col => $val) {
        $sets[] = $col . ' = :' . $col;
        $params[':' . $col] = $val;
    }

    $stmt = $pdo->prepare('UPDATE users SET ' . implode(', ', $sets) . ' WHERE id = :id');
    $stmt->execute($params);
}

/** Автоподписка на общий канал «Штаб». */
function join_default_channel(PDO $pdo, int $userId): void
{
    $stmt = $pdo->prepare("SELECT id FROM chats WHERE type = 'group' AND title = 'Штаб — Общий канал' LIMIT 1");
    $stmt->execute();
    $chatId = $stmt->fetchColumn();
    if (!$chatId) {
        return;
    }
    $check = $pdo->prepare('SELECT 1 FROM chat_members WHERE chat_id = :c AND user_id = :u');
    $check->execute([':c' => (int) $chatId, ':u' => $userId]);
    if ($check->fetch()) {
        return;
    }
    $ins = $pdo->prepare("INSERT INTO chat_members (chat_id, user_id, role) VALUES (:c, :u, 'member')");
    $ins->execute([':c' => (int) $chatId, ':u' => $userId]);
}

/** Сохранённое (личный чат с самим собой). */
function ensure_saved_chat(PDO $pdo, int $userId): void
{
    $stmt = $pdo->prepare("SELECT id FROM chats WHERE type = 'saved' AND created_by = :u LIMIT 1");
    $stmt->execute([':u' => $userId]);
    if ($stmt->fetch()) {
        return;
    }
    $ins = $pdo->prepare("INSERT INTO chats (type, title, created_by) VALUES ('saved', 'Избранное', :u)");
    $ins->execute([':u' => $userId]);
    $chatId = (int) $pdo->lastInsertId();
    $add = $pdo->prepare("INSERT INTO chat_members (chat_id, user_id, role) VALUES (:c, :u, 'owner')");
    $add->execute([':c' => $chatId, ':u' => $userId]);
}

function login_response(PDO $pdo, array $user): void
{
    join_default_channel($pdo, (int) $user['id']);
    ensure_saved_chat($pdo, (int) $user['id']);

    $session = create_session($pdo, (int) $user['id']);
    $fresh = $pdo->prepare('SELECT * FROM users WHERE id = :id');
    $fresh->execute([':id' => (int) $user['id']]);

    json_response([
        'ok'      => true,
        'user'    => public_user($fresh->fetch()),
        'token'   => $session['token'],
        'csrf'    => $session['csrf_token'],
        'expires' => $session['expires_at'],
    ]);
}

try {
    if ($action === 'me') {
        $me = require_auth($pdo);
        json_response(['ok' => true, 'user' => public_user($me)]);
    }

    if ($action === 'logout') {
        $me = require_auth($pdo);
        $del = $pdo->prepare('DELETE FROM sessions WHERE id = :id');
        $del->execute([':id' => (int) $me['session_id']]);
        setcookie(SESSION_COOKIE_NAME, '', ['expires' => time() - 3600, 'path' => '/']);
        json_response(['ok' => true]);
    }

    if ($method !== 'POST' && $action !== 'oauth_start') {
        json_error('Метод не поддерживается', 405);
    }

    /* ---------------------------- вход по коду ---------------------------- */
    if ($action === 'code') {
        check_rate_limit($pdo, 'auth');

        $code = strtoupper(trim(input_str('access_code')));
        if ($code === '') {
            json_error('Введите код доступа', 422);
        }

        $slot = find_slot_by_code($pdo, $code);
        if ($slot === null) {
            record_failed_attempt($pdo, 'auth');
            json_error('Неверный код доступа', 401);
        }

        if ((int) $slot['is_activated'] === 2) {
            record_failed_attempt($pdo, 'auth');
            json_error('Доступ по этому коду отключён администратором', 403);
        }
        if ((int) $slot['is_activated'] === 0) {
            slot_update($pdo, (int) $slot['id'], ['is_activated' => 1]);
        }

        clear_rate_limit($pdo, 'auth');
        login_response($pdo, $slot);
    }

    /* -------------------------- телефон + код ---------------------------- */
    if ($action === 'phone') {
        check_rate_limit($pdo, 'auth');

        $code = strtoupper(trim(input_str('access_code')));
        $phone = normalize_phone(input_str('phone'));
        $password = input_str('password');

        if ($code === '') {
            json_error('Введите код доступа', 422);
        }
        if ($phone === '') {
            json_error('Введите корректный номер телефона', 422);
        }

        $slot = find_slot_by_code($pdo, $code);
        if ($slot === null) {
            record_failed_attempt($pdo, 'auth');
            json_error('Неверный код доступа', 401);
        }

        if ((int) $slot['is_activated'] === 2) {
            record_failed_attempt($pdo, 'auth');
            json_error('Доступ по этому коду отключён администратором', 403);
        }

        if ((int) $slot['is_activated'] === 0) {
            if ($password !== '' && mb_strlen($password) < 6) {
                json_error('Пароль должен быть не короче 6 символов', 422);
            }
            $fields = ['is_activated' => 1, 'phone' => $phone];
            if ($password !== '') {
                $fields['password_hash'] = password_hash($password, PASSWORD_DEFAULT);
            }
            slot_update($pdo, (int) $slot['id'], $fields);
        } else {
            if (!empty($slot['phone']) && $slot['phone'] !== $phone) {
                record_failed_attempt($pdo, 'auth');
                json_error('Этот код привязан к другому номеру', 403);
            }
            if (!empty($slot['password_hash'])) {
                if ($password === '' || !password_verify($password, (string) $slot['password_hash'])) {
                    record_failed_attempt($pdo, 'auth');
                    json_error('Неверный пароль', 401);
                }
            }
            if (empty($slot['phone'])) {
                slot_update($pdo, (int) $slot['id'], ['phone' => $phone]);
            }
        }

        clear_rate_limit($pdo, 'auth');
        login_response($pdo, $slot);
    }

    /* ---------------------------- демо OAuth ----------------------------- */
    if ($action === 'oauth_mock') {
        if (!MOCK_OAUTH) {
            json_error('Демо-режим OAuth отключён. Настройте ключи в config.php', 403);
        }
        check_rate_limit($pdo, 'auth');

        $provider = input_str('provider');
        if (!in_array($provider, ['yandex', 'vk'], true)) {
            json_error('Неизвестный провайдер', 422);
        }

        $slot = find_slot_by_code($pdo, strtoupper(trim(input_str('access_code'))));
        if ($slot === null) {
            record_failed_attempt($pdo, 'auth');
            json_error('Неверный код доступа', 401);
        }

        if ((int) $slot['is_activated'] === 2) {
            record_failed_attempt($pdo, 'auth');
            json_error('Доступ по этому коду отключён администратором', 403);
        }

        $fields = ['is_activated' => 1];
        if ($provider === 'yandex') {
            $fields['yandex_id'] = 'mock-yandex-' . (int) $slot['id'];
            $email = input_str('email');
            $fields['yandex_email'] = $email !== '' ? $email : ('user' . (int) $slot['id'] . '@yandex.ru');
        } else {
            $fields['vk_id'] = 'mock-vk-' . (int) $slot['id'];
        }

        slot_update($pdo, (int) $slot['id'], $fields);
        clear_rate_limit($pdo, 'auth');

        $fresh = $pdo->prepare('SELECT * FROM users WHERE id = :id');
        $fresh->execute([':id' => (int) $slot['id']]);
        login_response($pdo, $fresh->fetch());
    }

    /* ------------------------- боевой OAuth старт ------------------------ */
    if ($action === 'oauth_start') {
        $provider = isset($_GET['provider']) ? (string) $_GET['provider'] : '';
        if (!in_array($provider, ['yandex', 'vk'], true)) {
            json_error('Неизвестный провайдер', 422);
        }
        if (MOCK_OAUTH) {
            json_error('Включён MOCK_OAUTH: используйте демо-вход', 409);
        }

        $slot = find_slot_by_code($pdo, strtoupper(trim((string) ($_GET['access_code'] ?? ''))));
        if ($slot === null) {
            json_error('Сначала введите корректный код доступа', 401);
        }

        $state = bin2hex(random_bytes(32));
        $verifier = null;

        if ($provider === 'yandex' && (YANDEX_CLIENT_ID === '' || YANDEX_CLIENT_SECRET === '')) {
            json_error('Яндекс ID не настроен в config.php', 500);
        }
        if ($provider === 'vk' && (VK_CLIENT_ID === '' || VK_CLIENT_SECRET === '')) {
            json_error('VK ID не настроен в config.php', 500);
        }

        if ($provider === 'vk') {
            $verifier = rtrim(strtr(base64_encode(random_bytes(48)), '+/', '-_'), '=');
        }

        $ins = $pdo->prepare(
            'INSERT INTO oauth_states (state, provider, user_id, code_verifier) VALUES (:s, :p, :u, :v)'
        );
        $ins->execute([':s' => $state, ':p' => $provider, ':u' => (int) $slot['id'], ':v' => $verifier]);

        if ($provider === 'yandex') {
            $url = 'https://oauth.yandex.ru/authorize?' . http_build_query([
                'response_type' => 'code',
                'client_id'     => YANDEX_CLIENT_ID,
                'redirect_uri'  => yandex_redirect_uri(),
                'state'         => $state,
                'force_confirm' => 'yes',
            ]);
        } else {
            $challenge = rtrim(strtr(base64_encode(hash('sha256', (string) $verifier, true)), '+/', '-_'), '=');
            $url = 'https://id.vk.com/oauth2/auth?' . http_build_query([
                'response_type'         => 'code',
                'client_id'             => VK_CLIENT_ID,
                'redirect_uri'          => vk_redirect_uri(),
                'state'                 => $state,
                'code_challenge'        => $challenge,
                'code_challenge_method' => 'S256',
                'scope'                 => 'email',
            ]);
        }

        json_response(['ok' => true, 'redirect' => $url]);
    }

    json_error('Неизвестное действие: ' . $action, 404);
} catch (Throwable $e) {
    json_error('Ошибка сервера: ' . $e->getMessage(), 500);
}
