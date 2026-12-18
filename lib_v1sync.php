<?php
defined('ER2') || exit;
// Eternal Reapers V2 — reprise des données de la V1 (Paramètres › Reprise des données de la V1).
// La V1 est seulement LUE (../eternalreapers/data/*.json). Rien d'existant en V2 n'est écrasé : ce qui diffère est listé.
// Seule exception : une résonance jamais saisie en V2 (encore la valeur d'origine de la liste V1) prend la valeur plus
// récente de la V1 ; l'aperçu les liste une à une (reso : ancienne → nouvelle) avant l'import.
// er2_v1s_plan est pure (aucune écriture) : l'aperçu et l'import calculent le même plan, l'import le recalcule sous le verrou.

/** Données de la V1, ou null si la V1 est absente. */
function er2_v1s_source(): ?array {
    $roster = er2_v1_roster();
    if (!is_array($roster) || !is_array($roster['teams'] ?? null)) return null;
    return ['roster' => $roster, 'presence' => er2_map(er2_v1_json('presence')),
        'results' => er2_map(er2_v1_json('results')), 'notes' => er2_map(er2_v1_json('notes'))];
}

/** Formes normalisées des noms d'un membre (V1 : n, k, o ; V2 : en plus login et alias). */
function er2_v1s_names(array $m, bool $v2): array {
    $l = [$m['n'] ?? '', $m['k'] ?? '', $m['o'] ?? ''];
    if ($v2) {
        $l[] = $m['login'] ?? '';
        foreach (er2_map($m['aka'] ?? null) as $a) $l[] = $a;
    }
    $out = [];
    foreach ($l as $x) if (is_string($x) && ($x = er2_norm($x)) !== '') $out[$x] = 1;
    return array_keys($out);
}

/**
 * Identifiants des membres créés dans la V2 (ajout officier, reroll, capture…) d'après le journal member.add.
 * Le journal est circulaire : un identifiant sorti du journal redevient un « renommage probable » (conflit, jamais de doublon).
 */
function er2_v1s_v2made(): array {
    $ids = [];
    foreach (er2_log_read(ER2_LOG_MAX, 'member.add') as $e) {
        $x = er2_map($e['data'] ?? null);
        if (is_string($x['id'] ?? null) && ($x['from'] ?? '') !== 'V1') $ids[] = $x['id'];
    }
    return $ids;
}

function er2_v1s_date($d): bool {
    return is_string($d) && preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $d, $x) && checkdate((int)$x[2], (int)$x[3], (int)$x[1]) && $d >= ER2_WAR_START;
}
/** « 26/11 » */
function er2_v1s_dm(string $date): string { return substr($date, 8, 2) . '/' . substr($date, 5, 2); }
/** Une absence saisie en V2 couvre-t-elle cette date ? (elle vaut déjà annonce) */
function er2_v1s_absent(array $d, string $id, string $date): bool { return er2_absence_on($d, $id, $date) !== null; }
function er2_v1s_str($v, int $max): string {
    $v = is_scalar($v) ? trim(preg_replace('/[\x00-\x1f\x7f]/u', '', (string)$v) ?? '') : '';
    return mb_substr($v, 0, $max);
}

/**
 * Plan de reprise : ce qui sera ajouté en V2, et ce qui ne le sera pas (avec la raison).
 * Membres : même identifiant ET même nom normalisé (V1 n/k/o contre V2 n/login/k/o/alias), sinon un seul membre V2
 * de même nom (anciens compris) ; plusieurs → conflit ; aucun → nouveau membre (identifiant neuf « m<seq> »).
 * Exception prudente : un identifiant présent en V2 sous un autre nom est un renommage probable, listé en conflit
 * (jamais de doublon créé), sauf si ce membre V2 est rattaché à un autre membre V1 ou a été créé dans la V2 ($v2made).
 * $v2made : identifiants créés dans la V2 (journal member.add sans from « V1 »), voir er2_v1s_v2made().
 */
