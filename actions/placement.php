<?php
defined('ER2') || exit;
// Placement des parties (lot L5, écran 6, SPEC §5.7). Officiers seulement : le serveur vérifie tout (unicité, capacité, périmètre).
// Récurrent : on agit sur les équipes permanentes (même logique que « move ») et sur over[key].assign (échange de parties).
// À la volée : slots[partie] = [ids] et leaders[partie] = id, dans events.list[eN] ou events.over[g-|r-DATE].

const ER2_PLC_MAX_PARTS = 16;

/** Source modifiable d'un événement (référence) : events.list[eN] ou events.over[clé]. */
function &er2_plc_src(array &$d, array $ev) {
    if (!isset($d['events']) || !is_array($d['events'])) $d['events'] = ['seq' => 0, 'over' => [], 'list' => []];
    if ($ev['created']) {
        if (!is_array($d['events']['list'][$ev['key']] ?? null)) er2_fail(404, 'Événement introuvable');
        $ref = &$d['events']['list'][$ev['key']];
    } else {
        if (!is_array($d['events']['over'] ?? null)) $d['events']['over'] = [];
        if (!is_array($d['events']['over'][$ev['key']] ?? null)) $d['events']['over'][$ev['key']] = [];
        $ref = &$d['events']['over'][$ev['key']];
    }
    return $ref;
}

/** Fiche courte d'un membre pour l'officier : identité, classe, réso, annonce effective pour l'événement. */
function er2_plc_member(array $db, array $ev, string $id): array {
    $m = $db['members'][$id];
    $ann = er2_announced($db, $id, $ev['date'], $ev['keys']['a']);
    return ['id' => (string)$id, 'n' => (string)$m['n'], 'c' => (string)($m['c'] ?? ''), 'r' => (string)($m['r'] ?? ''), 'ann' => $ann['v'], 'abs' => $ann['abs']];
}

/** Libellé d'une partie : « 8.1 », « Partie unique », « Groupe 2 ». */
function er2_plc_part_label(string $p, array $parts): string {
    if ($p === 'T') return count($parts) > 1 ? 'Groupe 1' : 'Partie unique';
    if (preg_match('/^G(\d+)$/', $p, $x)) return 'Groupe ' . $x[1];
    return $p;
}

/** Événements proposés dans le sélecteur : de J-7 à la fin de la fenêtre (au moins J+90). */
function er2_plc_events(array $db): array {
    $s = er2_settings($db['settings'] ?? []);
    $from = date('Y-m-d', strtotime('-7 days'));
    $to = max(er2_window_end($s), date('Y-m-d', strtotime('+90 days')));
    $out = [];
    foreach (er2_events($db, $from, $to) as $e) {
        $out[] = ['key' => $e['key'], 'type' => $e['type'], 'label' => $e['label'], 'date' => $e['date'], 'time' => $e['time'],
            'cancelled' => $e['cancelled'], 'mode' => $e['mode']];
    }
    return $out;
}

