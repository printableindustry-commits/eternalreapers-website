<?php
defined('ER2') || exit;
// Eternal Reapers V2.5 — chef de groupe (lot L3, écran 4) : saisie des présences d'une partie, demande de renfort.
// Rôle « lead » : chef permanent (sa partie), chef de partie à la volée (ses parties) ou officier (toutes).
// Le périmètre est recalculé à chaque appel (er2_event_scope) ; rien d'autre que la partie choisie n'est renvoyé :
// jamais de nom technique, de clan affronté, de commentaire, de Discord, de BattleTag ni de dates d'absence.

/** Événements visibles par cette personne (périmètre non vide), de J−14 à la fin de la fenêtre. */
function er2_group_events(array $db, array $u): array {
    $s = er2_settings($db['settings'] ?? []);
    $from = date('Y-m-d', strtotime('-60 days'));   // calendrier du chef : on revient sur les GdO des deux derniers mois
    $out = [];
    foreach (er2_events($db, $from, er2_window_end($s)) as $e) {
        $ev = er2_event($db, $e['key']);
        if ($ev && er2_event_scope($db, $ev, $u)) $out[] = $ev;
    }
    return $out;
}

/** Événement par défaut : en cours ou prochain (non annulé), sinon le plus récent. */
function er2_group_default(array $evs): ?array {
    $today = date('Y-m-d');
    foreach ($evs as $ev) if (!$ev['cancelled'] && $ev['date'] >= $today) return $ev;
    foreach ($evs as $ev) if ($ev['date'] >= $today) return $ev;
    return $evs ? $evs[count($evs) - 1] : null;
}

/** Partie demandée (entrée 'part'), contrôlée dans le périmètre ; sinon la première du périmètre. */
function er2_group_part(ER2Ctx $ctx, array $ev, array $scope, bool $required = false): string {
    $p = $ctx->in['part'] ?? null;
    if ($p === null || $p === '') {
        if ($required) er2_fail(400, 'partie manquante');
        return $scope[0];
    }
    if (!is_string($p) || !in_array($p, $scope, true)) er2_fail(403, 'cette partie n\'est pas la tienne');
    return $p;
}

/** Remplaçants de la partie pour cette GdO (lot L13, lib_subs.php) : équipe du chef pour cette date seulement. */
function er2_group_subs(array $db, array $ev, string $part): array {
    if (!is_file(__DIR__ . '/../lib_subs.php')) return [];
    require_once __DIR__ . '/../lib_subs.php';
    return er2_subs_ids($db, $ev, $ev['mode'] === 'adhoc' ? null : er2_part_team($db, $ev, $part));
}
/* ---------- Capture de fin de partie (lue dans le navigateur) : joueurs vus hors du groupe ---------- */
// db.capGuests[clé événement][partie] = [{id: membre du clan ou '', n: pseudo lu, by, ts}]. Clé additive, sans migration.
const ER2_CAP_GUESTS = 30;   // joueurs ajoutés au plus par partie

/** Joueurs ajoutés depuis une capture pour cette partie. */
function er2_cap_guests(array $db, array $ev, string $part): array {
    return array_values(array_filter(er2_map($db['capGuests'][$ev['key']][$part] ?? null), 'is_array'));
}
/** Partie où un membre joue cet événement : son équipe ou sa place à la volée, sinon remplaçant d'une équipe ; null = nulle part. */
function er2_cap_placed(array $db, array $ev, string $id): ?string {
    $p = er2_part_of($db, $ev, $id);
    if ($p !== null) return $p;
    if (!is_file(__DIR__ . '/../lib_subs.php')) return null;
    require_once __DIR__ . '/../lib_subs.php';
    if (!er2_subs_kind_ok($ev)) return null;
    $t = er2_subs_team_of($ev, $id);
    return $t !== null && in_array($id, er2_subs_ids($db, $ev, $t), true) ? er2_team_part($ev, $t) : null;
}

/** Membres du clan ajoutés depuis une capture (actifs seulement).
 *  $own : seulement ceux dont la présence est tenue par cette partie. Règle sûre par construction : un joueur placé dans
 *  une autre partie de l'événement garde sa présence chez son équipe (jamais écrite ni modifiable d'ici) ; seul un joueur
 *  placé nulle part ce soir-là (sans équipe, comme un remplaçant) est compté présent ici. Vérifié à chaque lecture. */
function er2_cap_guest_ids(array $db, array $ev, string $part, bool $own = false): array {
    $out = [];
    foreach (er2_cap_guests($db, $ev, $part) as $g) {
        $id = (string)($g['id'] ?? '');
        if ($id === '' || empty($db['members'][$id]['a'])) continue;
        if ($own && (empty($g['own']) || er2_cap_placed($db, $ev, $id) !== null)) continue;
        $out[] = $id;
    }
    return $out;
}
/** Défait ce qu'une capture avait écrit pour un joueur placé nulle part : valeur d'avant remise (même si le chef l'a
 *  modifiée depuis), t effacé s'il venait d'elle. Une cellule tenue par une autre équipe n'est jamais touchée. */
function er2_cap_undo(array &$d, array $ev, array $g, string $owner): void {
    $id = (string)($g['id'] ?? ''); $date = $ev['date']; $pk = $ev['keys']['p'];
    if ($id === '' || empty($g['own'])) return;
    $cell = er2_map($d['presence'][$id][$date] ?? null);
    if ((string)($cell['t'] ?? '') !== $owner) return;
    if (($g['prev'] ?? null) !== null) $cell[$pk] = $g['prev']; else unset($cell[$pk]);
    if (!empty($g['tset']) && !array_diff(array_keys($cell), ['t'])) unset($cell['t']);
    if ($cell) $d['presence'][$id][$date] = $cell; else unset($d['presence'][$id][$date]);
}

/** Clé de comparaison d'un pseudo lu par l'OCR : sans accents, sosies cyrilliques et grecs ramenés au latin,
 *  confusions courantes de lecture unifiées (0/o, 1/l/i, rn/m). Appliquée des deux côtés : la comparaison reste symétrique. */
function er2_cap_key(string $s): string {
    $s = strtr($s, ['ø' => 'o', 'Ø' => 'o', 'æ' => 'ae', 'Æ' => 'ae', 'œ' => 'oe', 'Œ' => 'oe', 'ß' => 'ss', 'đ' => 'd', 'Đ' => 'd', 'ł' => 'l', 'Ł' => 'l']);
    $s = er2_norm($s);
    $s = strtr($s, ['а' => 'a', 'в' => 'b', 'е' => 'e', 'ё' => 'e', 'к' => 'k', 'м' => 'm', 'н' => 'h', 'о' => 'o', 'р' => 'p', 'с' => 'c',
        'т' => 't', 'у' => 'y', 'х' => 'x', 'і' => 'i', 'ј' => 'j', 'ѕ' => 's', 'д' => 'a', 'л' => 'n', 'п' => 'n', 'и' => 'n',
        'α' => 'a', 'β' => 'b', 'ε' => 'e', 'η' => 'n', 'ι' => 'i', 'κ' => 'k', 'ν' => 'v', 'ο' => 'o', 'ρ' => 'p', 'τ' => 't', 'υ' => 'u', 'χ' => 'x']);
    return strtr(str_replace('rn', 'm', $s), ['0' => 'o', '1' => 'l', 'i' => 'l']);
}
/** Distance d'édition entre deux chaînes UTF-8 (pseudos courts). */
function er2_cap_dist(string $a, string $b): int {
    $a = preg_split('//u', $a, -1, PREG_SPLIT_NO_EMPTY); $b = preg_split('//u', $b, -1, PREG_SPLIT_NO_EMPTY);
    $prev = range(0, count($b));
    foreach ($a as $i => $ca) {
        $cur = [$i + 1];
        foreach ($b as $j => $cb) $cur[] = min($prev[$j + 1] + 1, $cur[$j] + 1, $prev[$j] + ($ca === $cb ? 0 : 1));
        $prev = $cur;
    }
    return $prev[count($b)];
}
/** Écart toléré selon la longueur : rien sous 4 caractères, puis 1, 2, 3 erreurs de lecture. */
function er2_cap_tol(int $len): int { return $len < 4 ? 0 : ($len <= 5 ? 1 : ($len <= 9 ? 2 : 3)); }
/** Meilleur membre actif pour une liste de mots lus ; null si aucun n'est assez proche ou si deux membres sont à égalité.
 *  $exact : seule une clé identique compte (mots épars, membres hors de la partie). */
