<?php
defined('ER2') || exit;
// Eternal Reapers V2.5 — séries et badges discrets (lot L13). Calcul pur, à partir des présences RÉELLES notées
// par les chefs et les officiers (presence[uid][date] : p = GdO, v = Rite). Rien n'est stocké : tout se recalcule.
// Visible uniquement par le membre lui-même (action myBadges, compteur de 'me'). Jamais de classement.
//
// Règles de la série de GdO :
//   - une GdO notée « présent » (p = 'oui') prolonge la série ;
//   - une GdO notée « absent » (p = 'non') la casse ;
//   - une GdO sans note (équipe non placée, pas encore notée), annulée, ou à laquelle l'équipe du joueur
//     n'était pas placée ne change rien.

const ER2_BADGE_PILIER_DAYS = 56;     // 8 semaines
const ER2_BADGE_PILIER_MIN = 6;       // au moins 6 GdO notées dans la fenêtre
const ER2_BADGE_TOUJOURS_DAYS = 28;   // 4 semaines
const ER2_BADGE_TOUJOURS_MIN = 3;     // au moins 3 présences notées dans la fenêtre (sinon rien à saluer)

/** Liste des badges : id, nom, description (dans l'ordre d'affichage). */
function er2_badge_defs(): array {
    return [
        ['id' => 'premiere', 'name' => 'Première GdO', 'desc' => 'Ta première GdO notée présente.'],
        ['id' => 'serie5', 'name' => "5 d'affilée", 'desc' => '5 GdO de suite sans absence.'],
        ['id' => 'serie10', 'name' => "10 d'affilée", 'desc' => '10 GdO de suite sans absence.'],
        ['id' => 'veteran', 'name' => 'Vétéran', 'desc' => '25 GdO jouées.'],
        ['id' => 'pilier', 'name' => 'Pilier', 'desc' => 'Au moins 80 % de présence sur les 8 dernières semaines (6 GdO minimum).'],
        ['id' => 'rite', 'name' => 'Fidèle au Rite', 'desc' => '10 Rites joués.'],
        ['id' => 'toujours', 'name' => 'Toujours là', 'desc' => 'Aucune absence non prévenue sur les 4 dernières semaines.'],
    ];
}

/** Date AAAA-MM-JJ décalée de $n jours. */
function er2_badge_add(string $date, int $n): string {
    return (new DateTime($date))->modify(($n >= 0 ? '+' : '') . $n . ' days')->format('Y-m-d');
}

/** La note « absent » d'une GdO compte-t-elle ? Non si l'équipe notée n'était pas placée sur cette GdO. */
function er2_badge_team_played(array $db, string $date, array $cell, array $m): bool {
    if (!function_exists('er2_event') || !er2_is_gdo_occ($date)) return true;   // historique V1 : on fait confiance à la note
    $ev = er2_event($db, "g-$date");
    if (!$ev || $ev['mode'] !== 'recurring') return true;
    $t = (string)($cell['t'] ?? '');
    if ($t === '') $t = (string)($m['team'] ?? '');
    if ($t === '' || !isset($db['teams'][$t])) return true;
    return er2_team_part($ev, $t) !== null;
}

/**
 * Séries et badges d'un membre au jour $today (AAAA-MM-JJ).
 * Renvoie ['streak','best','total','rites','badges' => [{id,name,desc,got,date,prog}]].
 */
