<?php
declare(strict_types=1);

/**
 * УСТАНОВЩИК «ПИНГВИН» WEB.
 * 1) Проверяет требования хостинга
 * 2) Пишет api/config.php (БД, секрет, URL)
 * 3) Создаёт таблицы и 50 закрытых слотов
 * 4) Показывает коды доступа один раз
 *
 * ПОСЛЕ УСТАНОВКИ УДАЛИТЕ ЭТОТ ФАЙЛ.
 */

$step = isset($_GET['step']) ? (string) $_GET['step'] : 'check';
$configPath = __DIR__ . '/api/config.php';
$storagePath = __DIR__ . '/storage';

function h($value): string
{
    return htmlspecialchars((string) $value, ENT_QUOTES, 'UTF-8');
}

function checks(): array
{
    $items = [];
    $items[] = [
        'name' => 'PHP 8.0+',
        'ok'   => version_compare(PHP_VERSION, '8.0.0', '>='),
        'val'  => PHP_VERSION,
    ];
    foreach (['pdo', 'fileinfo', 'mbstring', 'json'] as $ext) {
        $items[] = [
            'name' => 'Расширение ' . $ext,
            'ok'   => extension_loaded($ext),
            'val'  => extension_loaded($ext) ? 'есть' : 'НЕТ',
        ];
    }
    $hasSqlite = extension_loaded('pdo_sqlite');
    $hasMysql  = extension_loaded('pdo_mysql');
    $items[] = [
        'name' => 'PDO SQLite или MySQL',
        'ok'   => $hasSqlite || $hasMysql,
        'val'  => $hasSqlite ? 'SQLite доступен' : ($hasMysql ? 'MySQL доступен' : 'нет ни одного'),
    ];
    return $items;
}

function write_config(array $opts): void
{
    global $configPath;

    $content = file_get_contents($configPath);
    if ($content === false) {
        throw new RuntimeException('Не удалось прочитать api/config.php');
    }

    $map = [
        'APP_URL'      => $opts['app_url'],
        'APP_SECRET'   => $opts['secret'],
        'DB_DRIVER'    => $opts['driver'],
        'MYSQL_HOST'   => $opts['mysql_host'],
        'MYSQL_PORT'   => $opts['mysql_port'],
        'MYSQL_DB'     => $opts['mysql_db'],
        'MYSQL_USER'   => $opts['mysql_user'],
        'MYSQL_PASS'   => $opts['mysql_pass'],
        'SEED_TOKEN'   => $opts['seed_token'],
    ];

    foreach ($map as $name => $value) {
        $escaped = str_replace(["\\", "'"], ["\\\\", "\\'"], (string) $value);
        $pattern = "/define\('" . preg_quote($name, '/') . "',\s*'[^']*'\);/";
        $content = preg_replace($pattern, "define('" . $name . "', '" . $escaped . "');", $content, 1, $count);
        if ($count !== 1) {
            throw new RuntimeException('Не удалось обновить константу ' . $name . ' в config.php');
        }
    }

    if (file_put_contents($configPath, $content) === false) {
        throw new RuntimeException('Нет прав на запись api/config.php');
    }
}

/** Генерация кодов PNG-XXXX-XXXX-XXXX. */
function generate_codes(int $count): array
{
    $alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    $codes = [];
    $seen = [];
    while (count($codes) < $count) {
        $groups = [];
        for ($g = 0; $g < 3; $g++) {
            $part = '';
            for ($i = 0; $i < 4; $i++) {
                $part .= $alphabet[random_int(0, strlen($alphabet) - 1)];
            }
            $groups[] = $part;
        }
        $code = 'PNG-' . implode('-', $groups);
        if (!isset($seen[$code])) {
            $seen[$code] = true;
            $codes[] = $code;
        }
    }
    return $codes;
}

$error = '';
$codes = [];
$seedInfo = null;

