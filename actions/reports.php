<?php
defined('ER2') || exit;
// Eternal Reapers V2.5 — remontées des chefs d'équipe vers les officiers (après une GdO).
// Un chef d'équipe (rôle « chef ») envoie une courte remarque rattachée à une GdO ou un Rite passé et à son équipe ;
// les officiers la lisent, la marquent lue et peuvent répondre. Stockage : db.reports (liste) et db.seqRep.
// Clés additives, créées au premier envoi : aucune migration de base n'est nécessaire.
// Un chef ne lit jamais que ses propres remarques ; le nom de l'officier qui répond ne lui est jamais renvoyé.

const ER2_REP_MAX_LEN = 500;     // caractères par remarque
const ER2_REP_REPLY_LEN = 300;   // caractères par réponse
const ER2_REP_PER_DAY = 20;      // remarques par chef et par jour
const ER2_REP_KEEP = 500;        // remarques gardées au plus (les plus anciennes lues partent d'abord)
const ER2_REP_GDOS = 8;          // GdO et Rites passés proposés au chef
const ER2_REP_TYPES = ['g', 'r']; // GdO et Veillée / Rite : le chef note les présences des deux

/** « la GdO » / « le Rite » */
function er2_rep_what(string $type): string { return $type === 'r' ? 'le Rite' : 'la GdO'; }

/** Texte libre : retours à la ligne gardés (3 au plus d'affilée réduits à 2), autres caractères de contrôle retirés. */
function er2_rep_text($v, int $max, string $what): string {
    if (!is_string($v)) er2_fail(400, "$what invalide");
    $v = str_replace(["\r\n", "\r"], "\n", $v);
    $v = preg_replace('/[\x{2028}\x{2029}]/u', "\n", $v);
    if ($v === null) er2_fail(400, "$what invalide");
    // Contrôles et invisibles retirés : largeur nulle, bidi, trait d'union conditionnel, U+2060-2064, BOM.
    $v = preg_replace('/[\x00-\x09\x0b-\x1f\x7f\x{80}-\x{9F}\x{AD}\x{200B}-\x{200F}\x{202A}-\x{202E}\x{2060}-\x{2064}\x{2066}-\x{2069}\x{FEFF}]/u', '', $v);
    if ($v === null) er2_fail(400, "$what invalide");
    $v = preg_replace('/[ \t]+\n/', "\n", $v);
    $v = trim(preg_replace('/\n{3,}/', "\n\n", $v));
    // Au moins un caractère visible : un texte fait d'espaces insécables, U+3000… est vide.
    if ($v === '' || !preg_match('/[^\s\p{Z}\p{C}]/u', $v)) er2_fail(400, ucfirst($what) . ' vide.');
    if (mb_strlen($v) > $max) er2_fail(400, ucfirst($what) . " trop long ($max caractères au plus).");
    return $v;
}

/** La GdO a commencé (heure du serveur, Europe/Paris) : date passée, ou aujourd'hui après l'heure de début. */
function er2_rep_started(array $ev): bool {
    $today = date('Y-m-d');
    if ($ev['date'] < $today) return true;
    if ($ev['date'] > $today) return false;
    $t = preg_match('/^\d{2}:\d{2}$/', (string)$ev['time']) ? $ev['time'] : '00:00';
    return date('H:i') >= $t;
}

/** Équipe du chef (rôle « chef » seulement : un officier n'envoie pas de remontée). */
function er2_rep_team(array $u): string {
    if (($u['role'] ?? '') !== 'chef' || empty($u['scope'])) er2_fail(403, 'Réservé aux chefs d\'équipe.');
    return (string)$u['scope'][0];
}

