<?php
defined('ER2') || exit;
// Eternal Reapers V2 — notifications Discord par webhooks de salon (lot L9, SPEC §6.3).
// La mise en file (er2_notify) est dans lib.php ; ici : validation des URL, envoi, file d'envoi, gabarits.
// Règles : aucun appel réseau sous verrou ; un échec n'est jamais remonté au membre ; jamais d'URL dans le journal.

const ER2_HOOK_RE = '~^https://(?:ptb\.|canary\.)?discord(?:app)?\.com/api/webhooks/\d{17,20}/[A-Za-z0-9_-]{60,100}$~';
const ER2_HOOK_TEST_RE = '~^http://127\.0\.0\.1:\d+/hook/[a-z]+$~';
const ER2_HOOK_TRIES = 3;          // abandon après 3 essais (5xx, délai dépassé)
const ER2_HOOK_PER_HOUR = 20;      // messages par heure et par hook
const ER2_ABS_PER_DAY = 3;         // notifications d'absence par membre et par 24 h
const ER2_QUEUE_MAX_AGE = 3 * 86400; // un message resté plus de 3 jours en file est abandonné
const ER2_REM_DELAYS = [30, 60, 120, 180, 1440];
const ER2_SITE_URL = 'https://printableindustry.fr/eternalreapers-v2/'; // repli du lien des rappels (cron en ligne de commande)

/** URL de webhook acceptée : Discord seulement (anti-SSRF) ; en mode test, aussi le faux serveur local. */
function er2_hook_url_ok(string $url): bool {
    return (bool)preg_match(ER2_HOOK_RE, $url) || (er2_test_mode() && (bool)preg_match(ER2_HOOK_TEST_RE, $url));
}

/** Échappe le Markdown Discord (pseudos, libellés) : le texte s'affiche tel quel, sans mise en forme ni lien. */
function er2_md_escape(string $s): string {
    $s = preg_replace('/[\x00-\x1f\x7f]/u', ' ', $s) ?? '';
    return preg_replace('/([\\\\*_~`|>\[\]()#\-<:@])/u', '\\\\$1', $s) ?? '';
}

/** Date courte « 12 déc. ». */
function er2_short_date(string $date): string {
    $m = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
    $t = strtotime($date);
    return $t ? (int)date('j', $t) . ' ' . $m[(int)date('n', $t) - 1] : $date;
}

/** Gabarit d'une absence (à passer à er2_notify('abs', …, "abs:<uid>:<id>")). */
function er2_abs_message(string $name, string $from, string $to): string {
    $n = er2_md_escape($name);
    if ($from === $to) return "🛌 **$n** sera absent le **" . er2_short_date($from) . '**.';
    return "🛌 **$n** sera absent du **" . er2_short_date($from) . '** au **' . er2_short_date($to) . '**.';
}

/** Adresse du site pour les liens (enregistrée lors du réglage, faute d'hôte en ligne de commande). */
function er2_site_url(): string {
    if (PHP_SAPI !== 'cli' && !empty($_SERVER['HTTP_HOST'])) {
        $https = !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off';
        $dir = rtrim(str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? '/')), '/') . '/';
        $host = preg_replace('/[^A-Za-z0-9.:\-\[\]]/', '', (string)$_SERVER['HTTP_HOST']);
        return ($https ? 'https' : 'http') . '://' . $host . $dir;
    }
    $s = er2_secrets_read();
    $u = (string)($s['site'] ?? '');
    return preg_match('~^https?://[^\s"<>]+/$~', $u) ? $u : ER2_SITE_URL;
}

/** Gabarit d'un rappel d'événement. $now : horodatage courant (aujourd'hui / demain). */
function er2_rem_message(array $ev, string $tok, int $now, ?string $site = null): string {
    $site = $site ?? er2_site_url();
    $link = '<' . $site . 'index.html' . ($tok !== '' ? '#e=' . $tok : '') . '>';
    $today = date('Y-m-d', $now);
    $tomorrow = date('Y-m-d', strtotime('+1 day', $now));
    $day = $ev['date'] === $today ? "aujourd'hui" : ($ev['date'] === $tomorrow ? 'demain' : 'le ' . er2_short_date($ev['date']));
    $time = preg_match('/^\d{2}:\d{2}$/', (string)$ev['time']) ? (string)$ev['time'] : er2_md_escape((string)$ev['time']);
    if (($ev['vis'] ?? 'public') === 'private') return "🔒 Événement privé $day à **$time** — $link";
    return '⚔️ **' . er2_md_escape((string)$ev['label']) . "** $day à **$time** — ton placement : $link";
}

