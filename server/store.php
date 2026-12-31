<?php
declare(strict_types=1);

ini_set('display_errors', '0');

/**
 * Reads the settings of this server.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @return array<string, string> Settings, see config.example.php.
 */
function settings(): array
{
    $file = __DIR__ . '/../config.php';
    if (!is_file($file)) {
        throw new RuntimeException('config.php is missing');
    }
    return require $file;
}

/**
 * Connects to the database.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param array<string, string> $config Settings.
 * @return PDO Connection.
 */
function database(array $config): PDO
{
    return new PDO("mysql:host={$config['db_host']};dbname={$config['db_name']};charset=utf8mb4", $config['db_user'], $config['db_pass'], [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
        PDO::ATTR_TIMEOUT => 3,
    ]);
}

/**
 * Finds the track behind a short code.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param PDO $pdo Connection.
 * @param string $code Six characters.
 * @return string|null Track text, or null when nobody saved it.
 */
function findTrack(PDO $pdo, string $code): ?string
{
    $stmt = $pdo->prepare('SELECT track FROM scribble_tracks WHERE code = :code');
    $stmt->execute(['code' => $code]);
    $track = $stmt->fetchColumn();
    return $track === false ? null : (string) $track;
}

/**
 * Unpacks a track. Mirrors decode in js/track.js, so only links the game can open are accepted.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param string $text Track text.
 * @return array{control: array<int, array{0: float, 1: float}>, ms: int|null}|null Content, or null when it is broken.
 */
function readTrack(string $text): ?array
{
    if (!preg_match('/\AC[A-Za-z0-9_-]{29,799}\z/', $text)) {
        return null;
    }
    $digits = array_flip(str_split('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'));
    $bits = '';
    foreach (str_split($text) as $char) {
        $bits .= str_pad(decbin($digits[$char]), 6, '0', STR_PAD_LEFT);
    }
    $count = bindec(substr($bits, 6, 7));
    $size = $bits[13] === '1' ? 12 : 9;
    $haunted = $bits[14] === '1';
    if ($count < 12 || $count > 72) {
        return null;
    }
    $at = 15;
    $end = $at + $count * 2 * $size;
    if (strlen($bits) < $end + ($haunted ? 32 : 0)) {
        return null;
    }
    $control = [];
    $top = 2 ** $size - 1;
    for (; $at < $end; $at += 2 * $size) {
        $control[] = [
            bindec(substr($bits, $at, $size)) / $top * 310 - 155,
            bindec(substr($bits, $at + $size, $size)) / $top * 310 - 155,
        ];
    }
    $length = 0;
    foreach ($control as $i => $p) {
        $q = $control[($i + 1) % $count];
        $length += hypot($p[0] - $q[0], $p[1] - $q[1]);
    }
    if ($length < 100) {
        return null;
    }
    $ms = null;
    if ($haunted) {
        $ms = (int) bindec(substr($bits, $at, 20));
        if ($ms < 2000 || $ms > 600000 || bindec(substr($bits, $at + 20, 12)) === 0) {
            return null;
        }
        $at += 32 + 6 + min(120, max(4, (int) ceil($ms / 500))) * 13;
    }
    return strlen($text) === (int) ceil($at / 6) ? ['control' => $control, 'ms' => $ms] : null;
}

/**
 * Formats milliseconds as a lap time, like clock in js/app.js.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param int $ms Milliseconds.
 * @return string For example 0:18.42.
 */
function lapTime(int $ms): string
{
    $c = intdiv($ms, 10);
    return sprintf('%d:%02d.%02d', intdiv($c, 6000), intdiv($c, 100) % 60, $c % 100);
}

/**
 * Sends a JSON response and stops.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param int $status HTTP status code.
 * @param array<string, mixed> $body Response payload.
 */
function jsonAnswer(int $status, array $body): void
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($body);
    exit;
}

/**
 * Rejects cross-origin or non-JSON write requests.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 */
function requireSameOriginJson(): void
{
    $origin = parse_url($_SERVER['HTTP_ORIGIN'] ?? '');
    $from = ($origin['host'] ?? '') . (isset($origin['port']) ? ':' . $origin['port'] : '');
    if ($from === '' || strcasecmp($from, $_SERVER['HTTP_HOST'] ?? '') !== 0 || strpos($_SERVER['CONTENT_TYPE'] ?? '', 'application/json') !== 0) {
        jsonAnswer(403, ['error' => 'Not allowed']);
    }
}

/**
 * Builds a daily rotating IP hash used only for rate limiting.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param array<string, string> $config Server settings.
 * @return string Raw 32-byte HMAC-SHA256 digest.
 */
function ipHash(array $config): string
{
    return hash_hmac('sha256', gmdate('Y-m-d') . ($_SERVER['REMOTE_ADDR'] ?? ''), $config['db_pass'] . $config['db_name'], true);
}

/**
 * Validates and normalizes a player nickname (2-20 characters).
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param mixed $raw Raw input value.
 * @return string Normalized nickname, or empty string when invalid.
 */
function cleanNick($raw): string
{
    if (!is_string($raw)) {
        return '';
    }
    $clean = trim((string) preg_replace('/\s+/u', ' ', $raw));
    $clean = (string) preg_replace('/[^\p{L}\p{N} _.-]/u', '', $clean);
    $clean = trim($clean);
    $len = function_exists('mb_strlen') ? mb_strlen($clean, 'UTF-8') : strlen($clean);
    return ($len >= 2 && $len <= 20) ? $clean : '';
}