function er2_v1s_plan(array $d, array $src, array $v2made = []): array {
    $v2made = array_flip(array_map('strval', $v2made));
    $orphan = [];
    $V2 = er2_map($d['members'] ?? null);
    $teams = er2_map($d['teams'] ?? null);
    $lay = er2_layout('g', er2_map($d['settings'] ?? null));
    $cap = $lay['id'] === '12' ? (int)$lay['max'] : 10;       // une partie compte 10 joueurs au plus
    $plan = ['matched' => [], 'create' => [], 'conflicts' => [], 'diffs' => [], 'skipped' => [],
        'presence' => [], 'avail' => [], 'results' => [], 'notes' => [], 'reso' => []];
    $skip = function (string $label, string $why, int $n = 1) use (&$plan) {
        $k = $label . '|' . $why;
        if (!isset($plan['skipped'][$k])) $plan['skipped'][$k] = ['label' => $label, 'why' => $why, 'count' => 0];
        $plan['skipped'][$k]['count'] += $n;
    };

    // ---- membres de la V1 (équipes puis liste sans équipe) ----
    $V1 = [];
    foreach ($src['roster']['teams'] as $t => $team) {
        foreach (er2_map($team['m'] ?? null) as $m) if (is_array($m) && is_string($m['id'] ?? null)) $V1[$m['id']] = $m + ['team' => (string)$t];
    }
    foreach (er2_map($src['roster']['pool'] ?? null) as $m) if (is_array($m) && is_string($m['id'] ?? null)) $V1[$m['id']] = $m + ['team' => ''];

    $names2 = [];
    foreach ($V2 as $id => $m) if (is_array($m)) $names2[$id] = er2_v1s_names($m, true);

    // 1. même identifiant et même nom
    $map = [];                    // id V1 → id V2
    $claimed = [];                // id V2 → id V1
    foreach ($V1 as $id => $m) {
        $id = (string)$id;
        if (isset($names2[$id]) && array_intersect(er2_v1s_names($m, false), $names2[$id])) {
            $map[$id] = $id; $claimed[$id] = $id;
            $plan['matched'][] = ['v1' => $id, 'v1n' => (string)$m['n'], 'id' => $id, 'n' => (string)$V2[$id]['n'], 'how' => 'id'];
        }
    }
    // 2. nom unique parmi les membres V2 non rattachés
    $byName = [];                 // id V2 → [id V1…] (deux membres V1 sur un même V2 : conflit)
    $pending = [];
    foreach ($V1 as $id => $m) {
        $id = (string)$id;
        if (isset($map[$id])) continue;
        $mine = er2_v1s_names($m, false);
        $cands = [];
        foreach ($names2 as $id2 => $ns) if (!isset($claimed[$id2]) && array_intersect($mine, $ns)) $cands[] = (string)$id2;
        if (count($cands) > 1) {
            $plan['conflicts'][] = ['kind' => 'member', 'v1' => $id, 'n' => (string)$m['n'],
                'why' => 'plusieurs membres V2 portent ce nom : ' . implode(', ', array_map(fn($x) => $V2[$x]['n'], $cands))];
            $map[$id] = null;
        } elseif ($cands) {
            $byName[$cands[0]][] = $id;
            $pending[$id] = $cands[0];
        } elseif (isset($V2[$id])) {
            $orphan[] = $id;      // même identifiant, autre nom : tranché après le rattachement par nom
        }
    }
    foreach ($pending as $id => $id2) {
        if (count($byName[$id2]) > 1) {
            $plan['conflicts'][] = ['kind' => 'member', 'v1' => $id, 'n' => (string)$V1[$id]['n'],
                'why' => 'plusieurs membres V1 correspondent à « ' . $V2[$id2]['n'] . ' » en V2'];
            $map[$id] = null;
            continue;
        }
        $map[$id] = $id2;
        $plan['matched'][] = ['v1' => $id, 'v1n' => (string)$V1[$id]['n'], 'id' => $id2, 'n' => (string)$V2[$id2]['n'], 'how' => 'name'];
    }
    // Même identifiant en V2 sous un autre nom : renommage probable (dans la V1 ou dans la V2, la V2 n'ajoute pas
    // d'alias au renommage), sauf si ce membre V2 est à coup sûr quelqu'un d'autre : rattaché par son nom à un autre
    // membre V1, ou créé dans la V2 (journal member.add hors V1), les deux applis ayant continué la même suite m<n>.
    $taken = [];
    foreach ($plan['matched'] as $x) $taken[$x['id']] = 1;
    foreach ($orphan as $id) {
        if (isset($taken[$id]) || isset($v2made[$id])) continue;   // nouveau membre (étape 3)
        $plan['conflicts'][] = ['kind' => 'member', 'v1' => $id, 'n' => (string)$V1[$id]['n'],
            'why' => 'même identifiant que « ' . $V2[$id]['n'] . ' » en V2 sous un autre nom : renommage probable. Si c\'est la même personne, ajoute « '
                . $V1[$id]['n'] . ' » en alias dans sa fiche ; sinon, ajoute « ' . $V1[$id]['n'] . ' » comme membre en V2. La prochaine analyse le rattachera.'];
        $map[$id] = null;
    }
    // 3. nouveaux membres (comme un ajout par un officier ; un ancien de la V1 arrive en ancien)
    $room = [];
    foreach ($V2 as $m) if (is_array($m) && !empty($m['a']) && ($m['team'] ?? '') !== '') $room[$m['team']] = ($room[$m['team']] ?? 0) + 1;
    $newNames = [];
    foreach ($V2 as $m) if (is_array($m) && !empty($m['a'])) $newNames[er2_norm($m['n'] ?? '')] = 1;
    foreach ($V1 as $id => $m) {
        $id = (string)$id;
        if (array_key_exists($id, $map)) continue;
        $n = er2_v1s_str($m['n'] ?? '', 30);
        $c = (string)($m['c'] ?? '');
        $why = '';
        if ($n === '' || er2_norm($n) === '' || er2_norm($n) === 'admin') $why = 'pseudo inutilisable en V2';
        elseif (isset($newNames[er2_norm($n)])) $why = 'pseudo déjà pris en V2';
        elseif (!in_array($c, er2_classes(), true)) $why = 'classe inconnue';
        if ($why) {
            $plan['conflicts'][] = ['kind' => 'member', 'v1' => $id, 'n' => (string)($m['n'] ?? ''), 'why' => $why];
            $map[$id] = null;
            continue;
        }
        $active = !empty($m['a']);
        $team = ''; $note = '';
        $want = $active ? $m['team'] : '';
        if ($want !== '') {
            if (!isset($teams[$want])) $note = "équipe $want inconnue en V2 : sans équipe";
            elseif (($room[$want] ?? 0) >= $cap) $note = "équipe $want complète ($cap) : sans équipe";
            else { $team = $want; $room[$want] = ($room[$want] ?? 0) + 1; }
        }
        $reso = er2_v1s_str(($src['presence'][$id]['r'] ?? '') !== '' ? $src['presence'][$id]['r'] : ($m['r'] ?? ''), 12);
        $new = ['v1' => $id, 'n' => $n, 'c' => $c, 'r' => $reso, 'a' => $active ? 1 : 0, 'team' => $team, 'note' => $note];
        foreach (['o', 'k'] as $k) if (is_string($m[$k] ?? null) && $m[$k] !== '') $new[$k] = er2_v1s_str($m[$k], 30);
        if (!$active) {
            if (preg_match('/^\d{4}-\d{2}-\d{2}$/', (string)($m['x'] ?? ''))) $new['x'] = (string)$m['x'];
            $lt = (string)($m['lt'] ?? $m['team']);
            if ($lt !== '' && isset($teams[$lt])) $new['lt'] = $lt;
        }
        if ($active) $newNames[er2_norm($n)] = 1;
        $plan['create'][] = $new;
        $map[$id] = 'new:' . $id;
    }

    // ---- différences de fiche gardées comme en V2 ----
    foreach ($plan['matched'] as $x) {
        $a = $V1[$x['v1']]; $b = $V2[$x['id']];
        $diff = function ($field, $v1, $v2) use (&$plan, $x) {
            $plan['diffs'][] = ['v1' => $x['v1'], 'id' => $x['id'], 'n' => $x['n'], 'field' => $field, 'v1val' => (string)$v1, 'v2val' => (string)$v2];
        };
        if ((string)$a['n'] !== (string)$b['n']) $diff('pseudo', $a['n'], $b['n']);
        if ((string)($a['c'] ?? '') !== (string)($b['c'] ?? '')) $diff('classe', $a['c'] ?? '', $b['c'] ?? '');
        if (!empty($a['a']) !== !empty($b['a'])) $diff('présence au clan', !empty($a['a']) ? 'membre' : 'ancien', !empty($b['a']) ? 'membre' : 'ancien');
        elseif (!empty($a['a']) && (string)$a['team'] !== (string)($b['team'] ?? '')) $diff('équipe', $a['team'] ?: 'sans équipe', ($b['team'] ?? '') ?: 'sans équipe');
        // Résonance : celle de la présence V1 l'emporte sur la liste V1 (comme à l'écran V1)
        $r1 = er2_v1s_str(($src['presence'][$x['v1']]['r'] ?? '') !== '' ? $src['presence'][$x['v1']]['r'] : ($a['r'] ?? ''), 12);
        $r2 = (string)($b['r'] ?? '');
        if ($r1 === '' || $r1 === $r2) continue;
        // Reprise seulement si la V2 n'a rien de propre : vide, ou encore la valeur de la liste V1 d'origine, et jamais saisie en V2
        if (empty($b['rSet']) && ($r2 === '' || $r2 === er2_v1s_str($a['r'] ?? '', 12))) $plan['reso'][] = ['v1' => $x['v1'], 'id' => $x['id'], 'n' => $x['n'], 'r' => $r1, 'old' => $r2];
        else $diff('résonance', $r1, $r2);
    }
    foreach ($src['roster']['teams'] as $t => $team) {
        $t = (string)$t;
        if (!isset($teams[$t])) { $skip("Équipe $t", 'inconnue en V2'); continue; }
        $l1 = $team['leader'] ?? null;
        if (!is_string($l1) || $l1 === '') continue;
        $l1v2 = $map[$l1] ?? null;
        if ($l1v2 !== null && $l1v2 !== ($teams[$t]['leader'] ?? null)) {
            $plan['diffs'][] = ['v1' => $l1, 'id' => (string)($teams[$t]['leader'] ?? ''), 'n' => "Équipe $t", 'field' => 'chef d\'équipe',
                'v1val' => (string)($V1[$l1]['n'] ?? $l1), 'v2val' => er2_leader_name($d, $t) ?: 'aucun'];
        }
    }

    // ---- présences datées : p (GdO), v (Veillée / Rite), t (équipe du moment), jamais par-dessus une valeur V2 ----
    // Réponses de la semaine (j jeudi, s samedi, v Veillée) : sans date dans la V1 et jamais remises à zéro. Elles sont
    // rattachées à la dernière semaine notée dans la V1 seulement (celle pour laquelle les officiers ont relevé les
    // présences), et seulement à la date où la présence du membre est notée : sinon ses absences de cette semaine
    // compteraient comme non prévenues en V2 (badge « Toujours là », fiche Statistiques).
    $last = '';
    foreach ($src['presence'] as $row) if (is_array($row)) foreach (er2_map($row['d'] ?? null) as $date => $e) {
        if (is_array($e) && er2_v1s_date((string)$date) && (string)$date > $last) $last = (string)$date;
    }
    $thu = $sat = '';
    if ($last !== '') {
        $dow = (int)(new DateTime($last))->format('N');
        $thu = (new DateTime($last))->modify(($dow >= 4 ? '-' : '+') . abs($dow - 4) . ' days')->format('Y-m-d');
        $sat = (new DateTime($thu))->modify('+2 days')->format('Y-m-d');
    }
    $weekly = 0; $weeklyUsed = 0;
    foreach ($src['presence'] as $id => $row) {
        $id = (string)$id;
        if (!is_array($row)) continue;
        foreach (['j', 's', 'v'] as $k) if (is_string($row[$k] ?? null) && $row[$k] !== '') $weekly++;
        $dated = er2_map($row['d'] ?? null);
        $nv = 0;
        foreach ($dated as $e) foreach (['p', 'v'] as $k) if (is_string($e[$k] ?? null) && $e[$k] !== '') $nv++;
        if (!isset($V1[$id])) { if ($nv || ($row['r'] ?? '') !== '') $skip("Présences de « $id »", 'identifiant absent de la liste V1', max(1, $nv)); continue; }
        $to = $map[$id] ?? null;
        if ($to === null) { if ($nv) $skip('Présences de « ' . $V1[$id]['n'] . ' »', 'membre non rattaché (voir les conflits)', $nv); continue; }
        foreach ($dated as $date => $e) {
            $date = (string)$date;
            if (!is_array($e)) continue;
            if (!er2_v1s_date($date)) { $skip("Présences du $date", 'date invalide ou avant le début des guerres', $nv ? 1 : 0); continue; }
            $cell = strpos($to, 'new:') === 0 ? [] : er2_map($d['presence'][$to][$date] ?? null);
            $write = false;
            foreach ($e as $k => $v) {
                $k = (string)$k;
                if ($k === 't') continue;
                if ($k !== 'p' && $k !== 'v') { $skip("Clé « $k » des présences", 'inconnue de la V2 (ancienne version de la V1)'); continue; }
                if (!is_string($v) || $v === '') continue;
                if ($v !== 'oui' && $v !== 'non') { $skip('Présence « ' . $v . ' »', 'valeur inconnue'); continue; }
                $cur = (string)($cell[$k] ?? '');
                if ($cur === $v) { $write = true; continue; }
                if ($cur !== '') {
                    $plan['conflicts'][] = ['kind' => 'presence', 'v1' => $id, 'n' => (string)$V1[$id]['n'], 'date' => $date,
                        'why' => ($k === 'p' ? 'GdO' : 'Veillée / Rite') . " : V1 « $v », V2 « $cur » (gardé)"];
                    continue;
                }
                $plan['presence'][] = ['v1' => $id, 'to' => $to, 'date' => $date, 'k' => $k, 'v' => $v];
                $write = true;
            }
            $t = is_string($e['t'] ?? null) ? $e['t'] : '';
            $curT = (string)($cell['t'] ?? '');
            if ($t !== '' && isset($teams[$t]) && $curT === '' && ($write || isset($cell['p']) || isset($cell['v']))) {
                $plan['presence'][] = ['v1' => $id, 'to' => $to, 'date' => $date, 'k' => 't', 'v' => $t];
            }
        }
        // réponses de la semaine → annonces V2 (avail[id][date].g / .r), seulement là où la V2 n'a rien
        $want = [];
        foreach (['j' => $thu, 's' => $sat] as $k => $date) {
            if ($date !== '' && in_array($dated[$date]['p'] ?? null, ['oui', 'non'], true)) $want[] = [$k, $date, 'g'];
        }
        foreach ([$thu, $sat] as $date) {
            if ($date !== '' && in_array($dated[$date]['v'] ?? null, ['oui', 'non'], true)) $want[] = ['v', $date, 'r'];
        }
        foreach ($want as [$k, $date, $slot]) {
            $v = $row[$k] ?? null;
            if (!in_array($v, ['oui', 'non', 'pas_sur'], true)) continue;
            $weeklyUsed++;
            $isNew = strpos($to, 'new:') === 0;
            if (!$isNew && (string)($d['avail'][$to][$date][$slot] ?? '') !== '') { $skip('Réponses de la semaine V1', 'réponse déjà donnée en V2 (gardée)'); continue; }
            if (!$isNew && er2_v1s_absent($d, $to, $date)) { $skip('Réponses de la semaine V1', 'absence déjà saisie en V2 (gardée)'); continue; }
            $plan['avail'][] = ['v1' => $id, 'to' => $to, 'date' => $date, 'k' => $slot, 'v' => $v, 'from' => $k];
        }
    }
    if ($weekly > $weeklyUsed) $skip('Réponses de la semaine V1 (jeudi, samedi, Veillée)', 'sans date dans la V1 et jamais remises à zéro : reprises seulement pour la dernière semaine notée dans la V1'
        . ($thu !== '' ? ' (' . er2_v1s_dm($thu) . ' et ' . er2_v1s_dm($sat) . ')' : '') . ', là où la présence du membre est notée', $weekly - $weeklyUsed);

    // ---- résultats : par date et équipe, s'ils manquent en V2 ; chef = son pseudo V2 s'il est rattaché ----
    $nameMap = [];
    foreach ($V1 as $id => $m) if (($map[$id] ?? null) !== null && strpos($map[$id], 'new:') !== 0) $nameMap[(string)$m['n']] = (string)$V2[$map[$id]]['n'];
    foreach ($src['results'] as $date => $list) {
        $date = (string)$date;
        if (!is_array($list)) continue;
        if (!er2_v1s_date($date)) { $skip("Résultats du $date", 'date invalide ou avant le début des guerres', count($list)); continue; }
        // 25v25 : un résultat par bataille, saisi en V2 ; ceux de la V1 (par équipe) ne s'y appliquent pas
        if ($date >= ER2_GDO25_START && er2_is_gdo($date)) { $skip("Résultats du $date", 'GdO en 25 contre 25 : résultats par bataille, à saisir ici', count($list)); continue; }
        foreach ($list as $t => $res) {
            $t = (string)$t;
            $r = is_array($res) ? (string)($res['r'] ?? '') : '';
            if ($r !== 'gagne' && $r !== 'perdu') continue;
            if (!isset($teams[$t])) { $skip("Résultat $t du $date", 'équipe inconnue en V2'); continue; }
            $cur = $d['results'][$date][$t] ?? null;
            if (is_array($cur)) {
                if ((string)($cur['r'] ?? '') !== $r) $plan['conflicts'][] = ['kind' => 'result', 'date' => $date, 'n' => "Équipe $t",
                    'why' => "V1 « $r », V2 « " . ($cur['r'] ?? '') . ' » (gardé)'];
                continue;
            }
            $c = er2_v1s_str($res['c'] ?? '', 30);
            $op = ['date' => $date, 't' => $t, 'r' => $r];
            if ($c !== '') $op['c'] = $nameMap[$c] ?? $c;
            $plan['results'][] = $op;
        }
    }

    // ---- commentaires : adversaire et note, seulement s'ils sont vides en V2 ----
    foreach ($src['notes'] as $date => $row) {
        $date = (string)$date;
        if (!is_array($row)) continue;
        if (!er2_v1s_date($date)) { $skip("Commentaire du $date", 'date invalide ou avant le début des guerres'); continue; }
        foreach (['clan' => 60, 'note' => 2000] as $k => $max) {
            $raw = is_string($row[$k] ?? null) ? $row[$k] : '';
            // le commentaire garde ses retours à la ligne
            $v = mb_substr(trim(preg_replace($k === 'note' ? '/[\x00-\x09\x0b-\x1f\x7f]/u' : '/[\x00-\x1f\x7f]/u', '', $raw) ?? ''), 0, $max);
            if ($v === '') continue;
            $cur = trim((string)($d['notes'][$date][$k] ?? ''));
            if ($cur === $v) continue;
            if ($cur !== '') {
                $plan['conflicts'][] = ['kind' => 'note', 'date' => $date, 'n' => $k === 'clan' ? 'Adversaire' : 'Commentaire',
                    'why' => 'V1 « ' . mb_substr($v, 0, 60) . ' », V2 « ' . mb_substr($cur, 0, 60) . ' » (gardé)'];
                continue;
            }
            $plan['notes'][] = ['date' => $date, 'k' => $k, 'v' => $v];
        }
    }
    $plan['skipped'] = array_values(array_filter($plan['skipped'], fn($s) => $s['count'] > 0));
    return $plan;
}