/* ---------- envoi ---------- */

/** Dernier délai « retry_after » (secondes) renvoyé par Discord avec un 429. */
function er2_webhook_retry(?int $set = null): int {
    static $v = 0;
    if ($set !== null) $v = $set;
    return $v;
}

/**
 * POST JSON vers un webhook. Renvoie le code HTTP (0 = délai dépassé, erreur réseau ou URL refusée).
 * Pas de redirection suivie, HTTPS seulement (HTTP local en mode test), délai de 3 s.
 */
function er2_webhook_send(string $url, array $payload): int {
    er2_webhook_retry(0);
    if (!er2_hook_url_ok($url)) return 0;
    // En mode test, aucun envoi hors du faux serveur local (les bases de démonstration contiennent de faux webhooks Discord)
    if (er2_test_mode() && !preg_match(ER2_HOOK_TEST_RE, $url)) return 0;
    $body = json_encode($payload, JSON_UNESCAPED_UNICODE);
    $code = 0; $headers = []; $resp = '';
    if (function_exists('curl_init')) {
        $c = curl_init($url);
        $proto = er2_test_mode() ? 'https,http' : 'https';
        $opts = [CURLOPT_POST => true, CURLOPT_POSTFIELDS => $body, CURLOPT_RETURNTRANSFER => true,
            CURLOPT_FOLLOWLOCATION => false, CURLOPT_CONNECTTIMEOUT => 3, CURLOPT_TIMEOUT => 3,
            CURLOPT_HTTPHEADER => ['Content-Type: application/json', 'User-Agent: EternalReapers (webhook, 2.5)'],
            CURLOPT_HEADERFUNCTION => function ($c, $h) use (&$headers) {
                $p = strpos($h, ':');
                if ($p) $headers[strtolower(trim(substr($h, 0, $p)))] = trim(substr($h, $p + 1));
                return strlen($h);
            }];
        if (defined('CURLOPT_PROTOCOLS_STR')) { $opts[CURLOPT_PROTOCOLS_STR] = $proto; $opts[CURLOPT_REDIR_PROTOCOLS_STR] = 'https'; }
        else $opts[CURLOPT_PROTOCOLS] = er2_test_mode() ? (CURLPROTO_HTTPS | CURLPROTO_HTTP) : CURLPROTO_HTTPS;
        curl_setopt_array($c, $opts);
        $resp = curl_exec($c);
        $code = $resp === false ? 0 : (int)curl_getinfo($c, CURLINFO_RESPONSE_CODE);
        curl_close($c);
    } else {
        $ctx = stream_context_create(['http' => ['method' => 'POST', 'header' => "Content-Type: application/json\r\nUser-Agent: EternalReapers (webhook, 2.5)\r\n",
            'content' => $body, 'timeout' => 3, 'follow_location' => 0, 'max_redirects' => 0, 'ignore_errors' => true]]);
        $resp = @file_get_contents($url, false, $ctx);
        foreach ($http_response_header ?? [] as $h) {
            if (preg_match('~^HTTP/\S+\s+(\d{3})~', $h, $x)) $code = (int)$x[1];
            elseif (($p = strpos($h, ':')) !== false) $headers[strtolower(trim(substr($h, 0, $p)))] = trim(substr($h, $p + 1));
        }
    }
    if ($code === 429) {
        $ra = 0;
        $j = is_string($resp) ? json_decode($resp, true) : null;
        if (is_array($j) && is_numeric($j['retry_after'] ?? null)) $ra = (int)ceil((float)$j['retry_after']);
        elseif (is_numeric($headers['retry-after'] ?? null)) $ra = (int)ceil((float)$headers['retry-after']);
        er2_webhook_retry(max(1, min(3600, $ra ?: 5)));
    }
    return $code;
}

/** Corps d'un message : aucune mention possible, contenu borné à 1800 caractères. */
function er2_webhook_payload(string $content): array {
    return ['content' => mb_substr($content, 0, 1800), 'username' => 'Eternal Reapers', 'allowed_mentions' => ['parse' => []]];
}