/** Vue de placement complète d'un événement (sortie de « placement » et de toutes les écritures du lot). */
function er2_plc_view(array $db, string $key, bool $withEvents = true): array {
    $ev = er2_event($db, $key);
    if (!$ev) er2_fail(404, 'Événement introuvable');
    $placed = [];
    $parts = [];
    foreach ($ev['parts'] as $p) {
        $p = (string)$p;
        $team = $ev['mode'] === 'recurring' ? er2_part_team($db, $ev, $p) : null;
        $ids = er2_event_members($db, $ev, $p);
        $members = [];
        foreach ($ids as $id) {
            if (isset($placed[$id])) continue;                 // unicité garantie à l'affichage aussi
            $placed[$id] = $p;
            $members[] = er2_plc_member($db, $ev, $id);
        }
        usort($members, fn($a, $b) => strcasecmp(er2_norm($a['n']), er2_norm($b['n'])));
        $lid = er2_part_leader($db, $ev, $p);
        $row = ['p' => $p, 'label' => er2_plc_part_label($p, $ev['parts']),
            'name' => $team !== null ? (string)($db['teams'][$team]['name'] ?? '') : '',
            'leader' => $lid !== null && isset($placed[$lid]) && $placed[$lid] === $p ? ['id' => $lid, 'n' => (string)$db['members'][$lid]['n']] : null,
            'members' => $members];
        if ($team !== null) $row['team'] = $team;
        $parts[] = $row;
    }
    $unplaced = [];
    foreach ($db['members'] as $id => $m) {
        if (empty($m['a']) || isset($placed[(string)$id])) continue;
        $unplaced[] = er2_plc_member($db, $ev, (string)$id);
    }
    usort($unplaced, fn($a, $b) => strcasecmp(er2_norm($a['n']), er2_norm($b['n'])));
    $teams = [];
    foreach (er2_map($db['teams'] ?? null) as $t => $team) {
        $teams[] = ['t' => (string)$t, 'name' => (string)($team['name'] ?? ''), 'part' => $ev['mode'] === 'recurring' ? er2_team_part($ev, (string)$t) : null];
    }
    $out = ['event' => ['key' => $ev['key'], 'type' => $ev['type'], 'label' => $ev['label'], 'date' => $ev['date'], 'time' => $ev['time'],
            'vis' => $ev['vis'], 'cancelled' => $ev['cancelled'], 'created' => $ev['created'], 'tok' => $ev['tok']],
        'mode' => $ev['mode'], 'layout' => $ev['layout'], 'parts' => $parts, 'unplaced' => $unplaced, 'teams' => $teams];
    if ($withEvents) $out['events'] = er2_plc_events($db);
    return $out;
}

/** Partie de l'événement donnée en entrée (doit exister). */
function er2_plc_part(ER2Ctx $ctx, array $ev, string $k = 'part'): string {
    $p = $ctx->in[$k] ?? null;
    if (!is_string($p) || !in_array($p, $ev['parts'], true)) er2_fail(400, 'Partie inconnue');
    return $p;
}

/** Passe un événement récurrent en mode à la volée : l'affectation courante (équipes et échanges) est copiée dans slots et leaders. */
function er2_plc_to_adhoc(array &$d, array $ev): void {
    if ($ev['mode'] === 'adhoc') return;
    $slots = []; $leaders = [];
    foreach ($ev['parts'] as $p) {
        $ids = er2_event_members($d, $ev, (string)$p);
        if ($ids) $slots[(string)$p] = array_values($ids);
        $lid = er2_part_leader($d, $ev, (string)$p);
        if ($lid !== null && in_array($lid, $ids, true)) $leaders[(string)$p] = $lid;
    }
    $src = &er2_plc_src($d, $ev);
    $src['mode'] = 'adhoc';
    $src['parts'] = array_values(array_map('strval', $ev['parts']));
    $src['slots'] = $slots;
    $src['leaders'] = $leaders;
}