/* ------------------------------ шаг: сохранение ---------------------------- */
if ($step === 'save' && ($_SERVER['REQUEST_METHOD'] ?? '') === 'POST') {
    try {
        $driver = ($_POST['driver'] ?? 'sqlite') === 'mysql' ? 'mysql' : 'sqlite';
        $appUrl = trim((string) ($_POST['app_url'] ?? ''));

        if ($driver === 'mysql') {
            foreach (['mysql_db', 'mysql_user'] as $field) {
                if (trim((string) ($_POST[$field] ?? '')) === '') {
                    throw new RuntimeException('Заполните базу и пользователя MySQL');
                }
            }
        }

        write_config([
            'app_url'     => $appUrl,
            'secret'      => bin2hex(random_bytes(24)),
            'seed_token'  => 'INSTALL-' . strtoupper(bin2hex(random_bytes(6))),
            'driver'      => $driver,
            'mysql_host'  => trim((string) ($_POST['mysql_host'] ?? 'localhost')),
            'mysql_port'  => trim((string) ($_POST['mysql_port'] ?? '3306')),
            'mysql_db'    => trim((string) ($_POST['mysql_db'] ?? '')),
            'mysql_user'  => trim((string) ($_POST['mysql_user'] ?? '')),
            'mysql_pass'  => (string) ($_POST['mysql_pass'] ?? ''),
        ]);

        if (!is_dir($storagePath)) {
            @mkdir($storagePath, 0755, true);
        }

        header('Location: install.php?step=seed');
        exit;
    } catch (Throwable $e) {
        $error = $e->getMessage();
    }
}

/* ------------------------------ шаг: слоты -------------------------------- */
if ($step === 'seed') {
    try {
        require_once __DIR__ . '/api/db.php';
        $pdo = get_db();

        $count = (int) $pdo->query('SELECT COUNT(*) FROM users')->fetchColumn();

        if ($count === 0) {
            $codes = generate_codes(50);
            $pdo->beginTransaction();

            $ins = $pdo->prepare(
                'INSERT INTO users (slot_code, access_code_hash, access_lookup, is_activated, nickname)
                 VALUES (:slot, :hash, :lookup, 0, :nick)'
            );

            foreach ($codes as $index => $code) {
                $num = str_pad((string) ($index + 1), 2, '0', STR_PAD_LEFT);
                $ins->execute([
                    ':slot'   => 'user_' . $num,
                    ':hash'   => password_hash($code, PASSWORD_DEFAULT),
                    ':lookup' => hash('sha256', APP_SECRET . $code),
                    ':nick'   => 'Сотрудник ' . $num,
                ]);
            }

            $owner = $pdo->query("SELECT id FROM users WHERE slot_code = 'user_01'")->fetch();
            $ownerId = (int) $owner['id'];

            $mk = $pdo->prepare("INSERT INTO chats (type, title, description, created_by) VALUES ('group', :t, :d, :u)");
            $mk->execute([
                ':t' => 'Штаб — Общий канал',
                ':d' => 'Общий канал закрытого контура',
                ':u' => $ownerId,
            ]);
            $chatId = (int) $pdo->lastInsertId();

            $add = $pdo->prepare('INSERT INTO chat_members (chat_id, user_id, role) VALUES (:c, :u, :r)');
            $add->execute([':c' => $chatId, ':u' => $ownerId, ':r' => 'owner']);

            $sys = $pdo->prepare(
                "INSERT INTO messages (chat_id, sender_id, msg_type, body) VALUES (:c, :u, 'system', :b)"
            );
            $sys->execute([
                ':c' => $chatId,
                ':u' => $ownerId,
                ':b' => 'Канал «Штаб» создан. Добро пожаловать в закрытый контур.',
            ]);

            $pdo->commit();

            $lines = ["ПИНГВИН — коды доступа (50 закрытых слотов)", "Создано: " . date('d.m.Y H:i'), ''];
            foreach ($codes as $index => $code) {
                $lines[] = 'user_' . str_pad((string) ($index + 1), 2, '0', STR_PAD_LEFT) . '   ' . $code;
            }
            @file_put_contents($storagePath . '/install_codes.txt', implode("\n", $lines) . "\n");

            $seedInfo = ['created' => count($codes), 'chat' => $chatId];
        } else {
            $seedInfo = ['existing' => $count];
        }
    } catch (Throwable $e) {
        $error = 'Ошибка создания базы: ' . $e->getMessage();
    }
}

