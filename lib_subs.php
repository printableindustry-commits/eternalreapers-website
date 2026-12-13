<?php
defined('ER2') || exit;
// Eternal Reapers V2.5 — remplaçants proposés au chef (lot L13).
// Stockage additif : events.over['g-AAAA-MM-JJ'].subs[équipe] = [identifiants]. L'équipe permanente du remplaçant ne change pas :
// il joue avec cette équipe pour CETTE GdO seulement. Un joueur ne remplace que dans une équipe par date.
// Rien d'autre que pseudo, classe et réponse n'est renvoyé (jamais de code, de Discord, de note ni de dates d'absence).

const ER2_SUBS_MAX = 5;          // remplaçants au plus par équipe et par GdO
const ER2_SUBS_LIST = 40;        // candidats proposés au plus
const ER2_SUBS_EVENTS = 6;       // GdO à venir examinées au plus

/** GdO récurrente placée par équipes (seul cas où des remplaçants existent). */
function er2_subs_kind_ok(array $ev): bool {
    return $ev['type'] === 'g' && empty($ev['created']) && $ev['mode'] === 'recurring';
}

/** null si l'on peut encore prendre un remplaçant pour cette GdO, sinon la raison. */
function er2_subs_closed(array $ev): ?string {
    if (!er2_subs_kind_ok($ev)) return 'Les remplaçants ne concernent que les GdO placées par équipes.';
    if ($ev['cancelled']) return 'Cette GdO est annulée.';
    if ($ev['date'] < date('Y-m-d')) return 'Cette GdO est passée.';
    return null;
}

/** Table brute des remplaçants d'une GdO : {équipe: [ids]}. */
function er2_subs_map(array $ev): array {
    return er2_map(er2_map($ev['over'] ?? null)['subs'] ?? null);
}

/** Remplaçants (membres actifs, hors de l'équipe et hors des équipes placées sur cette GdO) d'une équipe pour une GdO. */
function er2_subs_ids(array $db, array $ev, ?string $team): array {
    if ($team === null || !er2_subs_kind_ok($ev)) return [];
    $out = [];
    foreach (er2_map(er2_subs_map($ev)[$team] ?? null) as $id) {
        if (!is_string($id) || in_array($id, $out, true)) continue;
        $m = $db['members'][$id] ?? null;
        $mt = (string)($m['team'] ?? '');
        if (!$m || empty($m['a']) || $mt === $team) continue;
        // Passé depuis dans une équipe placée sur cette GdO : il joue avec elle, plus comme remplaçant (une seule équipe par date)
        if ($mt !== '' && er2_team_part($ev, $mt) !== null) continue;
        $out[] = $id;
    }
    return $out;
}

/** Équipe dans laquelle ce membre remplace pour cette GdO, ou null. */
function er2_subs_team_of(array $ev, string $mid): ?string {
    foreach (er2_subs_map($ev) as $t => $ids) if (in_array($mid, er2_map($ids), true)) return (string)$t;
    return null;
}

/** Réponse effective à la GdO : 'oui' | 'non' | 'pas_sur' | '' (une absence déclarée donne 'non'). */
function er2_subs_ann(array $db, string $id, string $date): string {
    $v = er2_announced($db, $id, $date, 'g')['v'];
    return in_array($v, ['oui', 'non', 'pas_sur'], true) ? $v : '';
}

/**
 * Le joueur peut-il remplacer dans cette équipe ? 'free' (sans équipe), 'other' (autre équipe non placée sur cette GdO
 * et annoncé présent), sinon null. Exclus : anciens, membres de l'équipe, absents ou « non ».
 */
function er2_subs_eligible(array $db, array $ev, string $team, string $id): ?string {
    $m = $db['members'][$id] ?? null;
    if (!$m || empty($m['a'])) return null;
    $mt = (string)($m['team'] ?? '');
    if ($mt === $team) return null;
    $ann = er2_subs_ann($db, $id, $ev['date']);
    if ($ann === 'non') return null;
    if ($mt === '') return 'free';
    return er2_team_part($ev, $mt) === null && $ann === 'oui' ? 'other' : null;
}