/** État d'envoi d'un hook : 'ok' (configuré et actif), 'broken' (salon introuvable), 'off' (non configuré ou désactivé). */
function er2_hook_ready(array $secrets, array $settings, string $which): string {
    $h = er2_map($secrets['hooks'][$which] ?? null);
    $n = er2_map($settings['notify'] ?? null);
    if ((string)($h['url'] ?? '') === '' || !($which === 'abs' ? !empty($n['absOn']) : !empty($n['remOn']))) return 'off';
    return empty($h['broken']) ? 'ok' : 'broken';
}

/** Marque un hook comme cassé (401 / 404) ou rétablit son état après un succès. */
function er2_hook_mark(string $which, bool $broken): void {
    er2_secrets_update(function (&$s) use ($which, $broken) {
        if (!isset($s['hooks'][$which]) || !is_array($s['hooks'][$which])) return;
        $s['hooks'][$which]['broken'] = $broken;
        $s['hooks'][$which]['fails'] = $broken ? (int)($s['hooks'][$which]['fails'] ?? 0) + 1 : 0;
    });
}

/**
 * Envoie au plus $max messages dus de la file. Trois temps : sélection sous le verrou de outbox (bail de 30 s),
 * envois hors verrou, puis report des résultats sous le verrou. Renvoie [{key, hook, status}].
 */
function er2_outbox_flush(int $max): array {
    if ($max <= 0) return [];
    $o = er2_outbox_read();
    if (!$o['queue']) return [];
    $secrets = er2_secrets_read();
    $db = er2_read('db');
    $settings = er2_settings(is_array($db) ? ($db['settings'] ?? []) : []);
    $ready = ['abs' => er2_hook_ready($secrets, $settings, 'abs'), 'rem' => er2_hook_ready($secrets, $settings, 'rem')];
    $logs = [];
    // 1. sélection
    $picked = er2_update('outbox', function (&$o) use ($max, $ready, &$logs) {
        $o += er2_outbox_default();
        $now = time();
        $o['sent'] = er2_map($o['sent'] ?? null);
        $o['absBy'] = er2_map($o['absBy'] ?? null);
        foreach ($o['sent'] as $h => $l) { $o['sent'][$h] = array_values(array_filter(er2_map($l), fn($t) => $t > $now - 3600)); if (!$o['sent'][$h]) unset($o['sent'][$h]); }
        foreach ($o['absBy'] as $u => $l) { $o['absBy'][$u] = array_values(array_filter(er2_map($l), fn($t) => $t > $now - 86400)); if (!$o['absBy'][$u]) unset($o['absBy'][$u]); }
        $out = [];
        $keep = [];
        foreach ($o['queue'] as $q) {
            $hook = (string)($q['hook'] ?? '');
            $key = (string)($q['key'] ?? '');
            // hook inconnu, non configuré ou désactivé : retiré sans envoi ; cassé : gardé jusqu'à reconfiguration (3 jours au plus)
            $st = $ready[$hook] ?? 'off';
            if ($st === 'off') continue;
            if ((int)($q['ts'] ?? 0) < $now - ER2_QUEUE_MAX_AGE) { $logs[] = ['hook' => $hook, 'key' => er2_log_key($key), 'reason' => 'périmé']; continue; }
            if ($st === 'broken') { $keep[] = $q; continue; }
            if (count($out) >= $max || (int)($q['next'] ?? 0) > $now || (int)($q['lease'] ?? 0) > $now) { $keep[] = $q; continue; }
            if (count($o['sent'][$hook] ?? []) >= ER2_HOOK_PER_HOUR) { $keep[] = $q; continue; }   // 20 par heure : attend
            if ($hook === 'abs' && empty($q['counted']) && preg_match('/^abs:([^:]+):/', $key, $x)) {
                $uid = $x[1];   // 3 absences notifiées par membre et par 24 h ; au-delà : journalisées, non envoyées
                if (count($o['absBy'][$uid] ?? []) >= ER2_ABS_PER_DAY) { $logs[] = ['hook' => $hook, 'key' => er2_log_key($key), 'reason' => 'limite']; continue; }
                $o['absBy'][$uid][] = $now;
                $q['counted'] = 1;
            }
            $o['sent'][$hook][] = $now;
            $q['lease'] = $now + 30;
            $q['tries'] = (int)($q['tries'] ?? 0) + 1;
            $out[] = $q;
            $keep[] = $q;
        }
        $o['queue'] = $keep;
        return $out;
    }, 'er2_outbox_default');
    foreach ($logs as $l) er2_log('hook.fail', $l, 'système');
    if (!$picked) return [];
    // 2. envois, hors verrou
    $res = [];
    foreach ($picked as $q) {
        $url = (string)($secrets['hooks'][$q['hook']]['url'] ?? '');
        $code = er2_webhook_send($url, er2_webhook_payload((string)$q['content']));
        $res[] = ['key' => $q['key'], 'hook' => $q['hook'], 'status' => $code, 'retry' => er2_webhook_retry(), 'tries' => $q['tries']];
    }
    // 3. résultats
    $broken = [];
    $logs = [];
    er2_update('outbox', function (&$o) use ($res, &$broken, &$logs) {
        $o += er2_outbox_default();
        $now = time();
        $by = [];
        foreach ($res as $r) $by[$r['key']] = $r;
        $keep = [];
        foreach ($o['queue'] as $q) {
            $r = $by[$q['key'] ?? ''] ?? null;
            if (!$r) { $keep[] = $q; continue; }
            unset($q['lease']);
            $c = $r['status'];
            if ($c >= 200 && $c < 300) { $o['done'][$q['key']] = $now; continue; }
            if ($c === 429) { $q['next'] = $now + $r['retry']; $q['tries'] = max(0, (int)$q['tries'] - 1); $keep[] = $q; continue; }
            if ($c === 401 || $c === 404) { $broken[$q['hook']] = true; $q['tries'] = max(0, (int)$q['tries'] - 1); $keep[] = $q; $logs[] = ['hook' => $q['hook'], 'key' => er2_log_key($q['key']), 'status' => $c, 'reason' => 'salon introuvable']; continue; }
            if ($c === 0 || $c >= 500) {
                if ((int)$q['tries'] >= ER2_HOOK_TRIES) { $logs[] = ['hook' => $q['hook'], 'key' => er2_log_key($q['key']), 'status' => $c, 'reason' => 'abandon après 3 essais']; continue; }
                $q['next'] = $now + 60 * (int)$q['tries'];   // nouvel essai au prochain passage
                $keep[] = $q; continue;
            }
            $logs[] = ['hook' => $q['hook'], 'key' => er2_log_key($q['key']), 'status' => $c, 'reason' => 'refusé'];   // autre 4xx : abandon
        }
        $o['queue'] = $keep;
    }, 'er2_outbox_default');
    foreach (array_keys($broken) as $h) er2_hook_mark($h, true);
    foreach ($logs as $l) er2_log('hook.fail', $l, 'système');
    return array_map(fn($r) => ['key' => $r['key'], 'hook' => $r['hook'], 'status' => $r['status']], $res);
}

