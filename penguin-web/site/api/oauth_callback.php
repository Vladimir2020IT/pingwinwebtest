<?php
declare(strict_types=1);

require_once __DIR__ . '/db.php';

/**
 * CALLBACK ЯНДЕКС ID / VK ID.
 * Обменивает authorization code на профиль, привязывает к слоту,
 * создаёт сессию и возвращает токен через #hash (не попадает в логи).
 */

$provider = isset($_GET['provider']) ? (string) $_GET['provider'] : '';
$error = isset($_GET['error']) ? (string) $_GET['error'] : '';
$code = isset($_GET['code']) ? (string) $_GET['code'] : '';
$state = isset($_GET['state']) ? (string) $_GET['state'] : '';

function back(string $hash): void
{
    header('Location: ' . app_url() . '/index.html' . $hash, true, 302);
    exit;
}

try {
    if (!in_array($provider, ['yandex', 'vk'], true)) {
        back('#auth_error=' . rawurlencode('Неизвестный провайдер'));
    }
    if ($error !== '') {
        back('#auth_error=' . rawurlencode('Провайдер вернул ошибку: ' . $error));
    }
    if ($code === '' || $state === '') {
        back('#auth_error=' . rawurlencode('Отсутствует code/state'));
    }
    if (MOCK_OAUTH) {
        back('#auth_error=' . rawurlencode('Включён MOCK_OAUTH: реальный OAuth отключён'));
    }

    $pdo = get_db();

    $stmt = $pdo->prepare('SELECT * FROM oauth_states WHERE state = :s AND provider = :p LIMIT 1');
    $stmt->execute([':s' => $state, ':p' => $provider]);
    $row = $stmt->fetch();

    if (!$row) {
        back('#auth_error=' . rawurlencode('Сессия OAuth не найдена'));
    }
    if (strtotime((string) $row['created_at']) < time() - 900) {
        $del = $pdo->prepare('DELETE FROM oauth_states WHERE state = :s');
        $del->execute([':s' => $state]);
        back('#auth_error=' . rawurlencode('Время ожидания истекло'));
    }

    $userId = (int) $row['user_id'];
    $externalId = '';
    $email = '';

    if ($provider === 'yandex') {
        $resp = http_request(
            'https://oauth.yandex.ru/token',
            'POST',
            http_build_query([
                'grant_type'    => 'authorization_code',
                'code'          => $code,
                'client_id'     => YANDEX_CLIENT_ID,
                'client_secret' => YANDEX_CLIENT_SECRET,
                'redirect_uri'  => yandex_redirect_uri(),
            ]),
            ['Content-Type: application/x-www-form-urlencoded']
        );
        $tokenData = json_decode($resp['body'], true);
        if (!is_array($tokenData) || empty($tokenData['access_token'])) {
            back('#auth_error=' . rawurlencode('Яндекс не выдал access_token'));
        }

        $info = http_request(
            'https://login.yandex.ru/info?format=json',
            'GET',
            null,
            ['Authorization: OAuth ' . $tokenData['access_token']]
        );
        $profile = json_decode($info['body'], true);
        if (!is_array($profile) || empty($profile['id'])) {
            back('#auth_error=' . rawurlencode('Не удалось получить профиль Яндекса'));
        }
        $externalId = 'yandex-' . (string) $profile['id'];
        $email = (string) ($profile['default_email'] ?? '');
    } else {
        $resp = http_request(
            'https://id.vk.com/oauth2/auth',
            'POST',
            http_build_query([
                'grant_type'    => 'authorization_code',
                'code'          => $code,
                'client_id'     => VK_CLIENT_ID,
                'client_secret' => VK_CLIENT_SECRET,
                'redirect_uri'  => vk_redirect_uri(),
                'code_verifier' => (string) ($row['code_verifier'] ?? ''),
            ]),
            ['Content-Type: application/x-www-form-urlencoded']
        );
        $tokenData = json_decode($resp['body'], true);
        if (!is_array($tokenData) || empty($tokenData['access_token'])) {
            back('#auth_error=' . rawurlencode('VK ID не выдал access_token'));
        }

        $info = http_request(
            'https://id.vk.com/oauth2/user_info',
            'POST',
            http_build_query([
                'access_token' => $tokenData['access_token'],
                'client_id'    => VK_CLIENT_ID,
            ]),
            ['Content-Type: application/x-www-form-urlencoded']
        );
        $profile = json_decode($info['body'], true);
        $vkUser = is_array($profile) && isset($profile['user']) ? $profile['user'] : null;
        if (!is_array($vkUser) || empty($vkUser['user_id'])) {
            back('#auth_error=' . rawurlencode('Не удалось получить профиль VK ID'));
        }
        $externalId = 'vk-' . (string) $vkUser['user_id'];
        $email = (string) ($vkUser['email'] ?? '');
    }

    if ($provider === 'yandex') {
        $upd = $pdo->prepare(
            'UPDATE users SET yandex_id = :v, yandex_email = :e, is_activated = 1, updated_at = :t WHERE id = :id'
        );
        $upd->execute([':v' => $externalId, ':e' => $email, ':t' => date('Y-m-d H:i:s'), ':id' => $userId]);
    } else {
        $upd = $pdo->prepare(
            'UPDATE users SET vk_id = :v, is_activated = 1, updated_at = :t WHERE id = :id'
        );
        $upd->execute([':v' => $externalId, ':t' => date('Y-m-d H:i:s'), ':id' => $userId]);
    }

    $del = $pdo->prepare('DELETE FROM oauth_states WHERE state = :s');
    $del->execute([':s' => $state]);

    $session = create_session($pdo, $userId, 'oauth:' . $provider);

    back('#token=' . $session['token'] . '&csrf=' . $session['csrf_token']);
} catch (Throwable $e) {
    back('#auth_error=' . rawurlencode('Ошибка сервера: ' . $e->getMessage()));
}