function er2_cap_best(array $keys, array $mkeys, bool $exact = false): ?string {
    $best = null; $bd = PHP_INT_MAX; $tie = false;
    foreach ($keys as $k) {
        $lk = mb_strlen($k);
        if ($lk < 3) continue;
        foreach ($mkeys as $id => $mks) foreach ((array)$mks as $mk) {   // pseudo puis alias (« aka ») du membre
            $len = max($lk, mb_strlen($mk)); $tol = $exact ? 0 : er2_cap_tol($len);
            if (abs($lk - mb_strlen($mk)) > $tol) continue;
            $d = $k === $mk ? 0 : ($tol ? er2_cap_dist($k, $mk) : 1);
            if ($d > $tol) continue;
            if ($d < $bd) { $best = $id; $bd = $d; $tie = false; }
            elseif ($d === $bd && $id !== $best) $tie = true;
        }
    }
    return $tie ? null : $best;
}
/** Clés de rapprochement d'un membre : son pseudo et ses alias (base de connaissance tenue par les officiers). */
function er2_cap_mkeys(array $m): array {
    $out = [er2_cap_key((string)($m['n'] ?? ''))];
    foreach (er2_map($m['aka'] ?? null) as $a) if (is_string($a) && $a !== '') $out[] = er2_cap_key($a);
    return array_values(array_unique(array_filter($out, fn($k) => $k !== '')));
}

/* ---------- Présences venues des captures : « auto » (absent par défaut, présent prioritaire) ----------
 * cell['au'] = liste des clés de présence écrites automatiquement par une capture. Règles, appliquées à chaque validation
 * (pas de tâche planifiée : l'état est recalculé à chaque capture et chaque saisie) :
 *  - vu sur une capture (n'importe laquelle de la GdO) → présent ; jamais par-dessus une saisie à la main ;
 *  - pas vu → absent, seulement sur une case vide ; repasse présent dès qu'une autre capture le montre ;
 *  - une saisie à la main (chef ou officier) efface la marque « auto » et l'emporte toujours. */
function er2_cap_is_auto(array $cell, string $pk): bool { return in_array($pk, er2_map($cell['au'] ?? null), true); }
function er2_cap_manual(array &$cell, string $pk): void {
    foreach (['au', 'an'] as $k) {   // an : clés passées d'« absent automatique » à « présent automatique »
        $l = array_values(array_diff(er2_map($cell[$k] ?? null), [$pk]));
        if ($l) $cell[$k] = $l; else unset($cell[$k]);
    }
}
/** Écrit une présence automatique (oui/non) si la case est libre (vide ou déjà automatique) ; $t : équipe à retenir si vide. */
function er2_cap_auto(array &$d, string $id, string $date, string $pk, string $v, string $t): bool {
    $cell = er2_map($d['presence'][$id][$date] ?? null);
    $cur = (string)($cell[$pk] ?? '');
    if ($cur !== '' && !er2_cap_is_auto($cell, $pk)) return false;          // saisie à la main : intouchable
    if ($v === 'non' && $cur === 'oui') return false;                      // présent l'emporte sur absent
    if ($v === 'oui' && $cur === 'non') $cell['an'] = array_values(array_unique(array_merge(er2_map($cell['an'] ?? null), [$pk])));
    $cell[$pk] = $v;
    $cell['au'] = array_values(array_unique(array_merge(er2_map($cell['au'] ?? null), [$pk])));
    if (empty($cell['t']) && $t !== '') $cell['t'] = $t;
    $d['presence'][$id][$date] = $cell;
    return true;
}
/** État d'une case avant une écriture automatique : ['v' => valeur ou null, 'a' => automatique ?]. */
function er2_cap_prev(array $d, string $id, string $date, string $pk): array {
    $cell = er2_map($d['presence'][$id][$date] ?? null);
    return ['v' => isset($cell[$pk]) ? (string)$cell[$pk] : null, 'a' => er2_cap_is_auto($cell, $pk)];
}
/** Équipe (récurrent) ou partie (à la volée) où un membre est placé ce soir-là, pour t. */
function er2_cap_owner_of(array $db, array $ev, string $id): string {
    $p = er2_cap_placed($db, $ev, $id);
    if ($p === null) return '';
    return (string)(er2_group_team($db, $ev, $p) ?? $p);
}

/** Défait une ligne ajoutée depuis une capture (déjà retirée de la liste) : présence écrite ici, présence automatique
 *  chez son équipe (sauf si une autre partie le voit encore), ligne de la remontée non lue de $uid ('' = toute remontée). */
function er2_cap_drop(array &$d, array $ev, string $part, array $hit, string $uid): void {
    er2_cap_undo($d, $ev, $hit, (string)(er2_group_team($d, $ev, $part) ?? $part));
    $hid = (string)($hit['id'] ?? '');
    $elsewhere = false;
    foreach (er2_map($d['capGuests'][$ev['key']] ?? null) as $p2 => $gl) {
        if ((string)$p2 === $part) continue;
        foreach (er2_map($gl) as $g2) if (is_array($g2) && (string)($g2['id'] ?? '') === $hid && !empty($g2['auto'])) $elsewhere = true;
    }
    if ($hid !== '' && !empty($hit['auto']) && !$elsewhere) {
        $cell = er2_map($d['presence'][$hid][$ev['date']] ?? null); $pk = $ev['keys']['p'];
        if (er2_cap_is_auto($cell, $pk) && ($cell[$pk] ?? '') === 'oui') {
            if (in_array($pk, er2_map($cell['an'] ?? null), true)) {             // absent automatique d'avant : remis
                $cell[$pk] = 'non';
                $an = array_values(array_diff(er2_map($cell['an'] ?? null), [$pk])); if ($an) $cell['an'] = $an; else unset($cell['an']);
            } else { unset($cell[$pk]); er2_cap_manual($cell, $pk); }
            if ($cell) $d['presence'][$hid][$ev['date']] = $cell; else unset($d['presence'][$hid][$ev['date']]);
        }
    }
    $n = (string)($hit['n'] ?? '');
    $reps = array_values(array_filter(er2_map($d['reports'] ?? null), 'is_array'));
    foreach ($reps as $i => $r) {
        if (empty($r['cap']) || !empty($r['read']) || ($uid !== '' && ($r['by'] ?? '') !== $uid) || ($r['ev'] ?? '') !== $ev['key'] || ($r['part'] ?? '') !== $part) continue;
        $lines = explode("\n", (string)$r['text']);
        $lines = array_values(array_filter($lines, fn($l) => $l !== "$n n'est pas dans le bon groupe" && $l !== "« $n » : pseudo non reconnu, à associer à un membre"));
        if (count($lines) <= 1) array_splice($reps, $i, 1); else $reps[$i]['text'] = implode("\n", $lines);
        $d['reports'] = $reps;
        break;
    }
}