function er2_badges_compute(array $db, string $uid, string $today): array {
    $m = er2_map($db['members'][$uid] ?? null);
    $s = er2_settings($db['settings'] ?? []);
    $noRite = array_map('strval', (array)($s['noRite'] ?? []));
    $over = er2_map($db['events']['over'] ?? null);
    $cells = [];
    foreach (er2_map($db['presence'][$uid] ?? null) as $date => $cell) {
        $date = (string)$date;
        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $date) || $date > $today || !is_array($cell)) continue;
        $cells[$date] = $cell;
    }
    ksort($cells, SORT_STRING);

    $cur = 0; $best = 0; $total = 0; $rites = 0;
    $first = null; $d5 = null; $d10 = null; $d25 = null; $dRite = null;
    $pilFrom = er2_badge_add($today, -ER2_BADGE_PILIER_DAYS + 1);
    $tjFrom = er2_badge_add($today, -ER2_BADGE_TOUJOURS_DAYS + 1);
    $pilN = 0; $pilOui = 0; $tjOui = 0; $tjBad = false;
    foreach ($cells as $date => $cell) {
        // GdO
        $p = $cell['p'] ?? null;
        $cancelled = !empty(er2_map($over["g-$date"] ?? null)['cancelled']);
        if (($p === 'oui' || $p === 'non') && !$cancelled && ($p === 'oui' || er2_badge_team_played($db, $date, $cell, $m))) {
            if ($p === 'oui') {
                $cur++; $total++;
                $best = max($best, $cur);
                if ($first === null) $first = $date;
                if ($cur >= 5 && $d5 === null) $d5 = $date;
                if ($cur >= 10 && $d10 === null) $d10 = $date;
                if ($total === 25) $d25 = $date;
            } else {
                $cur = 0;
            }
            if ($date >= $pilFrom) { $pilN++; if ($p === 'oui') $pilOui++; }
            if ($date >= $tjFrom) {
                if ($p === 'oui') $tjOui++;
                elseif (er2_announced($db, $uid, $date, 'g')['v'] !== 'non') $tjBad = true;
            }
        }
        // Rite (un Rite retiré par les officiers ne compte pas)
        $v = $cell['v'] ?? null;
        if (($v === 'oui' || $v === 'non') && !in_array($date, $noRite, true)) {
            if ($v === 'oui') { $rites++; if ($rites === 10) $dRite = $date; }
            if ($date >= $tjFrom) {
                if ($v === 'oui') $tjOui++;
                elseif (er2_announced($db, $uid, $date, 'r')['v'] !== 'non') $tjBad = true;
            }
        }
    }
    $pilier = $pilN >= ER2_BADGE_PILIER_MIN && $pilOui * 5 >= $pilN * 4;
    $toujours = !$tjBad && $tjOui >= ER2_BADGE_TOUJOURS_MIN;
    $state = [
        'premiere' => [$first !== null, $first, min($total, 1) . ' / 1'],
        'serie5' => [$d5 !== null, $d5, min($best, 5) . ' / 5'],
        'serie10' => [$d10 !== null, $d10, min($best, 10) . ' / 10'],
        'veteran' => [$d25 !== null, $d25, min($total, 25) . ' / 25'],
        'pilier' => [$pilier, null, $pilN < ER2_BADGE_PILIER_MIN ? "$pilN / " . ER2_BADGE_PILIER_MIN . ' GdO notées' : (int)floor(100 * $pilOui / $pilN) . ' %'],
        'rite' => [$dRite !== null, $dRite, min($rites, 10) . ' / 10'],
        'toujours' => [$toujours, null, $tjBad ? 'une absence non prévenue' : min($tjOui, ER2_BADGE_TOUJOURS_MIN) . ' / ' . ER2_BADGE_TOUJOURS_MIN . ' présences'],
    ];
    $badges = [];
    foreach (er2_badge_defs() as $b) {
        [$got, $date, $prog] = $state[$b['id']];
        $badges[] = $b + ['got' => $got, 'date' => $got ? $date : null, 'prog' => $got ? '' : $prog];
    }
    return ['streak' => $cur, 'best' => $best, 'total' => $total, 'rites' => $rites, 'badges' => $badges];
}

/** Série actuelle (pour le compteur de 'me'). */
function er2_badges_streak(array $db, string $uid): int {
    return er2_badges_compute($db, $uid, date('Y-m-d'))['streak'];
}
