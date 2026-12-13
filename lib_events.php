<?php
defined('ER2') || exit;
// Eternal Reapers V2 — événements : occurrences récurrentes calculées (GdO, Rite) et événements créés (eN).
// Aucune donnée existante ne bouge : les créés utilisent des clés eN dans les mêmes cartes avail/presence.

const ER2_PARTS_12 = ['8.1', '8.2', '8.3', '4.1', '4.2', '4.3', '2.1', '2.2', '2.3', '1.1', '1.2', '1.3'];
const ER2_EVENT_TYPES = ['g', 'r', 'vl', 'tw', 'o'];
const ER2_TYPE_LABELS = ['g' => 'Guerre des ombres', 'r' => 'Veillée / Rite', 'vl' => 'Veillée des lames', 'tw' => 'Guerre des tours', 'o' => 'Autre'];

/** Clés de réponse / présence reconnues dans avail[id][date] et presence[id][date] (ignore t, ts et l'inconnu). */
function er2_slot_keys(): string { return '/^(g|r|p|v|e\d+)$/'; }
/** Ne garde que les clés de réponse ou de présence d'une case datée. */
function er2_slot_filter($cell): array {
    $out = [];
    foreach (er2_map($cell) as $k => $v) if (preg_match(er2_slot_keys(), (string)$k)) $out[$k] = $v;
    return $out;
}

/** Jeton de lien d'événement : 22 caractères base64url. */
function er2_new_token(): string { return rtrim(strtr(base64_encode(random_bytes(16)), '+/', '-_'), '='); }

/** Libellé d'un type. */
function er2_type_label(string $type, array $settings): string {
    $s = er2_settings($settings);
    if (isset($s['labels'][$type]) && $s['labels'][$type] !== '') return (string)$s['labels'][$type];
    return ER2_TYPE_LABELS[$type] ?? 'Événement';
}

/** Découpage d'un type : '12' = 12 parties 8.1 à 1.3 ; '1xN' = partie unique T de capacité N. */
function er2_layout(string $type, array $settings): array {
    $s = er2_settings($settings);
    $lay = (string)($s['layouts'][$type] ?? (in_array($type, ['tw'], true) ? '1x10' : ($type === 'o' ? '1x30' : '12')));
    if (($s['camp'] ?? '') === 'ombre' && isset($s['layouts']['ombre'][$type])) $lay = (string)$s['layouts']['ombre'][$type];
    if (preg_match('/^1x(\d{1,2})$/', $lay, $x) && (int)$x[1] >= 1) return ['parts' => ['T'], 'cols' => [], 'max' => (int)$x[1], 'id' => $lay];
    return ['parts' => ER2_PARTS_12, 'cols' => [8, 4, 2, 1], 'max' => 10, 'id' => '12'];
}

/** Clés de stockage d'un événement : ['key','date','a','p','rk','type'] ou null. */
function er2_ev_keys(string $key, array $db): ?array {
    if (preg_match('/^(g|r)-(\d{4}-\d{2}-\d{2})$/', $key, $x)) {
        return ['key' => $key, 'date' => $x[2], 'a' => $x[1], 'p' => $x[1] === 'g' ? 'p' : 'v', 'rk' => $x[2], 'type' => $x[1]];
    }
    if (preg_match('/^e\d{1,6}$/', $key)) {
        $e = $db['events']['list'][$key] ?? null;
        if (!is_array($e) || !is_string($e['date'] ?? null)) return null;
        return ['key' => $key, 'date' => $e['date'], 'a' => $key, 'p' => $key, 'rk' => $e['date'] . '#' . $key, 'type' => (string)($e['type'] ?? 'o')];
    }
    return null;
}

/** Fin de la fenêtre ouverte aux réponses (même calcul que er2_open_dates). */
function er2_window_end(array $settings): string {
    $s = er2_settings($settings);
    $d = new DateTime(max(date('Y-m-d'), ER2_WAR_START));
    return (clone $d)->modify('+' . (7 - (int)$d->format('N') + 7 * $s['weeks']) . ' days')->format('Y-m-d');
}
function er2_window_start(): string { return max(date('Y-m-d'), ER2_WAR_START); }

