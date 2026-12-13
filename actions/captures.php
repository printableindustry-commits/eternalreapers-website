<?php
defined('ER2') || exit;
// Lot L8 — captures d'écran, détections proposées par l'IA (MCP) et validation humaine, jetons MCP (§5.10).
// Écritures annexes : media.php et secrets.php par leurs propres verrous, toujours APRÈS celui de db (jamais imbriqués).
require_once __DIR__ . '/../lib_captures.php';

/** Item d'une détection par son numéro, ou null. */
function er2_capx_item(array $det, $i): ?array {
    foreach (er2_map($det['items'] ?? null) as $it) if (is_array($it) && (int)($it['i'] ?? -1) === $i) return $it;
    return null;
}

/** Applique une résolution à une détection (en mémoire). */
function er2_capx_apply(array &$det, array $op): void {
    $det['items'] = er2_map($det['items'] ?? null);
    if ($op['i'] === null) {
        $max = -1;
        foreach ($det['items'] as $it) $max = max($max, (int)($it['i'] ?? -1));
        $det['items'][] = ['i' => $max + 1, 'read' => $op['read'], 'part' => $op['part'], 'side' => 'ally', 'mid' => $op['mid'], 'suggest' => null, 'st' => $op['st'], 'manual' => true];
        return;
    }
    foreach ($det['items'] as $k => $it) {
        if ((int)($it['i'] ?? -1) !== $op['i']) continue;
        $det['items'][$k]['st'] = $op['st'];
        if (array_key_exists('mid', $op)) $det['items'][$k]['mid'] = $op['mid'];
    }
}

/** Adresse de base du site (pour les URL MCP affichées à l'officier). */
function er2_capx_base(): string {
    $https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https';
    $host = preg_replace('/[^A-Za-z0-9.:\-\[\]]/', '', (string)($_SERVER['HTTP_HOST'] ?? 'localhost'));
    $dir = rtrim(str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? '/')), '/');
    return ($https ? 'https' : 'http') . '://' . $host . $dir;
}

/** État public des jetons MCP (jamais l'empreinte). */
function er2_capx_tokens(): array {
    $out = [];
    foreach (er2_map(er2_secrets_read()['mcp'] ?? null) as $t) {
        if (!is_array($t)) continue;
        $out[] = ['id' => (string)$t['id'], 'label' => (string)($t['label'] ?? ''), 'by' => (string)($t['by'] ?? ''), 'created' => (int)($t['created'] ?? 0),
            'exp' => (int)($t['exp'] ?? 0), 'last' => (int)($t['last'] ?? 0), 'revoked' => !empty($t['revoked'])];
    }
    usort($out, fn($a, $b) => $b['created'] <=> $a['created']);
    return $out;
}
/** Dernier usage d'un jeton actif (secondes), 0 sinon. */
function er2_capx_mcp_last(): int {
    $last = 0;
    foreach (er2_capx_tokens() as $t) if (!$t['revoked'] && $t['exp'] > time()) $last = max($last, $t['last']);
    return $last;
}

