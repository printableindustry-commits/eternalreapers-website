<?php
// Eternal Reapers V2 — API unique. Répartiteur central : chaque action déclare son rôle, contrôlé avant l'exécution
// et recontrôlé sous le verrou pour toute écriture. Chaque réponse est filtrée selon les droits de la personne connectée.
define('ER2', 1);
require __DIR__ . '/lib.php';
require __DIR__ . '/lib_events.php';
require __DIR__ . '/lib_api.php';
if (is_file(__DIR__ . '/lib_notify.php')) require_once __DIR__ . '/lib_notify.php';

const ER2_MODULES = ['core', 'public', 'member', 'group', 'events', 'placement', 'members', 'stats', 'captures', 'notify', 'settings', 'reports', 'subs', 'badges', 'archive', 'allies', 'draft', 'workbook', 'activity', 'transfer'];

/** Registre des actions de tous les modules ; une action déclarée deux fois est une erreur (conflit entre lots). */
function er2_actions(): array {
    $all = [];
    foreach (ER2_MODULES as $f) {
        $file = __DIR__ . "/actions/$f.php";
        if (!is_file($file)) er2_fail(503, "Module manquant : $f");
        $list = require $file;
        if (!is_array($list)) er2_fail(500, "Module invalide : $f");
        foreach ($list as $name => $def) {
            if (isset($all[$name])) er2_fail(500, "Action en double : $name");
            if (!is_array($def) || !in_array($def['role'] ?? '', ER2_ROLES, true) || !is_callable($def['fn'] ?? null)) er2_fail(500, "Action mal déclarée : $name");
            $all[$name] = $def + ['write' => false, 'files' => [], 'module' => $f];
        }
    }
    return $all;
}

// Point d'entrée de test seulement : table {action: {role, write}}
if (isset($_GET['__actions'])) {
    if (!er2_test_mode()) er2_fail(400, 'bad request');
    $map = [];
    foreach (er2_actions() as $n => $d) $map[$n] = ['role' => $d['role'], 'write' => (bool)$d['write']];
    ksort($map);
    er2_out($map);
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') er2_fail(405, 'method');
// Protection contre les requêtes envoyées depuis un autre site
if (stripos($_SERVER['CONTENT_TYPE'] ?? '', 'application/json') !== 0 || ($_SERVER['HTTP_X_ER2'] ?? '') !== '1') er2_fail(400, 'bad request');
$in = json_decode(file_get_contents('php://input', false, null, 0, 65536), true);
if (!is_array($in) || !is_string($in['action'] ?? null)) er2_fail(400, 'bad request');
$a = $in['action'];

$ACTIONS = er2_actions();
$ctx = new ER2Ctx($in);
$ctx->action = $a;
$def = $ACTIONS[$a] ?? null;

if ($def && $def['role'] === 'public') {
    // Sans session. Les actions de connexion lisent la base elles-mêmes ('nodb').
    $db = empty($def['nodb']) ? er2_db() : null;
    $ctx->db = $db;
    $res = $def['fn']($db, $ctx);
    er2_ctx_flush($ctx);
    er2_respond($res, $ctx);
}

$db = er2_db();
$u = er2_user($db);
if (!$u) er2_fail(401, 'non connecté');
if (!$def) er2_fail(400, 'action inconnue');
er2_require($u, $def['role']);
// Comptes Root : Root Membre n'écrit jamais ; Root Chef n'écrit que les fonctions de chef sur le groupe indiqué (recette) :
// jamais une action de membre (réponses, absences, profil…), qui demande une vraie fiche. Le choix du thème est accepté sans rien enregistrer.
if (!empty($u['sys']) && $def['write']) {
    if ($a === 'setTheme') er2_respond(['ok' => true], $ctx);
    if ($u['id'] !== 'sys-chef' || !in_array($def['role'], ['chief', 'lead'], true)) er2_fail(403, 'Compte Root : cette action n\'est pas disponible.');
}
$ctx->u = $u;
$ctx->db = $db;

if (!$def['write']) {
    $res = $def['fn']($db, $ctx);
} else {
    $rev0 = '';
    $res = er2_update('db', function (&$d) use ($def, $ctx, &$rev0) {
        $rev0 = er2_rev();
        if ((int)($d['v'] ?? 1) > ER2_DB_VERSION) er2_fail(500, 'Données plus récentes que le code : restaurer le code à jour.');
        er2_migrate($d);
        // Droits relus sous le verrou : un changement de rôle ou un départ s'applique aussitôt
        $u = er2_user($d, false);        // pas d'écriture de auth.php sous le verrou de db
        if (!$u) er2_fail(401, 'non connecté');
        er2_require($u, $def['role']);
        $ctx->u = $u;
        $ctx->db = &$d;
        return $def['fn']($d, $ctx);
    }, 'er2_build_from_v1');
    $ctx->db = er2_read('db');
}
// Journal d'activité (qui fait quoi) : une ligne par action réussie ; jamais bloquant, jamais de secret (lib_activity.php)
if ($def['write'] || $a === 'setLoginId') { [$arole, $aname, $aid] = er2_act_role($u, $ctx); er2_activity_log($arole, $aname, $a, $in, $ctx->db, $aid); }
if ($def['write']) $ctx->headers[] = 'X-ER2-Rev: ' . $rev0 . ' ' . er2_rev();
er2_ctx_flush($ctx);
er2_respond($res, $ctx);

/** Réponse JSON (en-têtes supplémentaires : $ctx->headers), puis envoi des messages en attente (sans effet tant que lib_notify.php est absent). */
function er2_respond($res, ER2Ctx $ctx): void {
    if ($res === null) $res = ['ok' => true];
    http_response_code(200);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Robots-Tag: noindex, nofollow');
    header('X-Content-Type-Options: nosniff');
    foreach ($ctx->headers as $h) header($h);
    $body = json_encode($res, JSON_UNESCAPED_UNICODE);
    if (!function_exists('er2_outbox_flush')) { echo $body; exit; }
    header('Content-Length: ' . strlen($body));
    echo $body;
    if (function_exists('fastcgi_finish_request')) fastcgi_finish_request(); else flush();
    try { er2_outbox_kick(); } catch (Throwable $e) { /* un échec d'envoi n'est jamais remonté */ }
    exit;
}
