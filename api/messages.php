<?php
declare(strict_types=1);

require_once __DIR__ . '/db.php';

/**
 * СООБЩЕНИЯ.
 *
 * GET  messages.php?chat_id=N&after_id=M&limit=50
 * GET  messages.php?chat_id=N&before_id=M&limit=50
 * GET  messages.php?action=search&chat_id=N&q=...
 * GET  messages.php?action=typing&chat_id=N
 * POST messages.php                       {chat_id, body, attachment_id?, msg_type?, reply_to_id?}
 * POST messages.php?action=edit           {message_id, body}
 * POST messages.php?action=delete         {message_id, for_all}
 * POST messages.php?action=pin            {message_id, value}
 * POST messages.php?action=forward        {message_id, chat_id}
 * POST messages.php?action=react          {message_id, reaction}
 * POST messages.php?action=typing         {chat_id}
 * POST messages.php?action=read           {chat_id, message_id}
 */

setup_api_headers();

$pdo = get_db();
$me = require_auth($pdo, true);
$uid = (int) $me['id'];
$action = isset($_GET['action']) ? (string) $_GET['action'] : '';
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

/** Кто прочитал: учитываются только те, у кого включены отчёты о прочтении. */
function threshold_for(PDO $pdo, int $chatId, int $senderId): int
{
    $stmt = $pdo->prepare(
        'SELECT MIN(cm.last_read_message_id)
         FROM chat_members cm JOIN users u ON u.id = cm.user_id
         WHERE cm.chat_id = :c AND cm.user_id <> :s AND u.read_receipts = 1'
    );
    $stmt->execute([':c' => $chatId, ':s' => $senderId]);
    $value = $stmt->fetchColumn();
    return $value === null || $value === false ? 0 : (int) $value;
}

/** Собрать сообщения с реакциями. */
function build_messages(PDO $pdo, array $rows, int $myId): array
{
    $ids = array_map(static fn($r) => (int) $r['id'], $rows);
    $reactions = reactions_map($pdo, $ids, $myId);

    $out = [];
    foreach ($rows as $row) {
        $threshold = threshold_for($pdo, (int) $row['chat_id'], (int) $row['sender_id']);
        $out[] = message_payload($row, $myId, $threshold, $reactions[(int) $row['id']] ?? []);
    }
    return $out;
}

function fetch_message(PDO $pdo, int $id): ?array
{
    $stmt = $pdo->prepare(messages_select_sql() . ' WHERE m.id = :id LIMIT 1');
    $stmt->execute([':id' => $id]);
    $row = $stmt->fetch();
    return $row ?: null;
}

