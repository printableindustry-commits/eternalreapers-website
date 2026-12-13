<?php
defined('ER2') || exit;
// Eternal Reapers V2.5 — remplaçants proposés au chef (lot L13) : voir lib_subs.php.
// Rôle « lead » : le handler vérifie que la personne est chef de CETTE équipe (ou officier). Écritures sous le verrou.
require_once __DIR__ . '/../lib_subs.php';

/** Équipe demandée (entrée 'team') dans le périmètre de la personne, sinon 403. */
function er2_subs_scope_team(array $db, ER2Ctx $ctx): string {
    $t = $ctx->in['team'] ?? null;
    if (!is_string($t) || $t === '' || strlen($t) > 10) er2_fail(400, 'équipe manquante');
    if (!in_array($t, er2_subs_teams($db, $ctx->u), true)) er2_fail(403, 'Ce n\'est pas ton équipe.');
    if (!isset($db['teams'][$t])) er2_fail(404, 'équipe introuvable');
    return $t;
}

/** GdO demandée (entrée 'event') où l'on peut gérer des remplaçants. */
function er2_subs_event(ER2Ctx $ctx): array {
    $ev = $ctx->event('event');
    if (!er2_subs_kind_ok($ev)) er2_fail(400, 'Les remplaçants ne concernent que les GdO placées par équipes.');
    return $ev;
}

return [

    // Encarts « Il manque X joueur(s) » : GdO à venir (ou celle demandée) des équipes de la personne
    'subsView' => ['role' => 'lead', 'fn' => function ($db, ER2Ctx $ctx) {
        $teams = er2_subs_teams($db, $ctx->u);
        if (!$teams) er2_fail(403, 'Tu n\'es chef d\'aucune équipe.');
        $hasTeam = isset($ctx->in['team']) && $ctx->in['team'] !== '';
        if ($hasTeam) $teams = [er2_subs_scope_team($db, $ctx)];
        $hasEv = isset($ctx->in['event']) && $ctx->in['event'] !== '';
        if ($hasEv) {
            $evs = [er2_subs_event($ctx)];
        } else {
            if (er2_is_officer($ctx->u) && !$hasTeam) er2_fail(400, 'Précise la GdO ou l\'équipe.');
            $evs = er2_subs_events($db);
        }
        $items = [];
        foreach ($evs as $ev) {
            foreach ($teams as $t) {
                if (er2_team_part($ev, $t) === null) continue;
                $it = er2_subs_item($db, $ev, $t);
                if ($hasEv || $it['absent'] || $it['subs']) $items[] = $it;
            }
        }
        return ['items' => $items, 'max' => ER2_SUBS_MAX];
    }],

    // « Le prendre pour ce soir » : ajoute le joueur à l'équipe pour cette GdO seulement (idempotent)
    'subTake' => ['role' => 'lead', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $team = er2_subs_scope_team($d, $ctx);
        $ev = er2_subs_event($ctx);
        $why = er2_subs_closed($ev);
        if ($why !== null) er2_fail(409, $why);
        if (er2_team_part($ev, $team) === null) er2_fail(409, 'Cette équipe n\'est pas placée sur cette GdO.');
        $id = $ctx->in['id'] ?? null;
        $m = $ctx->memberById($id);
        if (empty($m['a'])) er2_fail(404, 'membre introuvable');
        $cur = er2_subs_ids($d, $ev, $team);
        if (!in_array($id, $cur, true)) {
            $other = er2_subs_team_of($ev, $id);
            if ($other !== null && $other !== $team) er2_fail(409, 'Ce joueur remplace déjà dans une autre équipe pour cette GdO.');
            if (er2_subs_eligible($d, $ev, $team, $id) === null) er2_fail(409, 'Ce joueur n\'est pas disponible comme remplaçant pour cette GdO.');
            if (count($cur) >= ER2_SUBS_MAX) er2_fail(409, 'Pas plus de ' . ER2_SUBS_MAX . ' remplaçants par équipe pour une GdO.');
            $cur[] = $id;
            $d['events']['over'] = er2_map($d['events']['over'] ?? null);
            if (!is_array($d['events']['over'][$ev['key']] ?? null)) $d['events']['over'][$ev['key']] = [];
            $subs = er2_map($d['events']['over'][$ev['key']]['subs'] ?? null);
            $subs[$team] = $cur;
            $d['events']['over'][$ev['key']]['subs'] = $subs;
            $ctx->log('sub.take', ['event' => $ev['key'], 'team' => $team, 'id' => $id, 'n' => (string)$m['n']]);
        }
        return ['ok' => true, 'item' => er2_subs_item($d, er2_event($d, $ev['key']), $team)];
    }],

    // Retire un remplaçant (idempotent) ; ses présences déjà notées restent dans l'historique
    'subDrop' => ['role' => 'lead', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $team = er2_subs_scope_team($d, $ctx);
        $ev = er2_subs_event($ctx);
        $id = $ctx->in['id'] ?? null;
        if (!is_string($id) || $id === '' || strlen($id) > 20) er2_fail(400, 'joueur manquant');
        $subs = er2_subs_map($ev);
        $list = array_values(array_filter(er2_map($subs[$team] ?? null), fn($x) => $x !== $id));
        if (count($list) !== count(er2_map($subs[$team] ?? null))) {
            if ($list) $subs[$team] = $list; else unset($subs[$team]);
            if ($subs) $d['events']['over'][$ev['key']]['subs'] = $subs; else unset($d['events']['over'][$ev['key']]['subs']);
            $ctx->log('sub.drop', ['event' => $ev['key'], 'team' => $team, 'id' => $id, 'n' => (string)($d['members'][$id]['n'] ?? '')]);
        }
        return ['ok' => true, 'item' => er2_subs_item($d, er2_event($d, $ev['key']), $team)];
    }],

    // Côté remplaçant (#/ou) : « Tu remplaces dans l'équipe X pour la GdO du … »
    'mySubs' => ['role' => 'member', 'fn' => function ($db, ER2Ctx $ctx) {
        $uid = $ctx->u['id'];
        $out = [];
        foreach (er2_subs_events($db) as $ev) {
            $t = er2_subs_team_of($ev, $uid);
            if ($t === null || !in_array($uid, er2_subs_ids($db, $ev, $t), true)) continue;
            $part = er2_team_part($ev, $t);
            if ($part === null) continue;
            $lid = er2_part_leader($db, $ev, $part);
            $out[] = ['event' => $ev['key'], 'date' => $ev['date'], 'time' => $ev['time'], 'label' => $ev['label'], 'team' => $t,
                'teamName' => (string)($db['teams'][$t]['name'] ?? ''), 'part' => $part, 'leader' => $lid ? (string)$db['members'][$lid]['n'] : ''];
        }
        return ['items' => $out];
    }],
];
