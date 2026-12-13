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
];
