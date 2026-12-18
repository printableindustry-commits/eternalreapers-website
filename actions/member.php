<?php
defined('ER2') || exit;
// Espace membre (lot L2) : lien d'événement (#e=<jeton>) et absences déclarées à l'avance.
// Rôle « member » : session membre seulement. Aucune réponse ne contient le pseudo d'un autre joueur.

const ER2_ABS_MAX_DAYS = 120;   // durée maximale d'une absence (to ≤ from + 120 j)
const ER2_ABS_MAX_AHEAD = 365;  // début au plus tard dans un an
const ER2_ABS_MAX_OPEN = 20;    // absences à venir (non terminées) au maximum
const ER2_ABS_KEEP_DAYS = 120;  // absences terminées depuis plus de 120 j : purgées (le bilan des officiers compare deux périodes de 8 semaines)

/** Absences du membre, triées, sans horodatage (forme de me.absences). */
function er2_member_abs_out(array $d, string $uid): array {
    $list = array_values(array_filter(er2_map($d['absences'][$uid] ?? null), 'is_array'));
    usort($list, fn($a, $b) => [(string)($a['from'] ?? ''), (string)($a['id'] ?? '')] <=> [(string)($b['from'] ?? ''), (string)($b['id'] ?? '')]);
    return array_map(fn($a) => ['id' => (string)($a['id'] ?? ''), 'from' => (string)($a['from'] ?? ''), 'to' => (string)($a['to'] ?? '')], $list);
}

/** Date courte française : « 12 déc. » (année ajoutée si ce n'est pas l'année en cours). */
function er2_member_short_date(string $date): string {
    static $mois = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
    [$y, $m, $j] = array_map('intval', explode('-', $date));
    return $j . ' ' . $mois[$m - 1] . ($y !== (int)date('Y') ? ' ' . $y : '');
}

/** Échappement Markdown Discord d'un pseudo (repli si lib_notify.php, lot L9, est absent). */
function er2_member_md(string $s): string {
    if (function_exists('er2_md_escape')) return er2_md_escape($s);
    return preg_replace('/([\\\\*_~`|>#\[\]()@<:])/u', '\\\\$1', $s) ?? '';
}

/** Date d'absence : AAAA-MM-JJ valide. */
function er2_member_date($v, string $label): string {
    if (!is_string($v)) er2_fail(400, "Date $label invalide.");
    $dt = DateTime::createFromFormat('!Y-m-d', $v);
    if (!$dt || $dt->format('Y-m-d') !== $v) er2_fail(400, "Date $label invalide.");
    return $v;
}