/** GdO et Rites passés (récurrents ou créés, non annulés, commencés) où le chef a une partie, le plus récent d'abord. */
function er2_rep_gdos(array $db, array $u): array {
    $out = [];
    $from = date('Y-m-d', strtotime('-35 days'));
    foreach (er2_events($db, $from, date('Y-m-d'), ['cancelled' => false, 'types' => ER2_REP_TYPES]) as $e) {
        if (!er2_rep_started($e)) continue;
        $ev = er2_event($db, $e['key']);
        if (!$ev || !er2_event_scope($db, $ev, $u)) continue;
        $out[] = ['key' => $ev['key'], 'type' => $ev['type'], 'label' => $ev['label'], 'date' => $ev['date'], 'time' => $ev['time']];
    }
    // Le plus récent d'abord ; le même soir, la GdO avant le Rite (le chef commence par la GdO, proposée par défaut)
    usort($out, fn($a, $b) => [$b['date'], $a['type'] === 'g' ? 0 : 1, $b['time']] <=> [$a['date'], $b['type'] === 'g' ? 0 : 1, $a['time']]);
    return array_slice($out, 0, ER2_REP_GDOS);
}

/** Clé acceptée pour une remontée : GdO ou Rite récurrent (g-DATE, r-DATE) ou événement créé (eN). */
function er2_rep_key_ok($key): bool {
    return is_string($key) && (bool)preg_match('/^([gr]-\d{4}-\d{2}-\d{2}|e\d{1,6})$/', $key);
}

/** Événement d'une remontée : GdO ou Rite existant, commencé, non annulé, dans le périmètre du chef. */
function er2_rep_event(ER2Ctx $ctx, bool $future = false): array {
    $key = $ctx->in['event'] ?? null;
    if (!er2_rep_key_ok($key)) er2_fail(400, 'Choisis une GdO ou un Rite.');
    $ev = $ctx->event('event');
    if (!in_array($ev['type'], ER2_REP_TYPES, true)) er2_fail(400, 'Choisis une GdO ou un Rite.');
    $rite = $ev['type'] === 'r';
    if ($ev['cancelled']) er2_fail(409, $rite ? 'Ce Rite est annulé.' : 'Cette GdO est annulée.');
    if (!$future && !er2_rep_started($ev)) er2_fail(400, ($rite ? 'Ce Rite' : 'Cette GdO') . ' n\'a pas encore eu lieu.');
    if (!er2_event_scope($ctx->db, $ev, $ctx->u)) er2_fail(403, 'Ton équipe ne jouait pas ' . ($rite ? 'ce Rite.' : 'cette GdO.'));
    return $ev;
}

/** Vue d'une remarque pour son auteur (jamais le nom de l'officier qui a lu ou répondu). */
function er2_rep_own(array $r): array {
    return ['id' => (string)$r['id'], 'event' => (string)$r['ev'], 'type' => (string)($r['ty'] ?? 'g'), 'date' => (string)$r['date'], 'text' => (string)$r['text'],
        'ts' => (int)$r['ts'], 'read' => !empty($r['read']), 'reply' => (string)($r['reply'] ?? ''), 'replyTs' => (int)($r['replyTs'] ?? 0)];
}

/** Vue officier d'une remarque : équipe, nom du groupe, chef (pseudo actuel sinon celui de l'envoi). */
function er2_rep_admin(array $db, array $r): array {
    $t = (string)($r['t'] ?? '');
    $m = $db['members'][$r['by'] ?? ''] ?? null;
    return er2_rep_own($r) + ['t' => $t, 'teamName' => (string)($db['teams'][$t]['name'] ?? ''), 'part' => (string)($r['part'] ?? ''),
        'by' => (string)($r['by'] ?? ''), 'n' => (string)($m['n'] ?? ($r['n'] ?? '')),
        'readBy' => (string)($r['readBy'] ?? ''), 'readTs' => (int)($r['readTs'] ?? 0), 'replyBy' => (string)($r['replyBy'] ?? '')];
}

function er2_rep_unread(array $db): int {
    return count(array_filter(er2_map($db['reports'] ?? null), fn($r) => is_array($r) && empty($r['read'])));
}

