<?php
declare(strict_types=1);
// Saves a track and answers with its short code: POST {"track": "...", "nick": "..."} -> {"code": "x7Kp2q", ...}
require __DIR__ . '/server/store.php';

const SAVES_PER_HOUR = 60;
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';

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
    jsonAnswer(405, ['error' => 'POST only']);
}
// There is no login to protect. These two checks keep other websites from saving through a visitor's browser.
requireSameOriginJson();

$body = json_decode((string) file_get_contents('php://input', false, null, 0, 2000), true);
$track = is_array($body) ? ($body['track'] ?? null) : null;
$nick = is_array($body) ? cleanNick($body['nick'] ?? '') : '';
$title = is_array($body) ? cleanTitle($body['title'] ?? '') : '';
$surface = is_array($body) ? cleanSurface($body['surface'] ?? 'asphalt') : 'asphalt';
$lengthM = is_array($body) ? max(0, min(9999, (int) ($body['length_m'] ?? 0))) : 0;
$bridgesCount = is_array($body) ? max(0, min(99, (int) ($body['bridges_count'] ?? 0))) : 0;
$parsed = is_string($track) ? readTrack($track) : null;
if ($parsed === null) {
    jsonAnswer(422, ['error' => 'Not a track']);
}

try {
    $config = settings();
    $pdo = database($config);
    $hash = hash('sha256', $track, true);
    $known = $pdo->prepare('SELECT code FROM scribble_tracks WHERE track_hash = :hash');
    $known->execute(['hash' => $hash]);
    if ($code = $known->fetchColumn()) {
        jsonAnswer(200, ['code' => (string) $code]);
    }
    // The address itself is never stored. The hash changes daily and only serves the limit.
    $ip = ipHash($config);
    $recent = $pdo->prepare('SELECT COUNT(*) FROM scribble_tracks WHERE ip_hash = :ip AND created_at > NOW() - INTERVAL 1 HOUR');
    $recent->execute(['ip' => $ip]);
    if ((int) $recent->fetchColumn() >= SAVES_PER_HOUR) {
        jsonAnswer(429, ['error' => 'Too many tracks, try again later']);
    }
    $bestMs = $parsed['ms'];
    $bestNick = $bestMs !== null ? $nick : '';
    $bestTrack = $bestMs !== null ? $track : null;
    $lapsCount = $bestMs !== null ? 1 : 0;

    $insert = $pdo->prepare(
        'INSERT INTO scribble_tracks (code, title, track_hash, track, surface, length_m, bridges_count, creator_nick, best_ms, best_nick, best_track, laps_count, ip_hash)
         VALUES (:code, :title, :hash, :track, :surface, :length_m, :bridges_count, :creator_nick, :best_ms, :best_nick, :best_track, :laps_count, :ip)'
    );
    for ($try = 0; $try < 5; $try++) {
        $code = newCode();
        try {
            $insert->execute([
                'code' => $code,
                'title' => $title,
                'hash' => $hash,
                'track' => $track,
                'surface' => $surface,
                'length_m' => $lengthM,
                'bridges_count' => $bridgesCount,
                'creator_nick' => $nick,
                'best_ms' => $bestMs,
                'best_nick' => $bestNick,
                'best_track' => $bestTrack,
                'laps_count' => $lapsCount,
                'ip' => $ip,
            ]);
            if ($bestMs !== null && $nick !== '') {
                $lapInsert = $pdo->prepare(
                    'INSERT IGNORE INTO scribble_laps (track_code, nick, lap_ms, track, ip_hash)
                     VALUES (:code, :nick, :ms, :track, :ip)'
                );
                $lapInsert->execute([
                    'code' => $code,
                    'nick' => $nick,
                    'ms' => $bestMs,
                    'track' => $track,
                    'ip' => $ip,
                ]);
            }
            jsonAnswer(201, [
                'code' => $code,
                'title' => $title,
                'surface' => $surface,
                'length_m' => $lengthM,
                'bridges_count' => $bridgesCount,
                'best_ms' => $bestMs,
                'best_nick' => $bestNick,
                'laps_count' => $lapsCount,
                'leaderboard' => fetchLeaderboard($pdo, $code),
            ]);
        } catch (PDOException $e) {
            if ($e->getCode() !== '23000') {
                throw $e;
            }
            // Either the code is taken or the same track was saved a moment ago.
            $known->execute(['hash' => $hash]);
            if ($saved = $known->fetchColumn()) {
                jsonAnswer(200, ['code' => (string) $saved]);
            }
        }
    }
    throw new RuntimeException('no free code found');
} catch (Throwable $e) {
    error_log('scribble-gp save: ' . $e->getMessage());
    jsonAnswer(503, ['error' => 'Saving is not available']);
}
