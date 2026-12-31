<?php
declare(strict_types=1);
// Serves index.html. For a short link it adds the track and a preview for social networks.
require __DIR__ . '/server/store.php';

$page = (string) file_get_contents(__DIR__ . '/index.html');
$code = $_GET['c'] ?? '';
header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-cache');

if ($code !== '') {
    $text = null;
    $base = '';
    $status = 404;
    try {
        if (is_string($code) && preg_match('/\A[A-Za-z0-9]{6}\z/', $code)) {
            $config = settings();
            $base = $config['base_url'];
            $text = findTrack(database($config), $code);
        }
    } catch (Throwable $e) {
        error_log('scribble-gp open: ' . $e->getMessage());
        $status = 503;
    }
    $track = $text === null ? null : readTrack($text);
    // The game shows its "broken link" message when the content is not a track.
    $tags = ['name="scribble-track"' => $track ? $text : '-'];
    if ($track) {
        $title = $track['ms'] ? 'Beat ' . lapTime($track['ms']) . ' on this track' : 'Race on this hand-drawn track';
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
}
echo $page;
