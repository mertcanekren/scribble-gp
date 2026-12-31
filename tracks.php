<?php
declare(strict_types=1);
// Lists community tracks (GET ?sort=popular|recent&limit=24&offset=0), global player rankings (GET ?view=players), or one track with its leaderboard (GET ?c=x7Kp2q).
require __DIR__ . '/server/store.php';

if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
    header('Allow: GET');
    jsonAnswer(405, ['error' => 'GET only']);
}

try {
    $pdo = database(settings());

    if (($_GET['view'] ?? '') === 'players') {
        $limit = isset($_GET['limit']) ? max(1, min(100, (int) $_GET['limit'])) : 50;
        $stmt = $pdo->prepare(
            "SELECT
               l.nick,
               COALESCE(r.records_count, 0) AS records_count,
               COUNT(*) AS tracks_count,
               SUM(l.laps_count) AS total_laps,
               MAX(l.updated_at) AS last_active
             FROM scribble_laps l
             LEFT JOIN (
               SELECT best_nick, COUNT(*) AS records_count
               FROM scribble_tracks
               WHERE best_nick <> ''
               GROUP BY best_nick
             ) r ON r.best_nick COLLATE utf8mb4_unicode_ci = l.nick COLLATE utf8mb4_unicode_ci
             GROUP BY l.nick, r.records_count
             ORDER BY records_count DESC, total_laps DESC, tracks_count DESC, last_active DESC
             LIMIT :limit"
        );
        $stmt->bindValue(':limit', $limit, PDO::PARAM_INT);
        $stmt->execute();
        $rows = $stmt->fetchAll();
        $players = [];
        foreach ($rows as $i => $row) {
            $players[] = [
                'rank' => $i + 1,
                'nick' => (string) $row['nick'],
                'records_count' => (int) $row['records_count'],
                'tracks_count' => (int) $row['tracks_count'],
                'total_laps' => (int) $row['total_laps'],
                'last_active' => (string) $row['last_active'],
            ];
        }
        jsonAnswer(200, ['players' => $players]);
    }

    if (isset($_GET['c'])) {
        $code = $_GET['c'];
        if (!is_string($code) || !preg_match('/\A[A-Za-z0-9]{6}\z/', $code)) {
            jsonAnswer(404, ['error' => 'Track not found']);
        }
        $row = findTrackRow($pdo, $code);
        if ($row === null) {
            jsonAnswer(404, ['error' => 'Track not found']);
        }
        jsonAnswer(200, [
            'code' => (string) $row['code'],
            'title' => (string) $row['title'],
            'track' => (string) ($row['best_track'] ?: $row['track']),
            'surface' => cleanSurface($row['surface'] ?? 'asphalt'),
            'length_m' => (int) $row['length_m'],
            'bridges_count' => (int) $row['bridges_count'],
            'creator_nick' => (string) $row['creator_nick'],
            'best_ms' => $row['best_ms'] !== null ? (int) $row['best_ms'] : null,
            'best_nick' => (string) $row['best_nick'],
            'laps_count' => (int) $row['laps_count'],
            'created_at' => (string) $row['created_at'],
            'leaderboard' => fetchLeaderboard($pdo, $code, 10),
        ]);
    }

    $sort = $_GET['sort'] ?? 'popular';
    $order = $sort === 'recent' ? 'created_at DESC' : 'laps_count DESC, created_at DESC';
    $limit = isset($_GET['limit']) ? max(1, min(48, (int) $_GET['limit'])) : 24;
    $offset = isset($_GET['offset']) ? max(0, (int) $_GET['offset']) : 0;

    $stmt = $pdo->prepare(
        "SELECT code, title, surface, length_m, bridges_count, creator_nick, best_ms, best_nick, laps_count, created_at
         FROM scribble_tracks
         ORDER BY $order
         LIMIT :limit OFFSET :offset"
    );
    $stmt->bindValue(':limit', $limit, PDO::PARAM_INT);
    $stmt->bindValue(':offset', $offset, PDO::PARAM_INT);
    $stmt->execute();
    $rows = $stmt->fetchAll();

    $tracks = [];
    foreach ($rows as $row) {
        $tracks[] = [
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

    $total = (int) $pdo->query('SELECT COUNT(*) FROM scribble_tracks')->fetchColumn();
    jsonAnswer(200, ['tracks' => $tracks, 'total' => $total, 'daily' => fetchDailyTrack($pdo)]);
} catch (Throwable $e) {
    error_log('scribble-gp tracks: ' . $e->getMessage());
    jsonAnswer(503, ['error' => 'Tracks are not available']);
}