/** Une date est une GdO récurrente (jeudi ou samedi à partir du début des guerres). */
function er2_is_gdo_occ(string $date): bool { return $date >= ER2_WAR_START && er2_is_gdo($date); }
/** Une date porte un Rite récurrent, annulé ou non (l'annulation passe seulement par noRite). */
function er2_is_rite_day(string $date, array $settings): bool {
    $s = er2_settings($settings);
    return $s['riteOn'] && $date >= ER2_WAR_START && in_array(er2_weekday($date), $s['riteDays'], true);
}

/** Forme commune d'une occurrence. */
function er2_ev_build(array $db, string $key, string $type, string $date, array $src, bool $created): array {
    $s = er2_settings($db['settings'] ?? []);
    if ($created) {
        $label = $type === 'o' ? (string)($src['name'] ?? '') : ((string)($src['name'] ?? '') !== '' ? (string)$src['name'] : er2_type_label($type, $s));
        if ($label === '') $label = er2_type_label($type, $s);
        $time = (string)($src['time'] ?? '');
        $vis = ($src['vis'] ?? 'public') === 'private' ? 'private' : 'public';
        $cancelled = !empty($src['cancelled']);
        $mode = in_array($type, ['tw', 'o'], true) ? 'adhoc' : (($src['mode'] ?? 'adhoc') === 'recurring' ? 'recurring' : 'adhoc');
    } else {
        $label = (string)($src['label'] ?? '') !== '' ? (string)$src['label'] : er2_type_label($type, $s);
        // Rite récurrent précisé par les officiers (settings.riteKind) ; une surcharge de libellé (events.over) reste prioritaire
        if ($type === 'r' && (string)($src['label'] ?? '') === '') {
            $kind = er2_map($s['riteKind'] ?? null)[$date] ?? '';
            if ($kind === 'rite') $label = 'Rite';
            elseif ($kind === 'veillee') $label = 'Veillée';
        }
        $time = (string)($src['time'] ?? ($s['times'][$type] ?? ''));
        $vis = (($src['vis'] ?? ($s['vis'][$type] ?? 'public')) === 'private') ? 'private' : 'public';
        $cancelled = $type === 'r' ? in_array($date, $s['noRite'], true) : !empty($src['cancelled']);
        $mode = ($src['mode'] ?? 'recurring') === 'adhoc' ? 'adhoc' : 'recurring';
    }
    return ['key' => $key, 'type' => $type, 'label' => $label, 'date' => $date, 'time' => $time, 'vis' => $vis,
            'cancelled' => $cancelled, 'mode' => $mode, 'layout' => er2_layout($type, $s),
            'hasTok' => (string)($src['tok'] ?? '') !== '', 'created' => $created];
}

/**
 * Occurrences entre $from et $to inclus, triées par date puis heure.
 * $opt : ['cancelled' => true] garde les annulés (défaut), ['types' => [...]] filtre les types.
 */
function er2_events(array $db, string $from, string $to, array $opt = []): array {
    $s = er2_settings($db['settings'] ?? []);
    $over = er2_map($db['events']['over'] ?? null);
    $withCancelled = $opt['cancelled'] ?? true;
    // Clé absente (ou null) : aucun filtre ; liste vide : aucun type retenu, donc aucun résultat
    $types = array_key_exists('types', $opt) && $opt['types'] !== null ? array_values((array)$opt['types']) : null;
    $out = [];
    $start = max($from, ER2_WAR_START);
    if ($start <= $to) {
        for ($d = new DateTime($start); $d->format('Y-m-d') <= $to; $d->modify('+1 day')) {
            $date = $d->format('Y-m-d');
            if (er2_is_gdo_occ($date)) $out[] = er2_ev_build($db, "g-$date", 'g', $date, er2_map($over["g-$date"] ?? null), false);
            if (er2_is_rite_day($date, $s)) $out[] = er2_ev_build($db, "r-$date", 'r', $date, er2_map($over["r-$date"] ?? null), false);
        }
    }
    foreach (er2_map($db['events']['list'] ?? null) as $key => $e) {
        $date = (string)($e['date'] ?? '');
        if ($date < $from || $date > $to) continue;
        $out[] = er2_ev_build($db, (string)$key, (string)($e['type'] ?? 'o'), $date, er2_map($e), true);
    }
    $out = array_values(array_filter($out, fn($e) => ($withCancelled || !$e['cancelled']) && ($types === null || in_array($e['type'], $types, true))));
    usort($out, fn($a, $b) => [$a['date'], $a['time'], $a['key']] <=> [$b['date'], $b['time'], $b['key']]);
    return $out;
}

