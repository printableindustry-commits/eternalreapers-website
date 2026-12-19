<?php
defined('ER2') || exit;
// Membres › Pseudo / retour : rattache les données d'une fiche (ancien pseudo, fiche en double, membre revenu recréé à neuf)
// à la fiche gardée. Rien n'est écrasé : si les deux fiches ont une valeur pour la même case, celle de la fiche gardée reste.
// La base est copiée dans data/backup/ avant chaque transfert, et la fiche retirée est conservée dans db.merged.

if (!function_exists('er2_xfer_cells')) {
/** Cases par date (présences, réponses) : ce qui manque à la fiche gardée est repris. */
function er2_xfer_cells(array $keep, array $old): array {
    foreach ($old as $date => $cell) {
        if (!is_array($cell)) continue;
        $cur = er2_map($keep[$date] ?? null);
        foreach ($cell as $k => $v) {
            if (in_array($k, ['au', 'an'], true)) {                 // marques « venu d'une capture » : seulement pour les cases reprises
                $add = array_values(array_filter(er2_map($v), fn($x) => !isset(($keep[$date] ?? [])[$x])));
                if ($add) $cur[$k] = array_values(array_unique(array_merge(er2_map($cur[$k] ?? null), $add)));
            } elseif ($k === 'tk') $cur[$k] = er2_map($cur[$k] ?? null) + er2_map($v);
            elseif (($cur[$k] ?? '') === '') $cur[$k] = $v;
        }
        $keep[$date] = $cur;
    }
    return $keep;
}
/** Remplace l'identifiant partout dans une structure (valeurs et clés), sans doublon dans les listes. */
function er2_xfer_remap($x, string $from, string $to) {
    if (!is_array($x)) return $x === $from ? $to : $x;
    $list = $x && array_keys($x) === range(0, count($x) - 1);
    $out = [];
    foreach ($x as $k => $v) {
        if (!$list && (string)$k === $from) { if (isset($x[$to])) continue; $k = $to; }
        $out[$k] = er2_xfer_remap($v, $from, $to);
    }
    if ($list && is_string($out[0] ?? null)) $out = array_values(array_unique($out));
    return $out;
}
}

return [
    'transferMember' => ['role' => 'officer', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $old = $ctx->member('from');
        $new = $ctx->member('to');
        $from = (string)$old['id']; $to = (string)$new['id'];
        if ($from === $to) er2_fail(400, 'Choisis deux fiches différentes.');
        if (empty($new['a'])) er2_fail(400, 'La fiche à garder doit être dans le clan : réintègre-la d\'abord.');
        if (er2_rank_level($old['rank'] ?? '') > 0) er2_fail(400, 'La fiche à retirer porte un titre : retire-le d\'abord (ou garde cette fiche-là).');
        er2_backup('transfer');

        foreach (['presence', 'avail'] as $key) {
            if (empty($d[$key][$from])) continue;
            $d[$key][$to] = er2_xfer_cells(er2_map($d[$key][$to] ?? null), er2_map($d[$key][$from]));
        }
        if (!empty($d['absences'][$from])) $d['absences'][$to] = array_merge(array_values(er2_map($d['absences'][$to] ?? null)), array_values(er2_map($d['absences'][$from])));
        unset($d['presence'][$from], $d['avail'][$from], $d['absences'][$from]);
        er2_recov_clear($d, $from);

        // Fiche : on complète ce qui est vide, on garde la date d'entrée la plus ancienne et les pseudos connus
        $keep = $d['members'][$to];
        foreach (['c', 'r', 'discord', 'discordId', 'btag', 'om', 'omp', 'tdg', 'loan', 'oflag', 'onote'] as $k)
            if (($keep[$k] ?? '') === '' && ($old[$k] ?? '') !== '') $keep[$k] = $old[$k];
        if (!empty($old['since']) && (empty($keep['since']) || $old['since'] < $keep['since'])) $keep['since'] = $old['since'];
        $omh = array_merge(array_values(er2_map($old['omh'] ?? null)), array_values(er2_map($keep['omh'] ?? null)));
        if ($omh) { usort($omh, fn($a, $b) => (string)($a['d'] ?? '') <=> (string)($b['d'] ?? '')); $keep['omh'] = array_slice($omh, -60); }
        $aka = array_merge(array_values(er2_map($keep['aka'] ?? null)), [(string)$old['n']], array_values(er2_map($old['aka'] ?? null)));
        $seen = [er2_norm($keep['n']) => 1]; $names = [];
        foreach ($aka as $a) if (is_string($a) && er2_norm($a) !== '' && empty($seen[er2_norm($a)])) { $seen[er2_norm($a)] = 1; $names[] = $a; }
        if ($names) $keep['aka'] = array_slice($names, -10); else unset($keep['aka']);
        $d['members'][$to] = $keep;

        // Références ailleurs : équipes, batailles, rerolls, événements, remontées, brouillon
        er2_drop_leader($d, $from);
        foreach (['events', 'reports', 'battles'] as $key) if (isset($d[$key])) $d[$key] = er2_xfer_remap($d[$key], $from, $to);
        foreach ($d['members'] as $id => $m) {
            if (($m['main'] ?? '') !== $from) continue;
            if ((string)$id === $to) unset($d['members'][$id]['main']); else $d['members'][$id]['main'] = $to;
        }
        unset($d['teamDraft']['moves'][$from]);
        $d['merged'][$from] = $old + ['into' => $to, 'on' => date('Y-m-d')];
        unset($d['members'][$from]);
        $ctx->revoke[] = $from;
        $ctx->after[] = function () use ($from, $to) {
            er2_media_update(function (&$m) use ($from, $to) { $m['det'] = er2_xfer_remap($m['det'], $from, $to); });
        };
        $ctx->log('member.merge', ['id' => $to, 'n' => $keep['n'], 'from' => (string)$old['n']]);
        return er2_admin_view($d, $ctx->u);
    }],
];