/** Nombres du plan (présences : seulement GdO et Veillée, l'équipe du moment ne compte pas). */
function er2_v1s_counts(array $plan): array {
    return ['matched' => count($plan['matched']), 'created' => count($plan['create']),
        'presence' => count(array_filter($plan['presence'], fn($o) => $o['k'] !== 't')), 'avail' => count($plan['avail']),
        'results' => count($plan['results']), 'notes' => count($plan['notes']), 'reso' => count($plan['reso']),
        'conflicts' => count($plan['conflicts']), 'diffs' => count($plan['diffs']),
        'skipped' => array_sum(array_column($plan['skipped'], 'count'))];
}
/** Total de ce qui sera écrit. */
function er2_v1s_total(array $c): int { return $c['created'] + $c['presence'] + $c['avail'] + $c['results'] + $c['notes'] + $c['reso']; }
/** Empreinte de ce qui sera écrit : l'import refuse si elle a changé depuis l'aperçu. */
function er2_v1s_sig(array $plan): string {
    return substr(sha1(json_encode([$plan['create'], $plan['presence'], $plan['avail'], $plan['results'], $plan['notes'], $plan['reso']], JSON_UNESCAPED_UNICODE)), 0, 16);
}

/** Vue de l'aperçu (lecture seule). */
function er2_v1s_view(array $plan): array {
    $c = er2_v1s_counts($plan);
    $byDate = [];
    foreach ($plan['presence'] as $o) if ($o['k'] !== 't') {
        $byDate[$o['date']] = $byDate[$o['date']] ?? ['date' => $o['date'], 'p' => 0, 'v' => 0];
        $byDate[$o['date']][$o['k']]++;
    }
    ksort($byDate);
    $ann = [];
    foreach ($plan['avail'] as $o) {
        $ann[$o['date']] = $ann[$o['date']] ?? ['date' => $o['date'], 'g' => 0, 'r' => 0, 'non' => 0];
        $ann[$o['date']][$o['k']]++;
        if ($o['v'] === 'non') $ann[$o['date']]['non']++;
    }
    ksort($ann);
    return ['available' => true, 'counts' => $c, 'total' => er2_v1s_total($c), 'sig' => er2_v1s_sig($plan),
        'newMembers' => array_map(fn($m) => array_intersect_key($m, array_flip(['v1', 'n', 'c', 'r', 'a', 'team', 'note'])), $plan['create']),
        'byName' => array_values(array_filter($plan['matched'], fn($m) => $m['how'] === 'name')),
        'conflicts' => $plan['conflicts'], 'diffs' => $plan['diffs'], 'skipped' => $plan['skipped'],
        'presenceByDate' => array_values($byDate), 'availByDate' => array_values($ann), 'results' => $plan['results'], 'notes' => $plan['notes'], 'reso' => $plan['reso']];
}

