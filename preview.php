<?php
declare(strict_types=1);
// Draws the track behind a short link as a 1200x630 picture for social networks.
require __DIR__ . '/server/store.php';

/**
 * Follows the smooth line through the control points, like spline in js/track.js.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param array<int, array{0: float, 1: float}> $control Control points.
 * @param int $parts Points between two control points.
 * @return array<int, array{0: float, 1: float}> Line.
 */
function smoothLine(array $control, int $parts): array
{
    $m = count($control);
    $line = [];
    for ($i = 0; $i < $m; $i++) {
        [$a, $b, $c, $d] = [$control[($i + $m - 1) % $m], $control[$i], $control[($i + 1) % $m], $control[($i + 2) % $m]];
        for ($s = 0; $s < $parts; $s++) {
            $t = $s / $parts;
            $p = [];
            foreach ([0, 1] as $x) {
                $p[] = 0.5 * (2 * $b[$x] + ($c[$x] - $a[$x]) * $t + (2 * $a[$x] - 5 * $b[$x] + 4 * $c[$x] - $d[$x]) * $t ** 2 + (3 * $b[$x] - $a[$x] - 3 * $c[$x] + $d[$x]) * $t ** 3);
            }
            $line[] = $p;
        }
    }
    return $line;
}

/**
 * Draws the picture.
 *
 * @author Mertcan Ekren <mertcanekren@gmail.com>
 * @param array<int, array{0: float, 1: float}> $control Control points.
 */
function drawPreview(array $control): void
{
    // Drawn at double size and scaled down, which smooths the edges.
    $w = 2400;
    $h = 1260;
    $image = imagecreatetruecolor($w, $h);
    imagefill($image, 0, 0, imagecolorallocate($image, 243, 239, 226));
    $grid = imagecolorallocate($image, 214, 219, 224);
    imagesetthickness($image, 3);
    for ($x = 60; $x < $w; $x += 90) {
        imageline($image, $x, 0, $x, $h, $grid);
    }
    for ($y = 45; $y < $h; $y += 90) {
        imageline($image, 0, $y, $w, $y, $grid);
    }
    $line = smoothLine($control, (int) ceil(2400 / count($control)));
    $xs = array_column($line, 0);
    $ys = array_column($line, 1);
    $scale = min(($w - 320) / max(1, max($xs) - min($xs)), ($h - 260) / max(1, max($ys) - min($ys)));
    $midX = (max($xs) + min($xs)) / 2;
    $midY = (max($ys) + min($ys)) / 2;
    $dots = array_map(static fn(array $p): array => [(int) round($w / 2 + ($p[0] - $midX) * $scale), (int) round($h / 2 + ($p[1] - $midY) * $scale)], $line);
    foreach ([[84, [35, 48, 79]], [70, [255, 253, 246]], [58, [58, 62, 72]]] as [$size, $rgb]) {
        $color = imagecolorallocate($image, ...$rgb);
        foreach ($dots as [$x, $y]) {
            imagefilledellipse($image, $x, $y, $size, $size, $color);
        }
    }
    $white = imagecolorallocate($image, 255, 253, 246);
    $walked = 0.0;
    foreach ($dots as $i => [$x, $y]) {
        [$px, $py] = $dots[$i ? $i - 1 : 0];
        $walked += hypot($x - $px, $y - $py);
        if (fmod($walked, 90) < 42) {
            imagefilledellipse($image, $x, $y, 7, 7, $white);
        }
    }
    $small = imagecreatetruecolor(1200, 630);
    imagecopyresampled($small, $image, 0, 0, 0, 0, 1200, 630, $w, $h);
    header('Content-Type: image/png');
    header('Cache-Control: public, max-age=604800');
    imagepng($small, null, 8);
}

$code = $_GET['c'] ?? '';
$track = null;
$status = 404;
try {
    if (function_exists('imagecreatetruecolor') && is_string($code) && preg_match('/\A[A-Za-z0-9]{6}\z/', $code)) {
        $text = findTrack(database(settings()), $code);
        $track = $text === null ? null : readTrack($text);
    }
} catch (Throwable $e) {
    error_log('scribble-gp preview: ' . $e->getMessage());
    $status = 503;
}
if ($track) {
    drawPreview($track['control']);
} else {
    http_response_code($status);
}
