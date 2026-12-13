<?php
defined('ER2') || exit;
// Joueurs des clans alliés (lot D, classeur → V2). Officiers seulement : rien de ceci n'est renvoyé aux membres ni aux chefs.
// db.allies = {seq, players: {"y12": {id, clan, n, c, r, note}}} ; participations archivées lues dans db.archive.ally.

const ER2_ALLY_MAX = 500;

/** Clans alliés connus : settings.allianceClans (noms, import du classeur) puis db.allianceClans (Statistiques > Alliance), sans doublon. */
function er2_ally_clans(array $db): array {
    $out = []; $seen = [];
    $add = function ($n) use (&$out, &$seen) {
        $n = is_string($n) ? trim($n) : '';
        $k = er2_norm($n);
        if ($n === '' || $k === '' || isset($seen[$k])) return;
        $seen[$k] = 1; $out[] = $n;
    };
    foreach (er2_map($db['settings']['allianceClans'] ?? null) as $n) $add($n);
    foreach (er2_map($db['allianceClans'] ?? null) as $c) if (is_array($c)) $add($c['name'] ?? '');
    return $out;
}
/** Vue officiers : joueurs (avec leur nombre de participations archivées) et clans connus. */
function er2_ally_view(array $db): array {
    $cnt = [];
    foreach (er2_map($db['archive']['ally'] ?? null) as $row) {
        foreach (er2_map($row) as $id => $v) if ($v === 'oui' || $v === 'pe') $cnt[(string)$id] = ($cnt[(string)$id] ?? 0) + 1;
    }
    $players = [];
    foreach (er2_map($db['allies']['players'] ?? null) as $id => $p) {
        if (!is_array($p)) continue;
        $id = (string)$id;
        $players[] = ['id' => $id, 'clan' => (string)($p['clan'] ?? ''), 'n' => (string)($p['n'] ?? ''), 'c' => (string)($p['c'] ?? ''),
            'r' => (string)($p['r'] ?? ''), 'note' => (string)($p['note'] ?? ''), 'cnt' => $cnt[$id] ?? 0];
    }
    usort($players, fn($a, $b) => [er2_norm($a['clan']), er2_norm($a['n'])] <=> [er2_norm($b['clan']), er2_norm($b['n'])]);
    return ['players' => $players, 'clans' => er2_ally_clans($db)];
}
/** Texte obligatoire ou facultatif, borné. */
function er2_ally_text(ER2Ctx $ctx, string $k, int $max, string $label, bool $required): string {
    if (!$ctx->has($k) && !$required) return '';
    $v = $ctx->str($k, $max);
    if ($required && $v === '') er2_fail(400, "$label requis");
    return $v;
}

return [
    'alliesView' => ['role' => 'officer', 'fn' => function ($db, ER2Ctx $ctx) {
        return er2_ally_view($db);
    }],

    // Création (sans id) ou modification (id existant). Un même pseudo ne peut figurer deux fois dans un même clan.
    'allySave' => ['role' => 'officer', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $al = er2_map($d['allies'] ?? null);
        $list = er2_map($al['players'] ?? null);
        $id = null;
        if ($ctx->has('id') && $ctx->in['id'] !== null && $ctx->in['id'] !== '') {
            $id = $ctx->in['id'];
            if (!is_string($id) || !is_array($list[$id] ?? null)) er2_fail(404, 'Joueur introuvable');
        }
        $p = ['clan' => er2_ally_text($ctx, 'clan', 40, 'Clan', true), 'n' => er2_ally_text($ctx, 'n', 30, 'Pseudo', true),
            'c' => $ctx->has('c') ? $ctx->pick('c', array_merge([''], er2_classes())) : '',
            'r' => er2_ally_text($ctx, 'r', 12, 'Réso', false), 'note' => er2_ally_text($ctx, 'note', 200, 'Note', false)];
        $kc = er2_norm($p['clan']); $kn = er2_norm($p['n']);
        foreach ($list as $oid => $o) {
            if (is_array($o) && (string)$oid !== $id && er2_norm($o['clan'] ?? '') === $kc && er2_norm($o['n'] ?? '') === $kn) er2_fail(409, 'Ce joueur est déjà dans ce clan.');
        }
        if ($id === null) {
            if (count($list) >= ER2_ALLY_MAX) er2_fail(409, ER2_ALLY_MAX . ' joueurs alliés au maximum');
            $al['seq'] = (int)($al['seq'] ?? 0) + 1;
            $id = 'y' . $al['seq'];
            while (isset($list[$id])) { $al['seq']++; $id = 'y' . $al['seq']; }
        }
        $list[$id] = ['id' => $id] + $p;
        $al['players'] = $list;
        $al += ['seq' => 0];
        $d['allies'] = $al;
        $ctx->log('ally.save', ['clan' => $p['clan'], 'n' => $p['n']]);
        return er2_admin_view($d, $ctx->u) + ['allies' => er2_ally_view($d), 'saved' => $id];
    }],

    // Suppression : retire aussi ses marques de présence dans l'archive (db.archive.ally), pour ne pas laisser d'identifiant orphelin.
    'allyDelete' => ['role' => 'officer', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $id = $ctx->in['id'] ?? null;
        $p = is_string($id) ? ($d['allies']['players'][$id] ?? null) : null;
        if (!is_array($p)) er2_fail(404, 'Joueur introuvable');
        unset($d['allies']['players'][$id]);
        if (is_array($d['archive']['ally'] ?? null)) {
            foreach ($d['archive']['ally'] as $k => $row) {
                if (!is_array($row) || !array_key_exists($id, $row)) continue;
                unset($row[$id]);
                if ($row) $d['archive']['ally'][$k] = $row; else unset($d['archive']['ally'][$k]);
            }
        }
        $ctx->log('ally.delete', ['clan' => (string)($p['clan'] ?? ''), 'n' => (string)($p['n'] ?? '')]);
        return er2_admin_view($d, $ctx->u) + ['allies' => er2_ally_view($d)];
    }],
];
