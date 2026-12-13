<?php
defined('ER2') || exit;
// Eternal Reapers V2.5 — lot L4 : événements côté officiers (liste, création, modification, annulation, suppression, liens membres).
// Récurrents (g-DATE, r-DATE) : surcharges dans events.over (l'annulation d'un Rite passe seulement par settings.noRite).
// Créés (eN) : events.list. Aucune donnée existante ne bouge.

/** Date AAAA-MM-JJ quelconque (bornes de la liste : peut précéder le début des guerres). */
function er2_evt_day($v): string {
    if (!is_string($v) || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $v)) er2_fail(400, 'date invalide');
    $d = DateTime::createFromFormat('!Y-m-d', $v);
    if (!$d || $d->format('Y-m-d') !== $v) er2_fail(400, 'date invalide');
    return $v;
}
function er2_evt_add(string $date, int $days): string { return date('Y-m-d', strtotime("$date " . ($days >= 0 ? '+' : '') . "$days days")); }

/** Heure HH:MM. */
function er2_evt_time(ER2Ctx $ctx, string $k = 'time'): string {
    $v = $ctx->in[$k] ?? null;
    if (!is_string($v) || !preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $v)) er2_fail(400, 'heure invalide (HH:MM)');
    return $v;
}

/** Une date est une occurrence récurrente du type (GdO : jeudi et samedi ; Rite : jours de Rite, annulé ou non). */
function er2_evt_is_occ(string $type, string $date, array $settings): bool {
    if ($type === 'g') return er2_is_gdo_occ($date);
    if ($type === 'r') return er2_is_rite_day($date, $settings);
    return false;
}

/** Source modifiable d'un événement : référence vers events.over[key] (récurrent) ou events.list[key] (créé). */
function &er2_evt_src(array &$d, array $ev): array {
    if (!isset($d['events']) || !is_array($d['events'])) $d['events'] = ['seq' => 0, 'over' => [], 'list' => []];
    if ($ev['created']) {
        $d['events']['list'] = er2_map($d['events']['list'] ?? null);
        $ref = &$d['events']['list'][$ev['key']];
    } else {
        $d['events']['over'] = er2_map($d['events']['over'] ?? null);
        if (!is_array($d['events']['over'][$ev['key']] ?? null)) $d['events']['over'][$ev['key']] = [];
        $ref = &$d['events']['over'][$ev['key']];
    }
    return $ref;
}

/** Le mode « récurrent » n'a de sens que pour un découpage en 12 parties d'un type qui l'autorise. */
function er2_evt_recurring_ok(string $type, array $layout): bool {
    return !in_array($type, ['tw', 'o'], true) && count($layout['parts']) > 1;
}

/**
 * Changement de mode d'un événement.
 * récurrent → à la volée : l'affectation courante (équipes permanentes et échanges) est copiée dans slots et leaders.
 * à la volée → récurrent : exige confirm, vide slots et leaders.
 */
function er2_evt_set_mode(array &$d, array $ev, string $mode, bool $confirm): void {
    if ($mode === $ev['mode']) return;
    if ($mode === 'recurring' && !er2_evt_recurring_ok($ev['type'], $ev['layout'])) er2_fail(400, 'Ce type d\'événement se joue toujours en groupe à la volée.');
    $src = &er2_evt_src($d, $ev);
    if ($mode === 'adhoc') {
        $slots = []; $leaders = [];
        foreach ($ev['parts'] as $p) {
            $slots[$p] = er2_event_members($d, $ev, $p);
            $lid = er2_part_leader($d, $ev, $p);
            if ($lid !== null) $leaders[$p] = $lid;
        }
        $src['mode'] = 'adhoc';
        $src['parts'] = array_values($ev['parts']);
        $src['slots'] = $slots;
        $src['leaders'] = $leaders;
        return;
    }
    if (!$confirm) er2_fail(409, 'Repasser en groupes récurrents vide le placement de cet événement : confirme pour continuer.');
    $src['mode'] = 'recurring';
    $src['slots'] = [];
    $src['leaders'] = [];
    unset($src['parts']);
}

/** Une saisie existe-t-elle pour un événement créé (réponses, présences, résultats, notes, captures) ? */
function er2_evt_has_data(array $d, array $ev): bool {
    $k = $ev['keys'];
    foreach (['avail', 'presence'] as $map) {
        foreach (er2_map($d[$map] ?? null) as $byDate) {
            if (array_key_exists($k['a'], er2_map(er2_map($byDate)[$k['date']] ?? null))) return true;
        }
    }
    if (!empty($d['results'][$k['rk']]) || !empty($d['notes'][$k['rk']])) return true;
    $media = er2_media_read();
    return !empty($media['caps'][$ev['key']]) || !empty($media['det'][$ev['key']]);
}

