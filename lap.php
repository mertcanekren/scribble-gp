<?php
declare(strict_types=1);
// Records a lap on an existing track and updates the leaderboard: POST {"code": "x7Kp2q", "nick": "...", "track": "..."}
require __DIR__ . '/server/store.php';

const LAPS_PER_HOUR = 120;

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    header('Allow: POST');
    jsonAnswer(405, ['error' => 'POST only']);
}
requireSameOriginJson();

$body = json_decode((string) file_get_contents('php://input', false, null, 0, 2000), true);
$code = is_array($body) ? ($body['code'] ?? '') : '';
$nick = is_array($body) ? cleanNick($body['nick'] ?? '') : '';
$track = is_array($body) ? ($body['track'] ?? null) : null;

if (!is_string($code) || !preg_match('/\A[A-Za-z0-9]{6}\z/', $code)) {
    jsonAnswer(422, ['error' => 'Invalid track code']);
}
if ($nick === '') {
    jsonAnswer(422, ['error' => 'Nickname must be 2–20 characters']);
}
$parsed = is_string($track) ? readTrack($track) : null;
if ($parsed === null || $parsed['ms'] === null) {
    jsonAnswer(422, ['error' => 'Not a valid lap']);
}
$ms = (int) $parsed['ms'];

try {
    $config = settings();
    $pdo = database($config);
    $row = findTrackRow($pdo, $code);
    if ($row === null) {
        jsonAnswer(404, ['error' => 'Track not found']);
    }
    $stored = readTrack((string) $row['track']);
    if ($stored === null || !sameControl($stored['control'], $parsed['control'])) {
        jsonAnswer(422, ['error' => 'Track mismatch']);
    }

    $ip = ipHash($config);
    $recent = $pdo->prepare('SELECT COUNT(*) FROM scribble_laps WHERE ip_hash = :ip AND updated_at > NOW() - INTERVAL 1 HOUR');
    $recent->execute(['ip' => $ip]);
    if ((int) $recent->fetchColumn() >= LAPS_PER_HOUR) {
        jsonAnswer(429, ['error' => 'Too many laps, try again later']);
    }

    $pdo->beginTransaction();
    try {
        $lock = $pdo->prepare('SELECT best_ms, best_nick, best_track, track, laps_count FROM scribble_tracks WHERE code = :code FOR UPDATE');
        $lock->execute(['code' => $code]);
        $locked = $lock->fetch();
        if ($locked === false) {
            $pdo->rollBack();
            jsonAnswer(404, ['error' => 'Track not found']);
        }

        $findLap = $pdo->prepare('SELECT id, lap_ms FROM scribble_laps WHERE track_code = :code AND nick = :nick');
        $findLap->execute(['code' => $code, 'nick' => $nick]);
        $existing = $findLap->fetch();

        if ($existing === false) {
            $ins = $pdo->prepare(
                'INSERT INTO scribble_laps (track_code, nick, lap_ms, track, ip_hash)
                 VALUES (:code, :nick, :ms, :track, :ip)'
            );
            $ins->execute(['code' => $code, 'nick' => $nick, 'ms' => $ms, 'track' => $track, 'ip' => $ip]);
            $improved = true;
            $personalBest = $ms;
        } elseif ($ms < (int) $existing['lap_ms']) {
            $upd = $pdo->prepare(
                'UPDATE scribble_laps
                 SET lap_ms = :ms, laps_count = laps_count + 1, track = :track, ip_hash = :ip, updated_at = NOW()
                 WHERE id = :id'
            );
            $upd->execute(['ms' => $ms, 'track' => $track, 'ip' => $ip, 'id' => (int) $existing['id']]);
            $improved = true;
            $personalBest = $ms;
        } else {
            $upd = $pdo->prepare(
                'UPDATE scribble_laps
                 SET laps_count = laps_count + 1, ip_hash = :ip, updated_at = NOW()
                 WHERE id = :id'
            );
            $upd->execute(['ip' => $ip, 'id' => (int) $existing['id']]);
            $improved = false;
            $personalBest = (int) $existing['lap_ms'];
        }

        if ($locked['best_ms'] === null || $ms < (int) $locked['best_ms']) {
            $updTrack = $pdo->prepare(
                'UPDATE scribble_tracks
                 SET best_ms = :ms, best_nick = :nick, best_track = :track, laps_count = laps_count + 1
                 WHERE code = :code'
            );
            $updTrack->execute(['ms' => $ms, 'nick' => $nick, 'track' => $track, 'code' => $code]);
            $isRecord = true;
            $bestMs = $ms;
            $bestNick = $nick;
            $bestTrack = $track;
        } else {
            $updTrack = $pdo->prepare('UPDATE scribble_tracks SET laps_count = laps_count + 1 WHERE code = :code');
            $updTrack->execute(['code' => $code]);
            $isRecord = false;
            $bestMs = (int) $locked['best_ms'];
            $bestNick = (string) $locked['best_nick'];
            $bestTrack = (string) ($locked['best_track'] ?: $locked['track']);
        }

        $lapsCount = (int) $locked['laps_count'] + 1;
        $pdo->commit();
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $e;
    }

    $rankStmt = $pdo->prepare('SELECT COUNT(*) + 1 FROM scribble_laps WHERE track_code = :code AND lap_ms < :pbest');
    $rankStmt->execute(['code' => $code, 'pbest' => $personalBest]);
    $rank = (int) $rankStmt->fetchColumn();

    jsonAnswer(200, [
        'code' => $code,
        'is_record' => $isRecord,
        'improved' => $improved,
        'rank' => $rank,
        'personal_best_ms' => $personalBest,
        'best_ms' => $bestMs,
        'best_nick' => $bestNick,
        'best_track' => $bestTrack,
        'laps_count' => $lapsCount,
        'leaderboard' => fetchLeaderboard($pdo, $code, 10),
    ]);
} catch (Throwable $e) {
    error_log('scribble-gp lap: ' . $e->getMessage());
    jsonAnswer(503, ['error' => 'Saving lap is not available']);
}