/* ------------------------------ скачивание -------------------------------- */
if ($step === 'download') {
    $file = $storagePath . '/install_codes.txt';
    if (!is_file($file)) {
        http_response_code(404);
        echo 'Файл не найден';
        exit;
    }
    header('Content-Type: text/plain; charset=utf-8');
    header('Content-Disposition: attachment; filename="penguin_codes.txt"');
    readfile($file);
    exit;
}

$list = checks();
$allOk = true;
foreach ($list as $item) {
    if (!$item['ok']) {
        $allOk = false;
    }
}
?>
<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Установка «Пингвин»</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 28px 16px; background: #07090C; color: #E6EDF3;
    font-family: -apple-system, "Segoe UI", Roboto, Arial, sans-serif; }
  .wrap { max-width: 780px; margin: 0 auto; }
  .brand { display: flex; align-items: center; gap: 12px; margin-bottom: 18px; }
  .brand .ico { width: 44px; height: 44px; border-radius: 12px; background: #3B82F6;
    display: grid; place-items: center; font-size: 22px; }
  h1 { font-size: 22px; margin: 0; }
  .sub { color: #7D8590; font-size: 12px; letter-spacing: .14em; text-transform: uppercase; }
  .card { background: #10151F; border: 1px solid #1E2632; border-radius: 14px; padding: 18px; margin-bottom: 16px; }
  .card h2 { font-size: 15px; margin: 0 0 12px; }
  table { width: 100%; border-collapse: collapse; font-size: 13.5px; }
  td { padding: 7px 0; border-bottom: 1px solid #1a2230; }
  td:last-child { text-align: right; color: #9FB2C8; }
  .ok { color: #4ADE80; } .bad { color: #F87171; }
  label { display: block; font-size: 12.5px; color: #7D8590; margin: 12px 0 5px; }
  input, select { width: 100%; padding: 10px 12px; border-radius: 9px; background: #0A0F16;
    border: 1px solid #1E2632; color: #E6EDF3; font-size: 14px; font-family: inherit; }
  input:focus, select:focus { outline: none; border-color: #3B82F6; }
  button { width: 100%; margin-top: 18px; padding: 12px; border: none; border-radius: 10px;
    background: #3B82F6; color: #fff; font-size: 14.5px; font-weight: 600; cursor: pointer; font-family: inherit; }
  button:hover { background: #2563EB; }
  .row { display: flex; gap: 10px; }
  .row > div { flex: 1; }
  .alert { padding: 11px 13px; border-radius: 10px; font-size: 13px; line-height: 1.5; margin-bottom: 14px; }
  .alert.err { background: rgba(239,68,68,.1); border: 1px solid rgba(239,68,68,.35); color: #FCA5A5; }
  .alert.ok { background: rgba(34,197,94,.1); border: 1px solid rgba(34,197,94,.35); color: #86EFAC; }
  .alert.warn { background: rgba(245,158,11,.1); border: 1px solid rgba(245,158,11,.35); color: #FCD34D; }
  pre { background: #0A0F16; border: 1px solid #1E2632; border-radius: 10px; padding: 14px;
    font-size: 12.5px; line-height: 1.65; overflow-x: auto; color: #9EC5FF; }
  .muted { color: #7D8590; font-size: 12.5px; line-height: 1.55; }
  a.btn { display: block; text-align: center; margin-top: 12px; padding: 11px; border-radius: 10px;
    background: #1A2130; border: 1px solid #1E2632; color: #E6EDF3; text-decoration: none; font-size: 13.5px; }
  code { background: #1A2130; padding: 1px 5px; border-radius: 5px; font-size: 12px; }
</style>
</head>
<body>
<div class="wrap">
  <div class="brand">
    <div class="ico">🐧</div>
    <div>
      <h1>Пингвин — установка</h1>
      <div class="sub">закрытый мессенджер</div>
    </div>
  </div>

<?php if ($error !== ''): ?>
  <div class="alert err"><?= h($error) ?></div>
<?php endif; ?>

<?php if ($step === 'check'): ?>

  <div class="card">
    <h2>1. Проверка хостинга</h2>
    <table>
      <?php foreach ($list as $item): ?>
        <tr>
          <td><?= h($item['name']) ?></td>
          <td class="<?= $item['ok'] ? 'ok' : 'bad' ?>">
            <?= $item['ok'] ? '✓ ' : '✗ ' ?><?= h($item['val']) ?>
          </td>
        </tr>
      <?php endforeach; ?>
    </table>
    <?php if (!$allOk): ?>
      <div class="alert warn" style="margin-top:14px">
        Не все требования выполнены. Включите недостающие расширения в панели хостинга
        или обратитесь в поддержку — без них установка не пройдёт.
      </div>
    <?php endif; ?>
  </div>

  <form class="card" method="post" action="install.php?step=save">
    <h2>2. Подключение к базе данных</h2>

    <label for="driver">Тип базы</label>
    <select id="driver" name="driver">
      <option value="mysql">MySQL / MariaDB (рекомендуется для jino)</option>
      <option value="sqlite">SQLite (файл, без настройки)</option>
    </select>

    <div class="row">
      <div>
        <label for="mysql_host">Сервер MySQL</label>
        <input id="mysql_host" name="mysql_host" value="localhost">
      </div>
      <div style="max-width:120px">
        <label for="mysql_port">Порт</label>
        <input id="mysql_port" name="mysql_port" value="3306">
      </div>
    </div>

    <label for="mysql_db">База данных</label>
    <input id="mysql_db" name="mysql_db" placeholder="jino_login_penguin">

    <div class="row">
      <div>
        <label for="mysql_user">Пользователь</label>
        <input id="mysql_user" name="mysql_user" placeholder="jino_login">
      </div>
      <div>
        <label for="mysql_pass">Пароль</label>
        <input id="mysql_pass" name="mysql_pass" type="password">
      </div>
    </div>

    <label for="app_url">Адрес сайта (необязательно)</label>
    <input id="app_url" name="app_url" placeholder="https://ваш-домен.ru">

    <p class="muted" style="margin-top:12px">
      Данные базы выдаются в панели jino в разделе «MySQL». Если не знаете, что выбрать —
      оставьте SQLite: заработает сразу, без настроек.
    </p>

    <button type="submit">Установить</button>
  </form>

<?php elseif ($step === 'seed'): ?>

  <div class="card">
    <h2>3. Готово</h2>

    <?php if ($seedInfo && isset($seedInfo['existing'])): ?>
      <div class="alert warn">
        База уже инициализирована: найдено <?= (int) $seedInfo['existing'] ?> аккаунтов.
        Повторная генерация кодов не выполнялась.
      </div>
    <?php else: ?>
      <div class="alert ok">
        Создано 50 закрытых слотов и общий канал «Штаб».
      </div>
    <?php endif; ?>

    <?php if ($codes): ?>
      <p class="muted">Сохраните коды доступа — они показываются один раз.
        Каждый код = один аккаунт. Регистрация снаружи невозможна.</p>
      <pre><?php
        foreach ($codes as $index => $code) {
            echo 'user_' . str_pad((string) ($index + 1), 2, '0', STR_PAD_LEFT) . '   ' . $code . "\n";
        }
      ?></pre>
      <a class="btn" href="install.php?step=download">Скачать коды в .txt</a>
    <?php endif; ?>
  </div>

  <div class="card">
    <h2>4. Последние шаги</h2>
    <p class="muted">
      1. <b>Удалите файл install.php</b> с сервера — он больше не нужен и опасен.<br>
      2. Удалите файл <code>storage/install_codes.txt</code> после сохранения кодов.<br>
      3. Откройте сайт и войдите первым кодом.<br>
      4. В профиле задайте никнейм и аватар.
    </p>
  </div>

<?php endif; ?>
</div>
</body>
</html>
