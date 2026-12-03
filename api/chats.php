<?php
declare(strict_types=1);

require_once __DIR__ . '/db.php';

/**
 * ЧАТЫ, ГРУППЫ, КАНАЛЫ.
 *
 * GET  chats.php?folder=all|personal|groups|channels|archived
 * GET  chats.php?action=info&chat_id=N
 * GET  chats.php?action=members&chat_id=N
 * GET  chats.php?action=invite&chat_id=N
 * GET  chats.php?action=search&q=...
 * POST chats.php?action=create_direct|create_group|create_channel  {...}
 * POST chats.php?action=add_member|remove_member|set_role|leave|rename|set_description|set_avatar
 * POST chats.php?action=pin_chat|mute_chat|archive_chat|mark_read|join
 */

setup_api_headers();

$pdo = get_db();
$me = require_auth($pdo, true);
$uid = (int) $me['id'];
$action = isset($_GET['action']) ? (string) $_GET['action'] : '';
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

/** Карточка чата для списка/шапки. */
function chat_payload(PDO $pdo, array $chat, int $myId, array $member): array
{
    $chatId = (int) $chat['id'];

    $title = $chat['title'];
    $avatar = !empty($chat['avatar_file']) ? 'download.php?avatar_chat=' . $chatId : null;
    $peer = null;

    if ($chat['type'] === 'direct') {
        $stmt = $pdo->prepare(
            'SELECT u.* FROM chat_members cm JOIN users u ON u.id = cm.user_id
             WHERE cm.chat_id = :c AND cm.user_id <> :me LIMIT 1'
        );
        $stmt->execute([':c' => $chatId, ':me' => $myId]);
        $peerRow = $stmt->fetch();
        if ($peerRow) {
            $peer = public_user_short($peerRow);
            $title = $peerRow['nickname'];
            $avatar = !empty($peerRow['avatar_file'])
                ? 'download.php?avatar_user=' . (int) $peerRow['id']
                : null;
        } else {
            $title = 'Личный чат';
        }
    } elseif ($chat['type'] === 'saved') {
        $title = 'Избранное';
    }

    $count = $pdo->prepare('SELECT COUNT(*) FROM chat_members WHERE chat_id = :c');
    $count->execute([':c' => $chatId]);
    $members = (int) $count->fetchColumn();

    $lastStmt = $pdo->prepare(
        'SELECT m.id, m.body, m.msg_type, m.created_at, m.sender_id, m.deleted_at,
                u.nickname AS sender_nickname
         FROM messages m JOIN users u ON u.id = m.sender_id
         WHERE m.chat_id = :c
           AND m.id NOT IN (SELECT message_id FROM message_hidden WHERE user_id = :me)
         ORDER BY m.id DESC LIMIT 1'
    );
    $lastStmt->execute([':c' => $chatId, ':me' => $myId]);
    $lastRow = $lastStmt->fetch();

    $last = null;
    if ($lastRow) {
        $last = [
            'id'       => (int) $lastRow['id'],
            'body'     => $lastRow['deleted_at'] ? 'Сообщение удалено' : $lastRow['body'],
            'type'     => $lastRow['deleted_at'] ? 'system' : $lastRow['msg_type'],
            'created_at' => $lastRow['created_at'],
            'mine'     => (int) $lastRow['sender_id'] === $myId,
            'sender'   => $lastRow['sender_nickname'],
        ];
    }

    $unreadStmt = $pdo->prepare(
        'SELECT COUNT(*) FROM messages
         WHERE chat_id = :c AND id > :lr AND sender_id <> :me AND deleted_at IS NULL'
    );
    $unreadStmt->execute([':c' => $chatId, ':lr' => (int) $member['last_read_message_id'], ':me' => $myId]);
    $unread = (int) $unreadStmt->fetchColumn();

    return [
        'id'         => $chatId,
        'type'       => $chat['type'],
        'title'      => $title,
        'description' => $chat['description'],
        'avatar'     => $avatar,
        'peer'       => $peer,
        'members'    => $members,
        'role'       => $member['role'],
        'unread'     => $unread,
        'muted'      => (int) $member['is_muted'] === 1,
        'pinned'     => (int) $member['is_pinned'] === 1,
        'archived'   => (int) $member['is_archived'] === 1,
        'last_read'  => (int) $member['last_read_message_id'],
        'pinned_message_id' => $chat['pinned_message_id'] !== null ? (int) $chat['pinned_message_id'] : null,
        'can_post'   => can_post($chat, $member),
        'invite'     => $chat['invite_code'],
        'updated_at' => $chat['updated_at'],
        'last_message' => $last,
    ];
}

