<?php
defined('ER2') || exit;
// Paramètres du clan (lot L10, écran 10, SPEC §5.12) : camp, informations du clan, journal, diagnostic, reprise de la V1.
require_once __DIR__ . '/../lib_v1sync.php';

const ER2_STG_CAMP_DELAY = 7 * 86400;
const ER2_STG_LOG_TYPES = ['member.add', 'member.code', 'access.ask', 'member.merge', 'member.loginid', 'member.aka', 'member.remove', 'rank.set', 'camp.set', 'camp.force', 'event.create', 'event.cancel',
    'notify.set', 'hook.fail', 'cron.run', 'mcp.create', 'mcp.revoke', 'mcp.call', 'capture.add', 'capture.del', 'detect.validate', 'points.add', 'migrate',
    'report.send', 'report.read', 'report.reply', 'import.history', 'draft.apply', 'ally.save', 'ally.delete', 'archive.edit', 'archive.delete',
    'import.workbook', 'root.login', 'root.password', 'retention.set'];

/** Heure HH:MM. */
function er2_stg_time($v, string $k): string {
    if (!is_string($v) || !preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $v)) er2_fail(400, "heure invalide : $k");
    return $v;
}
/** Texte court sans caractère de contrôle. */
function er2_stg_text($v, string $k, int $min, int $max): string {
    if (!is_string($v)) er2_fail(400, "champ $k invalide");
    $v = trim(preg_replace('/[\x00-\x1f\x7f]/u', '', $v) ?? '');
    $n = mb_strlen($v);
    if ($n < $min || $n > $max) er2_fail(400, $min ? "$k : de $min à $max caractères" : "$k : $max caractères au maximum");
    return $v;
}
/** Découpage d'un type : « 12 » (12 parties) ou « 1xN » (une partie de N joueurs, 1 à 50). */
function er2_stg_layouts($in, array $cur): array {
    if (!is_array($in)) er2_fail(400, 'découpage invalide');
    $re = '/^(12|1x([1-9]|[1-4][0-9]|50))$/';
    $out = $cur;
    foreach ($in as $type => $v) {
        if ($type === 'ombre') {
            if (!is_array($v)) er2_fail(400, 'découpage invalide');
            $om = [];
            foreach ($v as $t => $x) {
                if (!in_array($t, ER2_EVENT_TYPES, true) || !is_string($x) || !preg_match($re, $x)) er2_fail(400, 'découpage invalide');
                $om[$t] = $x;
            }
            $out['ombre'] = $om;   // remplacé en entier : une clé absente reprend la valeur du camp Immortel
            continue;
        }
        if (!in_array($type, ER2_EVENT_TYPES, true) || !is_string($v) || !preg_match($re, $v)) er2_fail(400, 'découpage invalide');
        $out[$type] = $v;
    }
    $out['ombre'] = er2_map($out['ombre'] ?? null);
    return $out;
}
/** Retire d'une entrée du journal tout ce qui pourrait ressembler à un secret (défense en profondeur). */
function er2_stg_log_clean($e): array {
    $e = er2_map($e);
    $data = [];
    foreach (er2_map($e['data'] ?? null) as $k => $v) {
        if (preg_match('/url|token|tok|hash|pin|code|key|password|secret/i', (string)$k)) continue;
        if (is_string($v) && preg_match('~https?://|api/webhooks~i', $v)) continue;
        $data[$k] = is_scalar($v) || $v === null ? $v : json_encode($v, JSON_UNESCAPED_UNICODE);
    }
    return ['ts' => (int)($e['ts'] ?? 0), 'type' => (string)($e['type'] ?? ''), 'by' => (string)($e['by'] ?? ''), 'data' => (object)$data];
}
/** Taille cumulée d'un dossier (octets). */
function er2_stg_dir_bytes(string $dir): int {
    if (!is_dir($dir)) return 0;
    $n = 0;
    $it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($dir, FilesystemIterator::SKIP_DOTS));
    foreach ($it as $f) if ($f->isFile()) $n += $f->getSize();
    return $n;
}

