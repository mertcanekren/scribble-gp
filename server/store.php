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
