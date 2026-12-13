<?php
defined('ER2') || exit;
// Statistiques, points, alliance, publication (lot L7).
// Les relevés de points (Immortel / Ombre) de notre clan sont dans db.points ; ceux des clans de l'alliance dans db.allianceClans[].pts.
// Ils sont saisis par les officiers. Les membres ne voient que des agrégats (allianceView), jamais de pseudo.

const ER2_PTS_MAX = 1000;          // relevés de notre clan
const ER2_PTS_CLAN_MAX = 200;      // relevés par clan de l'alliance
const ER2_CLANS_MAX = 20;
const ER2_PTS_VALUE_MAX = 10000000;
const ER2_PTS_FIRST = '2025-01-01';

/** Date d'un relevé : AAAA-MM-JJ, entre le 2025-01-01 et aujourd'hui. */
function er2_pts_date($v): string {
    if (!is_string($v)) er2_fail(400, 'date invalide');
    $d = DateTime::createFromFormat('!Y-m-d', $v);
    if (!$d || $d->format('Y-m-d') !== $v || $v < ER2_PTS_FIRST) er2_fail(400, 'date invalide');
    if ($v > date('Y-m-d')) er2_fail(400, 'Un relevé ne peut pas être daté dans le futur.');
    return $v;
}
/** Relevé saisi : {d, im, om, by, ts}. */
function er2_pts_entry(ER2Ctx $ctx): array {
    $e = ['d' => er2_pts_date($ctx->in['d'] ?? null), 'im' => $ctx->int('im', 0, ER2_PTS_VALUE_MAX), 'om' => $ctx->int('om', 0, ER2_PTS_VALUE_MAX),
            'by' => (string)$ctx->identity()['name'], 'ts' => time()];
    if ($ctx->has('c')) { $c = $ctx->str('c', 140); if ($c !== '') $e['c'] = $c; }   // commentaire du relevé (facultatif)
    return $e;
}
/** Tri chronologique (date, puis heure de saisie) ; on garde les $max plus récents. */
function er2_pts_sort(array $list, int $max): array {
    $list = array_values(array_filter($list, 'is_array'));
    usort($list, fn($a, $b) => [(string)($a['d'] ?? ''), (int)($a['ts'] ?? 0)] <=> [(string)($b['d'] ?? ''), (int)($b['ts'] ?? 0)]);
    return count($list) > $max ? array_slice($list, -$max) : $list;
}
/** Dernier relevé (le plus récent) sans auteur : {d, im, om} ou null. */
function er2_pts_last(array $list): ?array {
    $list = er2_pts_sort($list, PHP_INT_MAX);
    $l = end($list);
    return $l ? ['d' => (string)$l['d'], 'im' => (int)$l['im'], 'om' => (int)$l['om']] : null;
}
/** Index d'un clan de l'alliance par identifiant, sinon 404. */
function er2_clan_index(array $d, $id): int {
    foreach (er2_map($d['allianceClans'] ?? null) as $i => $c) if (is_array($c) && ($c['id'] ?? null) === $id && is_string($id)) return $i;
    er2_fail(404, 'Clan introuvable');
}
/** Nom de clan : 1 à 40 caractères, sans caractère de contrôle. */
function er2_clan_name(ER2Ctx $ctx): string {
    $n = $ctx->str('name', 40);
    if ($n === '') er2_fail(400, 'Nom du clan requis');
    return $n;
}