function make_invite(): string
{
    return substr(bin2hex(random_bytes(8)), 0, 12);
}

try {
    /* ------------------------------- список ------------------------------- */
    if ($method === 'GET' && ($action === '' || $action === 'list')) {
        $folder = isset($_GET['folder']) ? (string) $_GET['folder'] : 'all';

        $stmt = $pdo->prepare(
            'SELECT c.*, cm.role, cm.last_read_message_id, cm.is_pinned, cm.is_muted, cm.is_archived
             FROM chats c JOIN chat_members cm ON cm.chat_id = c.id AND cm.user_id = :u
             ORDER BY c.updated_at DESC LIMIT 200'
        );
        $stmt->execute([':u' => $uid]);

        $chats = [];
        foreach ($stmt->fetchAll() as $row) {
            $member = [
                'role' => $row['role'],
                'last_read_message_id' => $row['last_read_message_id'],
                'is_pinned' => $row['is_pinned'],
                'is_muted' => $row['is_muted'],
                'is_archived' => $row['is_archived'],
            ];

            if ($folder === 'archived' && (int) $row['is_archived'] !== 1) {
                continue;
            }
            if ($folder !== 'archived' && (int) $row['is_archived'] === 1) {
                continue;
            }
            if ($folder === 'personal' && !in_array($row['type'], ['direct', 'saved'], true)) {
                continue;
            }
            if ($folder === 'groups' && $row['type'] !== 'group') {
                continue;
            }
            if ($folder === 'channels' && $row['type'] !== 'channel') {
                continue;
            }

            $chats[] = chat_payload($pdo, $row, $uid, $member);
        }

        usort($chats, static function ($a, $b) {
            if ($a['pinned'] !== $b['pinned']) {
                return $a['pinned'] ? -1 : 1;
            }
            $at = $a['last_message'] ? strtotime($a['last_message']['created_at']) : 0;
            $bt = $b['last_message'] ? strtotime($b['last_message']['created_at']) : 0;
            return $bt <=> $at;
        });

        json_response(['ok' => true, 'chats' => $chats]);
    }

    /* -------------------------------- карточка ---------------------------- */
    if ($method === 'GET' && $action === 'info') {
        $chatId = input_int('chat_id');
        $member = require_chat_member($pdo, $chatId, $uid);
        $chat = chat_exists($pdo, $chatId);
        json_response(['ok' => true, 'chat' => chat_payload($pdo, $chat, $uid, $member)]);
    }

    /* ------------------------------- участники ---------------------------- */
    if ($method === 'GET' && $action === 'members') {
        $chatId = input_int('chat_id');
        require_chat_member($pdo, $chatId, $uid);

        $stmt = $pdo->prepare(
            "SELECT u.*, cm.role FROM chat_members cm JOIN users u ON u.id = cm.user_id
             WHERE cm.chat_id = :c
             ORDER BY CASE cm.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, u.nickname"
        );
        $stmt->execute([':c' => $chatId]);

        $members = [];
        foreach ($stmt->fetchAll() as $row) {
            // телефон и код слота участникам не показываем
            $user = public_user_short($row);
            $user['role'] = $row['role'];
            $members[] = $user;
        }
        json_response(['ok' => true, 'members' => $members]);
    }

    /* -------------------------------- инвайт ------------------------------ */
    if ($method === 'GET' && $action === 'invite') {
        $chatId = input_int('chat_id');
        $member = require_chat_member($pdo, $chatId, $uid);
        $chat = chat_exists($pdo, $chatId);

        if (!in_array($member['role'], ['owner', 'admin'], true)) {
            json_error('Недостаточно прав', 403);
        }
        if (empty($chat['invite_code'])) {
            $code = make_invite();
            $upd = $pdo->prepare('UPDATE chats SET invite_code = :c WHERE id = :id');
            $upd->execute([':c' => $code, ':id' => $chatId]);
            $chat['invite_code'] = $code;
        }
        json_response(['ok' => true, 'invite' => $chat['invite_code'], 'link' => app_url() . '/?join=' . $chat['invite_code']]);
    }

    /* ------------------------------ глобальный поиск ---------------------- */
    if ($method === 'GET' && $action === 'search') {
        $q = trim((string) ($_GET['q'] ?? ''));
        if (mb_strlen($q) < 2) {
            json_response(['ok' => true, 'chats' => [], 'users' => []]);
        }
        $like = '%' . $q . '%';

        $stmt = $pdo->prepare(
            'SELECT c.*, cm.role, cm.last_read_message_id, cm.is_pinned, cm.is_muted, cm.is_archived
             FROM chats c JOIN chat_members cm ON cm.chat_id = c.id AND cm.user_id = :u
             WHERE c.title LIKE :q LIMIT 20'
        );
        $stmt->execute([':u' => $uid, ':q' => $like]);

        $chats = [];
        foreach ($stmt->fetchAll() as $row) {
            $chats[] = chat_payload($pdo, $row, $uid, [
                'role' => $row['role'],
                'last_read_message_id' => $row['last_read_message_id'],
                'is_pinned' => $row['is_pinned'],
                'is_muted' => $row['is_muted'],
                'is_archived' => $row['is_archived'],
            ]);
        }

        $usersStmt = $pdo->prepare(
            'SELECT * FROM users WHERE is_activated = 1 AND id <> :me
             AND (nickname LIKE :q OR username LIKE :q2 OR phone LIKE :q3)
             LIMIT 20'
        );
        $usersStmt->execute([':me' => $uid, ':q' => $like, ':q2' => $like, ':q3' => $like]);

        $users = [];
        foreach ($usersStmt->fetchAll() as $row) {
            $users[] = public_user_short($row);
        }

        json_response(['ok' => true, 'chats' => $chats, 'users' => $users]);
    }

    if ($method !== 'POST') {
        json_error('Метод не поддерживается', 405);
    }

    /* ---------------------------- личный диалог --------------------------- */
    if ($action === 'create_direct') {
        $peerId = input_int('user_id');
        if ($peerId <= 0 || $peerId === $uid) {
            json_error('Некорректный собеседник', 422);
        }
        $check = $pdo->prepare('SELECT id FROM users WHERE id = :id AND is_activated = 1 LIMIT 1');
        $check->execute([':id' => $peerId]);
        if (!$check->fetch()) {
            json_error('Пользователь не найден', 404);
        }

        $existing = $pdo->prepare(
            "SELECT c.id FROM chats c
             JOIN chat_members a ON a.chat_id = c.id AND a.user_id = :me
             JOIN chat_members b ON b.chat_id = c.id AND b.user_id = :peer
             WHERE c.type = 'direct' LIMIT 1"
        );
        $existing->execute([':me' => $uid, ':peer' => $peerId]);
        $found = $existing->fetch();

        if ($found) {
            $chatId = (int) $found['id'];
            $member = require_chat_member($pdo, $chatId, $uid);
            json_response(['ok' => true, 'chat' => chat_payload($pdo, chat_exists($pdo, $chatId), $uid, $member), 'created' => false]);
        }

        $pdo->beginTransaction();
        $ins = $pdo->prepare("INSERT INTO chats (type, created_by) VALUES ('direct', :u)");
        $ins->execute([':u' => $uid]);
        $chatId = (int) $pdo->lastInsertId();

        $add = $pdo->prepare("INSERT INTO chat_members (chat_id, user_id, role) VALUES (:c, :u, 'member')");
        $add->execute([':c' => $chatId, ':u' => $uid]);
        $add->execute([':c' => $chatId, ':u' => $peerId]);
        $pdo->commit();

        $member = require_chat_member($pdo, $chatId, $uid);
        json_response(['ok' => true, 'chat' => chat_payload($pdo, chat_exists($pdo, $chatId), $uid, $member), 'created' => true]);
    }

    /* ------------------------- группа / канал ----------------------------- */
    if ($action === 'create_group' || $action === 'create_channel') {
        $isChannel = $action === 'create_channel';
        $title = sanitize_text(input_str('title'), 64);
        if (mb_strlen($title) < 2) {
            json_error('Название слишком короткое', 422);
        }

        $data = get_json_input();
        $ids = isset($data['member_ids']) && is_array($data['member_ids']) ? $data['member_ids'] : [];

        $members = [];
        foreach ($ids as $raw) {
            $id = (int) $raw;
            if ($id > 0 && $id !== $uid) {
                $members[$id] = true;
            }
        }
        $members = array_keys($members);

        $pdo->beginTransaction();
        $type = $isChannel ? 'channel' : 'group';
        $ins = $pdo->prepare(
            'INSERT INTO chats (type, title, description, invite_code, created_by)
             VALUES (:t, :title, :descr, :inv, :u)'
        );
        $ins->execute([
            ':t'     => $type,
            ':title' => $title,
            ':descr' => sanitize_text(input_str('description'), 190) ?: null,
            ':inv'   => make_invite(),
            ':u'     => $uid,
        ]);
        $chatId = (int) $pdo->lastInsertId();

        $add = $pdo->prepare('INSERT INTO chat_members (chat_id, user_id, role) VALUES (:c, :u, :r)');
        $add->execute([':c' => $chatId, ':u' => $uid, ':r' => 'owner']);

        $valid = $pdo->prepare('SELECT id FROM users WHERE id = :id AND is_activated = 1 LIMIT 1');
        foreach ($members as $mid) {
            $valid->execute([':id' => $mid]);
            if ($valid->fetch()) {
                $add->execute([':c' => $chatId, ':u' => $mid, ':r' => 'member']);
            }
        }

        $sys = $pdo->prepare(
            "INSERT INTO messages (chat_id, sender_id, msg_type, body) VALUES (:c, :u, 'system', :b)"
        );
        $sys->execute([
            ':c' => $chatId,
            ':u' => $uid,
            ':b' => ($isChannel ? 'Канал «' : 'Группа «') . $title . '» создан(а)',
        ]);

        $pdo->commit();

        $member = require_chat_member($pdo, $chatId, $uid);
        json_response([
            'ok' => true,
            'chat' => chat_payload($pdo, chat_exists($pdo, $chatId), $uid, $member),
            'created' => true,
        ]);
    }

    /* ------------------------------ участники ----------------------------- */
    if ($action === 'add_member') {
        $chatId = input_int('chat_id');
        $newId = input_int('user_id');

        $member = require_chat_member($pdo, $chatId, $uid);
        $chat = chat_exists($pdo, $chatId);

        if ($chat['type'] === 'direct') {
            json_error('В личный чат нельзя добавлять участников', 422);
        }
        if (!in_array($member['role'], ['owner', 'admin'], true)) {
            json_error('Недостаточно прав', 403);
        }

        $exists = $pdo->prepare('SELECT 1 FROM chat_members WHERE chat_id = :c AND user_id = :u');
        $exists->execute([':c' => $chatId, ':u' => $newId]);
        if ($exists->fetch()) {
            json_error('Пользователь уже в чате', 409);
        }

        $add = $pdo->prepare("INSERT INTO chat_members (chat_id, user_id, role) VALUES (:c, :u, 'member')");
        $add->execute([':c' => $chatId, ':u' => $newId]);
        json_response(['ok' => true]);
    }

    if ($action === 'remove_member') {
        $chatId = input_int('chat_id');
        $target = input_int('user_id');

        $member = require_chat_member($pdo, $chatId, $uid);
        $chat = chat_exists($pdo, $chatId);

        if (!in_array($member['role'], ['owner', 'admin'], true)) {
            json_error('Недостаточно прав', 403);
        }
        if ((int) $chat['created_by'] === $target) {
            json_error('Нельзя удалить владельца', 403);
        }

        $del = $pdo->prepare('DELETE FROM chat_members WHERE chat_id = :c AND user_id = :u');
        $del->execute([':c' => $chatId, ':u' => $target]);
        json_response(['ok' => true]);
    }

    if ($action === 'set_role') {
        $chatId = input_int('chat_id');
        $target = input_int('user_id');
        $role = input_str('role', 'member');

        $member = require_chat_member($pdo, $chatId, $uid);
        $chat = chat_exists($pdo, $chatId);

        if ((int) $chat['created_by'] !== $uid) {
            json_error('Только владелец меняет роли', 403);
        }
        if (!in_array($role, ['admin', 'member'], true)) {
            json_error('Некорректная роль', 422);
        }

        $upd = $pdo->prepare('UPDATE chat_members SET role = :r WHERE chat_id = :c AND user_id = :u');
        $upd->execute([':r' => $role, ':c' => $chatId, ':u' => $target]);
        json_response(['ok' => true]);
    }

    if ($action === 'leave') {
        $chatId = input_int('chat_id');
        $member = require_chat_member($pdo, $chatId, $uid);

        $del = $pdo->prepare('DELETE FROM chat_members WHERE chat_id = :c AND user_id = :u');
        $del->execute([':c' => $chatId, ':u' => $uid]);

        // если владелец ушёл — передаём владение первому участнику
        if ($member['role'] === 'owner') {
            $next = $pdo->prepare('SELECT user_id FROM chat_members WHERE chat_id = :c ORDER BY joined_at LIMIT 1');
            $next->execute([':c' => $chatId]);
            $nextId = $next->fetchColumn();
            if ($nextId) {
                $up = $pdo->prepare("UPDATE chat_members SET role = 'owner' WHERE chat_id = :c AND user_id = :u");
                $up->execute([':c' => $chatId, ':u' => (int) $nextId]);
                $up2 = $pdo->prepare('UPDATE chats SET created_by = :u WHERE id = :c');
                $up2->execute([':u' => (int) $nextId, ':c' => $chatId]);
            }
        }

        json_response(['ok' => true]);
    }

    /* ------------------------------ оформление ---------------------------- */
    if ($action === 'rename') {
        $chatId = input_int('chat_id');
        $title = sanitize_text(input_str('title'), 64);
        $member = require_chat_member($pdo, $chatId, $uid);
        $chat = chat_exists($pdo, $chatId);

        if ($chat['type'] === 'direct' || $chat['type'] === 'saved') {
            json_error('Здесь переименование недоступно', 422);
        }
        if (!in_array($member['role'], ['owner', 'admin'], true)) {
            json_error('Недостаточно прав', 403);
        }
        if (mb_strlen($title) < 2) {
            json_error('Слишком короткое название', 422);
        }

        $upd = $pdo->prepare('UPDATE chats SET title = :t, updated_at = :u WHERE id = :id');
        $upd->execute([':t' => $title, ':u' => date('Y-m-d H:i:s'), ':id' => $chatId]);
        json_response(['ok' => true, 'title' => $title]);
    }

    if ($action === 'set_description') {
        $chatId = input_int('chat_id');
        $member = require_chat_member($pdo, $chatId, $uid);
        $chat = chat_exists($pdo, $chatId);

        if (!in_array($member['role'], ['owner', 'admin'], true)) {
            json_error('Недостаточно прав', 403);
        }

        $descr = mb_substr(trim((string) input_str('description')), 0, 190);
        $upd = $pdo->prepare('UPDATE chats SET description = :d, updated_at = :u WHERE id = :id');
        $upd->execute([':d' => $descr !== '' ? $descr : null, ':u' => date('Y-m-d H:i:s'), ':id' => $chatId]);
        json_response(['ok' => true, 'description' => $descr]);
    }

    if ($action === 'set_avatar') {
        $chatId = input_int('chat_id');
        $member = require_chat_member($pdo, $chatId, $uid);
        $chat = chat_exists($pdo, $chatId);

        if (!in_array($member['role'], ['owner', 'admin'], true)) {
            json_error('Недостаточно прав', 403);
        }
        if (!isset($_FILES['file'])) {
            json_error('Файл не передан', 400);
        }

        $saved = save_uploaded_file($_FILES['file'], 'avatar', MAX_AVATAR_BYTES);
        $upd = $pdo->prepare('UPDATE chats SET avatar_file = :f, updated_at = :u WHERE id = :id');
        $upd->execute([':f' => $saved['stored_name'], ':u' => date('Y-m-d H:i:s'), ':id' => $chatId]);

        json_response(['ok' => true, 'avatar' => 'download.php?avatar_chat=' . $chatId]);
    }

    /* --------------------------- настройки чата --------------------------- */
    if (in_array($action, ['pin_chat', 'mute_chat', 'archive_chat'], true)) {
        $chatId = input_int('chat_id');
        require_chat_member($pdo, $chatId, $uid);
        $value = input_int('value', 1) ? 1 : 0;

        $column = [
            'pin_chat'     => 'is_pinned',
            'mute_chat'    => 'is_muted',
            'archive_chat' => 'is_archived',
        ][$action];

        $upd = $pdo->prepare('UPDATE chat_members SET ' . $column . ' = :v WHERE chat_id = :c AND user_id = :u');
        $upd->execute([':v' => $value, ':c' => $chatId, ':u' => $uid]);

        json_response(['ok' => true, $action => (bool) $value]);
    }

    if ($action === 'mark_read') {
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

    /* ------------------------------ вход по ссылке ------------------------ */
    if ($action === 'join') {
        $invite = trim((string) input_str('invite'));
        $stmt = $pdo->prepare('SELECT * FROM chats WHERE invite_code = :c LIMIT 1');
        $stmt->execute([':c' => $invite]);
        $chat = $stmt->fetch();

        if (!$chat) {
            json_error('Приглашение недействительно', 404);
        }

        $exists = $pdo->prepare('SELECT 1 FROM chat_members WHERE chat_id = :c AND user_id = :u');
        $exists->execute([':c' => (int) $chat['id'], ':u' => $uid]);
        if (!$exists->fetch()) {
            $add = $pdo->prepare("INSERT INTO chat_members (chat_id, user_id, role) VALUES (:c, :u, 'member')");
            $add->execute([':c' => (int) $chat['id'], ':u' => $uid]);
        }

        $member = require_chat_member($pdo, (int) $chat['id'], $uid);
        json_response(['ok' => true, 'chat' => chat_payload($pdo, $chat, $uid, $member)]);
    }

    json_error('Неизвестное действие: ' . $action, 404);
} catch (Throwable $e) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    json_error('Ошибка сервера: ' . $e->getMessage(), 500);
}