return [
    // {event?} : sans événement, le prochain non annulé (aujourd'hui compris) ; aucun événement → {event:null, events:[]}
    'placement' => ['role' => 'officer', 'fn' => function ($db, ER2Ctx $ctx) {
        if (($ctx->in['event'] ?? '') === '' || ($ctx->in['event'] ?? null) === null) {
            $events = er2_plc_events($db);
            $today = date('Y-m-d');
            $pick = null;
            foreach ($events as $e) if (!$e['cancelled'] && $e['date'] >= $today) { $pick = $e['key']; break; }
            if ($pick === null) foreach ($events as $e) if ($e['date'] >= $today) { $pick = $e['key']; break; }
            if ($pick === null && $events) $pick = $events[count($events) - 1]['key'];
            if ($pick === null) return ['event' => null, 'events' => [], 'parts' => [], 'unplaced' => []];
            return er2_plc_view($db, $pick);
        }
        return er2_plc_view($db, $ctx->event()['key']);
    }],

    // {event, id, part|null} — récurrent : déplace dans l'équipe permanente qui joue la partie ; à la volée : unicité et capacité
    'place' => ['role' => 'officer', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $ev = $ctx->event();
        $m = $ctx->member('id');
        if (empty($m['a'])) er2_fail(400, 'membre ancien');
        $part = $ctx->in['part'] ?? null;
        if ($part !== null) $part = er2_plc_part($ctx, $ev);
        $id = (string)$m['id'];
        if ($ev['mode'] === 'recurring') {
            $to = '';
            if ($part !== null) {
                $to = er2_part_team($d, $ev, $part);
                if ($to === null) er2_fail(409, 'Aucune équipe ne joue cette partie : passe l\'événement en mode « pour cet événement seulement ».');
            }
            if ((string)$m['team'] !== $to) {
                if ($part !== null) {                           // même capacité qu'à la volée (§8 L5 : le 11e placement → 409)
                    $count = count(array_filter(er2_event_members($d, $ev, $part), fn($x) => $x !== $id && !empty($d['members'][$x]['a'])));
                    if ($count >= $ev['layout']['max']) er2_fail(409, 'Partie complète (' . $ev['layout']['max'] . ')');
                }
                er2_drop_leader($d, $id);                       // il quitte son équipe : il n'en est plus le chef (comme « move »)
                $d['members'][$id]['team'] = $to;
            }
        } else {
            $src = &er2_plc_src($d, $ev);
            $slots = er2_map($src['slots'] ?? null);
            $leaders = er2_map($src['leaders'] ?? null);
            $was = null;
            foreach ($slots as $p => $ids) {
                $ids = array_values(array_filter(er2_map($ids), fn($x) => is_string($x)));
                if (in_array($id, $ids, true)) $was = (string)$p;
                $slots[$p] = array_values(array_filter($ids, fn($x) => $x !== $id));
            }
            if ($part !== null) {
                $count = count(array_filter($slots[$part] ?? [], fn($x) => !empty($d['members'][$x]['a'])));
                if ($count >= $ev['layout']['max']) er2_fail(409, 'Partie complète (' . $ev['layout']['max'] . ')');
                $slots[$part][] = $id;
            }
            if ($was !== null && $was !== $part && ($leaders[$was] ?? null) === $id) unset($leaders[$was]);
            foreach ($slots as $p => $ids) if (!$ids) unset($slots[$p]);
            $src['slots'] = $slots;
            $src['leaders'] = $leaders;
            if (!isset($src['parts'])) $src['parts'] = array_values($ev['parts']);
        }
        return er2_plc_view($d, $ev['key'], false);
    }],

    // {event, team, part} — récurrent : l'équipe joue cette partie ; celle qui l'occupait prend l'ancienne (échange)
    'assignPart' => ['role' => 'officer', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $ev = $ctx->event();
        if ($ev['mode'] !== 'recurring') er2_fail(409, 'Échange réservé au mode récurrent');
        $t = $ctx->team($ctx->in['team'] ?? null);
        $part = er2_plc_part($ctx, $ev);
        $cur = er2_team_part($ev, $t);
        $other = er2_part_team($d, $ev, $part);
        if ($cur === $part) return er2_plc_view($d, $ev['key'], false);
        $assign = er2_map($ev['assign']);
        $assign[$t] = $part;
        if ($other !== null && $other !== $t) {
            if ($cur !== null) $assign[$other] = $cur;
            else unset($assign[$other]);
        }
        foreach ($assign as $k => $v) if ((string)$k === (string)$v) unset($assign[$k]);
        // garde-fou : deux équipes ne jouent jamais la même partie
        $seen = [];
        foreach (array_keys(er2_map($d['teams'] ?? null)) as $team) {
            $p = isset($assign[$team]) ? (string)$assign[$team] : (string)$team;
            if (in_array($p, $ev['parts'], true)) {
                if (isset($seen[$p])) er2_fail(409, 'Échange impossible : deux groupes joueraient la même partie');
                $seen[$p] = 1;
            }
        }
        $src = &er2_plc_src($d, $ev);
        $src['assign'] = $assign;
        return er2_plc_view($d, $ev['key'], false);
    }],

    // {event} — à la volée : nouvelle partie (16 au plus)
    'addPart' => ['role' => 'officer', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $ev = $ctx->event();
        if ($ev['mode'] !== 'adhoc') er2_fail(409, 'Les 12 parties récurrentes sont fixes');
        $parts = array_values(array_map('strval', $ev['parts']));
        if (count($parts) >= ER2_PLC_MAX_PARTS) er2_fail(409, 'Pas plus de ' . ER2_PLC_MAX_PARTS . ' parties');
        $n = in_array('T', $parts, true) ? 2 : 1;
        while (in_array('G' . $n, $parts, true)) $n++;
        $parts[] = 'G' . $n;
        $src = &er2_plc_src($d, $ev);
        $src['parts'] = $parts;
        return er2_plc_view($d, $ev['key'], false) + ['added' => 'G' . $n];
    }],

    // {event, part} — à la volée : seulement une partie vide, jamais la dernière
    'removePart' => ['role' => 'officer', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $ev = $ctx->event();
        if ($ev['mode'] !== 'adhoc') er2_fail(409, 'Les 12 parties récurrentes sont fixes');
        $part = er2_plc_part($ctx, $ev);
        if (er2_event_members($d, $ev, $part)) er2_fail(409, 'Vide d\'abord cette partie');
        if (count($ev['parts']) <= 1) er2_fail(409, 'Il faut au moins une partie');
        $src = &er2_plc_src($d, $ev);
        $src['parts'] = array_values(array_filter(array_map('strval', $ev['parts']), fn($p) => $p !== $part));
        $slots = er2_map($src['slots'] ?? null); unset($slots[$part]); $src['slots'] = $slots;
        $leaders = er2_map($src['leaders'] ?? null); unset($leaders[$part]); $src['leaders'] = $leaders;
        return er2_plc_view($d, $ev['key'], false);
    }],

    // {event, part, id|null} — à la volée : leaders[part] (id placé dans la partie) ; récurrent : chef de l'équipe qui joue la partie
    'setPartLeader' => ['role' => 'officer', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $ev = $ctx->event();
        $part = er2_plc_part($ctx, $ev);
        $id = $ctx->in['id'] ?? null;
        if ($id !== null) {
            $m = $ctx->member('id');
            if (empty($m['a'])) er2_fail(400, 'membre ancien');
            $id = (string)$m['id'];
        }
        if ($ev['mode'] === 'adhoc') {
            if ($id !== null && !in_array($id, er2_event_members($d, $ev, $part), true)) er2_fail(400, 'Ce joueur n\'est pas dans cette partie');
            $src = &er2_plc_src($d, $ev);
            $leaders = er2_map($src['leaders'] ?? null);
            if ($id === null) unset($leaders[$part]); else $leaders[$part] = $id;
            $src['leaders'] = $leaders;
        } else {
            $t = er2_part_team($d, $ev, $part);
            if ($t === null) er2_fail(409, 'Aucune équipe ne joue cette partie');
            if ($id !== null && (string)$d['members'][$id]['team'] !== $t) er2_fail(400, 'Ce joueur n\'est pas dans cette partie');
            $d['teams'][$t]['leader'] = $id;                   // comme setLeader (♛ des équipes permanentes)
        }
        return er2_plc_view($d, $ev['key'], false);
    }],

    // {event, mode:'adhoc'} : « Pour cet événement seulement » (copie de l'affectation courante) ;
    // {event, mode:'recurring', confirm:true} : retour aux équipes permanentes (le placement à la volée est effacé)
    'placementMode' => ['role' => 'officer', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $ev = $ctx->event();
        $mode = $ctx->pick('mode', ['adhoc', 'recurring']);
        if ($mode === 'adhoc') {
            er2_plc_to_adhoc($d, $ev);
        } elseif ($ev['mode'] === 'adhoc') {
            if (in_array($ev['type'], ['tw', 'o'], true)) er2_fail(409, 'Ce type d\'événement se place toujours à la volée');
            if (($ctx->in['confirm'] ?? null) !== true) er2_fail(409, 'Confirmation requise : le placement de cet événement sera effacé');
            $src = &er2_plc_src($d, $ev);
            $src['mode'] = 'recurring';
            $src['slots'] = [];
            $src['leaders'] = [];
            unset($src['parts']);
        }
        return er2_plc_view($d, $ev['key'], false);
    }],
];
