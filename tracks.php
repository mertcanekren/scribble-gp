<?php
declare(strict_types=1);
// Lists community tracks (GET ?sort=popular|recent&limit=24&offset=0) or returns one track with its leaderboard (GET ?c=x7Kp2q).
require __DIR__ . '/server/store.php';

if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
    header('Allow: GET');
    jsonAnswer(405, ['error' => 'GET only']);
}

try {
    $pdo = database(settings());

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
            'track' => (string) ($row['best_track'] ?: $row['track']),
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
        "SELECT code, creator_nick, best_ms, best_nick, laps_count, created_at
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
            'creator_nick' => (string) $row['creator_nick'],
            'best_ms' => $row['best_ms'] !== null ? (int) $row['best_ms'] : null,
            'best_nick' => (string) $row['best_nick'],
            'laps_count' => (int) $row['laps_count'],
            'created_at' => (string) $row['created_at'],
        ];
    }

    $total = (int) $pdo->query('SELECT COUNT(*) FROM scribble_tracks')->fetchColumn();
    jsonAnswer(200, ['tracks' => $tracks, 'total' => $total]);
} catch (Throwable $e) {
    error_log('scribble-gp tracks: ' . $e->getMessage());
    jsonAnswer(503, ['error' => 'Tracks are not available']);
}
