<?php
declare(strict_types=1);

require_once __DIR__ . '/db.php';

/**
 * СПРАВОЧНИК УЧАСТНИКОВ.
 *
 * GET users.php?q=поиск   — активированные пользователи, кроме себя
 */

setup_api_headers();

$pdo = get_db();

try {
    $me = require_auth($pdo);
    $uid = (int) $me['id'];
    $q = trim((string) ($_GET['q'] ?? ''));

    if ($q !== '') {
        $stmt = $pdo->prepare(
            'SELECT * FROM users
             WHERE is_activated = 1 AND id <> :me
               AND (nickname LIKE :q OR username LIKE :q2 OR slot_code LIKE :q3)
             ORDER BY nickname ASC LIMIT 100'
        );
        $stmt->execute([':me' => $uid, ':q' => '%' . $q . '%', ':q2' => '%' . $q . '%', ':q3' => '%' . $q . '%']);
    } else {
        $stmt = $pdo->prepare(
            'SELECT * FROM users WHERE is_activated = 1 AND id <> :me ORDER BY nickname ASC LIMIT 100'
        );
        $stmt->execute([':me' => $uid]);
    }

    $users = [];
    foreach ($stmt->fetchAll() as $row) {
        $users[] = public_user_short($row);
    }

    json_response(['ok' => true, 'users' => $users]);
} catch (Throwable $e) {
    json_error('Ошибка сервера: ' . $e->getMessage(), 500);
}