/** Remarque par identifiant (référence), sinon 404. */
function &er2_rep_find(array &$d, $id): array {
    if (!is_string($id) || !preg_match('/^r\d{1,9}$/', $id)) er2_fail(400, 'remarque invalide');
    $d['reports'] = array_values(er2_map($d['reports'] ?? null));
    foreach ($d['reports'] as $i => $r) {
        if (is_array($r) && ($r['id'] ?? '') === $id) { $ref = &$d['reports'][$i]; return $ref; }
    }
    er2_fail(404, 'Remarque introuvable');
}

/** Garde au plus ER2_REP_KEEP remarques : les plus anciennes lues partent d'abord, puis les plus anciennes. */
function er2_rep_trim(array &$list): void {
    while (count($list) > ER2_REP_KEEP) {
        $drop = null;
        foreach ($list as $i => $r) if (!empty($r['read'])) { $drop = $i; break; }
        if ($drop === null) $drop = 0;
        array_splice($list, $drop, 1);
    }
}

/** « sam. 28 nov. » */
function er2_rep_day(string $date): string {
    $j = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
    $mo = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
    $t = strtotime($date);
    return $j[(int)date('w', $t)] . ' ' . (int)date('j', $t) . ' ' . $mo[(int)date('n', $t) - 1];
}