/** Vue officier d'un événement : occurrence, jeton, parties (effectif et chef), nombres de placés et de non placés. */
function er2_evt_admin_row(array $db, array $ev, array $active): array {
    $parts = [];
    $placed = [];
    foreach ($ev['parts'] as $p) {
        $ids = er2_event_members($db, $ev, $p);
        foreach ($ids as $id) $placed[$id] = true;
        $lid = er2_part_leader($db, $ev, $p);
        $t = er2_part_team($db, $ev, $p);
        $parts[] = ['p' => (string)$p, 'n' => count($ids), 'leader' => $lid !== null ? $db['members'][$lid]['n'] : '',
            'name' => $t !== null ? (string)($db['teams'][$t]['name'] ?? '') : ''];
    }
    $row = array_intersect_key($ev, array_flip(['key', 'type', 'label', 'date', 'time', 'vis', 'cancelled', 'mode', 'layout', 'hasTok', 'created', 'tok']));
    $src = $ev['created'] ? er2_map($ev['raw'] ?? null) : er2_map($ev['over'] ?? null);
    $row['name'] = (string)($ev['created'] ? ($src['name'] ?? '') : ($src['label'] ?? ''));
    $row['parts'] = $parts;
    $row['placed'] = count($placed);
    $row['unplaced'] = count(array_filter($active, fn($id) => !isset($placed[$id])));
    $row['recurringOk'] = er2_evt_recurring_ok($ev['type'], $ev['layout']);
    if ($ev['created']) $row['deletable'] = !er2_evt_has_data($db, $ev);
    return $row;
}

/** Annuler ou rétablir : Rite par noRite (source unique), GdO par over.cancelled, créé par list.cancelled. */
function er2_evt_cancel(array &$d, ER2Ctx $ctx, bool $on): array {
    $ev = $ctx->event('event');
    if ($ev['type'] === 'r' && !$ev['created']) {
        $list = array_values(array_filter(er2_map($d['settings']['noRite'] ?? null), fn($x) => $x !== $ev['date']));
        if ($on) $list[] = $ev['date'];
        $d['settings']['noRite'] = $list;
    } else {
        $src = &er2_evt_src($d, $ev);
        $src['cancelled'] = $on;
        unset($src);
    }
    $ctx->log('event.cancel', ['key' => $ev['key'], 'cancelled' => $on]);
    return ['ok' => true, 'key' => $ev['key'], 'cancelled' => $on];
}