/** Une occurrence avec ses données de placement ; 'tok' n'est à renvoyer qu'aux officiers. */
function er2_event(array $db, string $key): ?array {
    $k = er2_ev_keys($key, $db);
    if (!$k) return null;
    $s = er2_settings($db['settings'] ?? []);
    if ($k['type'] === 'g' && !preg_match('/^e/', $key)) {
        if (!er2_is_gdo_occ($k['date'])) return null;
    } elseif ($k['type'] === 'r' && !preg_match('/^e/', $key)) {
        if (!er2_is_rite_day($k['date'], $s)) return null;
    }
    $created = (bool)preg_match('/^e/', $key);
    $src = $created ? er2_map($db['events']['list'][$key] ?? null) : er2_map($db['events']['over'][$key] ?? null);
    $ev = er2_ev_build($db, $key, $k['type'], $k['date'], $src, $created);
    $ev['tok'] = (string)($src['tok'] ?? '');
    $ev['assign'] = er2_map($src['assign'] ?? null);
    $ev['slots'] = er2_map($src['slots'] ?? null);
    $ev['leaders'] = er2_map($src['leaders'] ?? null);
    $ev['parts'] = er2_event_parts($ev, $src);
    $ev['keys'] = $k;
    $ev[$created ? 'raw' : 'over'] = $src;
    return $ev;
}

/** Parties d'un événement : récurrent = découpage ; à la volée = parties enregistrées, sinon découpage. */
function er2_event_parts(array $ev, array $src = []): array {
    if ($ev['mode'] === 'adhoc') {
        $p = $src['parts'] ?? ($ev['raw']['parts'] ?? ($ev['over']['parts'] ?? null));
        if (is_array($p) && $p) return array_values(array_map('strval', $p));
    }
    return $ev['layout']['parts'];
}

/**
 * Dates ouvertes aux réponses : sortie {date, g, r} inchangée (grille et tests en dépendent).
 * Voir er2_open_dates dans lib.php ; ici les événements créés de la même fenêtre.
 */
function er2_open_events(array $db, bool $withCancelled = false): array {
    $s = er2_settings($db['settings'] ?? []);
    $hidden = $s['hiddenWeeks'];
    return array_values(array_filter(er2_events($db, er2_window_start(), er2_window_end($s), ['cancelled' => $withCancelled]),
        fn($e) => $e['created'] && !in_array(er2_monday($e['date']), $hidden, true)));
}

/** Un événement est ouvert aux réponses : dans la fenêtre, hors semaine masquée. */
function er2_event_open(array $db, array $ev): bool {
    $s = er2_settings($db['settings'] ?? []);
    if ($ev['date'] < er2_window_start() || $ev['date'] > er2_window_end($s)) return false;
    return !in_array(er2_monday($ev['date']), $s['hiddenWeeks'], true);
}

/* ---------- placement ---------- */

/** Partie effectivement jouée par une équipe permanente (échange possible via assign). */
function er2_team_part(array $ev, string $t): ?string {
    $p = isset($ev['assign'][$t]) ? (string)$ev['assign'][$t] : $t;
    return in_array($p, $ev['parts'], true) ? $p : null;
}

/** Partie d'un membre pour un événement, ou null. */
function er2_part_of(array $db, array $ev, string $mid): ?string {
    if ($ev['mode'] === 'adhoc') {
        foreach ($ev['slots'] as $p => $ids) if (in_array($mid, er2_map($ids), true)) return (string)$p;
        return null;
    }
    $m = $db['members'][$mid] ?? null;
    if (!$m || empty($m['a']) || (string)($m['team'] ?? '') === '') return null;
    return er2_team_part($ev, (string)$m['team']);
}

/** Récurrent : équipe qui joue cette partie (inverse de assign). */
function er2_part_team(array $db, array $ev, string $part): ?string {
    if ($ev['mode'] === 'adhoc') return null;
    foreach (array_keys(er2_map($db['teams'] ?? null)) as $t) {
        if (er2_team_part($ev, (string)$t) === $part) return (string)$t;
    }
    return null;
}