return [
    // Camp du clan : Immortel / Ombre, un changement tous les 7 jours sauf forçage (« c'était une erreur »)
    'setCamp' => ['role' => 'officer', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $camp = $ctx->pick('camp', ['immortel', 'ombre']);
        $force = $ctx->has('force') ? $ctx->bool('force') : false;
        $s = er2_settings($d['settings'] ?? []);
        if ($camp === $s['camp']) er2_fail(409, 'Le clan est déjà dans ce camp.');
        $since = time() - (int)($s['campChangedAt'] ?? 0);
        $locked = !empty($s['campChangedAt']) && $since < ER2_STG_CAMP_DELAY;
        if ($locked && !$force) {
            $days = (int)ceil((ER2_STG_CAMP_DELAY - $since) / 86400);
            er2_fail(409, "Changement de camp possible dans $days jour" . ($days > 1 ? 's' : '') . '. Coche « forcer » si c\'était une erreur.');
        }
        $id = $ctx->identity();
        if ($force && !empty($s['strictRanks']) && $id['level'] < 2) er2_fail(403, 'Ton rang ne permet pas de forcer le changement de camp.');
        $forced = $locked && $force;
        $d['settings']['camp'] = $camp;
        $d['settings']['campChangedAt'] = time();
        $log = is_array($d['campLog'] ?? null) ? array_values($d['campLog']) : [];
        $log[] = ['from' => $s['camp'], 'to' => $camp, 'ts' => time(), 'by' => $id['name'], 'forced' => $forced];
        $d['campLog'] = array_slice($log, -100);
        $ctx->log($forced ? 'camp.force' : 'camp.set', ['from' => $s['camp'], 'to' => $camp]);
        return er2_admin_view($d, $ctx->u);
    }],

    // Informations du clan et page publique. Chaque clé est facultative : seules les clés envoyées changent.
    'setClanInfo' => ['role' => 'officer', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $in = $ctx->in;
        $s = er2_settings($d['settings'] ?? []);
        $set = [];
        if (array_key_exists('clanName', $in)) $set['clanName'] = er2_stg_text($in['clanName'], 'Nom du clan', 1, 30);
        if (array_key_exists('alliance', $in)) $set['alliance'] = er2_stg_text($in['alliance'], 'Nom de l\'alliance', 0, 40);
        if (array_key_exists('contactUrl', $in)) {
            $u = is_string($in['contactUrl']) ? trim($in['contactUrl']) : null;
            if ($u === null || ($u !== '' && !preg_match('~^https://(discord\.gg|discord\.com/invite)/[A-Za-z0-9-]{2,32}$~', $u))) {
                er2_fail(400, 'Lien de contact : une invitation Discord (https://discord.gg/… ou https://discord.com/invite/…), ou vide.');
            }
            $set['contactUrl'] = $u;
        }
        foreach (['publicPage', 'allianceShow'] as $k) if (array_key_exists($k, $in)) $set[$k] = $ctx->bool($k);
        // Hiérarchie stricte : même règle que setStrictRanks (§4.6, Q8). L'activer est toujours permis ; la désactiver
        // demande le chef de clan (secours : sans chef de clan actif, n'importe quel officier). Journalisé.
        $strictLog = null;
        if (array_key_exists('strictRanks', $in)) {
            $on = $ctx->bool('strictRanks');
            if ($on !== !empty($s['strictRanks'])) {
                if (!$on && $ctx->identity()['level'] < 3) {
                    foreach (er2_map($d['members'] ?? null) as $o) {
                        if (is_array($o) && !empty($o['a']) && ($o['rank'] ?? '') === 'chef_clan') er2_fail(403, 'Seul le chef de clan peut désactiver la hiérarchie stricte.');
                    }
                }
                $set['strictRanks'] = $on;
                $strictLog = $on;
            }
        }
        foreach (['times', 'labels', 'vis'] as $k) {
            if (!array_key_exists($k, $in)) continue;
            if (!is_array($in[$k])) er2_fail(400, "valeur $k invalide");
            $cur = $s[$k];
            foreach ($in[$k] as $t => $v) {
                if (!in_array($t, ['g', 'r'], true)) er2_fail(400, "valeur $k invalide");
                if ($k === 'times') $cur[$t] = er2_stg_time($v, $t);
                elseif ($k === 'labels') $cur[$t] = er2_stg_text($v, 'Libellé', 1, 40);
                elseif (!in_array($v, ['public', 'private'], true)) er2_fail(400, 'visibilité invalide');
                else $cur[$t] = $v;
            }
            $set[$k] = $cur;
        }
        if (array_key_exists('layouts', $in)) $set['layouts'] = er2_stg_layouts($in['layouts'], $s['layouts']);
        if (array_key_exists('retentionDays', $in)) $set['retentionDays'] = $ctx->int('retentionDays', 14, 180);
        if (!$set && !array_key_exists('strictRanks', $in)) er2_fail(400, 'rien à enregistrer');
        $d['settings'] = array_merge(er2_map($d['settings'] ?? null), $set);
        if ($strictLog !== null) $ctx->log('rank.strict', ['on' => $strictLog]);
        return er2_admin_view($d, $ctx->u);
    }],

    // Journal (200 dernières entrées au plus, filtre par type). Jamais de secret : nettoyé à la lecture aussi.
    'log' => ['role' => 'officer', 'fn' => function ($db, ER2Ctx $ctx) {
        $limit = $ctx->has('limit') ? $ctx->int('limit', 1, 200) : 200;
        $type = null;
        if ($ctx->has('type') && $ctx->in['type'] !== '' && $ctx->in['type'] !== null) {
            $type = $ctx->str('type', 32, '/^[a-z]+\.[a-z]+$/');
        }
        return ['entries' => array_map('er2_stg_log_clean', er2_log_read($limit, $type)), 'types' => ER2_STG_LOG_TYPES];
    }],

    // Reprise des données de la V1 : aperçu en lecture seule (la V1 est seulement lue)
    'v1Preview' => ['role' => 'officer', 'fn' => function ($db, ER2Ctx $ctx) {
        $src = er2_v1s_source();
        if (!$src) return ['available' => false];
        return er2_v1s_view(er2_v1s_plan($db, $src, er2_v1s_v2made()));
    }],
    // Import : plan recalculé sous le verrou ; {sig} de l'aperçu facultatif (409 si les données ont changé entre-temps).
    // Rien d'existant n'est écrasé ; sauvegarde de db.php avant toute écriture ; journal « import.history ».
    'v1Import' => ['role' => 'officer', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $src = er2_v1s_source();
        if (!$src) er2_fail(404, 'Données de la V1 introuvables.');
        $plan = er2_v1s_plan($d, $src, er2_v1s_v2made());
        if ($ctx->has('sig') && $ctx->str('sig', 16) !== er2_v1s_sig($plan)) er2_fail(409, 'Les données ont changé depuis l\'analyse : relance l\'analyse.');
        $r = er2_v1s_import($d, $ctx, $plan);
        return er2_admin_view($d, $ctx->u) + ['imported' => $r['total'], 'done' => $r['counts']];
    }],

    // Sécurité (session root seulement) : changer le mot de passe root. Pas d'écriture de db (rôle contrôlé par le
    // répartiteur, root revérifié ici) ; secrets puis auth écrits l'un après l'autre, jamais deux verrous à la fois.
    'rootSetPassword' => ['role' => 'officer', 'fn' => function ($db, ER2Ctx $ctx) {
        if (empty($ctx->u['root']) || !er2_session_is_root()) er2_fail(403, 'Réservé à la session root.');
        foreach (['current', 'password', 'confirm'] as $k) {
            if (!is_string($ctx->in[$k] ?? null) || strlen($ctx->in[$k]) > 200) er2_fail(400, 'Saisie invalide.');
        }
        [$cur, $new, $conf] = [$ctx->in['current'], $ctx->in['password'], $ctx->in['confirm']];
        if (!hash_equals($new, $conf)) er2_fail(400, 'Les deux saisies du nouveau mot de passe sont différentes.');
        if (!mb_check_encoding($new, 'UTF-8') || mb_strlen($new) < 12 || !preg_match('/\p{L}/u', $new) || !preg_match('/\p{N}/u', $new)) {
            er2_fail(400, 'Le nouveau mot de passe doit faire au moins 12 caractères, avec au moins une lettre et un chiffre.');
        }
        if (!er2_rate('rootpw:' . er2_ip(), 5, 900)) er2_fail(429, 'Trop d\'essais. Réessaie dans 15 minutes.');
        if (!er2_root_verify($cur)) { usleep(400000); er2_fail(403, 'Mot de passe root actuel incorrect.'); }
        if (password_verify($new, er2_root_hash())) er2_fail(400, 'Le nouveau mot de passe est identique à l\'actuel.');
        if (strlen($new) > ER2_ROOT_MAX) er2_fail(400, 'Mot de passe trop long (72 caractères au plus).');
        $hash = password_hash($new, PASSWORD_BCRYPT, ['cost' => 10]);
        er2_secrets_update(function (&$s) use ($hash) { $s['rootHash'] = $hash; });
        // Les autres sessions root sont coupées ; celle-ci suit la nouvelle empreinte
        $keep = er2_session_hash('officiers');
        $mark = er2_root_mark();
        er2_update('auth', function (&$a) use ($keep, $mark) {
            foreach ($a['sessions'] ?? [] as $h => $s) {
                if (empty($s['root'])) continue;
                if ($h === $keep) $a['sessions'][$h]['pw'] = $mark; else unset($a['sessions'][$h]);
            }
        });
        $ctx->log('root.password', []);                                     // jamais le mot de passe ni l'empreinte
        return ['ok' => true];
    }],

    // Diagnostic en lecture seule
    'health' => ['role' => 'officer', 'fn' => function ($db, ER2Ctx $ctx) {
        $size = fn($n) => is_file(ER2_DIR . "/$n.php") ? (int)filesize(ER2_DIR . "/$n.php") : 0;
        $out = er2_outbox_read();
        return [
            'php' => PHP_VERSION, 'dataV' => (int)($db['v'] ?? 1), 'codeV' => ER2_DB_VERSION,
            'ext' => ['gd' => extension_loaded('gd'), 'webp' => function_exists('imagewebp') && function_exists('imagecreatefromwebp'),
                'curl' => extension_loaded('curl'), 'fileinfo' => extension_loaded('fileinfo'), 'intl' => extension_loaded('intl')],
            'upload_max_filesize' => (string)ini_get('upload_max_filesize'), 'post_max_size' => (string)ini_get('post_max_size'),
            'dbBytes' => $size('db'), 'mediaBytes' => $size('media'), 'capturesBytes' => er2_stg_dir_bytes(ER2_DIR . '/captures'),
            'cronLastRun' => (int)($out['cron']['lastRun'] ?? 0), 'outbox' => count(er2_map($out['queue'] ?? null)),
            'remOn' => !empty(er2_settings($db['settings'] ?? [])['notify']['remOn']),
        ];
    }],
];