/** Liste de mots lus (chaînes courtes) ; tout autre contenu est refusé. */
function er2_cap_words($v, int $max): array {
    if (!is_array($v) || count($v) > $max) er2_fail(400, 'lecture invalide');
    $out = [];
    foreach ($v as $w) {
        if (!is_string($w) || mb_strlen($w) > 40) er2_fail(400, 'lecture invalide');
        $w = trim(preg_replace('/[\p{C}]/u', '', $w) ?? '');
        if ($w !== '') $out[] = $w;
    }
    return $out;
}
/** Événement et partie d'une lecture de capture, contrôlés comme une saisie de présences. */
function er2_cap_target(array $db, ER2Ctx $ctx): array {
    $ev = $ctx->event('event');
    $scope = er2_event_scope($db, $ev, $ctx->u);
    if (!$scope) er2_fail(403, 'accès refusé');
    $part = er2_group_part($ctx, $ev, $scope, true);
    return [$ev, $part];
}

/** Joueurs d'une partie : placés, remplaçants de cette GdO, puis membres ajoutés depuis une capture. */
function er2_group_ids(array $db, array $ev, string $part): array {
    return array_values(array_unique(array_merge(er2_event_members($db, $ev, $part), er2_group_subs($db, $ev, $part), er2_cap_guest_ids($db, $ev, $part))));
}

/** Lignes d'une partie : annonce effective (absence déclarée = « non », sans dates) et présence réelle. */
function er2_group_rows(array $db, array $ev, string $part): array {
    $k = $ev['keys'];
    $rows = [];
    $subs = er2_group_subs($db, $ev, $part);
    $placed = er2_event_members($db, $ev, $part);
    $guests = er2_cap_guest_ids($db, $ev, $part);
    $own = er2_cap_guest_ids($db, $ev, $part, true);
    foreach (er2_group_ids($db, $ev, $part) as $id) {
        $m = $db['members'][$id];
        $ann = er2_announced($db, $id, $k['date'], $k['a']);
        $real = (string)(er2_map($db['presence'][$id][$k['date']] ?? null)[$k['p']] ?? '');
        $row = ['id' => (string)$id, 'n' => (string)$m['n'], 'c' => (string)($m['c'] ?? ''), 'r' => (string)($m['r'] ?? ''),
            'ann' => in_array($ann['v'], ['oui', 'non', 'pas_sur'], true) ? $ann['v'] : '', 'abs' => (bool)$ann['abs'],
            'real' => in_array($real, ['oui', 'non'], true) ? $real : ''];
        if ($row['real'] !== '' && er2_cap_is_auto(er2_map($db['presence'][$id][$k['date']] ?? null), $k['p'])) $row['auto'] = true; // venu d'une capture
        $ch = er2_account_pick($db, (string)$id, $ev['key']);
        if ($ch !== '' && $ch !== (string)$id) $row['via'] = (string)$db['members'][$ch]['n'];   // vient avec son reroll (ou son principal)
        if (in_array($id, $subs, true)) $row['sub'] = true;           // remplaçant pour cette GdO
        elseif (in_array($id, $guests, true) && !in_array($id, $placed, true)) {
            // Vu sur une capture, hors du groupe : ni réso, ni annonce, ni absence déclarée d'un autre groupe
            $mine = in_array($id, $own, true);
            $row = ['id' => (string)$id, 'n' => (string)$m['n'], 'c' => (string)($m['c'] ?? ''), 'r' => '', 'ann' => '', 'abs' => false,
                'real' => $mine ? $row['real'] : '', 'guest' => true];
            if (!$mine) $row['locked'] = true;                            // présence gérée par l'équipe du joueur
        }
        $rows[] = $row;
    }
    // Pseudos lus qui ne sont pas du clan : une ligne chacun, comptée présente
    foreach (er2_cap_guests($db, $ev, $part) as $g) {
        if ((string)($g['id'] ?? '') !== '') continue;
        $n = (string)($g['n'] ?? '');
        $rows[] = ['id' => 'x:' . $n, 'n' => $n, 'c' => '', 'r' => '', 'ann' => '', 'abs' => false, 'real' => 'oui', 'guest' => true, 'ext' => true];
    }
    $rank = fn($r) => !empty($r['ext']) ? 3 : (!empty($r['guest']) ? 2 : (!empty($r['sub']) ? 1 : 0));
    usort($rows, fn($a, $b) => ($rank($a) <=> $rank($b)) ?: strcasecmp(er2_norm($a['n']), er2_norm($b['n'])));
    return $rows;
}

function er2_group_counts(array $rows): array {
    $c = ['oui' => 0, 'non' => 0, 'pas_sur' => 0, 'sans' => 0];
    foreach ($rows as $r) $c[$r['ann'] === '' ? 'sans' : $r['ann']]++;
    return $c;
}

/** Équipe permanente qui joue la partie (récurrent), ou null (à la volée). */
function er2_group_team(array $db, array $ev, string $part): ?string {
    return $ev['mode'] === 'adhoc' ? null : er2_part_team($db, $ev, $part);
}

/** Joueurs des autres escouades de la bataille (25v25) : [id => partie] ; vide dans l'ancien format. */
function er2_battle_mates(array $db, array $ev, string $part): array {
    $b = er2_battle_of($ev, $part);
    $out = [];
    if ($b === null) return $out;
    foreach (er2_battle_parts($ev, $b) as $p) {
        if ($p === $part) continue;
        foreach (array_merge(er2_event_members($db, $ev, $p), er2_group_subs($db, $ev, $p)) as $id) if (!isset($out[$id])) $out[$id] = $p;
    }
    return $out;
}
/** Bataille vue par un chef ou un officier : effectif, annonces et présences en nombres (aucun pseudo d'une autre escouade). */
function er2_battle_info(array $db, array $ev, string $b): array {
    $lid = er2_battle_leader($db, $b);
    $out = ['id' => $b, 'size' => ER2_BATTLE_SIZE, 'leader' => $lid !== null ? (string)$db['members'][$lid]['n'] : '', 'leaderId' => (string)$lid,
        'result' => er2_battle_result($db, $ev, $b), 'total' => 0, 'ann' => ['oui' => 0, 'non' => 0, 'pas_sur' => 0, 'sans' => 0],
        'real' => ['oui' => 0, 'non' => 0, 'sans' => 0], 'parts' => []];
    foreach (er2_battle_parts($ev, $b) as $p) {
        $rows = er2_group_rows($db, $ev, $p);
        $team = er2_group_team($db, $ev, $p);
        $pl = er2_part_leader($db, $ev, $p);
        $n = 0;
        foreach ($rows as $r) {
            if (!empty($r['locked'])) continue;                       // compté avec sa propre équipe
            $out['real'][$r['real'] === '' ? 'sans' : $r['real']]++;
            if (!empty($r['guest'])) continue;
            $n++; $out['ann'][$r['ann'] === '' ? 'sans' : $r['ann']]++;
        }
        $out['total'] += $n;
        $out['parts'][] = ['part' => $p, 'name' => $team !== null ? (string)($db['teams'][$team]['name'] ?? '') : '',
            'leader' => $pl !== null ? (string)$db['members'][$pl]['n'] : '', 'n' => $n];
    }
    return $out;
}

/** « sam. 29 nov. · 20:30 » */
function er2_group_when(array $ev): string {
    $j = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
    $mo = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
    $t = strtotime($ev['date']);
    return $j[(int)date('w', $t)] . ' ' . (int)date('j', $t) . ' ' . $mo[(int)date('n', $t) - 1] . ($ev['time'] !== '' ? ' · ' . $ev['time'] : '');
}