/** Candidats : sans équipe d'abord, puis autres équipes non placées ; triés par réponse (oui, pas sûr, sans) puis pseudo. */
function er2_subs_candidates(array $db, array $ev, string $team): array {
    $taken = [];
    foreach (er2_subs_map($ev) as $ids) foreach (er2_map($ids) as $id) if (is_string($id)) $taken[$id] = 1;
    $out = [];
    foreach ($db['members'] as $id => $m) {
        $id = (string)$id;
        if (isset($taken[$id])) continue;
        $kind = er2_subs_eligible($db, $ev, $team, $id);
        if ($kind === null) continue;
        $out[] = ['id' => $id, 'n' => (string)$m['n'], 'c' => (string)($m['c'] ?? ''), 'ann' => er2_subs_ann($db, $id, $ev['date']), 'kind' => $kind];
    }
    $rk = ['oui' => 0, 'pas_sur' => 1, '' => 2];
    usort($out, fn($a, $b) => [$a['kind'] === 'free' ? 0 : 1, $rk[$a['ann']], er2_norm($a['n'])] <=> [$b['kind'] === 'free' ? 0 : 1, $rk[$b['ann']], er2_norm($b['n'])]);
    return array_slice($out, 0, ER2_SUBS_LIST);
}

/** Joueurs de l'équipe absents (absence déclarée ou « non ») pour cette GdO. */
function er2_subs_absent(array $db, array $ev, string $team): array {
    $out = [];
    foreach ($db['members'] as $id => $m) {
        if (empty($m['a']) || (string)($m['team'] ?? '') !== $team) continue;
        if (er2_subs_ann($db, (string)$id, $ev['date']) === 'non') $out[] = ['id' => (string)$id, 'n' => (string)$m['n'], 'c' => (string)($m['c'] ?? '')];
    }
    usort($out, fn($a, $b) => strcasecmp(er2_norm($a['n']), er2_norm($b['n'])));
    return $out;
}

/** Encart d'une équipe pour une GdO : absents, remplaçants pris, candidats. */
function er2_subs_item(array $db, array $ev, string $team): array {
    $absent = er2_subs_absent($db, $ev, $team);
    $subs = array_map(fn($id) => ['id' => $id, 'n' => (string)$db['members'][$id]['n'], 'c' => (string)($db['members'][$id]['c'] ?? ''),
        'ann' => er2_subs_ann($db, $id, $ev['date'])], er2_subs_ids($db, $ev, $team));
    $closed = er2_subs_closed($ev);
    return ['event' => $ev['key'], 'date' => $ev['date'], 'time' => $ev['time'], 'label' => $ev['label'],
        'team' => $team, 'teamName' => (string)($db['teams'][$team]['name'] ?? ''), 'part' => (string)er2_team_part($ev, $team),
        // Un remplaçant qui a répondu « non » (ou déclaré une absence) ne comble pas le manque
        'absent' => $absent, 'missing' => max(0, count($absent) - count(array_filter($subs, fn($p) => $p['ann'] !== 'non'))), 'subs' => $subs,
        'open' => $closed === null, 'cands' => $closed === null ? er2_subs_candidates($db, $ev, $team) : []];
}

/** GdO à venir ou du jour, non annulées, placées par équipes. */
function er2_subs_events(array $db): array {
    $s = er2_settings($db['settings'] ?? []);
    $out = [];
    foreach (er2_events($db, date('Y-m-d'), er2_window_end($s), ['types' => ['g'], 'cancelled' => false]) as $e) {
        $ev = er2_event($db, $e['key']);
        if ($ev && er2_subs_closed($ev) === null) $out[] = $ev;
        if (count($out) >= ER2_SUBS_EVENTS) break;
    }
    return $out;
}

/** Équipes que cette personne gère : officier = toutes ; chef = la sienne. */
function er2_subs_teams(array $db, array $u): array {
    return er2_is_officer($u) ? array_map('strval', array_keys(er2_map($db['teams'] ?? null))) : er2_leads($db, $u['id']);
}
