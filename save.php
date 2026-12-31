<?php
declare(strict_types=1);
// Saves a track and answers with its short code: POST {"track": "..."} -> {"code": "x7Kp2q"}
require __DIR__ . '/server/store.php';

const SAVES_PER_HOUR = 60;
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';

/**
 * Sends a JSON answer and stops.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param int $status HTTP status.
 * @param array<string, string> $body Answer.
 */
function answer(int $status, array $body): void
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($body);
    exit;
}

/**
 * Makes a random code without letters that look alike.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @return string Six characters.
 */
function newCode(): string
{
    $code = '';
    for ($i = 0; $i < 6; $i++) {
        $code .= LETTERS[random_int(0, strlen(LETTERS) - 1)];
    }
    return $code;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    header('Allow: POST');
    answer(405, ['error' => 'POST only']);
}
// There is no login to protect. These two checks keep other websites from saving through a visitor's browser.
$origin = parse_url($_SERVER['HTTP_ORIGIN'] ?? '');
$from = ($origin['host'] ?? '') . (isset($origin['port']) ? ':' . $origin['port'] : '');
if ($from === '' || strcasecmp($from, $_SERVER['HTTP_HOST'] ?? '') !== 0 || strpos($_SERVER['CONTENT_TYPE'] ?? '', 'application/json') !== 0) {
    answer(403, ['error' => 'Not allowed']);
}
$body = json_decode((string) file_get_contents('php://input', false, null, 0, 2000), true);
$track = is_array($body) ? ($body['track'] ?? null) : null;
if (!is_string($track) || readTrack($track) === null) {
    answer(422, ['error' => 'Not a track']);
}

try {
    $config = settings();
    $pdo = database($config);
    $hash = hash('sha256', $track, true);
    $known = $pdo->prepare('SELECT code FROM scribble_tracks WHERE track_hash = :hash');
    $known->execute(['hash' => $hash]);
    if ($code = $known->fetchColumn()) {
        answer(200, ['code' => $code]);
    }
    // The address itself is never stored. The hash changes daily and only serves the limit.
    $ip = hash_hmac('sha256', gmdate('Y-m-d') . ($_SERVER['REMOTE_ADDR'] ?? ''), $config['db_pass'] . $config['db_name'], true);
    $recent = $pdo->prepare('SELECT COUNT(*) FROM scribble_tracks WHERE ip_hash = :ip AND created_at > NOW() - INTERVAL 1 HOUR');
    $recent->execute(['ip' => $ip]);
    if ((int) $recent->fetchColumn() >= SAVES_PER_HOUR) {
        answer(429, ['error' => 'Too many tracks, try again later']);
    }
    $insert = $pdo->prepare('INSERT INTO scribble_tracks (code, track_hash, track, ip_hash) VALUES (:code, :hash, :track, :ip)');
    for ($try = 0; $try < 5; $try++) {
        $code = newCode();
        try {
            $insert->execute(['code' => $code, 'hash' => $hash, 'track' => $track, 'ip' => $ip]);
            answer(201, ['code' => $code]);
        } catch (PDOException $e) {
            if ($e->getCode() !== '23000') {
                throw $e;
            }
            // Either the code is taken or the same track was saved a moment ago.
            $known->execute(['hash' => $hash]);
            if ($saved = $known->fetchColumn()) {
                answer(200, ['code' => $saved]);
            }
        }
    }
    throw new RuntimeException('no free code found');
} catch (Throwable $e) {
    error_log('scribble-gp save: ' . $e->getMessage());
    answer(503, ['error' => 'Saving is not available']);
}