return [

    // Liste des événements (récurrents et créés) avec le placement résumé ; par défaut de J-7 à la fin de la fenêtre ouverte
    'eventsAdmin' => ['role' => 'officer', 'fn' => function ($db, ER2Ctx $ctx) {
        $s = er2_settings($db['settings'] ?? []);
        $today = date('Y-m-d');
        $from = $ctx->has('from') && $ctx->in['from'] !== null ? er2_evt_day($ctx->in['from']) : er2_evt_add($today, -7);
        $to = $ctx->has('to') && $ctx->in['to'] !== null ? er2_evt_day($ctx->in['to']) : max(er2_window_end($s), er2_evt_add($today, 90));
        if ($to < $from || (strtotime($to) - strtotime($from)) > 400 * 86400) er2_fail(400, 'période invalide (400 jours au plus)');
        $active = [];
        foreach ($db['members'] as $id => $m) if (!empty($m['a'])) $active[] = (string)$id;
        $out = [];
        foreach (er2_events($db, $from, $to) as $e) {
            $ev = er2_event($db, $e['key']);
            if ($ev) $out[] = er2_evt_admin_row($db, $ev, $active);
        }
        return ['events' => $out, 'today' => $today, 'windowEnd' => er2_window_end($s), 'from' => $from, 'to' => $to,
            'camp' => (string)$s['camp'], 'times' => $s['times'], 'vis' => $s['vis'], 'labels' => $s['labels']];
    }],

    // Création. Une GdO ou un Rite à une date récurrente n'est pas dupliqué : ses réglages sont mis à jour (existed).
    'createEvent' => ['role' => 'officer', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $type = $ctx->pick('type', ER2_EVENT_TYPES);
        $date = $ctx->date('date');
        $today = date('Y-m-d');
        if ($date < $today || $date > er2_evt_add($today, 90)) er2_fail(400, 'La date doit être comprise entre aujourd\'hui et dans 90 jours.');
        $time = er2_evt_time($ctx);
        $vis = $ctx->pick('vis', ['public', 'private']);
        $mode = $ctx->has('mode') ? $ctx->pick('mode', ['recurring', 'adhoc']) : (in_array($type, ['tw', 'o'], true) ? 'adhoc' : 'recurring');
        $name = $ctx->has('name') && $ctx->in['name'] !== null ? $ctx->str('name', 40) : '';
        if ($type === 'o' && $name === '') er2_fail(400, 'Donne un nom à l\'événement (1 à 40 caractères).');
        $s = er2_settings($d['settings'] ?? []);
        $layout = er2_layout($type, $s);
        if (!er2_evt_recurring_ok($type, $layout)) $mode = 'adhoc';   // Tours, Autre, partie unique : à la volée imposé

        if (er2_evt_is_occ($type, $date, $s)) {
            $key = "$type-$date";
            $ev = er2_event($d, $key);
            if (!$ev) er2_fail(404, 'Événement introuvable');
            // Repasser d'à la volée à récurrent viderait le placement : seule la modification (avec confirmation) le fait
            if ($mode === 'adhoc') er2_evt_set_mode($d, $ev, $mode, false);
            $src = &er2_evt_src($d, $ev);
            $src['time'] = $time;
            $src['vis'] = $vis;
            if ($name !== '') $src['label'] = $name;
            // Créer explicitement une occurrence annulée la rétablit
            if ($type === 'r') $d['settings']['noRite'] = array_values(array_filter(er2_map($d['settings']['noRite'] ?? null), fn($x) => $x !== $date));
            else $src['cancelled'] = false;
            unset($src);
            $ctx->log('event.create', ['key' => $key, 'existed' => true]);
            return ['key' => $key, 'existed' => true];
        }

        $d['events'] = er2_map($d['events'] ?? null) + ['seq' => 0, 'over' => [], 'list' => []];
        $d['events']['list'] = er2_map($d['events']['list']);
        $n = (int)($d['events']['seq'] ?? 0);
        do { $n++; $key = 'e' . $n; } while (isset($d['events']['list'][$key]));
        $d['events']['seq'] = $n;
        $id = $ctx->identity();
        $d['events']['list'][$key] = ['type' => $type, 'name' => $name, 'date' => $date, 'time' => $time, 'vis' => $vis, 'mode' => $mode,
            'tok' => '', 'cancelled' => false, 'parts' => $mode === 'adhoc' ? array_values($layout['parts']) : [], 'slots' => (object)[], 'leaders' => (object)[],
            'by' => (string)($id['id'] ?? ''), 'byName' => (string)$id['name'], 'ts' => time()];
        if ($mode !== 'adhoc') unset($d['events']['list'][$key]['parts']);
        $ctx->log('event.create', ['key' => $key, 'type' => $type, 'date' => $date]);
        return ['key' => $key, 'existed' => false];
    }],

    // Modification : heure, visibilité, libellé, mode (récurrent ↔ à la volée)
    'updateEvent' => ['role' => 'officer', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $ev = $ctx->event('event');
        $set = [];
        if ($ctx->has('time')) $set['time'] = er2_evt_time($ctx);
        if ($ctx->has('vis')) $set['vis'] = $ctx->pick('vis', ['public', 'private']);
        if ($ctx->has('name')) {
            $name = $ctx->str('name', 40);
            if ($ev['type'] === 'o' && $ev['created'] && $name === '') er2_fail(400, 'Donne un nom à l\'événement (1 à 40 caractères).');
            $set[$ev['created'] ? 'name' : 'label'] = $name;
        }
        if ($ctx->has('mode')) {
            $mode = $ctx->pick('mode', ['recurring', 'adhoc']);
            er2_evt_set_mode($d, $ev, $mode, ($ctx->in['confirm'] ?? false) === true);
        }
        if ($set) {
            $src = &er2_evt_src($d, $ev);
            foreach ($set as $k => $v) {
                if ($k === 'label' && $v === '') unset($src['label']); else $src[$k] = $v;
            }
            unset($src);
        }
        $ev = er2_event($d, $ev['key']);
        return ['ok' => true, 'key' => $ev['key'], 'mode' => $ev['mode'], 'time' => $ev['time'], 'vis' => $ev['vis'], 'label' => $ev['label']];
    }],

    'cancelEvent' => ['role' => 'officer', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        return er2_evt_cancel($d, $ctx, true);
    }],
    'restoreEvent' => ['role' => 'officer', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        return er2_evt_cancel($d, $ctx, false);
    }],

    // Suppression : événement créé seulement, et sans aucune saisie (sinon on l'annule)
    'deleteEvent' => ['role' => 'officer', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $ev = $ctx->event('event');
        if (!$ev['created']) er2_fail(400, 'Une Guerre des ombres ou un Rite récurrent ne se supprime pas : annule-le.');
        if (er2_evt_has_data($d, $ev)) er2_fail(409, 'Des réponses ou des présences existent déjà pour cet événement. Annule-le plutôt.');
        unset($d['events']['list'][$ev['key']]);
        $ctx->log('event.cancel', ['key' => $ev['key'], 'deleted' => true]);
        return ['ok' => true];
    }],

    // Lien membres : un jeton existant est renvoyé tel quel (idempotent tant qu'il n'est pas révoqué)
    'genLink' => ['role' => 'officer', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $ev = $ctx->event('event');
        if ($ev['cancelled']) er2_fail(409, 'Cet événement est annulé : rétablis-le avant de partager un lien.');
        $tok = $ev['tok'];
        if ($tok === '') {
            $tok = er2_new_token();
            $src = &er2_evt_src($d, $ev);
            $src['tok'] = $tok;
            unset($src);
        }
        return ['tok' => $tok, 'url' => 'index.html#e=' . $tok];
    }],
    'revokeLink' => ['role' => 'officer', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $ev = $ctx->event('event');
        if ($ev['tok'] !== '') {
            $src = &er2_evt_src($d, $ev);
            $src['tok'] = '';
            unset($src);
        }
        return ['ok' => true];
    }],
];
