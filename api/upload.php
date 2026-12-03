<?php
declare(strict_types=1);

require_once __DIR__ . '/db.php';

/**
 * ЗАГРУЗКА ВЛОЖЕНИЙ.
 *
 * POST upload.php  multipart:
 *   chat_id  — id чата
 *   kind     — image|video|voice|audio|video_note|file
 *   duration — секунды (для голоса/видео, необязательно)
 *   file     — файл
 */

setup_api_headers();

$pdo = get_db();

try {
    $me = require_auth($pdo, true);
    $uid = (int) $me['id'];

    if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
        json_error('Метод не поддерживается', 405);
    }

    $chatId = (int) ($_POST['chat_id'] ?? 0);
    $kind = (string) ($_POST['kind'] ?? 'file');
    $duration = isset($_POST['duration']) ? (int) $_POST['duration'] : 0;

    if ($chatId <= 0) {
        json_error('Не указан чат', 422);
    }
    if (!in_array($kind, ['image', 'video', 'voice', 'audio', 'video_note', 'file'], true)) {
        json_error('Недопустимый тип вложения', 422);
    }

    $member = require_chat_member($pdo, $chatId, $uid);
    $chat = chat_exists($pdo, $chatId);

    if (!can_post($chat, $member)) {
        json_error('В этом канале отправлять файлы могут только администраторы', 403);
    }

    if (!isset($_FILES['file'])) {
        json_error('Файл не передан', 400);
    }

    $saved = save_uploaded_file($_FILES['file'], $kind, MAX_UPLOAD_BYTES);

    $ins = $pdo->prepare(
        'INSERT INTO attachments (chat_id, uploader_id, media_kind, original_name, stored_name,
                                  mime_type, file_size, duration_sec, width, height, created_at)
         VALUES (:c, :u, :k, :n, :s, :m, :sz, :d, :w, :h, :dt)'
    );
    $ins->execute([
        ':c'  => $chatId,
        ':u'  => $uid,
        ':k'  => $kind,
        ':n'  => $saved['original'],
        ':s'  => $saved['stored_name'],
        ':m'  => $saved['mime'],
        ':sz' => $saved['size'],
        ':d'  => $duration > 0 ? $duration : null,
        ':w'  => $saved['width'],
        ':h'  => $saved['height'],
        ':dt' => date('Y-m-d H:i:s'),
    ]);

    $attId = (int) $pdo->lastInsertId();

    json_response([
        'ok' => true,
        'attachment' => [
            'id'       => $attId,
            'kind'     => $kind,
            'name'     => $saved['original'],
            'mime'     => $saved['mime'],
            'size'     => $saved['size'],
            'duration' => $duration > 0 ? $duration : null,
            'width'    => $saved['width'],
            'height'   => $saved['height'],
            'url'      => 'download.php?a=' . $attId,
        ],
    ]);
} catch (Throwable $e) {
    json_error('Ошибка загрузки: ' . $e->getMessage(), 500);
}