/** Applique un plan calculé sur $d (sous le verrou). Renvoie les nombres écrits et les nouveaux membres [id, n]. */
function er2_v1s_apply(array &$d, array $plan): array {
    $map = [];
    foreach ($plan['matched'] as $m) $map[$m['v1']] = $m['id'];
    $added = [];
    foreach ($plan['create'] as $m) {
        do { $d['seq'] = (int)($d['seq'] ?? 0) + 1; $id = 'm' . $d['seq']; } while (isset($d['members'][$id]));
        $row = ['id' => $id, 'n' => $m['n'], 'c' => $m['c'], 'r' => $m['r'], 'a' => $m['a'], 'team' => $m['team'],
            'pin' => '', 'discord' => '', 'discordId' => '', 'btag' => ''];
        foreach (['o', 'k', 'x', 'lt'] as $k) if (isset($m[$k])) $row[$k] = $m[$k];
        $d['members'][$id] = $row;
        if ($m['a']) er2_set_code($d, $id);
        $map[$m['v1']] = $id;
        $added[] = ['id' => $id, 'n' => $m['n']];
    }
    foreach ($plan['reso'] as $o) $d['members'][$o['id']]['r'] = $o['r'];
    if (!is_array($d['presence'] ?? null)) $d['presence'] = [];
    foreach ($plan['presence'] as $o) {
        $to = $map[$o['v1']] ?? null;
        if ($to === null || !isset($d['members'][$to])) continue;
        $d['presence'][$to][$o['date']][$o['k']] = $o['v'];
    }
    // annonces : horodatées au début du jour de la guerre (réponses données avant elle), sans écraser la V2
    if (!is_array($d['avail'] ?? null)) $d['avail'] = [];
    foreach ($plan['avail'] as $o) {
        $to = $map[$o['v1']] ?? null;
        if ($to === null || !isset($d['members'][$to]) || (string)($d['avail'][$to][$o['date']][$o['k']] ?? '') !== '') continue;
        $ts = (int)strtotime($o['date'] . ' 00:00:00');
        $cell = er2_map($d['avail'][$to][$o['date']] ?? null);
        $cell[$o['k']] = $o['v'];
        $tk = er2_map($cell['tk'] ?? null);
        $tk[$o['k']] = (float)$ts;
        $cell['tk'] = $tk;
        $cell['ts'] = max((int)($cell['ts'] ?? 0), $ts);
        $d['avail'][$to][$o['date']] = $cell;
    }
    if (!is_array($d['results'] ?? null)) $d['results'] = [];
    foreach ($plan['results'] as $o) $d['results'][$o['date']][$o['t']] = array_intersect_key($o, ['r' => 1, 'c' => 1]);
    if (!is_array($d['notes'] ?? null)) $d['notes'] = [];
    foreach ($plan['notes'] as $o) $d['notes'][$o['date']][$o['k']] = $o['v'];
    return ['counts' => er2_v1s_counts($plan), 'added' => $added];
}

/** Import d'un plan sous le verrou : sauvegarde de db.php, écriture, journal. Renvoie les nombres du plan et le total écrit. */
function er2_v1s_import(array &$d, ER2Ctx $ctx, array $plan): array {
    $c = er2_v1s_counts($plan);
    $total = er2_v1s_total($c);
    if ($total > 0) {
        er2_backup('import-v1');
        $res = er2_v1s_apply($d, $plan);
        foreach ($res['added'] as $m) $ctx->log('member.add', ['id' => $m['id'], 'n' => $m['n'], 'from' => 'V1']);
        $ctx->log('import.history', ['members' => $c['created'], 'presence' => $c['presence'], 'avail' => $c['avail'], 'results' => $c['results'],
            'notes' => $c['notes'], 'reso' => $c['reso'], 'conflicts' => $c['conflicts']]);
    }
    return ['counts' => $c, 'total' => $total];
}
