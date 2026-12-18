<?php
// Eternal Reapers V2 — tâche planifiée (lot L9, SPEC §6.4). Tous les travaux sont idempotents.
// Ligne de commande (tâche planifiée OVH, mode script) : sans clé.
// HTTP (OVH en mode URL ou service externe) : clé dans l'en-tête X-ER2-Cron (préféré) ou ?k= ; toute autre requête : 404 vide.
define('ER2', 1);
require __DIR__ . '/lib.php';
require __DIR__ . '/lib_events.php';
require __DIR__ . '/lib_notify.php';
if (is_file(__DIR__ . '/lib_captures.php')) require_once __DIR__ . '/lib_captures.php';

const ER2_CRON_FAILS = 5; // essais de clé ratés par adresse sur 15 min, puis 429

function er2_cron_out(array $d, int $code = 200): void {
    if (PHP_SAPI === 'cli') { echo json_encode($d, JSON_UNESCAPED_UNICODE), "\n"; exit($code === 200 ? 0 : 1); }
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Robots-Tag: noindex, nofollow');
    header('X-Content-Type-Options: nosniff');
    echo json_encode($d, JSON_UNESCAPED_UNICODE);
    exit;
}
function er2_cron_404(): void {
    http_response_code(404);
    header('Cache-Control: no-store');
    header('Content-Type: text/plain');
    exit;
}

/* ---------- accès ---------- */
if (PHP_SAPI !== 'cli') {
    $k = $_SERVER['HTTP_X_ER2_CRON'] ?? ($_GET['k'] ?? '');
    if (!is_string($k) || $k === '' || strlen($k) > 200) er2_cron_404();
    $hash = (string)(er2_secrets_read()['cronHash'] ?? '');
    $fk = 'cron:' . er2_ip();
    $res = er2_update('auth', function (&$a) use ($k, $hash, $fk) {
        $now = time();
        $a['fails'][$fk] = array_values(array_filter(er2_map($a['fails'][$fk] ?? null), fn($t) => $t > $now - 86400));
        if (er2_recent($a, $fk, 900) >= ER2_CRON_FAILS) return 'blocked';
        if ($hash !== '' && hash_equals($hash, hash('sha256', $k))) { if (!$a['fails'][$fk]) unset($a['fails'][$fk]); return 'ok'; }
        $a['fails'][$fk][] = $now;
        return 'bad';
    });
    if ($res === 'blocked') { http_response_code(429); header('Cache-Control: no-store'); header('Retry-After: 900'); exit; }
    if ($res !== 'ok') er2_cron_404();
}

/* ---------- exclusion : un seul passage à la fois ---------- */
if (!is_dir(ER2_DIR)) er2_cron_out(['ok' => false, 'error' => 'données absentes'], 500);
$lock = fopen(ER2_DIR . '/cron.lock', 'c');
if (!$lock || !flock($lock, LOCK_EX | LOCK_NB)) er2_cron_out(['busy' => true]);
if (!is_file(ER2_DIR . '/db.php')) { flock($lock, LOCK_UN); er2_cron_out(['ok' => false, 'error' => 'base absente']); } // jamais de création ici

$now = time();
$out = ['ok' => true, 'reminders' => 0, 'sent' => 0, 'failed' => 0];

/* 1. Rappels d'événements */
try {
    $db = er2_db();
    $out['reminders'] = er2_cron_reminders($db, $now);
} catch (Throwable $e) { $out['errors'][] = 'rappels'; }

/* 2. File d'envoi (20 messages au plus) */
try {
    foreach (er2_outbox_flush(20) as $r) { if ($r['status'] >= 200 && $r['status'] < 300) $out['sent']++; else $out['failed']++; }
} catch (Throwable $e) { $out['errors'][] = 'envoi'; }

/* 3. Captures expirées et détections de plus de 180 j (lot L8) */
try {
    if (function_exists('er2_captures_purge')) { $p = er2_captures_purge(); if ($p !== null) $out['captures'] = $p; }
} catch (Throwable $e) { $out['errors'][] = 'captures'; }

