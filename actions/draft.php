<?php
defined('ER2') || exit;
// Module draft (lot C, classeur → V2) : brouillon de réorganisation des équipes. Officiers seulement.
// db.teamDraft = {name, ts, by, moves: {memberId: équipe | ''}} ('' = sans équipe). Jamais renvoyé aux membres ni aux chefs.

/** Brouillon courant (forme normalisée). */
function er2_draft_get(array $d): array {
    $x = er2_map($d['teamDraft'] ?? null);
    $moves = [];
    foreach (er2_map($x['moves'] ?? null) as $id => $t) if (is_string($t)) $moves[(string)$id] = $t;
    return ['name' => (string)($x['name'] ?? ''), 'ts' => (int)($x['ts'] ?? 0), 'by' => (string)($x['by'] ?? ''), 'moves' => $moves];
}
/** Enregistre le brouillon (horodaté, auteur = identité) ; vide et sans nom → retiré. */
function er2_draft_put(array &$d, ER2Ctx $ctx, array $x): void {
    if (!$x['moves'] && $x['name'] === '') { unset($d['teamDraft']); return; }
    $d['teamDraft'] = ['name' => $x['name'], 'ts' => time(), 'by' => $ctx->identity()['name'], 'moves' => $x['moves']];
}
/** Changements réellement applicables : membre actif, équipe existante (ou ''), différente de l'équipe actuelle. */
function er2_draft_effective(array $d, array $moves): array {
    $out = [];
    foreach ($moves as $id => $t) {
        $m = $d['members'][$id] ?? null;
        if (!$m || empty($m['a'])) continue;
        if ($t !== '' && !isset($d['teams'][$t])) continue;
        if ((string)$m['team'] !== $t) $out[$id] = $t;
    }
    return $out;
}
/** Vue du brouillon : brouillon, membres {id,n,c,r,team,a}, équipes. */
function er2_draft_view(array $d): array {
    $x = er2_draft_get($d);
    $members = [];
    foreach ($d['members'] as $id => $m) {
        if (empty($m['a']) && !isset($x['moves'][(string)$id])) continue;   // anciens : seulement s'ils restent dans le brouillon
        $members[] = ['id' => (string)$id, 'n' => (string)$m['n'], 'c' => (string)($m['c'] ?? ''), 'r' => (string)($m['r'] ?? ''),
            'team' => (string)($m['team'] ?? ''), 'a' => empty($m['a']) ? 0 : 1];
    }
    $teams = [];
    foreach ($d['teams'] as $t => $team) $teams[] = ['t' => (string)$t, 'name' => (string)($team['name'] ?? ''), 'leader' => $team['leader'] ?? null];
    return ['draft' => ['name' => $x['name'], 'ts' => $x['ts'], 'by' => $x['by'], 'moves' => (object)$x['moves']],
        'members' => $members, 'teams' => $teams, 'pending' => count(er2_draft_effective($d, $x['moves']))];
}

return [
    'draftView' => ['role' => 'officer', 'fn' => function ($db, ER2Ctx $ctx) { return er2_draft_view($db); }],

    // {id, team} : équipe proposée ('' = sans équipe) ; identique à l'équipe actuelle → le changement est retiré
    'draftSet' => ['role' => 'officer', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $m = $ctx->member('id');
        if (empty($m['a'])) er2_fail(400, 'membre ancien');
        $to = $ctx->in['team'] ?? null;
        if ($to !== '') $to = $ctx->team($to);
        $x = er2_draft_get($d);
        if ((string)$m['team'] === $to) unset($x['moves'][$m['id']]); else $x['moves'][$m['id']] = $to;
        er2_draft_put($d, $ctx, $x);
        return er2_draft_view($d);
    }],

    // {name?} : efface tous les changements ; nom facultatif du nouveau brouillon
    'draftReset' => ['role' => 'officer', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $name = $ctx->has('name') && $ctx->in['name'] !== null ? $ctx->str('name', 40) : '';
        er2_draft_put($d, $ctx, ['name' => $name, 'moves' => []]);
        return er2_draft_view($d);
    }],

    // {count?} : applique chaque changement comme « move » (chef retiré de l'équipe quittée), puis efface le brouillon.
    // count (nombre vu à l'écran) facultatif : 409 si le brouillon a changé entre-temps. Sauvegarde de db.php avant.
    'draftApply' => ['role' => 'officer', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $x = er2_draft_get($d);
        $todo = er2_draft_effective($d, $x['moves']);
        if ($ctx->has('count') && $ctx->int('count', 0, 100000) !== count($todo)) er2_fail(409, 'Le brouillon a changé entre-temps : recharge la page.');
        if (!$todo) er2_fail(400, 'Aucun changement à appliquer.');
        er2_backup('draft');
        foreach ($todo as $id => $to) {
            er2_drop_leader($d, (string)$id); // il quitte son équipe : il n'en est plus le chef (comme « move »)
            $d['members'][$id]['team'] = $to;
        }
        unset($d['teamDraft']);
        $ctx->log('draft.apply', ['count' => count($todo), 'name' => $x['name']]);
        return er2_admin_view($d, $ctx->u) + ['draft' => er2_draft_view($d)];
    }],
];
