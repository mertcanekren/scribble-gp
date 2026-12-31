<?php
declare(strict_types=1);
// Serves index.html. For a short link it adds the current record track and a preview for social networks.
require __DIR__ . '/server/store.php';

$page = (string) file_get_contents(__DIR__ . '/index.html');
$code = $_GET['c'] ?? '';
header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-cache');

if ($code !== '') {
    $row = null;
    $text = null;
    $base = '';
    $status = 404;
    try {
        if (is_string($code) && preg_match('/\A[A-Za-z0-9]{6}\z/', $code)) {
            $config = settings();
            $base = $config['base_url'];
            $row = findTrackRow(database($config), $code);
            $text = $row ? ($row['best_track'] ?: $row['track']) : null;
        }
    } catch (Throwable $e) {
        error_log('scribble-gp open: ' . $e->getMessage());
        $status = 503;
    }
    $track = $text === null ? null : readTrack((string) $text);
    // The game shows its "broken link" message when the content is not a track.
    $tags = ['name="scribble-track"' => $track ? (string) $text : '-'];
    if ($track && $row) {
        $holder = (string) ($row['best_nick'] !== '' ? $row['best_nick'] : $row['creator_nick']);
        $trackTitle = (string) ($row['title'] ?? '');
        $surface = cleanSurface($row['surface'] ?? 'asphalt');
        $prefix = $trackTitle !== '' ? ($trackTitle . ' — ') : '';
        $title = $track['ms']
            ? ($prefix . 'Beat ' . lapTime($track['ms']) . ($holder !== '' ? ' by ' . $holder : '') . ' on this track')
            : ($prefix . 'Race on this hand-drawn track');
        $tags['name="scribble-code"'] = $code;
        $tags['name="scribble-surface"'] = $surface;
        if ($trackTitle !== '') {
            $tags['name="scribble-title"'] = $trackTitle;
        }
        if ($holder !== '') {
            $tags['name="scribble-holder"'] = $holder;
        }
        $tags += [
            'property="og:type"' => 'website',
            'property="og:site_name"' => 'Scribble GP',
            'property="og:title"' => $title,
            'property="og:description"' => 'Somebody drew it with one line. Race the ghost, or draw your own.',
            'property="og:url"' => $base . $code,
            'name="twitter:card"' => 'summary_large_image',
        ];
        if (function_exists('imagecreatetruecolor')) {
            $tags += [
                'property="og:image"' => $base . 'preview.php?c=' . $code,
                'property="og:image:width"' => '1200',
                'property="og:image:height"' => '630',
            ];
        }
    } else {
        http_response_code($status);
    }
    $html = '';
    foreach ($tags as $name => $content) {
        $html .= "<meta $name content=\"" . htmlspecialchars($content, ENT_QUOTES, 'UTF-8') . "\">\n";
    }
    $page = str_replace('</head>', $html . '</head>', $page);
} else {
    $base = '';
    try {
        $base = settings()['base_url'];
    } catch (Throwable $e) {
        // Leave base empty when config.php is missing on static setups.
    }
    if ($base !== '') {
        $tags = [
            'property="og:type"' => 'website',
            'property="og:site_name"' => 'Scribble GP',
            'property="og:title"' => 'Scribble GP — Draw a line, race on it',
            'property="og:description"' => 'Draw one line on paper. It folds into a 3D race track. Beat the #1 ghost and climb the leaderboard.',
            'property="og:url"' => $base,
            'property="og:image"' => $base . 'og-image.png',
            'property="og:image:width"' => '1200',
            'property="og:image:height"' => '630',
            'name="twitter:card"' => 'summary_large_image',
        ];
        $html = '';
        foreach ($tags as $name => $content) {
            $html .= "<meta $name content=\"" . htmlspecialchars($content, ENT_QUOTES, 'UTF-8') . "\">\n";
        }
        $page = str_replace('</head>', $html . '</head>', $page);
    }
}
echo $page;