try {
    /* --------------------------------- чтение ----------------------------- */
    if ($method === 'GET' && $action === '') {
        $chatId = input_int('chat_id');
        if ($chatId <= 0) {
            json_error('Не указан чат', 422);
        }
        require_chat_member($pdo, $chatId, $uid);

        $limit = input_int('limit', 50);
        if ($limit <= 0 || $limit > 200) {
            $limit = 50;
        }

        $afterId = input_int('after_id', 0);
        $beforeId = input_int('before_id', 0);

        $hidden = ' AND m.id NOT IN (SELECT message_id FROM message_hidden WHERE user_id = :me) ';

        if ($beforeId > 0) {
            $sql = messages_select_sql()
                . ' WHERE m.chat_id = :c AND m.id < :b' . $hidden
                . ' ORDER BY m.id DESC LIMIT ' . $limit;
            $stmt = $pdo->prepare($sql);
            $stmt->execute([':c' => $chatId, ':b' => $beforeId, ':me' => $uid]);
            $rows = array_reverse($stmt->fetchAll());
        } else {
            $sql = messages_select_sql()
                . ' WHERE m.chat_id = :c AND m.id > :a' . $hidden
                . ' ORDER BY m.id ASC LIMIT ' . $limit;
            $stmt = $pdo->prepare($sql);
            $stmt->execute([':c' => $chatId, ':a' => $afterId, ':me' => $uid]);
            $rows = $stmt->fetchAll();
        }

        $messages = build_messages($pdo, $rows, $uid);
        $lastId = $messages ? (int) $messages[count($messages) - 1]['id'] : $afterId;

        json_response([
            'ok'       => true,
            'messages' => $messages,
            'last_id'  => $lastId,
            'more'     => count($rows) === $limit,
        ]);
    }

    /* ------------------------------ контекст ------------------------------ */
    if ($method === 'GET' && $action === 'context') {
        $chatId = input_int('chat_id');
        $messageId = input_int('message_id');
        require_chat_member($pdo, $chatId, $uid);

        $hide = ' AND m.id NOT IN (SELECT message_id FROM message_hidden WHERE user_id = :me) ';

        $sql = messages_select_sql()
            . ' WHERE m.chat_id = :c AND m.id <= :mid' . $hide
            . ' ORDER BY m.id DESC LIMIT 25';
        $stmt = $pdo->prepare($sql);
        $stmt->execute([':c' => $chatId, ':mid' => $messageId, ':me' => $uid]);
        $before = array_reverse($stmt->fetchAll());

        $sql2 = messages_select_sql()
            . ' WHERE m.chat_id = :c AND m.id > :mid' . $hide
            . ' ORDER BY m.id ASC LIMIT 25';
        $stmt2 = $pdo->prepare($sql2);
        $stmt2->execute([':c' => $chatId, ':mid' => $messageId, ':me' => $uid]);
        $after = $stmt2->fetchAll();

        $rows = array_merge($before, $after);
        json_response(['ok' => true, 'messages' => build_messages($pdo, $rows, $uid)]);
    }

    /* -------------------------------- поиск ------------------------------- */
    if ($method === 'GET' && $action === 'search') {
        $chatId = input_int('chat_id');
        $q = trim((string) ($_GET['q'] ?? ''));
        if (mb_strlen($q) < 2) {
            json_response(['ok' => true, 'messages' => []]);
        }
        require_chat_member($pdo, $chatId, $uid);

        $sql = messages_select_sql()
            . ' WHERE m.chat_id = :c AND m.body LIKE :q AND m.deleted_at IS NULL'
            . ' AND m.id NOT IN (SELECT message_id FROM message_hidden WHERE user_id = :me)'
            . ' ORDER BY m.id DESC LIMIT 50';
        $stmt = $pdo->prepare($sql);
        $stmt->execute([':c' => $chatId, ':q' => '%' . $q . '%', ':me' => $uid]);

        json_response(['ok' => true, 'messages' => build_messages($pdo, $stmt->fetchAll(), $uid)]);
    }

    /* -------------------------------- печатает ---------------------------- */
    if ($method === 'GET' && $action === 'typing') {
        $chatId = input_int('chat_id');
        require_chat_member($pdo, $chatId, $uid);

        $since = date('Y-m-d H:i:s', time() - 6);
        $stmt = $pdo->prepare(
            'SELECT u.nickname FROM typing t JOIN users u ON u.id = t.user_id
             WHERE t.chat_id = :c AND t.user_id <> :me AND t.updated_at > :since'
        );
        $stmt->execute([':c' => $chatId, ':me' => $uid, ':since' => $since]);

        json_response(['ok' => true, 'typing' => array_column($stmt->fetchAll(), 'nickname')]);
    }

    if ($method !== 'POST') {
        json_error('Метод не поддерживается', 405);
    }

    /* ------------------------------- печатает ----------------------------- */
    if ($action === 'typing') {
        $chatId = input_int('chat_id');
        require_chat_member($pdo, $chatId, $uid);

        $now = date('Y-m-d H:i:s');
        $check = $pdo->prepare('SELECT 1 FROM typing WHERE chat_id = :c AND user_id = :u');
        $check->execute([':c' => $chatId, ':u' => $uid]);

        if ($check->fetch()) {
            $upd = $pdo->prepare('UPDATE typing SET updated_at = :t WHERE chat_id = :c AND user_id = :u');
            $upd->execute([':t' => $now, ':c' => $chatId, ':u' => $uid]);
        } else {
            $ins = $pdo->prepare('INSERT INTO typing (chat_id, user_id, updated_at) VALUES (:c, :u, :t)');
            $ins->execute([':c' => $chatId, ':u' => $uid, ':t' => $now]);
        }
        json_response(['ok' => true]);
    }

    /* -------------------------------- прочитано --------------------------- */
    if ($action === 'read') {
        $chatId = input_int('chat_id');
        $messageId = input_int('message_id');
        require_chat_member($pdo, $chatId, $uid);

        if ($messageId > 0) {
            $upd = $pdo->prepare(
                'UPDATE chat_members SET last_read_message_id = :m
                 WHERE chat_id = :c AND user_id = :u AND last_read_message_id < :m2'
            );
            $upd->execute([':m' => $messageId, ':c' => $chatId, ':u' => $uid, ':m2' => $messageId]);
        }
        json_response(['ok' => true]);
    }

    /* -------------------------------- отправка ---------------------------- */
    if ($action === '' || $action === 'send') {
        $chatId = input_int('chat_id');
        if ($chatId <= 0) {
            json_error('Не указан чат', 422);
        }

        $member = require_chat_member($pdo, $chatId, $uid);
        $chat = chat_exists($pdo, $chatId);

        if (!can_post($chat, $member)) {
            json_error('В этом канале писать могут только администраторы', 403);
        }

        $body = trim(input_str('body'));
        if (mb_strlen($body) > 8000) {
            json_error('Сообщение слишком длинное (максимум 8000 символов)', 422);
        }

        $attachmentId = input_int('attachment_id');
        $replyToId = input_int('reply_to_id');
        $msgType = 'text';
        $attachment = null;

        if ($attachmentId > 0) {
            $stmt = $pdo->prepare('SELECT * FROM attachments WHERE id = :id AND chat_id = :c LIMIT 1');
            $stmt->execute([':id' => $attachmentId, ':c' => $chatId]);
            $attachment = $stmt->fetch();
            if (!$attachment) {
                json_error('Вложение не найдено в этом чате', 404);
            }
            $msgType = $attachment['media_kind'];
        } elseif ($body === '') {
            json_error('Пустое сообщение', 422);
        }

        if ($replyToId > 0) {
            $check = $pdo->prepare('SELECT 1 FROM messages WHERE id = :id AND chat_id = :c');
            $check->execute([':id' => $replyToId, ':c' => $chatId]);
            if (!$check->fetch()) {
                $replyToId = 0;
            }
        }

        $ins = $pdo->prepare(
            'INSERT INTO messages (chat_id, sender_id, msg_type, body, attachment_id, reply_to_id, created_at)
             VALUES (:c, :s, :t, :b, :a, :r, :d)'
        );
        $ins->execute([
            ':c' => $chatId,
            ':s' => $uid,
            ':t' => $msgType,
            ':b' => $body !== '' ? $body : null,
            ':a' => $attachment ? (int) $attachment['id'] : null,
            ':r' => $replyToId > 0 ? $replyToId : null,
            ':d' => date('Y-m-d H:i:s'),
        ]);
        $newId = (int) $pdo->lastInsertId();

        $upd = $pdo->prepare('UPDATE chats SET updated_at = :u WHERE id = :id');
        $upd->execute([':u' => date('Y-m-d H:i:s'), ':id' => $chatId]);

        $mark = $pdo->prepare(
            'UPDATE chat_members SET last_read_message_id = :m
             WHERE chat_id = :c AND user_id = :u AND last_read_message_id < :m2'
        );
        $mark->execute([':m' => $newId, ':c' => $chatId, ':u' => $uid, ':m2' => $newId]);

        $del = $pdo->prepare('DELETE FROM typing WHERE chat_id = :c AND user_id = :u');
        $del->execute([':c' => $chatId, ':u' => $uid]);

        $row = fetch_message($pdo, $newId);
        json_response([
            'ok' => true,
            'message' => message_payload($row, $uid, threshold_for($pdo, $chatId, $uid), []),
        ]);
    }

    /* -------------------------------- правка ------------------------------ */
    if ($action === 'edit') {
        $messageId = input_int('message_id');
        $body = trim(input_str('body'));

        $row = fetch_message($pdo, $messageId);
        if (!$row) {
            json_error('Сообщение не найдено', 404);
        }
        if ((int) $row['sender_id'] !== $uid) {
            json_error('Можно править только свои сообщения', 403);
        }
        if ($row['msg_type'] !== 'text') {
            json_error('Подписи к медиа пока не редактируются', 422);
        }
        if ($body === '' || mb_strlen($body) > 8000) {
            json_error('Некорректный текст', 422);
        }

        $upd = $pdo->prepare('UPDATE messages SET body = :b, edited_at = :e WHERE id = :id');
        $upd->execute([':b' => $body, ':e' => date('Y-m-d H:i:s'), ':id' => $messageId]);

        $fresh = fetch_message($pdo, $messageId);
        json_response([
            'ok' => true,
            'message' => message_payload($fresh, $uid, threshold_for($pdo, (int) $fresh['chat_id'], $uid), []),
        ]);
    }

    /* -------------------------------- удаление ---------------------------- */
    if ($action === 'delete') {
        $messageId = input_int('message_id');
        $forAll = input_int('for_all', 0) === 1;

        $row = fetch_message($pdo, $messageId);
        if (!$row) {
            json_error('Сообщение не найдено', 404);
        }

        require_chat_member($pdo, (int) $row['chat_id'], $uid);

        if (!$forAll) {
            $ins = $pdo->prepare('INSERT INTO message_hidden (message_id, user_id) VALUES (:m, :u)');
            try {
                $ins->execute([':m' => $messageId, ':u' => $uid]);
            } catch (Throwable $e) {
                // уже скрыто
            }
            json_response(['ok' => true, 'scope' => 'me']);
        }

        $chat = chat_exists($pdo, (int) $row['chat_id']);
        $member = require_chat_member($pdo, (int) $row['chat_id'], $uid);
        $isOwner = in_array($member['role'], ['owner', 'admin'], true);
        if ((int) $row['sender_id'] !== $uid && !$isOwner) {
            json_error('Недостаточно прав', 403);
        }

        $upd = $pdo->prepare('UPDATE messages SET deleted_at = :d, body = NULL WHERE id = :id');
        $upd->execute([':d' => date('Y-m-d H:i:s'), ':id' => $messageId]);

        $clear = $pdo->prepare('UPDATE chats SET pinned_message_id = NULL WHERE id = :id AND pinned_message_id = :m');
        $clear->execute([':id' => (int) $row['chat_id'], ':m' => $messageId]);

        json_response(['ok' => true, 'scope' => 'all']);
    }

    /* -------------------------------- закрепление ------------------------- */
    if ($action === 'pin') {
        $messageId = input_int('message_id');
        $value = input_int('value', 1) === 1;

        $row = fetch_message($pdo, $messageId);
        if (!$row) {
            json_error('Сообщение не найдено', 404);
        }

        $chat = chat_exists($pdo, (int) $row['chat_id']);
        $member = require_chat_member($pdo, (int) $row['chat_id'], $uid);

        if ($chat['type'] !== 'saved' && !in_array($member['role'], ['owner', 'admin'], true)) {
            json_error('Закреплять может владелец или админ', 403);
        }

        if ($value) {
            $reset = $pdo->prepare('UPDATE messages SET is_pinned = 0 WHERE chat_id = :c AND is_pinned = 1');
            $reset->execute([':c' => (int) $row['chat_id']]);

            $set = $pdo->prepare('UPDATE messages SET is_pinned = 1 WHERE id = :id');
            $set->execute([':id' => $messageId]);

            $upd = $pdo->prepare('UPDATE chats SET pinned_message_id = :m WHERE id = :c');
            $upd->execute([':m' => $messageId, ':c' => (int) $row['chat_id']]);
        } else {
            $set = $pdo->prepare('UPDATE messages SET is_pinned = 0 WHERE id = :id');
            $set->execute([':id' => $messageId]);

            $upd = $pdo->prepare('UPDATE chats SET pinned_message_id = NULL WHERE id = :c AND pinned_message_id = :m');
            $upd->execute([':c' => (int) $row['chat_id'], ':m' => $messageId]);
        }

        json_response(['ok' => true, 'pinned' => $value]);
    }

    /* -------------------------------- пересылка --------------------------- */
    if ($action === 'forward') {
        $messageId = input_int('message_id');
        $targetId = input_int('chat_id');

        $row = fetch_message($pdo, $messageId);
        if (!$row) {
            json_error('Сообщение не найдено', 404);
        }

        require_chat_member($pdo, (int) $row['chat_id'], $uid);

        $targetMember = require_chat_member($pdo, $targetId, $uid);
        $targetChat = chat_exists($pdo, $targetId);

        if (!can_post($targetChat, $targetMember)) {
            json_error('В этот канал писать нельзя', 403);
        }

        $newAttachmentId = null;
        if (!empty($row['attachment_id'])) {
            $att = $pdo->prepare('SELECT * FROM attachments WHERE id = :id LIMIT 1');
            $att->execute([':id' => (int) $row['attachment_id']]);
            $a = $att->fetch();

            if ($a) {
                $srcPath = UPLOADS_DIR . '/' . basename((string) $a['stored_name']);
                $ext = pathinfo((string) $a['stored_name'], PATHINFO_EXTENSION);
                $stored = date('Ymd') . '_' . bin2hex(random_bytes(12)) . ($ext ? '.' . $ext : '.bin');
                if (@copy($srcPath, UPLOADS_DIR . '/' . $stored)) {
                    $insAtt = $pdo->prepare(
                        'INSERT INTO attachments (chat_id, uploader_id, media_kind, original_name, stored_name,
                                                  mime_type, file_size, duration_sec, width, height, created_at)
                         VALUES (:c, :u, :k, :n, :s, :m, :sz, :d, :w, :h, :dt)'
                    );
                    $insAtt->execute([
                        ':c' => $targetId,
                        ':u' => $uid,
                        ':k' => $a['media_kind'],
                        ':n' => $a['original_name'],
                        ':s' => $stored,
                        ':m' => $a['mime_type'],
                        ':sz' => (int) $a['file_size'],
                        ':d' => $a['duration_sec'] !== null ? (int) $a['duration_sec'] : null,
                        ':w' => $a['width'] !== null ? (int) $a['width'] : null,
                        ':h' => $a['height'] !== null ? (int) $a['height'] : null,
                        ':dt' => date('Y-m-d H:i:s'),
                    ]);
                    $newAttachmentId = (int) $pdo->lastInsertId();
                }
            }
        }

        $ins = $pdo->prepare(
            'INSERT INTO messages (chat_id, sender_id, msg_type, body, attachment_id,
                                   forwarded_from_chat_id, forwarded_from_user_id, created_at)
             VALUES (:c, :s, :t, :b, :a, :fc, :fu, :d)'
        );
        $ins->execute([
            ':c' => $targetId,
            ':s' => $uid,
            ':t' => $row['msg_type'],
            ':b' => $row['body'],
            ':a' => $newAttachmentId,
            ':fc' => (int) $row['chat_id'],
            ':fu' => (int) $row['sender_id'],
            ':d' => date('Y-m-d H:i:s'),
        ]);
        $newId = (int) $pdo->lastInsertId();

        $upd = $pdo->prepare('UPDATE chats SET updated_at = :u WHERE id = :id');
        $upd->execute([':u' => date('Y-m-d H:i:s'), ':id' => $targetId]);

        $fresh = fetch_message($pdo, $newId);
        json_response([
            'ok' => true,
            'message' => message_payload($fresh, $uid, threshold_for($pdo, $targetId, $uid), []),
            'chat_id' => $targetId,
        ]);
    }

    /* -------------------------------- реакция ----------------------------- */
    if ($action === 'react') {
        $messageId = input_int('message_id');
        $reaction = mb_substr(trim(input_str('reaction')), 0, 8);

        $row = fetch_message($pdo, $messageId);
        if (!$row) {
            json_error('Сообщение не найдено', 404);
        }
        require_chat_member($pdo, (int) $row['chat_id'], $uid);

        if ($reaction === '') {
            $del = $pdo->prepare('DELETE FROM message_reactions WHERE message_id = :m AND user_id = :u');
            $del->execute([':m' => $messageId, ':u' => $uid]);
        } else {
            $check = $pdo->prepare('SELECT reaction FROM message_reactions WHERE message_id = :m AND user_id = :u');
            $check->execute([':m' => $messageId, ':u' => $uid]);
            $current = $check->fetchColumn();

            if ($current === $reaction) {
                $del = $pdo->prepare('DELETE FROM message_reactions WHERE message_id = :m AND user_id = :u');
                $del->execute([':m' => $messageId, ':u' => $uid]);
            } elseif ($current !== false) {
                $upd = $pdo->prepare('UPDATE message_reactions SET reaction = :r WHERE message_id = :m AND user_id = :u');
                $upd->execute([':r' => $reaction, ':m' => $messageId, ':u' => $uid]);
            } else {
                $ins = $pdo->prepare(
                    'INSERT INTO message_reactions (message_id, user_id, reaction, created_at) VALUES (:m, :u, :r, :d)'
                );
                $ins->execute([':m' => $messageId, ':u' => $uid, ':r' => $reaction, ':d' => date('Y-m-d H:i:s')]);
            }
        }

        $reactions = reactions_map($pdo, [$messageId], $uid);
        json_response(['ok' => true, 'reactions' => $reactions[$messageId] ?? []]);
    }

    json_error('Неизвестное действие: ' . $action, 404);
} catch (Throwable $e) {
    json_error('Ошибка сервера: ' . $e->getMessage(), 500);
}