return [

    // Chef : GdO passées de son équipe et ses propres remarques (filtrées par GdO si 'event' est donné)
    'myReports' => ['role' => 'chief', 'fn' => function ($db, ER2Ctx $ctx) {
        $team = er2_rep_team($ctx->u);
        $key = $ctx->in['event'] ?? null;
        if ($key !== null && $key !== '' && !er2_rep_key_ok($key)) er2_fail(400, 'Événement invalide');
        $mine = [];
        foreach (array_reverse(er2_map($db['reports'] ?? null)) as $r) {
            if (!is_array($r) || ($r['by'] ?? '') !== $ctx->u['id']) continue;
            if ($key && ($r['ev'] ?? '') !== $key) continue;
            $mine[] = er2_rep_own($r);
        }
        return ['team' => $team, 'teamName' => (string)($db['teams'][$team]['name'] ?? ''), 'gdos' => er2_rep_gdos($db, $ctx->u),
            'reports' => $mine, 'max' => ER2_REP_MAX_LEN];
    }],

    // Chef : envoie une remarque aux officiers sur une GdO passée de son équipe
    'chefReport' => ['role' => 'chief', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $team = er2_rep_team($ctx->u);
        $renfort = ($ctx->in['kind'] ?? '') === 'renfort';   // demande de renfort : seulement avant l'heure de l'événement
        $ev = er2_rep_event($ctx, $renfort);
        if ($renfort && er2_rep_started($ev)) er2_fail(409, 'L\'événement a déjà commencé : la demande de renfort n\'est plus possible.');
        $text = er2_rep_text($ctx->in['text'] ?? null, ER2_REP_MAX_LEN - ($renfort ? 22 : 0), $renfort ? 'demande' : 'remarque');
        if ($renfort) $text = 'Demande de renfort : ' . $text;
        $uid = $ctx->u['id'];
        $list = array_values(array_filter(er2_map($d['reports'] ?? null), 'is_array'));
        $day = strtotime('today');
        $n = count(array_filter($list, fn($r) => ($r['by'] ?? '') === $uid && (int)($r['ts'] ?? 0) >= $day));
        if ($n >= ER2_REP_PER_DAY) er2_fail(429, 'Tu as déjà envoyé ' . ER2_REP_PER_DAY . ' remarques aujourd\'hui. Réessaie demain.');
        $d['seqRep'] = (int)($d['seqRep'] ?? 0) + 1;
        $id = 'r' . $d['seqRep'];
        $scope = er2_event_scope($d, $ev, $ctx->u);
        $name = (string)($d['members'][$uid]['n'] ?? $ctx->u['n']);
        $row = ['id' => $id, 'ev' => $ev['key'], 'ty' => $ev['type'], 'date' => $ev['date'], 't' => $team, 'part' => (string)($scope[0] ?? ''),
            'by' => $uid, 'n' => $name, 'text' => $text, 'ts' => time(), 'read' => false];
        $list[] = $row;
        er2_rep_trim($list);
        $d['reports'] = $list;
        $ctx->log('report.send', ['id' => $id, 'event' => $ev['key'], 't' => $team]);

        // Notification Discord (salon des absences, réservé aux officiers) après l'écriture de db, comme les absences
        $s = er2_settings($d['settings'] ?? []);
        $date = $ev['date'];
        $what = er2_rep_what($ev['type']);
        $ctx->after[] = function () use ($s, $name, $team, $date, $text, $id, $what) {
            if (!function_exists('er2_member_md')) return;
            $hook = er2_hook_state(er2_secrets_read(), 'abs');
            if (empty($s['notify']['absOn']) || !$hook['set'] || $hook['broken']) return;
            $quote = '> ' . implode("\n> ", array_map('er2_member_md', explode("\n", $text)));
            $msg = '📝 Remontée de **' . er2_member_md($name) . '** (équipe ' . er2_member_md($team) . ') sur ' . $what . ' du **'
                . er2_rep_day($date) . "** :\n" . $quote;
            try { er2_notify('abs', $msg, "rep:$id"); } catch (Throwable $e) { /* jamais bloquant pour le chef */ }
        };
        return ['ok' => true, 'report' => er2_rep_own($row)];
    }],

    // Officiers : toutes les remarques, les plus récentes d'abord, et le nombre de non lues
    'reportsList' => ['role' => 'officer', 'fn' => function ($db, ER2Ctx $ctx) {
        $onlyUnread = ($ctx->in['unread'] ?? false) === true;
        $out = [];
        foreach (array_reverse(er2_map($db['reports'] ?? null)) as $r) {
            if (!is_array($r) || ($onlyUnread && !empty($r['read']))) continue;
            $out[] = er2_rep_admin($db, $r);
        }
        return ['reports' => $out, 'unread' => er2_rep_unread($db)];
    }],

    // Officiers : marquer lue / non lue
    'reportMark' => ['role' => 'officer', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $read = $ctx->bool('read');
        $r = &er2_rep_find($d, $ctx->in['id'] ?? null);
        if (!empty($r['read']) !== $read) {
            $r['read'] = $read;
            if ($read) { $r['readBy'] = $ctx->identity()['name']; $r['readTs'] = time(); }
            else unset($r['readBy'], $r['readTs']);
            $ctx->log('report.read', ['id' => $r['id'], 'read' => $read]);
        }
        $out = er2_rep_admin($d, $r);
        unset($r);
        return ['ok' => true, 'report' => $out, 'unread' => er2_rep_unread($d)];
    }],

    // Officiers : courte réponse visible par le chef (vide = effacer) ; répondre marque la remarque lue
    'reportReply' => ['role' => 'officer', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $raw = $ctx->in['text'] ?? null;
        $text = is_string($raw) && trim($raw) === '' ? '' : er2_rep_text($raw, ER2_REP_REPLY_LEN, 'réponse');
        $r = &er2_rep_find($d, $ctx->in['id'] ?? null);
        $who = $ctx->identity()['name'];
        if ($text === '') unset($r['reply'], $r['replyBy'], $r['replyTs']);
        else { $r['reply'] = $text; $r['replyBy'] = $who; $r['replyTs'] = time(); }
        if (empty($r['read'])) { $r['read'] = true; $r['readBy'] = $who; $r['readTs'] = time(); }
        $ctx->log('report.reply', ['id' => $r['id']]);
        $out = er2_rep_admin($d, $r);
        unset($r);
        return ['ok' => true, 'report' => $out, 'unread' => er2_rep_unread($d)];
    }],
];
