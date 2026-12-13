<?php
defined('ER2') || exit;
// Module archive (classeur → V2) : historique d'avant le 26/11 (db.archive, importé par la reprise du classeur).
// Officiers seulement : lecture (archiveView), correction du libellé / de la note d'un événement, suppression d'un événement.
// Rien de ce module n'entre dans les vues membre ou chef (er2_admin_view ne contient pas db.archive).

const ER2_ARC_TYPES = ['g', 'r', 'tw'];
const ER2_ARC_ATT = ['oui', 'non', 'pe'];
const ER2_ARC_ANS = ['oui', 'non', 'pas_sur'];

/** Clé d'archive envoyée par l'interface : a-<type>-<date>[-n], existante. */
function er2_arc_key(array $d, ER2Ctx $ctx): string {
    $k = $ctx->str('key', 40, '/^a-(g|r|tw)-\d{4}-\d{2}-\d{2}(-\d{1,3})?$/');
    if ($k === '' || !is_array($d['archive']['events'][$k] ?? null)) er2_fail(404, 'Événement archivé introuvable');
    return $k;
}

/** Carte {id: valeur} nettoyée (valeurs dans une liste fermée). */
function er2_arc_cells($x, array $allowed): array {
    $out = [];
    foreach (er2_map($x) as $id => $v) if (is_string($v) && in_array($v, $allowed, true)) $out[(string)$id] = $v;
    return $out;
}

/** Charge utile de l'écran Historique : événements (plus récents d'abord), présences, réponses, alliés, noms. */
function er2_arc_view(array $d): array {
    $a = er2_map($d['archive'] ?? null);
    $events = [];
    foreach (er2_map($a['events'] ?? null) as $k => $e) {
        if (!is_array($e) || !in_array($e['type'] ?? '', ER2_ARC_TYPES, true)) continue;
        $date = (string)($e['date'] ?? '');
        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $date)) continue;
        $events[] = ['key' => (string)$k, 'date' => $date, 'type' => $e['type'], 'label' => (string)($e['label'] ?? ''), 'note' => (string)($e['note'] ?? '')];
    }
    usort($events, fn($x, $y) => strcmp($y['date'], $x['date']) ?: strcmp($y['key'], $x['key']));
    $att = $ans = $ally = [];
    foreach ($events as $e) {
        $k = $e['key'];
        if ($c = er2_arc_cells($a['att'][$k] ?? null, ER2_ARC_ATT)) $att[$k] = $c;
        if ($c = er2_arc_cells($a['ans'][$k] ?? null, ER2_ARC_ANS)) $ans[$k] = $c;
        if ($c = er2_arc_cells($a['ally'][$k] ?? null, ['oui', 'pe'])) $ally[$k] = $c;
    }
    $members = [];
    foreach (er2_map($d['members'] ?? null) as $id => $m) {
        if (!is_array($m)) continue;
        $members[(string)$id] = ['n' => (string)($m['n'] ?? $id), 'c' => (string)($m['c'] ?? ''), 'a' => empty($m['a']) ? 0 : 1, 'team' => (string)($m['team'] ?? '')];
    }
    $allies = [];
    foreach (er2_map($d['allies']['players'] ?? null) as $id => $p) {
        if (is_array($p)) $allies[(string)$id] = ['n' => (string)($p['n'] ?? $id), 'clan' => (string)($p['clan'] ?? '')];
    }
    return ['events' => $events, 'att' => (object)$att, 'ans' => (object)$ans, 'ally' => (object)$ally,
        'members' => (object)$members, 'allies' => (object)$allies];
}

return [
    // Lecture de l'historique importé
    'archiveView' => ['role' => 'officer', 'fn' => function ($db, ER2Ctx $ctx) {
        return er2_arc_view($db);
    }],

    // Correction du libellé et de la note d'un événement archivé {key, label, note}
    'archiveEventEdit' => ['role' => 'officer', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $k = er2_arc_key($d, $ctx);
        $label = $ctx->str('label', 40);
        if ($label === '') er2_fail(400, 'Libellé : de 1 à 40 caractères');
        $note = $ctx->has('note') ? $ctx->str('note', 300) : (string)($d['archive']['events'][$k]['note'] ?? '');
        $d['archive']['events'][$k]['label'] = $label;
        $d['archive']['events'][$k]['note'] = $note;
        $ctx->log('archive.edit', ['ev' => $k, 'label' => $label]);
        return er2_arc_view($d);
    }],

    // Suppression d'un événement archivé et de ses présences, réponses et alliés {key} (sauvegarde de db.php avant)
    'archiveDelete' => ['role' => 'officer', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $k = er2_arc_key($d, $ctx);
        $e = $d['archive']['events'][$k];
        er2_backup('archive-delete');
        foreach (['events', 'att', 'ans', 'ally'] as $p) unset($d['archive'][$p][$k]);
        $ctx->log('archive.delete', ['ev' => $k, 'date' => (string)($e['date'] ?? ''), 'label' => (string)($e['label'] ?? '')]);
        return er2_arc_view($d);
    }],
];
