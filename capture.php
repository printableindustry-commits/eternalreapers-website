<?php
// Eternal Reapers V2.5 — affichage d'une capture pour <img> (lot L8, §6.1). GET capture.php?id=<32hex>&s=membre|officiers
// « s » choisit le cookie de session (une balise img ne peut pas envoyer X-ER2-Space). Mêmes droits que listCaptures.
// Toute erreur répond 404 sans détail.
define('ER2', 1);
require __DIR__ . '/lib.php';
require __DIR__ . '/lib_events.php';
require __DIR__ . '/lib_api.php';
require __DIR__ . '/lib_captures.php';

function er2_cap_404(): void {
    http_response_code(404);
    header('Content-Type: text/plain; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    exit;
}

if (!in_array($_SERVER['REQUEST_METHOD'] ?? '', ['GET', 'HEAD'], true)) er2_cap_404();
$id = $_GET['id'] ?? null;
$s = $_GET['s'] ?? null;
if (!er2_cap_id_ok($id) || !in_array($s, ['membre', 'officiers'], true)) er2_cap_404();
// L'espace vient du paramètre : er2_user lit l'en-tête X-ER2-Space
$_SERVER['HTTP_X_ER2_SPACE'] = $s;
$db = er2_read('db');
if (!$db) er2_cap_404();
$u = er2_user($db, false);
if (!$u) er2_cap_404();
$f = er2_cap_find(er2_media_read(), $id);
if (!$f) er2_cap_404();
[$key, $c] = $f;
$ev = er2_event($db, $key);
if (!$ev || !in_array((string)($c['part'] ?? ''), er2_cap_scope($db, $ev, $u), true)) er2_cap_404();
$bytes = er2_cap_bytes($key, $id);
if ($bytes === null) er2_cap_404();
$mime = in_array($c['mime'] ?? '', ['image/webp', 'image/jpeg', 'image/png'], true) ? $c['mime'] : 'application/octet-stream';

header('Content-Type: ' . $mime);
header('Content-Length: ' . strlen($bytes));
header('X-Content-Type-Options: nosniff');
header("Content-Security-Policy: default-src 'none'");
header('Cross-Origin-Resource-Policy: same-origin');
header('Cache-Control: private, max-age=86400');
header('Content-Disposition: inline');
header('X-Robots-Tag: noindex, nofollow');
header('Referrer-Policy: no-referrer');
if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'HEAD') echo $bytes;
