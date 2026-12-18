<?php
// Eternal Reapers V2.5 — envoi d'une capture d'écran (lot L8, §6.1). POST multipart/form-data : event, part, file.
// Droits : officier, ou chef dont le périmètre contient la partie. Image contrôlée puis ré-encodée (GD) : l'EXIF et
// tout contenu caché disparaissent. Stockage data/captures/<eventKey>/<id>.php préfixé par la garde PHP.
define('ER2', 1);
require __DIR__ . '/lib.php';
require __DIR__ . '/lib_events.php';
require __DIR__ . '/lib_api.php';
require __DIR__ . '/lib_captures.php';

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') { header('Allow: POST'); er2_fail(405, 'method'); }
// Protection contre les envois depuis un autre site : en-tête impossible à poser sans CORS
if (($_SERVER['HTTP_X_ER2'] ?? '') !== '1') er2_fail(400, 'bad request');
if ((int)($_SERVER['CONTENT_LENGTH'] ?? 0) > ER2_CAP_MAX_BODY) er2_fail(413, 'Image trop lourde (3 Mo au maximum).');
if (stripos($_SERVER['CONTENT_TYPE'] ?? '', 'multipart/form-data') !== 0) er2_fail(400, 'bad request');

$db = er2_db();
$u = er2_user($db, false);
if (!$u) er2_fail(401, 'non connecté');
if (!empty($u['sys']) && $u['id'] !== 'sys-chef') er2_fail(403, 'Compte de consultation : lecture seule.');

$key = $_POST['event'] ?? null;
$ev = is_string($key) && strlen($key) <= 20 && er2_cap_key_ok($key) ? er2_event($db, $key) : null;
if (!$ev) er2_fail(404, 'Événement introuvable');
$part = $_POST['part'] ?? null;
if (!is_string($part) || !in_array($part, $ev['parts'], true)) er2_fail(400, 'Partie invalide');
if (!in_array($part, er2_cap_scope($db, $ev, $u), true)) er2_fail(403, 'Cette partie n\'est pas la tienne.');
$today = date('Y-m-d');
if ($ev['date'] < date('Y-m-d', strtotime("$today -14 days")) || $ev['date'] > date('Y-m-d', strtotime("$today +1 day"))) {
    er2_fail(400, 'Les captures se déposent de la veille de l\'événement jusqu\'à 14 jours après.');
}
// Débit : 30 envois par 10 minutes et par personne (essais refusés compris)
er2_rate_or_429('up:' . $u['id'], ER2_CAP_RATE[0], ER2_CAP_RATE[1]);

$f = $_FILES['file'] ?? null;
if (!is_array($f) || is_array($f['error'] ?? null) || count($_FILES) !== 1) er2_fail(400, 'Un seul fichier par envoi.');
if ((int)$f['error'] === UPLOAD_ERR_INI_SIZE || (int)$f['error'] === UPLOAD_ERR_FORM_SIZE) er2_fail(413, 'Image trop lourde (3 Mo au maximum).');
if ((int)$f['error'] !== UPLOAD_ERR_OK || !is_uploaded_file($f['tmp_name'])) er2_fail(400, 'Envoi incomplet, réessaie.');
if ((int)$f['size'] > ER2_CAP_MAX_BYTES || filesize($f['tmp_name']) > ER2_CAP_MAX_BYTES) er2_fail(413, 'Image trop lourde (3 Mo au maximum).');

// Quotas par partie et par événement, vérifiés tôt (et de nouveau sous le verrou de l'index)
$list = er2_map(er2_media_read()['caps'][$ev['key']] ?? null);
if (count($list) >= ER2_CAP_PER_EVENT) er2_fail(409, '80 captures au maximum par événement.');
// Partie : 12 captures au plus ; un chef en dépose lui-même 2 au plus par partie et par événement (sa GdO)
$officer = er2_is_officer($u);
$uid = (string)$u['id'];
$perLead = er2_cap_per_lead($ev, $part);
$mineFull = fn($l) => !$officer && count(array_filter($l, fn($c) => ($c['part'] ?? '') === $part && ($c['by'] ?? '') === $uid)) >= $perLead;
$tooMany = ($perLead === 2 ? 'Deux' : 'Quatre') . ' captures au maximum par GdO : supprimes-en une pour la remplacer.';
if (count(array_filter($list, fn($c) => ($c['part'] ?? '') === $part)) >= ER2_CAP_PER_PART) er2_fail(409, '12 captures au maximum par partie.');
if ($mineFull($list)) er2_fail(409, $tooMany);

$img = er2_cap_reencode((string)file_get_contents($f['tmp_name']));

// Quota disque (300 Mo pour toutes les captures)
if (er2_captures_bytes() + strlen($img['bytes']) > er2_cap_total()) er2_fail(507, 'Espace des captures plein : demande à un officier de faire du ménage.');

// Écriture hors verrou dans un fichier temporaire, puis renommage ; index sous le verrou de media
$dir = er2_cap_root() . '/' . $ev['key'];
if (!is_dir($dir) && !@mkdir($dir, 0755, true) && !is_dir($dir)) er2_fail(500, 'stockage indisponible');
$id = bin2hex(random_bytes(16));
$tmp = "$dir/$id.tmp";
if (file_put_contents($tmp, ER2_GUARD . $img['bytes']) === false || !rename($tmp, "$dir/$id.php")) { @unlink($tmp); er2_fail(500, 'écriture impossible'); }

$byName = er2_is_officer($u) ? er2_officer_identity($db)['name'] : $u['n'];
$entry = ['id' => $id, 'part' => $part, 'by' => $u['id'], 'byName' => $byName, 'ts' => time(), 'w' => $img['w'], 'h' => $img['h'],
    'bytes' => strlen($img['bytes']), 'mime' => $img['mime']];
$res = null;
// Si l'index échoue (quota atteint entre-temps, erreur de stockage), le fichier est supprimé : pas d'orphelin
register_shutdown_function(function () use (&$res, $dir, $id) { if (!is_int($res)) @unlink("$dir/$id.php"); });
$res = er2_media_update(function (&$m) use ($ev, $part, $entry, $mineFull) {
    $list = array_values(er2_map($m['caps'][$ev['key']] ?? null));
    if (count($list) >= ER2_CAP_PER_EVENT) return 'event';
    if (count(array_filter($list, fn($c) => ($c['part'] ?? '') === $part)) >= ER2_CAP_PER_PART) return 'part';
    if ($mineFull($list)) return 'mine';
    $list[] = $entry;
    $m['caps'][$ev['key']] = $list;
    return count(array_filter($list, fn($c) => ($c['part'] ?? '') === $part));
});
if ($res === 'event') er2_fail(409, '80 captures au maximum par événement.');
if ($res === 'part') er2_fail(409, '12 captures au maximum par partie.');
if ($res === 'mine') er2_fail(409, $tooMany);

er2_log('capture.add', ['event' => $ev['key'], 'part' => $part, 'id' => $id], $byName);
er2_out(['id' => $id, 'part' => $part, 'count' => $res]);