return [

    /* ---------- captures ---------- */

    // Événements récents (60 jours, jusqu'à demain) avec leurs captures et l'état des détections
    'captureEvents' => ['role' => 'officer', 'fn' => function ($db, ER2Ctx $ctx) {
        $media = er2_media_read();
        $today = date('Y-m-d');
        $from = date('Y-m-d', strtotime("$today -60 days"));
        $to = date('Y-m-d', strtotime("$today +1 day"));
        $out = [];
        foreach (er2_events($db, $from, $to) as $e) {
            $caps = er2_map($media['caps'][$e['key']] ?? null);
            $det = er2_map($media['det'][$e['key']] ?? null);
            if ($e['cancelled'] && !$caps && !$det) continue;
            $out[] = ['key' => $e['key'], 'label' => $e['label'], 'date' => $e['date'], 'time' => $e['time'], 'type' => $e['type'], 'cancelled' => $e['cancelled'],
                'caps' => count($caps), 'det' => !$det ? 'none' : (!empty($det['validated']) ? 'validated' : 'pending')];
        }
        $out = array_reverse($out);
        // Par défaut : le plus récent qui a des captures ou une proposition, sinon le plus récent passé
        $def = null;
        foreach ($out as $e) if ($e['date'] <= $to && ($e['caps'] || $e['det'] !== 'none')) { $def = $e['key']; break; }
        if ($def === null) foreach ($out as $e) if ($e['date'] <= $today && !$e['cancelled']) { $def = $e['key']; break; }
        if ($def === null && $out) $def = $out[0]['key'];
        return ['events' => $out, 'default' => $def, 'mcpLast' => er2_capx_mcp_last(), 'now' => time()];
    }],

    'listCaptures' => ['role' => 'lead', 'fn' => function ($db, ER2Ctx $ctx) {
        $ev = $ctx->event('event');
        if (!er2_cap_scope($db, $ev, $ctx->u)) er2_fail(403, 'accès refusé');
        return er2_cap_list($db, $ev, $ctx->u);
    }],

    // L'auteur tant que la validation n'est pas faite, ou un officier
    'deleteCapture' => ['role' => 'lead', 'fn' => function ($db, ER2Ctx $ctx) {
        $id = $ctx->in['id'] ?? null;
        if (!er2_cap_id_ok($id)) er2_fail(404, 'Capture introuvable');
        $media = er2_media_read();
        $f = er2_cap_find($media, $id);
        if (!$f) er2_fail(404, 'Capture introuvable');
        [$key, $c] = $f;
        $u = $ctx->u;
        if (!er2_is_officer($u)) {
            $ev = er2_event($db, $key);
            $validated = !empty($media['det'][$key]['validated']);
            if (!$ev || ($c['by'] ?? '') !== $u['id'] || !in_array((string)$c['part'], er2_cap_scope($db, $ev, $u), true)) er2_fail(404, 'Capture introuvable');
            if ($validated) er2_fail(409, 'Les présences sont déjà validées : demande à un officier.');
        }
        $left = 0;
        er2_media_update(function (&$m) use ($key, $id, &$left) {
            $m['caps'][$key] = array_values(array_filter(er2_map($m['caps'][$key] ?? null), fn($x) => ($x['id'] ?? '') !== $id));
            $left = count($m['caps'][$key]);
            if (!$m['caps'][$key]) unset($m['caps'][$key]);
        });
        er2_cap_unlink($key, [$id]);
        $ctx->log('capture.del', ['event' => $key, 'id' => $id]);
        return ['ok' => true, 'count' => $left];
    }],

    'purgeCaptures' => ['role' => 'officer', 'fn' => function ($db, ER2Ctx $ctx) {
        $key = $ctx->in['event'] ?? null;
        if (!is_string($key) || !er2_cap_key_ok($key)) er2_fail(404, 'Événement introuvable');
        $ids = [];
        er2_media_update(function (&$m) use ($key, &$ids) {
            foreach (er2_map($m['caps'][$key] ?? null) as $c) if (er2_cap_id_ok($c['id'] ?? null)) $ids[] = $c['id'];
            unset($m['caps'][$key]);
        });
        $dir = er2_cap_root() . "/$key";
        foreach (glob("$dir/*.php") ?: [] as $f) { $b = basename($f, '.php'); if (er2_cap_id_ok($b)) $ids[] = $b; }
        er2_cap_unlink($key, array_unique($ids));
        $ctx->log('capture.del', ['event' => $key, 'n' => count(array_unique($ids)), 'purge' => true]);
        return ['ok' => true, 'n' => count(array_unique($ids))];
    }],

    /* ---------- détections ---------- */

    'detections' => ['role' => 'officer', 'fn' => function ($db, ER2Ctx $ctx) {
        $ev = $ctx->event('event');
        $media = er2_media_read();
        return er2_det_view($db, $ev, $media) + ['captures' => er2_cap_list($db, $ev, $ctx->u, $media), 'mcpLast' => er2_capx_mcp_last(), 'now' => time()];
    }],

    // Correction d'une ligne : présent (avec le membre), ignoré, non vu, à associer ; sans « i » : ajoute un membre vu à la main
    'resolveDetection' => ['role' => 'officer', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $ev = $ctx->event('event');
        $media = er2_media_read();
        $det = er2_map($media['det'][$ev['key']] ?? null);
        $st = $ctx->pick('st', ['present', 'ignored', 'notseen', 'assoc']);
        $roster = er2_cap_roster($d, $ev);
        $i = $ctx->in['i'] ?? null;
        $op = ['st' => $st];
        if ($i === null) {
            $mid = $ctx->in['mid'] ?? null;
            if ($st !== 'present' || !is_string($mid) || !isset($roster[$mid])) er2_fail(400, 'Ce joueur n\'est pas placé dans cet événement.');
            $op += ['i' => null, 'mid' => $mid, 'read' => $roster[$mid]['n'], 'part' => $roster[$mid]['part']];
            $item = null;
        } else {
            if (!is_int($i)) er2_fail(400, 'valeur i invalide');
            $item = er2_capx_item($det, $i);
            if (!$item) er2_fail(404, 'Ligne introuvable');
            $op['i'] = $i;
            if (array_key_exists('mid', $ctx->in)) {
                $mid = $ctx->in['mid'];
                if ($mid !== null && (!is_string($mid) || !isset($roster[$mid]))) er2_fail(400, 'Ce joueur n\'est pas placé dans cet événement.');
                $op['mid'] = $mid;
            }
            $mid = array_key_exists('mid', $op) ? $op['mid'] : ($item['mid'] ?? null);
            if ($st === 'present' && (!is_string($mid) || !isset($roster[$mid]))) er2_fail(400, 'Choisis le membre correspondant.');
            if ($st === 'present') $op['mid'] = $mid;
        }
        // Mémoriser l'alias : le pseudo lu est ajouté aux alias appris du membre (10 au maximum)
        $learned = false;
        if (!empty($ctx->in['learn']) && $item && $st === 'present') {
            $a = er2_norm($item['read'] ?? '');
            $mid = $op['mid'];
            $m = $d['members'][$mid];
            $aka = array_values(array_filter(er2_map($m['aka'] ?? null), 'is_string'));
            if ($a !== '' && mb_strlen($a) <= 32 && $a !== er2_norm($m['n']) && !in_array($a, $aka, true)) {
                $aka[] = $a;
                $d['members'][$mid]['aka'] = array_slice($aka, -10);
                $learned = true;
            }
        }
        $key = $ev['key'];
        $ctx->after[] = function () use ($key, $op) {
            er2_media_update(function (&$m) use ($key, $op) {
                if (!isset($m['det'][$key])) $m['det'][$key] = ['ts' => time(), 'by' => '', 'clan' => '', 'items' => [], 'enemies' => [], 'validated' => null];
                er2_capx_apply($m['det'][$key], $op);
            });
        };
        if (!$det) $det = ['ts' => time(), 'by' => '', 'clan' => '', 'items' => [], 'enemies' => [], 'validated' => null];
        er2_capx_apply($det, $op);
        $media['det'][$key] = $det;
        return er2_det_view($d, $ev, $media) + ['learned' => $learned];
    }],

    'setOpponentClan' => ['role' => 'officer', 'fn' => function ($db, ER2Ctx $ctx) {
        $ev = $ctx->event('event');
        $clan = $ctx->str('clan', 40);
        $by = $ctx->identity()['name'];
        er2_media_update(function (&$m) use ($ev, $clan, $by) {
            if (!isset($m['det'][$ev['key']])) $m['det'][$ev['key']] = ['ts' => time(), 'by' => $by, 'clan' => '', 'items' => [], 'enemies' => [], 'validated' => null];
            $m['det'][$ev['key']]['clan'] = $clan;
        });
        return ['ok' => true, 'clan' => $clan];
    }],

    // Présence « oui » des membres vus, « non » des non vus si demandé. Jamais d'écrasement d'une saisie différente sans force.
    'validateDetections' => ['role' => 'officer', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $ev = $ctx->event('event');
        $unseen = $ctx->pick('unseen', ['keep', 'absent']);
        $force = !empty($ctx->in['force']);
        // keep : l'officier garde les saisies en conflit telles quelles et termine quand même la validation
        $keep = !$force && !empty($ctx->in['keep']);
        $media = er2_media_read();
        $det = er2_map($media['det'][$ev['key']] ?? null);
        if (!$det) er2_fail(404, 'Aucune détection pour cet événement');
        $roster = er2_cap_roster($d, $ev);
        $want = [];
        foreach (er2_map($det['items'] ?? null) as $it) {
            if (($it['st'] ?? '') === 'present' && is_string($it['mid'] ?? null) && isset($roster[$it['mid']])) $want[$it['mid']] = 'oui';
        }
        if ($unseen === 'absent') foreach ($roster as $id => $_) if (!isset($want[$id])) $want[$id] = 'non';
        $k = $ev['keys'];
        $date = $k['date'];
        $conflicts = [];
        $written = 0;
        foreach ($want as $id => $v) {
            $cur = (string)($d['presence'][$id][$date][$k['p']] ?? '');
            if ($cur === $v) continue;
            if ($cur !== '' && !$force) { $conflicts[] = ['id' => $id, 'n' => $roster[$id]['n'], 'cur' => $cur, 'want' => $v]; continue; }
            $d['presence'][$id][$date][$k['p']] = $v;
            if (function_exists('er2_core_manual')) er2_core_manual($d, $id, $date, $k['p']);   // validé par un officier : plus automatique
            // t : équipe (ou partie) du moment, jamais réécrite
            if (empty($d['presence'][$id][$date]['t'])) {
                $team = (string)($d['members'][$id]['team'] ?? '');
                $d['presence'][$id][$date]['t'] = $team !== '' ? $team : $roster[$id]['part'];
            }
            $written++;
        }
        $clan = (string)($det['clan'] ?? '');
        if ($clan !== '' && empty($d['notes'][$k['rk']]['clan'])) $d['notes'][$k['rk']]['clan'] = mb_substr($clan, 0, 60);
        $done = !$conflicts || $keep;
        $ts = time();
        if ($done) {
            $key = $ev['key'];
            $enemies = array_values(array_filter(er2_map($det['enemies'] ?? null), 'is_string'));
            $ctx->after[] = function () use ($key, $date, $clan, $enemies, $ts) {
                er2_media_update(function (&$m) use ($key, $date, $clan, $enemies, $ts) {
                    if ($clan !== '') {
                        $ck = er2_norm($clan);
                        if ($ck !== '') {
                            $o = er2_map($m['opp'][$ck] ?? null) + ['name' => $clan, 'wars' => [], 'players' => []];
                            $o['name'] = $clan;
                            if (!in_array($date, $o['wars'], true)) $o['wars'][] = $date;
                            $o['players'] = er2_map($o['players']);
                            foreach ($enemies as $e) {
                                $pk = er2_norm($e);
                                if ($pk === '') continue;
                                $p = er2_map($o['players'][$pk] ?? null) + ['n' => $e, 'seen' => []];
                                if (!in_array($date, $p['seen'], true)) $p['seen'][] = $date;
                                $o['players'][$pk] = $p;
                            }
                            $m['opp'][$ck] = $o;
                        }
                    }
                    if (isset($m['det'][$key])) $m['det'][$key]['validated'] = $ts;
                });
            };
            $ctx->log('detect.validate', ['event' => $key, 'written' => $written, 'unseen' => $unseen, 'force' => $force, 'kept' => $keep ? count($conflicts) : 0]);
        }
        return ['ok' => $done, 'written' => $written, 'conflicts' => $conflicts, 'validated' => $done ? $ts : null];
    }],

    /* ---------- jetons MCP ---------- */

    'mcpTokens' => ['role' => 'officer', 'fn' => function ($db, ER2Ctx $ctx) {
        return ['tokens' => er2_capx_tokens(), 'endpoint' => er2_capx_base() . '/mcp.php', 'now' => time()];
    }],

    // Le jeton n'est affiché qu'une fois ; seule son empreinte sha256 est gardée
    'mcpCreate' => ['role' => 'officer', 'fn' => function ($db, ER2Ctx $ctx) {
        $label = $ctx->str('label', 40);
        $by = $ctx->identity()['name'];
        if ($label === '') $label = "Claude de $by";
        $token = rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
        $now = time();
        $exp = $now + 90 * 86400;
        $id = er2_secrets_update(function (&$s) use ($token, $label, $by, $now, $exp) {
            $s['mcp'] = array_values(er2_map($s['mcp'] ?? null));
            $active = count(array_filter($s['mcp'], fn($t) => empty($t['revoked']) && (int)($t['exp'] ?? 0) > $now));
            if ($active >= 5) return null;
            $n = 0;
            foreach ($s['mcp'] as $t) if (preg_match('/^t(\d+)$/', (string)($t['id'] ?? ''), $x)) $n = max($n, (int)$x[1]);
            $id = 't' . ($n + 1);
            $s['mcp'][] = ['id' => $id, 'hash' => hash('sha256', $token), 'label' => $label, 'by' => $by, 'created' => $now, 'exp' => $exp, 'last' => 0, 'revoked' => false];
            // On ne garde que les 30 derniers jetons (les révoqués et expirés anciens partent)
            if (count($s['mcp']) > 30) $s['mcp'] = array_slice($s['mcp'], -30);
            return $id;
        });
        if ($id === null) er2_fail(409, '5 jetons actifs au maximum : révoque un jeton avant d\'en créer un autre.');
        $ctx->log('mcp.create', ['id' => $id, 'label' => $label]);
        $url = er2_capx_base() . '/mcp.php';
        return ['id' => $id, 'token' => $token, 'url' => $url, 'urlWithKey' => $url . '?k=' . $token, 'exp' => $exp, 'label' => $label];
    }],

    'mcpRevoke' => ['role' => 'officer', 'fn' => function ($db, ER2Ctx $ctx) {
        $id = $ctx->str('id', 12, '/^t\d{1,6}$/');
        $found = er2_secrets_update(function (&$s) use ($id) {
            foreach (er2_map($s['mcp'] ?? null) as $k => $t) if (($t['id'] ?? '') === $id) { $s['mcp'][$k]['revoked'] = true; return true; }
            return false;
        });
        if (!$found) er2_fail(404, 'Jeton introuvable');
        $ctx->log('mcp.revoke', ['id' => $id]);
        return ['ok' => true, 'tokens' => er2_capx_tokens()];
    }],
];
