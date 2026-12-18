<?php
defined('ER2') || exit;
// Lot L1 : action publique (sans session). Ne renvoie que le nom du clan, l'alliance, le camp, le lien de contact
// et le calendrier réduit (libellé, date, heure, visibilité). Jamais d'identifiant, de clé, de jeton, de pseudo ni d'effectif.

if (!function_exists('er2_public_contact')) {
/** Lien de contact affichable : invitation Discord uniquement, sinon null. */
function er2_public_contact($url): ?string {
    $url = is_string($url) ? trim($url) : '';
    return preg_match('~^https://(?:discord\.gg|discord\.com/invite)/[A-Za-z0-9-]{2,64}$~', $url) ? $url : null;
}

/** Au plus $max événements non annulés, d'aujourd'hui à J+20 (21 jours), hors semaines masquées ; privé = « Événement privé ». */
function er2_public_events(array $db, int $max = 6): array {
    $s = er2_settings($db['settings'] ?? []);
    $from = date('Y-m-d');
    $to = date('Y-m-d', strtotime("$from +20 days"));
    $out = [];
    foreach (er2_events($db, $from, $to, ['cancelled' => false]) as $e) {
        if (in_array(er2_monday($e['date']), $s['hiddenWeeks'], true)) continue;
        $priv = $e['vis'] === 'private';
        $out[] = ['label' => $priv ? 'Événement privé' : (string)$e['label'], 'date' => (string)$e['date'],
                  'time' => (string)$e['time'], 'vis' => $priv ? 'private' : 'public'];
        if (count($out) >= $max) break;
    }
    return $out;
}
}

return [
    'publicInfo' => ['role' => 'public', 'fn' => function ($db, ER2Ctx $ctx) {
        er2_rate_or_429('pub:' . hash('sha256', er2_ip()), 60, 300);
        $s = er2_settings($db['settings'] ?? []);
        $page = $s['publicPage'] !== false;
        $ctx->headers[] = 'Cache-Control: public, max-age=60';
        return [
            'clan' => ['name' => mb_substr((string)$s['clanName'], 0, 30) ?: 'Eternal Reapers', 'alliance' => mb_substr((string)$s['alliance'], 0, 40),
                       'camp' => $s['camp'] === 'ombre' ? 'ombre' : 'immortel', 'page' => $page],
            'contact' => er2_public_contact($s['contactUrl']),
            'events' => $page ? er2_public_events($db) : [],
        ];
    }],

    // « Mot de passe oublié » : demande d'un nouvel accès. Même réponse que le pseudo existe ou non ; rien n'est donné à la personne
    // qui demande et le compte visé ne change pas : un officier ou le chef de guerre enverra un nouveau code au joueur qu'il connaît.
    'forgot' => ['role' => 'public', 'nodb' => true, 'fn' => function ($db, ER2Ctx $ctx) {
        $n = $ctx->str('n', 60);
        if (er2_norm($n) === '') er2_fail(400, 'Entre ton pseudo.');
        if (!er2_rate('forgot:' . hash('sha256', er2_ip()), 5, 3600) || !er2_rate('forgot', 60, 3600)) er2_fail(429, 'Trop de demandes. Réessaie dans une heure, ou écris à un officier.');
        er2_db();                                             // base à jour (migration) avant l'écriture
        $new = er2_update('db', function (&$d) use ($n) {
            $id = er2_login_target($d, $n);
            if ($id === null) return null;
            $from = time() - ER2_RECOV_DAYS * 86400;
            $list = array_filter(er2_map($d['recov'] ?? null), fn($ts) => (int)$ts >= $from);
            if (isset($list[$id])) return null;               // déjà demandé : une seule alerte
            $list[$id] = time();
            $d['recov'] = $list;
            return ['id' => $id, 'n' => (string)$d['members'][$id]['n'], 's' => er2_settings($d['settings'] ?? [])];
        });
        if ($new) {
            er2_log('access.ask', ['id' => $new['id'], 'n' => $new['n']]);
            $hook = er2_hook_state(er2_secrets_read(), 'abs');   // salon Discord des officiers, s'il est réglé (comme les remontées)
            if (!empty($new['s']['notify']['absOn']) && $hook['set'] && !$hook['broken'] && function_exists('er2_md_escape')) {
                try { er2_notify('abs', '🔑 **' . er2_md_escape($new['n']) . '** a oublié son mot de passe. Officiers : Membres › « Accès à redonner ».', 'recov:' . $new['id'] . ':' . date('Ymd')); }
                catch (Throwable $e) { /* jamais bloquant */ }
            }
        }
        return ['ok' => true];
    }],
];