/** Chef de la partie (identifiant d'un membre actif), ou null. */
function er2_part_leader(array $db, array $ev, string $part): ?string {
    if ($ev['mode'] === 'adhoc') {
        $id = $ev['leaders'][$part] ?? null;
        return is_string($id) && !empty($db['members'][$id]['a']) ? $id : null;
    }
    $t = er2_part_team($db, $ev, $part);
    if ($t === null) return null;
    $id = $db['teams'][$t]['leader'] ?? null;
    $m = is_string($id) ? ($db['members'][$id] ?? null) : null;
    return $m && !empty($m['a']) && (string)$m['team'] === $t ? $id : null;
}

/** Identifiants placés dans une partie. */
function er2_event_members(array $db, array $ev, string $part): array {
    if ($ev['mode'] === 'adhoc') {
        return array_values(array_filter(er2_map($ev['slots'][$part] ?? null), fn($id) => is_string($id) && !empty($db['members'][$id]['a'])));
    }
    $t = er2_part_team($db, $ev, $part);
    if ($t === null) return [];
    $out = [];
    foreach ($db['members'] as $id => $m) if (!empty($m['a']) && (string)$m['team'] === $t) $out[] = (string)$id;
    return $out;
}

/** Parties visibles par une personne : officier = toutes ; chef permanent = la partie de son équipe ; chef à la volée = ses parties. */
function er2_event_scope(array $db, array $ev, array $u): array {
    if (er2_is_officer($u)) return $ev['parts'];
    if ($ev['mode'] === 'adhoc') {
        $out = [];
        foreach ($ev['leaders'] as $p => $id) if ($id === $u['id'] && in_array((string)$p, $ev['parts'], true)) $out[] = (string)$p;
        return $out;
    }
    $out = [];
    foreach (er2_leads($db, $u['id']) as $t) {
        $p = er2_team_part($ev, (string)$t);
        if ($p !== null) $out[] = $p;
    }
    return $out;
}

/** 'placed' | 'notplanned' | 'private' (privé et non placé). */
function er2_member_status(array $db, array $ev, string $mid): string {
    $placed = er2_part_of($db, $ev, $mid) !== null;
    if ($placed) return 'placed';
    return $ev['vis'] === 'private' ? 'private' : 'notplanned';
}

/* ---------- absences et annonce effective ---------- */

/** Horloge des réponses et des absences : secondes avec microsecondes (aucune égalité à la seconde). */
function er2_now_us(): float { return round(microtime(true), 6); }

/**
 * Enregistre une réponse dans avail[uid][date] : la valeur du créneau, son horodatage propre (tk[slot], précis à la
 * microseconde) et 'ts' (dernière réponse de la date, en secondes entières, conservé pour la compatibilité).
 */
function er2_avail_set(array &$d, string $uid, string $date, string $slot, string $v): void {
    $now = er2_now_us();
    $d['avail'][$uid][$date][$slot] = $v;
    $tk = er2_map($d['avail'][$uid][$date]['tk'] ?? null);
    $tk[$slot] = $now;
    $d['avail'][$uid][$date]['tk'] = $tk;
    $d['avail'][$uid][$date]['ts'] = (int)floor($now);
}

/** Horodatage de la réponse d'un créneau : tk[slot], sinon 'ts' de la date (réponses antérieures), sinon 0. */
function er2_avail_ts(array $cell, string $slot): float {
    $tk = er2_map($cell['tk'] ?? null);
    if (isset($tk[$slot]) && is_numeric($tk[$slot])) return (float)$tk[$slot];
    return (float)($cell['ts'] ?? 0);
}

/** Absence la plus récente couvrant une date, ou null. */
function er2_absence_on(array $db, string $mid, string $date): ?array {
    $best = null;
    foreach (er2_map($db['absences'][$mid] ?? null) as $a) {
        if (!is_array($a) || ($a['from'] ?? '') > $date || ($a['to'] ?? '') < $date) continue;
        if (!$best || (float)($a['ts'] ?? 0) > (float)($best['ts'] ?? 0)) $best = $a;
    }
    return $best;
}

/**
 * Annonce effective : une absence prime sur les réponses données AVANT elle ; une réponse donnée APRÈS l'emporte.
 * L'horodatage est celui du créneau (tk[slot]) : répondre au Rite après une absence ne ressuscite pas la GdO du même jour.
 * avail n'est jamais réécrit : retirer l'absence rétablit la réponse d'origine.
 */