return [

    /* ---------- lien d'événement : jeton → clé (404 générique pour tout échec) ---------- */
    /* ---------- Mes personnages : principal, rerolls et classes, déclarés par le membre ----------
     * Un compte = un personnage principal et ses rerolls (champ « main » du reroll, comme sur la fiche officier).
     * Le membre lie un reroll par son pseudo exact (aucune liste du clan ne lui est montrée) ; un reroll absent du clan est
     * créé sans code de connexion (même joueur, aucun accès en plus). Pas de chaîne : un reroll n'a pas de reroll. */
    'myChars' => ['role' => 'member', 'fn' => function ($db, ER2Ctx $ctx) {
        $id = $ctx->u['id']; $me = $db['members'][$id];
        $pub = fn($m) => ['id' => (string)$m['id'], 'n' => (string)$m['n'], 'c' => (string)($m['c'] ?? '')];
        $main = ($me['main'] ?? '') !== '' && !empty($db['members'][$me['main']]['a']) ? $pub($db['members'][$me['main']]) : null;
        $rr = [];
        foreach ($db['members'] as $m) if (!empty($m['a']) && (string)($m['main'] ?? '') === $id) $rr[] = $pub($m);
        return ['me' => $pub($me), 'main' => $main, 'rerolls' => $rr, 'classes' => array_values(er2_classes())];
    }],

    // Classe de mon personnage ou d'un de mes rerolls
    'setMyClass' => ['role' => 'member', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $uid = $ctx->u['id'];
        $id = $ctx->in['id'] ?? $uid;
        if (!is_string($id) || empty($d['members'][$id]['a']) || ($id !== $uid && (string)($d['members'][$id]['main'] ?? '') !== $uid)) er2_fail(403, 'Ce personnage n\'est pas à toi.');
        $d['members'][$id]['c'] = $ctx->pick('c', er2_classes());
        $ctx->log('member.class', ['id' => $id, 'c' => $d['members'][$id]['c']]);
        return ['ok' => true];
    }],

    // Ajouter un reroll (pseudo exact) : membre du clan sans compte principal ni reroll, ou nouveau personnage créé sans code
    'linkReroll' => ['role' => 'member', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $uid = $ctx->u['id'];
        if ((string)($d['members'][$uid]['main'] ?? '') !== '') er2_fail(400, 'Ce personnage est déjà un reroll : ajoute tes rerolls depuis ton personnage principal.');
        $n = trim(preg_replace('/[\x00-\x1f\x7f]/u', '', (string)($ctx->in['n'] ?? '')) ?? '');
        if ($n === '' || mb_strlen($n) > 30) er2_fail(400, 'Pseudo du reroll invalide (1 à 30 caractères).');
        $c = $ctx->pick('c', er2_classes());
        $found = null;
        foreach ($d['members'] as $m) if (!empty($m['a']) && er2_norm($m['n']) === er2_norm($n)) { $found = $m; break; }
        if ($found) {
            $rid = (string)$found['id'];
            if ($rid === $uid) er2_fail(400, 'C\'est ton propre personnage.');
            if ((string)($found['main'] ?? '') !== '') er2_fail(409, 'Ce personnage est déjà lié à un autre compte : demande à un officier.');
            foreach ($d['members'] as $o) if (!empty($o['a']) && (string)($o['main'] ?? '') === $rid) er2_fail(409, 'Ce personnage a lui-même des rerolls : demande à un officier.');
            $d['members'][$rid]['main'] = $uid;
            $d['members'][$rid]['c'] = $c;
            $ctx->log('member.reroll', ['id' => $rid, 'main' => $uid]);
            return ['ok' => true, 'id' => $rid, 'created' => false];
        }
        $n = er2_core_name($d, $n);
        do { $d['seq']++; $rid = 'm' . $d['seq']; } while (isset($d['members'][$rid]));
        $d['members'][$rid] = ['id' => $rid, 'n' => $n, 'c' => $c, 'r' => '', 'a' => 1, 'team' => '', 'pin' => '', 'discord' => '', 'discordId' => '', 'btag' => '', 'main' => $uid, 'by' => 'member'];
        $ctx->log('member.add', ['id' => $rid, 'n' => $n, 'from' => 'reroll', 'main' => $uid]);
        return ['ok' => true, 'id' => $rid, 'created' => true];
    }],

    // Retirer le lien d'un de mes rerolls (le personnage reste dans le clan avec son historique)
    'unlinkReroll' => ['role' => 'member', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $uid = $ctx->u['id']; $rid = $ctx->in['id'] ?? null;
        if (!is_string($rid) || (string)($d['members'][$rid]['main'] ?? '') !== $uid) er2_fail(403, 'Ce personnage n\'est pas ton reroll.');
        unset($d['members'][$rid]['main']);
        $ctx->log('member.reroll', ['id' => $rid, 'main' => '']);
        return ['ok' => true];
    }],

    // Ce personnage est le reroll d'un autre (pseudo exact du principal) ; n vide = ce personnage redevient principal
    'setMyMain' => ['role' => 'member', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $uid = $ctx->u['id'];
        $n = trim((string)($ctx->in['n'] ?? ''));
        if ($n === '') { unset($d['members'][$uid]['main']); $ctx->log('member.reroll', ['id' => $uid, 'main' => '']); return ['ok' => true]; }
        foreach ($d['members'] as $o) if (!empty($o['a']) && (string)($o['main'] ?? '') === $uid) er2_fail(400, 'Ce personnage a des rerolls : il ne peut pas être lui-même un reroll.');
        $found = null;
        foreach ($d['members'] as $m) if (!empty($m['a']) && er2_norm($m['n']) === er2_norm($n)) { $found = $m; break; }
        if (!$found) er2_fail(404, 'Aucun membre du clan avec ce pseudo.');
        if ((string)$found['id'] === $uid) er2_fail(400, 'C\'est ce personnage.');
        if ((string)($found['main'] ?? '') !== '') er2_fail(409, 'Ce personnage est lui-même un reroll : indique son personnage principal.');
        $d['members'][$uid]['main'] = (string)$found['id'];
        $ctx->log('member.reroll', ['id' => $uid, 'main' => (string)$found['id']]);
        return ['ok' => true, 'main' => ['id' => (string)$found['id'], 'n' => (string)$found['n']]];
    }],

    'eventByToken' => ['role' => 'member', 'fn' => function ($db, ER2Ctx $ctx) {
        $uid = $ctx->u['id'];
        er2_rate_or_429('tok:' . $uid, 30, 600);
        $tok = $ctx->in['tok'] ?? null;
        if (!is_string($tok) || !preg_match('/^[A-Za-z0-9_-]{22}$/', $tok)) er2_fail(404, 'Événement introuvable');
        $found = null;
        foreach (er2_map($db['events']['over'] ?? null) as $key => $o) {
            if (is_array($o) && is_string($o['tok'] ?? null) && strlen($o['tok']) === 22 && hash_equals($o['tok'], $tok)) $found = (string)$key;
        }
        foreach (er2_map($db['events']['list'] ?? null) as $key => $e) {
            if (is_array($e) && is_string($e['tok'] ?? null) && strlen($e['tok']) === 22 && hash_equals($e['tok'], $tok)) $found = (string)$key;
        }
        $ev = $found !== null ? er2_event($db, $found) : null;
        if (!$ev || $ev['cancelled']) er2_fail(404, 'Événement introuvable');
        // Privé et non placé : la clé seule ; me.events masque le reste
        return ['key' => $ev['key']];
    }],

    /* ---------- réponses retenues malgré une absence (§4.5) ----------
     * Pour chaque événement couvert par une absence où le membre a une réponse : la réponse si elle
     * a été donnée après l'absence (elle l'emporte), sinon '' (l'absence prime). Rien d'autre. */
    'myAnswers' => ['role' => 'member', 'fn' => function ($db, ER2Ctx $ctx) {
        $uid = $ctx->u['id'];
        $out = [];
        foreach (er2_core_member_events($db, $uid) as $e) {
            if (empty($e['abs']) || $e['rsvp'] === '' || $e['st'] === 'private') continue;
            $ev = er2_event($db, $e['key']);
            if (!$ev) continue;
            $ann = er2_announced($db, $uid, $ev['date'], $ev['keys']['a']);
            $out[$e['key']] = $ann['v'] === $e['rsvp'] ? $e['rsvp'] : '';
        }
        return ['own' => (object)$out];
    }],

    /* ---------- absences ---------- */
    'addAbsence' => ['role' => 'member', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $uid = $ctx->u['id'];
        $today = date('Y-m-d');
        $from = er2_member_date($ctx->in['from'] ?? null, 'de début');
        $to = er2_member_date($ctx->in['to'] ?? null, 'de fin');
        if ($from < $today) er2_fail(400, 'La date de début est déjà passée.');
        if ($from > date('Y-m-d', strtotime("$today +" . ER2_ABS_MAX_AHEAD . ' days'))) er2_fail(400, 'Date de début trop lointaine (un an au plus).');
        if ($to < $from) er2_fail(400, 'La date de fin est avant la date de début.');
        if (er2_range_has_locked_event($d, $from, $to)) er2_fail(403, ER2_MSG_ANSWERS_LOCKED);
        if ($to > date('Y-m-d', strtotime("$from +" . ER2_ABS_MAX_DAYS . ' days'))) er2_fail(400, 'Une absence dure ' . ER2_ABS_MAX_DAYS . ' jours au plus.');

        // Purge des absences terminées depuis plus de ER2_ABS_KEEP_DAYS jours
        $keep = date('Y-m-d', strtotime("$today -" . ER2_ABS_KEEP_DAYS . ' days'));
        $list = array_values(array_filter(er2_map($d['absences'][$uid] ?? null), fn($a) => is_array($a) && (string)($a['to'] ?? '') >= $keep));
        $open = 0;
        foreach ($list as $a) {
            if ((string)$a['to'] >= $today) $open++;
            if ($from <= (string)$a['to'] && $to >= (string)$a['from']) er2_fail(409, 'Chevauche une absence existante');
        }
        if ($open >= ER2_ABS_MAX_OPEN) er2_fail(409, ER2_ABS_MAX_OPEN . ' absences à venir au maximum.');

        // Horodatage à la microseconde (er2_now_us) : l'absence prime sur toute réponse déjà donnée.
        // Filet : elle reste strictement postérieure à la dernière réponse des dates couvertes (horodatage par
        // créneau tk, sinon 'ts' de la date pour les réponses plus anciennes).
        $ts = er2_now_us();
        foreach (er2_map($d['avail'][$uid] ?? null) as $date => $cell) {
            $date = (string)$date;
            if ($date < $from || $date > $to || !is_array($cell)) continue;
            foreach (array_keys(er2_slot_filter($cell)) as $slot) $ts = max($ts, round(er2_avail_ts($cell, (string)$slot) + 0.000001, 6));
        }

        $d['seqAbs'] = (int)($d['seqAbs'] ?? 0) + 1;
        $id = 'a' . $d['seqAbs'];
        $list[] = ['id' => $id, 'from' => $from, 'to' => $to, 'ts' => $ts];
        $d['absences'][$uid] = $list;

        // Notification Discord après l'écriture de db (file d'envoi : aucun appel réseau ici)
        $s = er2_settings($d['settings'] ?? []);
        $name = (string)$d['members'][$uid]['n'];
        $ctx->after[] = function () use ($s, $name, $from, $to, $uid, $id) {
            $hook = er2_hook_state(er2_secrets_read(), 'abs');
            if (empty($s['notify']['absOn']) || !$hook['set'] || $hook['broken']) return;
            $who = '**' . er2_member_md($name) . '**';
            $msg = $from === $to
                ? "🛌 $who sera absent le **" . er2_member_short_date($from) . '**.'
                : "🛌 $who sera absent du **" . er2_member_short_date($from) . '** au **' . er2_member_short_date($to) . '**.';
            try { er2_notify('abs', $msg, "abs:$uid:$id"); } catch (Throwable $e) { /* jamais bloquant pour le membre */ }
        };
        return ['absences' => er2_member_abs_out($d, $uid), 'id' => $id];
    }],

    'removeAbsence' => ['role' => 'member', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $uid = $ctx->u['id'];
        $id = $ctx->in['id'] ?? null;
        $list = er2_map($d['absences'][$uid] ?? null);
        $hit = null;
        if (is_string($id)) foreach ($list as $i => $a) if (is_array($a) && (string)($a['id'] ?? '') === $id) $hit = $i;
        if ($hit === null) er2_fail(404, 'Absence introuvable');
        if (er2_range_has_locked_event($d, (string)$list[$hit]['from'], (string)$list[$hit]['to'])) er2_fail(403, ER2_MSG_ANSWERS_LOCKED);
        unset($list[$hit]);
        $d['absences'][$uid] = array_values($list);
        return ['absences' => er2_member_abs_out($d, $uid)];
    }],
];
