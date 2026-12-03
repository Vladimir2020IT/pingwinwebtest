<?php
declare(strict_types=1);

require_once __DIR__ . '/db.php';

/**
 * ЗАЩИЩЁННАЯ ВЫДАЧА ФАЙЛОВ.
 *
 * download.php?a=ID             — вложение (проверка членства в чате)
 * download.php?avatar_user=ID   — аватар пользователя
 * download.php?avatar_chat=ID   — аватар группы/канала
 *
 * Поддерживает Range — перемотка видео и аудио.
 */

$pdo = get_db();

function mime_of(string $path): string
{
    if (function_exists('mime_content_type')) {
        $mime = @mime_content_type($path);
        if (is_string($mime) && $mime !== '') {
            return $mime;
        }
    }
    if (function_exists('finfo_open')) {
        $fi = finfo_open(FILEINFO_MIME_TYPE);
        if ($fi) {
            $mime = finfo_file($fi, $path);
            finfo_close($fi);
            if (is_string($mime) && $mime !== '') {
                return $mime;
            }
        }
    }
    return 'application/octet-stream';
}

function stream_file(string $path, string $mime, string $name, bool $inline): void
{
    if (!is_file($path)) {
        http_response_code(404);
        header('Content-Type: text/plain; charset=utf-8');
        echo 'Файл не найден';
        exit;
    }

    $size = (int) filesize($path);
    $start = 0;
    $end = $size - 1;

    header('Content-Type: ' . $mime);
    header('Accept-Ranges: bytes');
    header('X-Content-Type-Options: nosniff');
    header('Cache-Control: private, max-age=86400');

    $safe = preg_replace('/["\r\n]/', '_', $name !== '' ? $name : 'file');
    header(
        'Content-Disposition: ' . ($inline ? 'inline' : 'attachment')
        . '; filename="' . $safe . '"; filename*=UTF-8\'\'' . rawurlencode($safe)
    );

    if (isset($_SERVER['HTTP_RANGE']) && preg_match('/bytes=(\d*)-(\d*)/', (string) $_SERVER['HTTP_RANGE'], $m)) {
        if ($m[1] !== '') {
            $start = (int) $m[1];
        }
        if ($m[2] !== '') {
            $end = (int) $m[2];
        }
        if ($start > $end || $start >= $size) {
            http_response_code(416);
            header('Content-Range: bytes */' . $size);
            exit;
        }
        $end = min($end, $size - 1);
        http_response_code(206);
        header('Content-Range: bytes ' . $start . '-' . $end . '/' . $size);
        header('Content-Length: ' . ($end - $start + 1));
    } else {
        header('Content-Length: ' . $size);
    }

    $fp = fopen($path, 'rb');
    if ($fp === false) {
        http_response_code(500);
        exit;
    }
    fseek($fp, $start);
    $remaining = $end - $start + 1;

    while ($remaining > 0 && !feof($fp)) {
        $chunk = fread($fp, (int) min(262144, $remaining));
        if ($chunk === false || $chunk === '') {
            break;
        }
        echo $chunk;
        $remaining -= strlen($chunk);
    }
    fclose($fp);
    exit;
}

try {
    $me = require_auth($pdo);
    $uid = (int) $me['id'];

    /* --------------------------- аватар пользователя ---------------------- */
    if (isset($_GET['avatar_user'])) {
        $targetId = (int) $_GET['avatar_user'];
        $stmt = $pdo->prepare('SELECT avatar_file FROM users WHERE id = :id LIMIT 1');
        $stmt->execute([':id' => $targetId]);
        $file = $stmt->fetchColumn();

        if (!$file) {
            http_response_code(404);
            header('Content-Type: text/plain; charset=utf-8');
            echo 'Аватар не установлен';
            exit;
        }

        $path = AVATARS_DIR . '/' . basename((string) $file);
        stream_file($path, mime_of($path), 'avatar.jpg', true);
    }

    /* ----------------------------- аватар чата ---------------------------- */
    if (isset($_GET['avatar_chat'])) {
        $chatId = (int) $_GET['avatar_chat'];
        require_chat_member($pdo, $chatId, $uid);

        $stmt = $pdo->prepare('SELECT avatar_file FROM chats WHERE id = :id LIMIT 1');
        $stmt->execute([':id' => $chatId]);
        $file = $stmt->fetchColumn();

        if (!$file) {
            http_response_code(404);
            header('Content-Type: text/plain; charset=utf-8');
            echo 'Аватар не установлен';
            exit;
        }

        $path = AVATARS_DIR . '/' . basename((string) $file);
        stream_file($path, mime_of($path), 'group.jpg', true);
    }

    /* ------------------------------- вложение ----------------------------- */
    $attId = isset($_GET['a']) ? (int) $_GET['a'] : 0;
    if ($attId <= 0) {
        json_error('Не указан файл', 422);
    }

    $stmt = $pdo->prepare('SELECT * FROM attachments WHERE id = :id LIMIT 1');
    $stmt->execute([':id' => $attId]);
    $att = $stmt->fetch();

    if (!$att) {
        json_error('Файл не найден', 404);
    }

    require_chat_member($pdo, (int) $att['chat_id'], $uid);

    $path = UPLOADS_DIR . '/' . basename((string) $att['stored_name']);
    $inline = in_array($att['media_kind'], ['image', 'video', 'voice', 'audio', 'video_note'], true);

    stream_file($path, (string) $att['mime_type'], (string) $att['original_name'], $inline);
} catch (Throwable $e) {
    http_response_code(500);
    header('Content-Type: text/plain; charset=utf-8');
    echo 'Ошибка выдачи файла: ' . $e->getMessage();
}