return [

    'groupView' => ['role' => 'lead', 'fn' => function ($db, ER2Ctx $ctx) {
        $u = $ctx->u;
        $evs = er2_group_events($db, $u);
        $key = $ctx->in['event'] ?? null;
        if ($key !== null && $key !== '') {
            $ev = $ctx->event('event');
        } else {
            $ev = er2_group_default($evs);
            if (!$ev) er2_fail(403, 'Aucun groupe à gérer pour l\'instant.');
        }
        $scope = er2_event_scope($db, $ev, $u);
        if (!$scope) er2_fail(403, 'accès refusé');
        $part = er2_group_part($ctx, $ev, $scope);
        $team = er2_group_team($db, $ev, $part);
        $lid = er2_part_leader($db, $ev, $part);
        $rows = er2_group_rows($db, $ev, $part);
        // « Disponibilités de l'équipe » : mine = joueurs de l'équipe du chef (seuls acceptés par setMemberAvail ; un remplaçant
        // reste en lecture seule). ansOpen : réponses encore modifiables à cette date.
        $mine = [];
        if (er2_is_chief($u)) foreach ($rows as $rw) {
            if (empty($rw['sub']) && empty($rw['guest']) && in_array($db['members'][$rw['id']]['team'] ?? '', $u['scope'], true)) $mine[] = $rw['id'];
        }
        $locked = !er2_is_officer($u) && er2_entry_locked($db, $ev['date']);
        $ansOpen = !$ev['created'] && !$ev['cancelled'] && !$locked && er2_core_is_open($db, $ev['date'], $ev['type']);
        $res = er2_map($db['results'][$ev['keys']['rk']] ?? null);
        $r = $ev['mode'] === 'adhoc' ? ($res[$part]['r'] ?? '') : ($team !== null ? ($res[$team]['r'] ?? '') : '');
        $bt = er2_battle_of($ev, $part);                                   // GdO en 25v25 : un seul résultat, commun aux trois escouades
        $battle = null;
        if ($bt !== null) { $battle = er2_battle_info($db, $ev, $bt) + ['caps' => 0]; $r = $battle['result']; }
        $caps = 0;
        foreach (er2_map(er2_media_read()['caps'][$ev['key']] ?? null) as $c) {
            if (!is_array($c)) continue;
            if ((string)($c['part'] ?? '') === $part) $caps++;
            if ($battle !== null && er2_battle_of($ev, (string)($c['part'] ?? '')) === $bt) $battle['caps']++;
        }
        $list = array_map(fn($e) => ['key' => $e['key'], 'label' => $e['label'], 'date' => $e['date'], 'time' => $e['time'], 'cancelled' => $e['cancelled']], $evs);
        return ['events' => $list, 'event' => $ev['key'],
            'info' => ['key' => $ev['key'], 'type' => $ev['type'], 'label' => $ev['label'], 'date' => $ev['date'], 'time' => $ev['time'],
                'cancelled' => $ev['cancelled'], 'mode' => $ev['mode'], 'max' => (int)$ev['layout']['max'],
                'entryLocked' => $locked, 'ansOpen' => $ansOpen],
            'now' => date('Y-m-d H:i:s'),   // heure du serveur : l'écran passe des réponses à la saisie à l'heure de l'événement
            'part' => $part, 'parts' => $scope, 'team' => $team,
            'partName' => $team !== null ? (string)($db['teams'][$team]['name'] ?? '') : '',
            'leader' => $lid ? (string)$db['members'][$lid]['n'] : '',
            'leaderId' => (string)$lid, 'mine' => $mine,
            'rows' => $rows, 'counts' => er2_group_counts($rows),
            'result' => in_array($r, ['gagne', 'perdu'], true) ? $r : '', 'captures' => $caps, 'battle' => $battle];
    }],

    // Présences réelles d'une partie en un seul envoi : tout est vérifié avant d'écrire (le moindre écart = 403, rien d'écrit)
    'setPresenceBatch' => ['role' => 'lead', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $ev = $ctx->event('event');
        $scope = er2_event_scope($d, $ev, $ctx->u);
        if (!$scope) er2_fail(403, 'accès refusé');
        $part = er2_group_part($ctx, $ev, $scope, true);
        if ($ev['cancelled']) er2_fail(409, 'Cet événement est annulé.');
        er2_require_entry_open($d, $ev['date'], $ctx->u);
        $rows = $ctx->in['rows'] ?? null;
        if (!is_array($rows) || !$rows || count($rows) > 40 || array_keys($rows) !== range(0, count($rows) - 1)) er2_fail(400, 'liste de présences invalide');
        // Placés et remplaçants de cette GdO ; joueurs ajoutés depuis une capture seulement si leur présence vient d'ici
        $placed = array_merge(er2_event_members($d, $ev, $part), er2_group_subs($d, $ev, $part), er2_cap_guest_ids($d, $ev, $part, true));
        $set = [];
        foreach ($rows as $row) {
            if (!is_array($row) || !is_string($row['id'] ?? null) || !in_array($row['v'] ?? null, ['oui', 'non', ''], true)) er2_fail(400, 'présence invalide');
            if (!in_array($row['id'], $placed, true)) er2_fail(403, 'ce joueur n\'est pas dans ta partie');
            $set[$row['id']] = $row['v'];
        }
        $date = $ev['date'];
        $pk = $ev['keys']['p'];
        $team = er2_group_team($d, $ev, $part);
        foreach ($set as $id => $v) {
            $cell = er2_map($d['presence'][$id][$date] ?? null);
            if ($v === '' && !isset($cell[$pk])) continue;      // rien à effacer
            $cell[$pk] = $v;
            er2_cap_manual($cell, $pk);                                   // saisie à la main : plus automatique
            // t : équipe (récurrent) ou partie (à la volée) du moment, jamais réécrite
            if (empty($cell['t'])) $cell['t'] = $team ?? $part;
            $d['presence'][$id][$date] = $cell;
        }
        $out = er2_group_rows($d, $ev, $part);
        $real = ['oui' => 0, 'non' => 0, 'sans' => 0];
        foreach ($out as $r) $real[$r['real'] === '' ? 'sans' : $r['real']]++;
        return ['ok' => true, 'counts' => er2_group_counts($out), 'real' => $real];
    }],

    // Capture de fin de partie lue dans le navigateur : rapproche les pseudos lus des membres du clan.
    // rows : une liste de mots par ligne de joueur (le premier est le pseudo supposé) ; words : mots épars de l'image.
    // Renvoie seulement les membres reconnus (pseudo, et s'il est dans cette partie) et les lignes non reconnues.
    'captureMatch' => ['role' => 'lead', 'fn' => function ($db, ER2Ctx $ctx) {
        [$ev, $part] = er2_cap_target($db, $ctx);
        er2_rate_or_429('cap:' . ($ctx->u['id'] ?? 'off'), 30, 600);   // une lecture = un appel : borne le coût et l'énumération du clan
        $rows = $ctx->in['rows'] ?? [];
        if (!is_array($rows) || count($rows) > 60) er2_fail(400, 'lecture invalide');   // 25v25 : deux clans de 25 sur l'écran de fin
        $rows = array_values(array_filter(array_map(fn($r) => er2_cap_words($r, 12), $rows)));
        $words = er2_cap_words($ctx->in['words'] ?? [], 300);
        $inPart = er2_group_ids($db, $ev, $part);
        $mates = array_diff_key(er2_battle_mates($db, $ev, $part), array_flip($inPart));   // autres escouades de la bataille (25v25)
        $grp = array_merge($inPart, array_map('strval', array_keys($mates)));
        $mkeys = []; $gkeys = []; $root = [];
        foreach ($db['members'] as $id => $m) if (!empty($m['a'])) {
            $mkeys[(string)$id] = er2_cap_mkeys($m);
            $root[(string)$id] = er2_account_root($db, (string)$id);
            if (in_array((string)$id, $grp, true)) $gkeys[(string)$id] = $mkeys[(string)$id];
        }
        // Rerolls : un joueur de la partie est aussi reconnu sous les pseudos des autres personnages de son compte
        // (hors de la partie), avec la même tolérance ; le reste du clan reste à l'identique
        foreach ($gkeys as $gid => $ks) foreach ($root as $oid => $r) {
            if ($oid !== $gid && $r === $root[$gid] && !in_array($oid, $grp, true)) $gkeys[$gid] = array_values(array_unique(array_merge($gkeys[$gid], $mkeys[$oid])));
        }
        // Personnage du même compte placé dans la partie (celui annoncé pour l'événement d'abord), ou null
        $sib = function (string $id) use ($db, $ev, $grp, $root): ?string {
            if (in_array($id, $grp, true) || !isset($root[$id])) return null;
            $c = array_values(array_filter($grp, fn($p) => $p !== $id && ($root[$p] ?? null) === $root[$id]));
            if (!$c) return null;
            $pick = er2_account_pick($db, $id, $ev['key']);
            return in_array($pick, $c, true) ? $pick : $c[0];
        };
        $found = []; $none = [];
        $add = function ($id, $seen, $src) use (&$found, $db, $inPart, $grp, $mates, $sib, $mkeys) {
            // Lu sous le pseudo d'un autre personnage du compte (reroll / principal) : présent pour celui de la partie
            $via = null;
            $s = $sib($id);
            if ($s !== null) { $via = (string)$db['members'][$id]['n']; $id = $s; }
            elseif (in_array($id, $grp, true) && !in_array(er2_cap_key($seen), $mkeys[$id] ?? [], true)) {
                foreach ($mkeys as $oid => $ks) if ($oid !== $id && in_array(er2_cap_key($seen), $ks, true) && er2_account_root($db, $oid) === er2_account_root($db, $id)) { $via = (string)$db['members'][$oid]['n']; break; }
            }
            if (isset($found[$id])) return;
            $found[$id] = ['id' => $id, 'n' => (string)$db['members'][$id]['n'], 'seen' => $seen, 'where' => in_array($id, $inPart, true) ? 'group' : (isset($mates[$id]) ? 'battle' : 'clan'), 'src' => $src]
                + (isset($mates[$id]) ? ['part' => $mates[$id]] : [])
                + ($via !== null ? ['via' => $via] : []);
        };
        // Pseudos hors clan déjà ajoutés à cette partie (par une capture précédente)
        $xkeys = [];
        foreach (er2_cap_guests($db, $ev, $part) as $g) if ((string)($g['id'] ?? '') === '') $xkeys['x:' . (string)$g['n']] = er2_cap_key((string)$g['n']);
        // Ligne du tableau : pseudo supposé rapproché avec tolérance parmi les joueurs de la partie ; pour le reste du clan,
        // seulement à l'identique après normalisation (un chef ne peut pas sonder les pseudos des autres équipes)
        foreach ($rows as $r) {
            $k0 = er2_cap_key($r[0]);
            $id = er2_cap_best([$k0], $gkeys) ?? er2_cap_best([$k0], $mkeys, true) ?? er2_cap_best(array_map('er2_cap_key', array_slice($r, 1)), $mkeys, true);
            if ($id !== null) { $add($id, $r[0], 'row'); continue; }
            if (mb_strlen(er2_norm($r[0])) < 3) continue;
            $x = er2_cap_best([$k0], $xkeys);
            $none[er2_norm($r[0])] = ['seen' => mb_substr($r[0], 0, 30), 'where' => 'none'] + ($x !== null ? ['guest' => $x] : []);
        }
        // Mots épars (autres écrans) : tolérance pour les joueurs de la partie, à l'identique pour le reste du clan
        foreach ($words as $w) {
            $k = er2_cap_key($w);
            $id = er2_cap_best([$k], $gkeys) ?? er2_cap_best([$k], $mkeys, true);
            if ($id !== null) $add($id, $w, 'word');
        }
        $out = ['found' => array_values($found), 'unknown' => array_values($none)];
        if (er2_battle_of($ev, $part) !== null) {
            // Joueurs des autres escouades pas reconnus et sans présence saisie : le chef peut les noter absents (s'il a les 25 sur ses captures)
            $out['unseen'] = [];
            foreach ($mates as $id => $p) {
                if (isset($found[$id]) || (string)(er2_map($db['presence'][$id][$ev['date']] ?? null)[$ev['keys']['p']] ?? '') !== '') continue;
                $out['unseen'][] = ['id' => (string)$id, 'n' => (string)$db['members'][$id]['n'], 'part' => $p];
            }
        }
        return $out;
    }],

    // Applique une lecture validée par le chef : présents (membres du clan), joueurs vus hors du groupe ajoutés à la partie,
    // et remontée aux officiers « X n'est pas dans le bon groupe ».
    // Membres actifs du clan qui ne sont pas dans cette partie : liste déroulante « un joueur d'une autre partie est venu »
    // (pseudo et classe seulement). Le chef les note présents avec captureApply { manual: true }.
    'clanRoster' => ['role' => 'lead', 'fn' => function ($db, ER2Ctx $ctx) {
        [$ev, $part] = er2_cap_target($db, $ctx);
        $in = er2_group_ids($db, $ev, $part);
        $out = [];
        foreach ($db['members'] as $id => $m) {
            if (empty($m['a']) || in_array((string)$id, $in, true)) continue;
            $out[] = ['id' => (string)$id, 'n' => (string)$m['n'], 'c' => (string)($m['c'] ?? ''), 'team' => (string)($m['team'] ?? '')];
        }
        usort($out, fn($a, $b) => strnatcasecmp($a['n'], $b['n']));
        return ['members' => $out];
    }],

    'captureApply' => ['role' => 'lead', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        [$ev, $part] = er2_cap_target($d, $ctx);
        if ($ev['cancelled']) er2_fail(409, 'Cet événement est annulé.');
        er2_require_entry_open($d, $ev['date'], $ctx->u);
        er2_rate_or_429('capw:' . ($ctx->u['id'] ?? 'off'), 30, 600);
        $ids = $ctx->in['ids'] ?? [];
        if (!is_array($ids) || count($ids) > 40) er2_fail(400, 'liste invalide');
        foreach ($ids as $id) if (!is_string($id) || empty($d['members'][$id]['a'])) er2_fail(400, 'membre invalide');
        // Joueur hors de la partie : seulement s'il a été lu sur la capture (seen[id] = pseudo lu, identique au sien après normalisation)
        $seen = $ctx->in['seen'] ?? [];
        if (!is_array($seen)) er2_fail(400, 'lecture invalide');
        $inPart0 = er2_group_ids($d, $ev, $part);
        $mates = array_diff_key(er2_battle_mates($d, $ev, $part), array_flip($inPart0));   // autres escouades de la bataille (25v25)
        // manual : le chef ajoute lui-même un joueur venu dans sa partie (liste du clan ou saisie libre), sans capture à lire
        $manual = ($ctx->in['manual'] ?? false) === true;
        foreach ($ids as $id) {
            if (in_array($id, $inPart0, true) || isset($mates[$id]) || er2_is_officer($ctx->u) || $manual) continue;
            $sv = $seen[$id] ?? null;
            if (!is_string($sv) || mb_strlen($sv) > 40 || !in_array(er2_cap_key($sv), er2_cap_mkeys($d['members'][$id]), true)) er2_fail(400, 'Ce joueur n\'a pas été lu sur la capture.');
        }
        $others = array_values(array_unique(array_map(fn($n) => mb_substr($n, 0, 30), er2_cap_words($ctx->in['others'] ?? [], 20))));
        $ids = array_values(array_unique($ids));
        $inPart = er2_group_ids($d, $ev, $part);
        $date = $ev['date']; $pk = $ev['keys']['p'];
        $team = er2_group_team($d, $ev, $part);
        $list = er2_cap_guests($d, $ev, $part);
        $wrong = [];
        $owner = (string)($team ?? $part);
        $guestIds = er2_cap_guest_ids($d, $ev, $part); $ownIds = er2_cap_guest_ids($d, $ev, $part, true);
        $realIds = array_merge(er2_event_members($d, $ev, $part), er2_group_subs($d, $ev, $part));   // placés et remplaçants
        $nMates = 0;
        foreach ($ids as $id) {
            // Même bataille, autre escouade : présent dans le tableau de son équipe, sans ligne ajoutée ici ni remontée.
            // Automatique : la saisie à la main de son chef d'escouade l'emporte.
            if (isset($mates[$id])) {
                if (er2_cap_auto($d, $id, $date, $pk, 'oui', er2_cap_owner_of($d, $ev, $id))) $nMates++;
                continue;
            }
            $cell = er2_map($d['presence'][$id][$date] ?? null);
            if (in_array($id, $inPart, true)) {
                // Joueur de la partie, ou déjà ajouté par elle : comme une saisie de présences (sauf présence tenue par son équipe)
                if (!in_array($id, $realIds, true) && in_array($id, $guestIds, true) && !in_array($id, $ownIds, true)) {
                    $prev = er2_cap_prev($d, $id, $date, $pk);
                    if (er2_cap_auto($d, $id, $date, $pk, 'oui', er2_cap_owner_of($d, $ev, $id))) {   // vu : présent chez son équipe
                        foreach ($list as $i => $g0) if ((string)($g0['id'] ?? '') === $id && empty($g0['auto'])) { $list[$i]['auto'] = true; $list[$i]['prev2'] = $prev; }
                    }
                    continue;
                }
                $cell[$pk] = 'oui';
                er2_cap_manual($cell, $pk);                                // vu et validé par le chef : définitif
                if (empty($cell['t'])) $cell['t'] = $owner;
                $d['presence'][$id][$date] = $cell;
                continue;
            }
            // Joueur placé dans une autre partie : sa présence reste à son équipe (ligne « vu » et remontée seulement).
            // Joueur placé nulle part : compté présent ici, sauf si une autre partie l'a déjà compté.
            $other = er2_cap_placed($d, $ev, $id) !== null
                || (isset($cell[$pk]) && (string)($cell['t'] ?? '') !== '' && (string)$cell['t'] !== $owner);
            $g = ['id' => $id, 'n' => (string)$d['members'][$id]['n'], 'by' => $ctx->u['id'] ?? '', 'ts' => time(), 'own' => !$other];
            // Placé dans une autre partie : vu sur cette capture, donc présent pour son équipe (automatique : sa saisie l'emporte)
            if ($other && er2_cap_placed($d, $ev, $id) !== null) {
                $prev = er2_cap_prev($d, $id, $date, $pk);
                $g['auto'] = er2_cap_auto($d, $id, $date, $pk, 'oui', er2_cap_owner_of($d, $ev, $id));
                if ($g['auto']) $g['prev2'] = $prev;
            }
            if (!$other) {
                $g['prev'] = $cell[$pk] ?? null; $g['tset'] = empty($cell['t']);
                $cell[$pk] = 'oui';
                if (empty($cell['t'])) $cell['t'] = $owner;          // compté avec cette partie
                $d['presence'][$id][$date] = $cell;
            }
            $list[] = $g; $inPart[] = $id;
            $wrong[] = (string)$d['members'][$id]['n'];
        }
        $known = array_map(fn($g) => er2_norm((string)($g['n'] ?? '')), array_filter($list, fn($g) => ($g['id'] ?? '') === ''));
        foreach ($others as $n) {
            if (in_array(er2_norm($n), $known, true)) continue;
            $list[] = ['id' => '', 'n' => $n, 'by' => $ctx->u['id'] ?? '', 'ts' => time()];
            $known[] = er2_norm($n);
            $wrong[] = "« $n » : pseudo non reconnu, à associer à un membre";
        }
        // Joueurs de la partie (placés, remplaçants) que personne n'a vus sur les captures : absents par défaut (case vide seulement),
        // présents dès qu'une autre capture les montre ou qu'un chef les coche
        $absent = [];
        $absIds = $ctx->in['absentIds'] ?? [];
        if (!is_array($absIds) || count($absIds) > 60) er2_fail(400, 'liste invalide');
        foreach ($absIds as $id) {
            if (!is_string($id) || in_array($id, $ids, true) || (!in_array($id, $realIds, true) && !isset($mates[$id]))) continue;
            if (er2_cap_auto($d, $id, $date, $pk, 'non', isset($mates[$id]) ? er2_cap_owner_of($d, $ev, $id) : $owner)) $absent[] = $id;
        }
        if (count($list) > ER2_CAP_GUESTS) er2_fail(400, 'Trop de joueurs ajoutés à cette partie.');
        $d['capGuests'][$ev['key']][$part] = $list;
        // Remontée aux officiers (Statistiques › Remontées des chefs) : une seule par chef, événement et partie,
        // complétée tant qu'elle n'est pas lue (pas d'empilement)
        if ($wrong && !er2_is_officer($ctx->u) && function_exists('er2_rep_trim')) {
            $uid = $ctx->u['id'];
            $where = $part === 'T' ? 'du groupe' : "de la partie $part";
            $lines = array_map(fn($n) => str_starts_with($n, '« ') ? $n : "$n n'est pas dans le bon groupe", $wrong);
            $reps = array_values(array_filter(er2_map($d['reports'] ?? null), 'is_array'));
            $at = null;
            foreach ($reps as $i => $r) if (!empty($r['cap']) && empty($r['read']) && ($r['by'] ?? '') === $uid && ($r['ev'] ?? '') === $ev['key'] && ($r['part'] ?? '') === $part) $at = $i;
            if ($at !== null) {
                $old = explode("\n", (string)$reps[$at]['text']);
                $reps[$at]['text'] = mb_substr(implode("\n", array_merge($old, array_values(array_diff($lines, $old)))), 0, 500);
                $reps[$at]['ts'] = time();
            } else {
                $d['seqRep'] = (int)($d['seqRep'] ?? 0) + 1;
                $reps[] = ['id' => 'r' . $d['seqRep'], 'ev' => $ev['key'], 'date' => $date, 't' => $owner, 'part' => $part, 'cap' => 1,
                    'by' => $uid, 'n' => (string)($d['members'][$uid]['n'] ?? ''), 'ts' => time(), 'read' => false,
                    'text' => mb_substr("Capture {$ev['label']} " . er2_group_when($ev) . " ($where) :\n" . implode("\n", $lines), 0, 500)];
                er2_rep_trim($reps);
            }
            $d['reports'] = $reps;
        }
        $ctx->log('capture.apply', ['event' => $ev['key'], 'part' => $part, 'present' => count($ids), 'outside' => count($wrong), 'absent' => count($absent)]);
        $rows = er2_group_rows($d, $ev, $part);
        return ['ok' => true, 'rows' => $rows, 'counts' => er2_group_counts($rows), 'outside' => $wrong, 'absent' => count($absent), 'mates' => $nMates];
    }],

    // Retire un joueur ajouté depuis une capture (erreur de lecture) ; la présence écrite par la capture est défaite
    'captureGuestRemove' => ['role' => 'lead', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        [$ev, $part] = er2_cap_target($d, $ctx);
        er2_require_entry_open($d, $ev['date'], $ctx->u);
        $gid = $ctx->str('guest', 40);
        $list = er2_cap_guests($d, $ev, $part); $keep = []; $hit = null;
        foreach ($list as $g) {
            $key = ($g['id'] ?? '') !== '' ? (string)$g['id'] : 'x:' . (string)($g['n'] ?? '');
            if ($key === $gid && $hit === null) $hit = $g; else $keep[] = $g;
        }
        if ($hit === null) er2_fail(404, 'Joueur introuvable');
        $d['capGuests'][$ev['key']][$part] = $keep;
        er2_cap_drop($d, $ev, $part, $hit, (string)($ctx->u['id'] ?? ''));
        $rows = er2_group_rows($d, $ev, $part);
        return ['ok' => true, 'rows' => $rows, 'counts' => er2_group_counts($rows)];
    }],

    // Réinitialise le tableau d'une partie pour cet événement : présences des joueurs placés et remplaçants effacées
    // (saisies et automatiques), lignes ajoutées depuis les captures retirées (avec ce qu'elles avaient écrit), remontée
    // de capture non lue de cette partie supprimée. Les captures gardées (images) et le résultat ne changent pas.
    'groupReset' => ['role' => 'lead', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        [$ev, $part] = er2_cap_target($d, $ctx);
        if ($ev['cancelled']) er2_fail(409, 'Cet événement est annulé.');
        er2_require_entry_open($d, $ev['date'], $ctx->u);
        $date = $ev['date']; $pk = $ev['keys']['p'];
        $list = er2_cap_guests($d, $ev, $part);
        $d['capGuests'][$ev['key']][$part] = [];
        foreach ($list as $g) er2_cap_drop($d, $ev, $part, $g, '');
        $n = 0;
        foreach (array_merge(er2_event_members($d, $ev, $part), er2_group_subs($d, $ev, $part)) as $id) {
            $cell = er2_map($d['presence'][$id][$date] ?? null);
            if (!array_key_exists($pk, $cell)) continue;
            unset($cell[$pk]); er2_cap_manual($cell, $pk); $n++;
            // Plus aucune présence ce jour-là : la case disparaît (t n'a plus d'objet)
            if (!array_filter(array_keys($cell), fn($k) => preg_match(er2_slot_keys(), (string)$k))) $cell = [];
            if ($cell) $d['presence'][$id][$date] = $cell; else unset($d['presence'][$id][$date]);
        }
        unset($d['capGuests'][$ev['key']][$part]);
        // Remontée de capture non lue de cette partie : supprimée (elle décrivait le tableau effacé)
        $d['reports'] = array_values(array_filter(er2_map($d['reports'] ?? null), fn($r) => !(is_array($r) && !empty($r['cap']) && empty($r['read'])
            && ($r['ev'] ?? '') === $ev['key'] && ($r['part'] ?? '') === $part)));
        $ctx->log('group.reset', ['event' => $ev['key'], 'part' => $part, 'cleared' => $n, 'guests' => count($list)]);
        $rows = er2_group_rows($d, $ev, $part);
        return ['ok' => true, 'rows' => $rows, 'counts' => er2_group_counts($rows), 'cleared' => $n];
    }],

    // Officiers : une GdO, équipe par équipe (tableau des présences saisies, résultat, chef, captures déposées).
    // GdO commencées des 60 derniers jours ; sans 'event', la plus récente.
    'gdoTeams' => ['role' => 'officer', 'fn' => function ($db, ER2Ctx $ctx) {
        $from = date('Y-m-d', strtotime('-60 days'));
        $list = [];
        foreach (er2_events($db, $from, date('Y-m-d'), ['types' => ['g']]) as $e) {
            if ($e['date'] > date('Y-m-d') || ($e['date'] === date('Y-m-d') && $e['time'] !== '' && date('H:i') < $e['time'])) continue;
            $list[] = ['key' => $e['key'], 'date' => $e['date'], 'time' => $e['time'], 'label' => $e['label'], 'cancelled' => $e['cancelled']];
        }
        $list = array_reverse($list);
        $key = $ctx->in['event'] ?? null;
        if ($key !== null && $key !== '') $ev = $ctx->event('event');
        else { $ev = $list ? er2_event($db, $list[0]['key']) : null; if (!$ev) return ['events' => [], 'event' => null, 'teams' => []]; }
        if ($ev['type'] !== 'g') er2_fail(400, 'Choisis une GdO.');
        if (is_file(__DIR__ . '/../lib_captures.php')) require_once __DIR__ . '/../lib_captures.php';
        $caps = function_exists('er2_cap_list') ? er2_cap_list($db, $ev, $ctx->u) : [];
        $res = er2_map($db['results'][$ev['keys']['rk']] ?? null);
        $teams = [];
        require_once __DIR__ . '/../lib_activity.php';
        $leadersOf = [];
        foreach ($ev['parts'] as $p0) $leadersOf[$p0] = (string)(er2_part_leader($db, $ev, $p0) ?? '');
        $entries = er2_act_entries($ev['key'], $ev['date'], $leadersOf);
        foreach ($ev['parts'] as $part) {
            $team = er2_group_team($db, $ev, $part);
            $rows = er2_group_rows($db, $ev, $part);
            if (!$rows && $team === null) continue;
            $lid = er2_part_leader($db, $ev, $part);
            $bt = er2_battle_of($ev, $part);
            $r = $bt !== null ? er2_battle_result($db, $ev, $bt) : ($team !== null ? ($res[$team]['r'] ?? '') : ($res[$part]['r'] ?? ''));
            $real = ['oui' => 0, 'non' => 0, 'sans' => 0];
            foreach ($rows as $x) $real[$x['real'] === '' ? 'sans' : $x['real']]++;
            $teams[] = ['part' => $part, 'battle' => $bt, 'team' => $team, 'teamName' => $team !== null ? (string)($db['teams'][$team]['name'] ?? '') : '',
                'leader' => $lid ? (string)$db['members'][$lid]['n'] : '',
                'leaderId' => (string)($lid ?? ''),
                'chiefEntry' => ['n' => $entries[$part]['n'] ?? 0, 'last' => $entries[$part]['last'] ?? 0, 'who' => $entries[$part]['who'] ?? ''],
                'result' => in_array($r, ['gagne', 'perdu'], true) ? $r : '',
                'rows' => $rows, 'real' => $real, 'captures' => array_values(array_filter($caps, fn($c) => $c['part'] === $part))];
        }
        $roster = [];
        foreach ($db['members'] as $id => $m) if (!empty($m['a'])) $roster[] = ['id' => (string)$id, 'n' => (string)$m['n'], 'team' => (string)($m['team'] ?? '')];
        // À compléter : GdO passées (non annulées) dont une partie a des joueurs placés sans présence saisie
        $todo = [];
        foreach ($list as $e) {
            if ($e['cancelled']) continue;
            $ev2 = er2_event($db, $e['key']);
            if (!$ev2) continue;
            foreach ($ev2['parts'] as $p2) {
                $real2 = array_merge(er2_event_members($db, $ev2, $p2), er2_group_subs($db, $ev2, $p2));
                if (!$real2) continue;
                $miss = 0;
                foreach ($real2 as $id2) if ((string)(er2_map($db['presence'][$id2][$ev2['date']] ?? null)[$ev2['keys']['p']] ?? '') === '') $miss++;
                if (!$miss) continue;
                $t2 = er2_group_team($db, $ev2, $p2);
                $todo[] = ['event' => $ev2['key'], 'date' => $ev2['date'], 'label' => $ev2['label'], 'part' => $p2, 'team' => $t2,
                    'teamName' => $t2 !== null ? (string)($db['teams'][$t2]['name'] ?? '') : '', 'missing' => $miss, 'total' => count($real2)];
            }
        }
        usort($roster, fn($a, $b) => strcasecmp(er2_norm($a['n']), er2_norm($b['n'])));
        return ['events' => $list, 'event' => $ev['key'],
            'info' => ['key' => $ev['key'], 'label' => $ev['label'], 'date' => $ev['date'], 'time' => $ev['time'], 'cancelled' => $ev['cancelled']],
            'battles' => array_map(fn($b) => er2_battle_info($db, $ev, $b), er2_battles($ev)), 'round' => er2_battles($ev) ? er2_round($db, $ev) : null,
            'teams' => $teams, 'roster' => $roster, 'classes' => array_values(er2_classes()), 'todo' => $todo];
    }],

    // Officiers : identifie un pseudo non reconnu d'une capture. Soit un membre existant (le pseudo lu devient un alias :
    // les prochaines captures le reconnaîtront), soit un nouveau membre du clan (recrue récente). La ligne « non reconnu »
    // devient ce membre, avec les règles habituelles de présence (sa partie, une autre partie, ou nulle part).
    'captureResolve' => ['role' => 'officer', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $ev = $ctx->event('event');
        $part = $ctx->in['part'] ?? null;
        if (!is_string($part) || !in_array($part, $ev['parts'], true)) er2_fail(400, 'Partie invalide');
        $gid = $ctx->str('guest', 40);
        $list = er2_cap_guests($d, $ev, $part); $hit = null; $keep = [];
        foreach ($list as $g) if ($hit === null && ($g['id'] ?? '') === '' && 'x:' . (string)($g['n'] ?? '') === $gid) $hit = $g; else $keep[] = $g;
        if ($hit === null) er2_fail(404, 'Pseudo introuvable');
        $seen = (string)$hit['n'];
        if (($ctx->in['create'] ?? false) === true) {
            // Nouveau membre (recrue) : pseudo lu, classe choisie, équipe facultative
            $n = er2_core_name($d, $ctx->in['n'] ?? $seen);
            $c = $ctx->pick('c', er2_classes());
            $t = ($ctx->in['team'] ?? '') === '' ? '' : $ctx->team($ctx->in['team']);
            do { $d['seq']++; $id = 'm' . $d['seq']; } while (isset($d['members'][$id]));
            $d['members'][$id] = ['id' => $id, 'n' => $n, 'c' => $c, 'r' => '', 'a' => 1, 'team' => $t, 'pin' => '', 'discord' => '', 'discordId' => '', 'btag' => ''];
            er2_set_code($d, $id);
            $ctx->log('member.add', ['id' => $id, 'n' => $n, 'from' => 'capture']);
        } else {
            $m = $ctx->memberById($ctx->in['id'] ?? null);
            if (empty($m['a'])) er2_fail(400, 'Ce membre n\'est plus actif.');
            $id = (string)$m['id'];
        }
        // Base de connaissance : le pseudo lu devient un alias du membre s'il diffère de son pseudo
        if (!in_array(er2_cap_key($seen), er2_cap_mkeys($d['members'][$id]), true)) {
            $aka = array_values(array_filter(er2_map($d['members'][$id]['aka'] ?? null), 'is_string'));
            $aka[] = mb_substr($seen, 0, 32);
            $d['members'][$id]['aka'] = array_slice(array_values(array_unique($aka)), -10);
        }
        // La ligne « non reconnu » devient ce membre
        $date = $ev['date']; $pk = $ev['keys']['p'];
        $team = er2_group_team($d, $ev, $part); $owner = (string)($team ?? $part);
        $real = array_merge(er2_event_members($d, $ev, $part), er2_group_subs($d, $ev, $part));
        if (in_array($id, $real, true)) {
            $cell = er2_map($d['presence'][$id][$date] ?? null);
            $cell[$pk] = 'oui'; er2_cap_manual($cell, $pk);
            if (empty($cell['t'])) $cell['t'] = $owner;
            $d['presence'][$id][$date] = $cell;
        } elseif (isset(er2_battle_mates($d, $ev, $part)[$id])) {             // autre escouade de la même bataille : présent chez elle
            er2_cap_auto($d, $id, $date, $pk, 'oui', er2_cap_owner_of($d, $ev, $id));
        } elseif (!in_array($id, array_map(fn($g) => (string)($g['id'] ?? ''), $keep), true)) {
            $cell = er2_map($d['presence'][$id][$date] ?? null);
            $placed = er2_cap_placed($d, $ev, $id) !== null;
            $other = $placed || (isset($cell[$pk]) && (string)($cell['t'] ?? '') !== '' && (string)$cell['t'] !== $owner);
            $g = ['id' => $id, 'n' => (string)$d['members'][$id]['n'], 'by' => 'officiers', 'ts' => time(), 'own' => !$other];
            if ($placed) {
                $prev = er2_cap_prev($d, $id, $date, $pk);
                $g['auto'] = er2_cap_auto($d, $id, $date, $pk, 'oui', er2_cap_owner_of($d, $ev, $id));
                if ($g['auto']) $g['prev2'] = $prev;
            }
            if (!$other) {
                $g['prev'] = $cell[$pk] ?? null; $g['tset'] = empty($cell['t']);
                $cell[$pk] = 'oui'; if (empty($cell['t'])) $cell['t'] = $owner;
                $d['presence'][$id][$date] = $cell;
            }
            $keep[] = $g;
        }
        $d['capGuests'][$ev['key']][$part] = $keep;
        $ctx->log('capture.resolve', ['event' => $ev['key'], 'part' => $part, 'id' => $id, 'created' => ($ctx->in['create'] ?? false) === true]);
        return ['ok' => true, 'id' => $id, 'n' => (string)$d['members'][$id]['n']];
    }],

    // Message prêt à coller dans Discord, sans aucun pseudo
    'renfortText' => ['role' => 'lead', 'fn' => function ($db, ER2Ctx $ctx) {
        $ev = $ctx->event('event');
        $scope = er2_event_scope($db, $ev, $ctx->u);
        if (!$scope) er2_fail(403, 'accès refusé');
        $part = er2_group_part($ctx, $ev, $scope, true);
        $rows = er2_group_rows($db, $ev, $part);
        $ok = count(array_filter($rows, fn($r) => $r['ann'] !== 'non'));
        $bt = er2_battle_of($ev, $part);
        $n = max(1, ($bt !== null ? 8 : (int)$ev['layout']['max']) - $ok);
        $where = $part === 'T' ? 'le groupe' : ($bt !== null ? "l'équipe $part (bataille $bt)" : "la partie $part");
        $text = "Renfort demandé : il manque $n joueur" . ($n > 1 ? 's' : '') . " dans $where de {$ev['label']} (" . er2_group_when($ev) . ").\n"
            . "Si tu es disponible, signale-toi à un officier.";
        return ['text' => $text, 'missing' => $n];
    }],
];