return [
    // Modèles de publication Discord, communs aux officiers
    'setPublications' => ['role' => 'officer', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $list = $ctx->in['publications'] ?? null;
        if (!is_array($list) || count($list) > 10) er2_fail(400, '10 modèles maximum');
        $models = [];
        foreach ($list as $m) {
            if (!is_array($m) || !is_string($m['name'] ?? null) || !is_string($m['text'] ?? null)) er2_fail(400, 'modèle invalide');
            $n = trim(preg_replace('/[\x00-\x1f\x7f]/u', '', $m['name']) ?? '');
            $t = preg_replace('/[\x00-\x09\x0b-\x1f\x7f]/u', '', $m['text']) ?? '';
            if ($n === '' || mb_strlen($n) > 40) er2_fail(400, 'nom de modèle invalide (1 à 40 caractères)');
            if (mb_strlen($t) > 2000) er2_fail(400, 'message trop long (2000 caractères maximum)');
            $models[] = ['name' => $n, 'text' => $t];
        }
        $d['settings']['publications'] = $models;
        return er2_admin_view($d, $ctx->u);
    }],

    // Relevé de points de notre clan (après chaque relevé en jeu)
    'addPoints' => ['role' => 'officer', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $e = er2_pts_entry($ctx);
        $d['seqPts'] = (int)($d['seqPts'] ?? 0) + 1;
        $e = ['id' => 'p' . $d['seqPts']] + $e;
        $d['points'] = er2_pts_sort(array_merge(er2_map($d['points'] ?? null), [$e]), ER2_PTS_MAX);
        $ctx->log('points.add', ['d' => $e['d'], 'im' => $e['im'], 'om' => $e['om']]);
        return er2_admin_view($d, $ctx->u);
    }],
    'deletePoints' => ['role' => 'officer', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $id = $ctx->in['id'] ?? null;
        $list = er2_map($d['points'] ?? null);
        $keep = array_values(array_filter($list, fn($p) => !(is_array($p) && is_string($id) && ($p['id'] ?? null) === $id)));
        if (count($keep) === count($list)) er2_fail(404, 'Relevé introuvable');
        $d['points'] = $keep;
        return er2_admin_view($d, $ctx->u);
    }],

    // Clans de l'alliance : ajout, renommage, retrait
    'allianceClan' => ['role' => 'officer', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $op = $ctx->pick('op', ['add', 'rename', 'remove', 'note']);
        $clans = array_values(array_filter(er2_map($d['allianceClans'] ?? null), 'is_array'));
        $d['allianceClans'] = $clans;
        if ($op === 'add') {
            $name = er2_clan_name($ctx);
            if (count($clans) >= ER2_CLANS_MAX) er2_fail(409, ER2_CLANS_MAX . ' clans au maximum');
            foreach ($clans as $c) if (mb_strtolower((string)($c['name'] ?? '')) === mb_strtolower($name)) er2_fail(409, 'Ce clan existe déjà');
            $d['seqCl'] = (int)($d['seqCl'] ?? 0) + 1;
            $d['allianceClans'][] = ['id' => 'c' . $d['seqCl'], 'name' => $name, 'pts' => []];
        } elseif ($op === 'note') {
            // Commentaire des officiers sur un clan (contacts, diplomatie, remarques) ; « ours » = notre clan
            $note = $ctx->str('note', 500);
            if (($ctx->in['id'] ?? null) === 'ours') { $d['settings'] = er2_map($d['settings'] ?? null); $d['settings']['clanNote'] = $note; }
            else { $i = er2_clan_index($d, $ctx->in['id'] ?? null); $d['allianceClans'][$i]['note'] = $note; }
        } elseif ($op === 'rename') {
            $i = er2_clan_index($d, $ctx->in['id'] ?? null);
            $d['allianceClans'][$i]['name'] = er2_clan_name($ctx);
        } else {
            $i = er2_clan_index($d, $ctx->in['id'] ?? null);
            array_splice($d['allianceClans'], $i, 1);
        }
        return er2_admin_view($d, $ctx->u);
    }],
    'alliancePoints' => ['role' => 'officer', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $d['allianceClans'] = array_values(array_filter(er2_map($d['allianceClans'] ?? null), 'is_array'));
        $i = er2_clan_index($d, $ctx->in['clan'] ?? null);
        $e = er2_pts_entry($ctx);
        $d['allianceClans'][$i]['pts'] = er2_pts_sort(array_merge(er2_map($d['allianceClans'][$i]['pts'] ?? null), [$e]), ER2_PTS_CLAN_MAX);
        $ctx->log('points.add', ['clan' => (string)$d['allianceClans'][$i]['name'], 'd' => $e['d'], 'im' => $e['im'], 'om' => $e['om']]);
        return er2_admin_view($d, $ctx->u);
    }],
    // Suppression d'un relevé d'un clan : i = position dans l'historique (ordre chronologique, comme renvoyé par admin)
    'allianceDelPoints' => ['role' => 'officer', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $d['allianceClans'] = array_values(array_filter(er2_map($d['allianceClans'] ?? null), 'is_array'));
        $c = er2_clan_index($d, $ctx->in['clan'] ?? null);
        $pts = er2_pts_sort(er2_map($d['allianceClans'][$c]['pts'] ?? null), ER2_PTS_CLAN_MAX);
        $i = $ctx->in['i'] ?? null;
        if (!is_int($i) || $i < 0 || $i >= count($pts)) er2_fail(404, 'Relevé introuvable');
        array_splice($pts, $i, 1);
        $d['allianceClans'][$c]['pts'] = $pts;
        return er2_admin_view($d, $ctx->u);
    }],
    'setAllianceName' => ['role' => 'officer', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $d['settings'] = er2_map($d['settings'] ?? null);
        $d['settings']['alliance'] = $ctx->str('name', 40);
        if ($ctx->has('note')) $d['settings']['allianceNote'] = $ctx->str('note', 1000);   // commentaire de l'alliance (officiers)
        return er2_admin_view($d, $ctx->u);
    }],

    // Vue agrégée de l'alliance : officiers toujours ; membres et chefs seulement si allianceShow. Aucun joueur (ni auteur des relevés).
    'allianceView' => ['role' => 'session', 'fn' => function ($db, ER2Ctx $ctx) {
        $s = er2_settings($db['settings'] ?? []);
        if (!er2_is_officer($ctx->u) && empty($s['allianceShow'])) er2_fail(403, 'accès refusé');
        $clans = [];
        foreach (er2_map($db['allianceClans'] ?? null) as $c) {
            if (!is_array($c)) continue;
            $clans[] = ['name' => (string)($c['name'] ?? ''), 'last' => er2_pts_last(er2_map($c['pts'] ?? null))];
        }
        return ['name' => (string)$s['alliance'], 'ours' => ['name' => (string)$s['clanName'], 'last' => er2_pts_last(er2_map($db['points'] ?? null))], 'clans' => $clans];
    }],

    // Données complémentaires des statistiques (officiers) : libellés des événements créés (clés eN des présences)
    // et prochain événement avec son lien membres (métrique {lien_prochain} de la publication).
    'statsInfo' => ['role' => 'officer', 'fn' => function ($db, ER2Ctx $ctx) {
        $labels = [];
        foreach (er2_map($db['events']['list'] ?? null) as $key => $e) {
            if (!is_array($e)) continue;
            $ev = er2_event($db, (string)$key);
            if ($ev) $labels[(string)$key] = ['label' => $ev['label'], 'date' => $ev['date'], 'type' => $ev['type']];
        }
        $s = er2_settings($db['settings'] ?? []);
        $next = null;
        foreach (er2_events($db, date('Y-m-d'), date('Y-m-d', strtotime('+120 days')), ['cancelled' => false]) as $e) {
            if ($e['date'] === date('Y-m-d') && $e['time'] !== '' && $e['time'] < date('H:i')) continue; // déjà commencé
            $ev = er2_event($db, $e['key']);
            $next = ['key' => $e['key'], 'label' => $e['label'], 'date' => $e['date'], 'time' => $e['time'], 'tok' => $ev ? (string)$ev['tok'] : ''];
            break;
        }
        return ['events' => (object)$labels, 'next' => $next, 'labels' => ['p' => (string)$s['labels']['g'], 'v' => (string)$s['labels']['r']]];
    }],
];