/* 4. Sessions expirées, échecs de plus de 24 h, compteurs de débit, registre « done » de plus de 30 j */
try {
    er2_update('auth', function (&$a) use ($now) {
        foreach (er2_map($a['sessions'] ?? null) as $h => $s) if ((int)($s['exp'] ?? 0) < $now) unset($a['sessions'][$h]);
        foreach (er2_map($a['fails'] ?? null) as $k => $l) {
            $a['fails'][$k] = array_values(array_filter(er2_map($l), fn($t) => $t > $now - 86400));
            if (!$a['fails'][$k]) unset($a['fails'][$k]);
        }
    }, fn() => ['sessions' => [], 'fails' => []]);
    if (is_file(ER2_DIR . '/rate.php')) er2_update('rate', function (&$r) use ($now) {
        foreach ($r as $k => $l) { $r[$k] = array_values(array_filter(er2_map($l), fn($t) => $t > $now - 3600)); if (!$r[$k]) unset($r[$k]); }
    });
    er2_update('outbox', function (&$o) use ($now) {
        $o += er2_outbox_default();
        foreach (er2_map($o['done']) as $k => $t) if ($t < $now - 30 * 86400) unset($o['done'][$k]);
    }, 'er2_outbox_default');
} catch (Throwable $e) { $out['errors'][] = 'purge'; }

/* 4b. Mots de passe personnels encore à l'ancien format : passés au format lent, avant la sauvegarde du jour (sans effet ensuite) */
try { if ($n = er2_lid_harden(60)) $out['passwords'] = $n; } catch (Throwable $e) { $out['errors'][] = 'mots de passe'; }

/* 5. Sauvegarde quotidienne de db.php (une par jour, 7 gardées ; pre-v2 toujours gardée) */
try {
    if (!glob(ER2_DIR . '/backup/db-' . date('Ymd', $now) . '-*-daily.php')) { if (er2_backup('daily')) $out['backup'] = true; }
} catch (Throwable $e) { $out['errors'][] = 'sauvegarde'; }

/* 6. Dernier passage */
er2_update('outbox', function (&$o) use ($now) { $o += er2_outbox_default(); $o['cron'] = er2_map($o['cron'] ?? null); $o['cron']['lastRun'] = $now; }, 'er2_outbox_default');
if ($out['reminders'] || $out['sent'] || $out['failed']) {
    er2_log('cron.run', ['reminders' => $out['reminders'], 'sent' => $out['sent'], 'failed' => $out['failed']], 'tâche planifiée');
}
flock($lock, LOCK_UN);
fclose($lock);
er2_cron_out($out);

/**
 * Met en file les rappels dus : événement non annulé, type dans remKinds, rappels actifs et salon configuré.
 * Fenêtre : début − délai − 15 min ≤ maintenant < début. La clé inclut date et heure : un changement d'heure donne un nouveau rappel.
 */
function er2_cron_reminders(array $db, int $now): int {
    $s = er2_settings($db['settings'] ?? []);
    $n = $s['notify'];
    if (er2_hook_ready(er2_secrets_read(), $s, 'rem') !== 'ok') return 0;
    $delay = in_array((int)$n['remDelay'], ER2_REM_DELAYS, true) ? (int)$n['remDelay'] : 120;
    $kinds = is_array($n['remKinds'] ?? null) ? array_values(array_filter($n['remKinds'], 'is_string')) : [];
    if (!$kinds) return 0;   // aucun type coché = aucun rappel (er2_events lirait [] comme « sans filtre »)
    $from = date('Y-m-d', $now);
    $to = date('Y-m-d', $now + ($delay + 15) * 60 + 86400);
    $site = er2_site_url();
    $o = er2_outbox_read();
    $known = er2_map($o['done']);
    foreach (er2_map($o['queue']) as $q) $known[(string)($q['key'] ?? '')] = 1;
    $count = 0;
    foreach (er2_events($db, $from, $to, ['cancelled' => false, 'types' => $kinds]) as $e) {
        if (!preg_match('/^\d{2}:\d{2}$/', (string)$e['time'])) continue;
        $start = strtotime($e['date'] . ' ' . $e['time']);   // fuseau Europe/Paris (lib.php)
        if ($start === false || !($start - $delay * 60 - 900 <= $now && $now < $start)) continue;
        $key = "rem:{$e['key']}:$delay:{$e['date']} {$e['time']}";
        if (isset($known[$key])) continue;
        $full = er2_event($db, $e['key']);
        er2_notify('rem', er2_rem_message($e, (string)($full['tok'] ?? ''), $now, $site), $key);
        $count++;
    }
    return $count;
}