/**
 * Checks whether two decoded tracks share identical control points.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param array<int, array{0: float, 1: float}> $a First track control points.
 * @param array<int, array{0: float, 1: float}> $b Second track control points.
 * @return bool True when geometries match within floating-point tolerance.
 */
function sameControl(array $a, array $b): bool
{
    if (count($a) !== count($b)) {
        return false;
    }
    foreach ($a as $i => $pt) {
        if (abs($pt[0] - $b[$i][0]) > 1e-4 || abs($pt[1] - $b[$i][1]) > 1e-4) {
            return false;
        }
    }
    return true;
}

/**
 * Validates a track surface type.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param mixed $raw Raw surface value.
 * @return string One of asphalt, dirt, or ice.
 */
function cleanSurface($raw): string
{
    return in_array($raw, ['asphalt', 'dirt', 'ice'], true) ? $raw : 'asphalt';
}

/**
 * Validates and normalizes an optional track title (up to 32 characters).
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param mixed $raw Raw title value.
 * @return string Clean title or empty string.
 */
function cleanTitle($raw): string
{
    if (!is_string($raw)) {
        return '';
    }
    $clean = trim((string) preg_replace('/\s+/u', ' ', $raw));
    $clean = (string) preg_replace('/[^\p{L}\p{N} _.\-!]/u', '', $clean);
    $clean = trim($clean);
    return function_exists('mb_substr') ? mb_substr($clean, 0, 32, 'UTF-8') : substr($clean, 0, 32);
}

/**
 * Fetches full metadata for a track by short code.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param PDO $pdo Database connection.
 * @param string $code Six-character short code.
 * @return array<string, mixed>|null Track row or null if missing.
 */
function findTrackRow(PDO $pdo, string $code): ?array
{
    $stmt = $pdo->prepare(
        'SELECT code, title, track, surface, length_m, bridges_count, creator_nick, best_ms, best_nick, best_track, laps_count, created_at
         FROM scribble_tracks
         WHERE code = :code'
    );
    $stmt->execute(['code' => $code]);
    $row = $stmt->fetch();
    return $row === false ? null : $row;
}

/**
 * Returns today's Daily Challenge track, picking and storing one deterministically if unset.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param PDO $pdo Database connection.
 * @return array<string, mixed>|null Daily track summary or null when no tracks exist.
 */
function fetchDailyTrack(PDO $pdo): ?array
{
    $today = gmdate('Y-m-d');
    $sql = 'SELECT t.code, t.title, t.surface, t.length_m, t.bridges_count, t.creator_nick, t.best_ms, t.best_nick, t.laps_count, t.created_at
            FROM scribble_daily d
            JOIN scribble_tracks t ON t.code = d.track_code
            WHERE d.day_date = :day';
    $stmt = $pdo->prepare($sql);
    $stmt->execute(['day' => $today]);
    $row = $stmt->fetch();

    if ($row === false) {
        $codes = $pdo->query('SELECT code FROM scribble_tracks WHERE laps_count >= 1 ORDER BY created_at ASC')->fetchAll(PDO::FETCH_COLUMN);
        if (!$codes) {
            $codes = $pdo->query('SELECT code FROM scribble_tracks ORDER BY created_at ASC')->fetchAll(PDO::FETCH_COLUMN);
        }
        if (!$codes) {
            return null;
        }
        $pick = (string) $codes[abs(crc32($today)) % count($codes)];
        $ins = $pdo->prepare('INSERT IGNORE INTO scribble_daily (day_date, track_code) VALUES (:day, :code)');
        $ins->execute(['day' => $today, 'code' => $pick]);
        $stmt->execute(['day' => $today]);
        $row = $stmt->fetch();
        if ($row === false) {
            return null;
        }
    }

    return [
        'date' => $today,
        'code' => (string) $row['code'],
        'title' => (string) $row['title'],
        'surface' => cleanSurface($row['surface'] ?? 'asphalt'),
        'length_m' => (int) $row['length_m'],
        'bridges_count' => (int) $row['bridges_count'],
        'creator_nick' => (string) $row['creator_nick'],
        'best_ms' => $row['best_ms'] !== null ? (int) $row['best_ms'] : null,
        'best_nick' => (string) $row['best_nick'],
        'laps_count' => (int) $row['laps_count'],
        'created_at' => (string) $row['created_at'],
    ];
}

/**
 * Returns the top leaderboard entries for a track.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param PDO $pdo Database connection.
 * @param string $code Six-character short code.
 * @param int $limit Maximum rows to return.
 * @return array<int, array{rank: int, nick: string, ms: int, updated_at: string}> Ranked laps.
 */
function fetchLeaderboard(PDO $pdo, string $code, int $limit = 10): array
{
    $stmt = $pdo->prepare(
        'SELECT nick, lap_ms, updated_at
         FROM scribble_laps
         WHERE track_code = :code
         ORDER BY lap_ms ASC, updated_at ASC
         LIMIT :limit'
    );
    $stmt->bindValue(':code', $code, PDO::PARAM_STR);
    $stmt->bindValue(':limit', max(1, min(50, $limit)), PDO::PARAM_INT);
    $stmt->execute();
    $rows = $stmt->fetchAll();
    $out = [];
    foreach ($rows as $i => $row) {
        $out[] = [
            'rank' => $i + 1,
            'nick' => (string) $row['nick'],
            'ms' => (int) $row['lap_ms'],
            'updated_at' => (string) $row['updated_at'],
        ];
    }
    return $out;
}