/** Personnage principal du compte d'un personnage (lui-même s'il n'est le reroll de personne). */
function er2_account_root(array $db, string $id): string {
    $mm = (string)($db['members'][$id]['main'] ?? '');
    return $mm !== '' && !empty($db['members'][$mm]['a']) ? $mm : $id;
}
/** Personnages actifs d'un compte : le principal puis ses rerolls (ids). */
function er2_account_chars(array $db, string $id): array {
    $root = er2_account_root($db, $id);
    $out = !empty($db['members'][$root]['a']) ? [$root] : [];
    foreach ($db['members'] as $mid => $m) if (!empty($m['a']) && (string)$mid !== $root && (string)($m['main'] ?? '') === $root) $out[] = (string)$mid;
    return $out;
}
/** Personnage annoncé par le compte pour un événement (id), ou ''. */
function er2_account_pick(array $db, string $id, string $evKey): string {
    $root = er2_account_root($db, $id);
    $ch = (string)(er2_map($db['charPick'][$root] ?? null)[$evKey] ?? '');
    return $ch !== '' && in_array($ch, er2_account_chars($db, $root), true) ? $ch : '';
}

function er2_announced(array $db, string $mid, string $date, string $slot): array {
    $cell = er2_map($db['avail'][$mid][$date] ?? null);
    $a = (string)($cell[$slot] ?? '');
    $ts = er2_avail_ts($cell, $slot);
    $abs = er2_absence_on($db, $mid, $date);
    if ($abs && ($a === '' || $ts < (float)($abs['ts'] ?? 0))) return ['v' => 'non', 'abs' => true];
    return ['v' => $a, 'abs' => (bool)$abs];
}

/* ---------- verrous de saisie (Paramètres › Calendrier) ----------
 * lockBefore : les réponses des joueurs sont figées à partir de N jours avant l'événement (les tableaux sont faits) ; un joueur
 *   qui a dit « présent » ne peut plus se raviser, une absence passe par le canal Discord des absences. 0 = pas de verrou.
 * lockAfter : N jours après l'événement, les chefs de guerre et les membres ne peuvent plus saisir (pas de saisie rétroactive).
 *   Les officiers gardent la main. 0 = pas de verrou.
 * Banc de test : verrous désactivés, sauf en-tête X-ER2-Lock-Test: 1. */
const ER2_MSG_ANSWERS_LOCKED = 'Réponses verrouillées : les tableaux sont faits. Pour une absence, préviens sur le canal Discord des absences.';
function er2_lock_enabled(): bool { return !er2_test_mode() || ($_SERVER['HTTP_X_ER2_LOCK_TEST'] ?? '') === '1'; }
function er2_answers_locked(array $db, string $date): bool {
    if (!er2_lock_enabled()) return false;
    $n = (int)er2_settings($db['settings'] ?? [])['lockBefore'];
    return $n > 0 && date('Y-m-d') >= date('Y-m-d', strtotime("$date -$n days"));
}
function er2_entry_locked(array $db, string $date): bool {
    if (!er2_lock_enabled()) return false;
    $n = (int)er2_settings($db['settings'] ?? [])['lockAfter'];
    return $n > 0 && date('Y-m-d') >= date('Y-m-d', strtotime("$date +$n days"));
}
function er2_require_answers_open(array $db, string $date): void {
    if (er2_answers_locked($db, $date)) er2_fail(403, ER2_MSG_ANSWERS_LOCKED);
}
/** Saisie rétroactive : refusée aux chefs de guerre et aux membres une fois le délai passé (les officiers gardent la main). */
function er2_require_entry_open(array $db, string $date, array $u): void {
    if (!er2_is_officer($u) && er2_entry_locked($db, $date)) {
        $n = (int)er2_settings($db['settings'] ?? [])['lockAfter'];
        er2_fail(403, "Saisie fermée : on ne saisit plus $n jours après l'événement. Demande à un officier.");
    }
}
/** Un événement non annulé tombe-t-il, dans [$from, $to], sur une date dont les réponses sont verrouillées ? */
function er2_range_has_locked_event(array $db, string $from, string $to): bool {
    if (!er2_lock_enabled()) return false;
    $today = date('Y-m-d');
    $a = max($from, $today);
    $n = (int)er2_settings($db['settings'] ?? [])['lockBefore'];
    if ($n <= 0) return false;
    $b = min($to, date('Y-m-d', strtotime("$today +$n days")));
    if ($a > $b) return false;
    foreach (er2_events($db, $a, $b, ['cancelled' => false]) as $e) if (er2_answers_locked($db, $e['date'])) return true;
    return false;
}