/** Clé de file lisible dans le journal, sans donnée sensible (abs:<uid>:<id> ou rem:<clé>:…). */
function er2_log_key(string $key): string { return mb_substr(preg_replace('/[^\w:#. -]/u', '', $key) ?? '', 0, 60); }

/** État affiché dans Paramètres : jamais d'URL ni d'empreinte. */
function er2_notify_state(array $settings, array $secrets, ?array $outbox = null): array {
    $s = er2_settings($settings);
    $n = $s['notify'];
    $o = $outbox ?? er2_outbox_read();
    $kinds = array_values(array_intersect(ER2_EVENT_TYPES, is_array($n['remKinds'] ?? null) ? $n['remKinds'] : []));
    $labels = [];
    foreach (ER2_EVENT_TYPES as $t) $labels[$t] = er2_type_label($t, $s);
    return [
        'abs' => er2_hook_state($secrets, 'abs'), 'rem' => er2_hook_state($secrets, 'rem'),
        'absOn' => !empty($n['absOn']), 'remOn' => !empty($n['remOn']),
        'remDelay' => in_array((int)($n['remDelay'] ?? 120), ER2_REM_DELAYS, true) ? (int)$n['remDelay'] : 120,
        'remKinds' => $kinds, 'types' => $labels,
        'cron' => ['set' => (string)($secrets['cronHash'] ?? '') !== '', 'lastRun' => (int)($o['cron']['lastRun'] ?? 0)],
        'queue' => count(er2_map($o['queue'] ?? null)), 'now' => time(),
    ];
}
