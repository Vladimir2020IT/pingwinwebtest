<?php
declare(strict_types=1);

/**
 * «ПИНГВИН» WEB — конфигурация.
 * Файл создаётся установщиком install.php, но можно править и руками.
 */

define('APP_NAME', 'Пингвин');
define('APP_ENV', 'prod');            // 'dev' — расширенный вывод ошибок и CORS
define('APP_URL', 'https://pingvindev.sas-prometey.ru');                // '' = автоопределение; лучше указать https://домен
define('APP_SECRET', '7f90d6510fd5c1310a763d21332e238a5e523ba196889653');
define('SEED_TOKEN', 'INSTALL-E19561BB9070');

// 'sqlite' — работает сразу, база в storage/penguin.sqlite
// 'mysql'  — для jino и обычных хостингов
define('DB_DRIVER', 'mysql');

define('SQLITE_PATH', dirname(__DIR__) . '/storage/penguin.sqlite');

define('MYSQL_HOST', 'localhost');
define('MYSQL_PORT', '3306');
define('MYSQL_DB', 'spartakus_ping');
define('MYSQL_USER', '046248690_ping');
define('MYSQL_PASS', 'starcraft1222');

define('STORAGE_DIR', dirname(__DIR__) . '/storage');
define('UPLOADS_DIR', STORAGE_DIR . '/uploads');
define('AVATARS_DIR', STORAGE_DIR . '/avatars');

define('MAX_UPLOAD_BYTES', 52428800);  // 50 МБ
define('MAX_AVATAR_BYTES', 5242880);   // 5 МБ

define('SESSION_TTL_SECONDS', 1209600); // 14 дней
define('SESSION_COOKIE_NAME', 'penguin_sid');
define('RATE_LIMIT_MAX_ATTEMPTS', 8);
define('RATE_LIMIT_WINDOW_SEC', 600);
define('RATE_LIMIT_BLOCK_SEC', 900);

define('MOCK_OAUTH', true);
define('YANDEX_CLIENT_ID', '');
define('YANDEX_CLIENT_SECRET', '');
define('VK_CLIENT_ID', '');
define('VK_CLIENT_SECRET', '');

date_default_timezone_set('Europe/Moscow');

/** Базовый URL приложения без завершающего слэша. */
function app_url(): string
{
    if (APP_URL !== '') {
        return rtrim(APP_URL, '/');
    }
    $isHttps = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || (($_SERVER['SERVER_PORT'] ?? '') === '443')
        || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
    $host = $_SERVER['HTTP_HOST'] ?? 'localhost';
    $script = str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? '/api/x.php'));
    $base = rtrim(dirname($script), '/');
    if ($base === '.' || $base === '/') {
        $base = '';
    }
    return ($isHttps ? 'https' : 'http') . '://' . $host . $base;
}

function yandex_redirect_uri(): string
{
    return app_url() . '/api/oauth_callback.php?provider=yandex';
}

function vk_redirect_uri(): string
{
    return app_url() . '/api/oauth_callback.php?provider=vk';
}

/** Разрешённые MIME по категориям. */
function allowed_mime_map(): array
{
    return [
        'image' => ['image/jpeg', 'image/png', 'image/webp', 'image/gif'],
        'video' => ['video/mp4', 'video/webm', 'video/quicktime', 'video/x-matroska'],
        'voice' => ['audio/webm', 'audio/ogg', 'audio/mpeg', 'audio/mp4', 'audio/wav',
                    'audio/x-wav', 'audio/aac', 'audio/x-m4a', 'audio/m4a', 'audio/opus'],
        'audio' => ['audio/mpeg', 'audio/mp4', 'audio/x-m4a', 'audio/m4a', 'audio/ogg',
                    'audio/aac', 'audio/wav', 'audio/x-wav', 'audio/flac'],
        'video_note' => ['video/webm', 'video/mp4', 'video/quicktime'],
        'file' => [
            'application/pdf', 'application/zip', 'application/x-zip-compressed',
            'application/x-7z-compressed', 'application/x-rar-compressed', 'application/vnd.rar',
            'text/plain', 'text/csv', 'application/msword',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'application/vnd.ms-excel',
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'application/vnd.ms-powerpoint',
            'application/vnd.openxmlformats-officedocument.presentationml.presentation',
            'application/octet-stream',
        ],
    ];
}

function blocked_extensions(): array
{
    return ['php', 'phtml', 'php3', 'php4', 'php5', 'php7', 'phar', 'inc', 'cgi', 'pl',
            'py', 'sh', 'bash', 'exe', 'bat', 'cmd', 'com', 'msi', 'vbs', 'js', 'mjs',
            'html', 'htm', 'xhtml', 'svg', 'htaccess', 'ini', 'conf'];
}

function cors_allowed_origins(): array
{
    return [
        app_url(),
        'http://localhost:8080', 'http://127.0.0.1:8080',
        'http://localhost:3000', 'http://localhost:5500', 'http://127.0.0.1:5500',
    ];
}
