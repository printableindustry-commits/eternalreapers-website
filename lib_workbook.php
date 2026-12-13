<?php
defined('ER2') || exit;
// Eternal Reapers V2 — reprise du classeur Excel (Paramètres › Import / export Excel). Officiers seulement.
// Le paquet JSON (format er2-workbook-1, préparé hors ligne) dépasse la taille d'une requête : le navigateur l'envoie par
// morceaux, rangés dans data/workbook-stage.php (même protection que db.php : jamais servi), puis recollés et vérifiés (SHA-256).
// er2_wb_plan est pure (aucune écriture) : l'aperçu et l'import calculent le même plan, l'import le recalcule sous le verrou.
// Rien de ce qui est déjà renseigné en V2 n'est remplacé : les écarts sont listés. Aucune remarque libre n'est importée.

const ER2_WB_FORMAT = 'er2-workbook-1';
const ER2_WB_STAGE = 'workbook-stage';
const ER2_WB_CHUNK = 49152;          // 48 Ko par morceau
const ER2_WB_PARTS = 40;             // 1,9 Mo au plus
const ER2_WB_OFLAGS = ['surveiller', 'degager', 'virer'];
const ER2_WB_LABELS = ['g' => ['GdO'], 'r' => ['Veillée', 'Rite'], 'tw' => ['Guerre des tours']];
const ER2_WB_SAMPLE = 300;           // lignes renvoyées par liste dans l'aperçu
const ER2_WB_ALLY_MAX = 500;         // comme ER2_ALLY_MAX (lot D)

/* ---------- petites aides ---------- */

/** Texte d'une ligne, sans caractère de contrôle, borné. */
function er2_wb_str($v, int $max): string {
    $v = is_string($v) || is_int($v) || is_float($v) ? trim(preg_replace('/[\x00-\x1f\x7f]/u', '', (string)$v) ?? '') : '';
    return mb_substr($v, 0, $max);
}
/** Date AAAA-MM-JJ valide, sinon ''. */
function er2_wb_day($v): string {
    return is_string($v) && preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $v, $x) && checkdate((int)$x[2], (int)$x[3], (int)$x[1]) ? $v : '';
}
/** Entier dans [min, max], sinon null. */
function er2_wb_int($v, int $min, int $max): ?int {
    if (is_float($v) && floor($v) === $v) $v = (int)$v;
    if (is_string($v) && preg_match('/^\d{1,6}$/', $v)) $v = (int)$v;
    return is_int($v) && $v >= $min && $v <= $max ? $v : null;
}
/** Formes normalisées des noms d'un membre V2 : pseudo, ancien pseudo, pseudo court, alias. */
function er2_wb_names(array $m): array {
    $l = [$m['n'] ?? '', $m['o'] ?? '', $m['k'] ?? ''];
    foreach (er2_map($m['aka'] ?? null) as $a) $l[] = $a;
    $out = [];
    foreach ($l as $x) if (is_string($x) && ($x = er2_norm($x)) !== '') $out[$x] = 1;
    return array_keys($out);
}
/** Historique Ombre nettoyé : [{d, om, omp, src}], une entrée par date. */
function er2_wb_omh($list, string $src): array {
    $out = [];
    foreach (er2_map($list) as $e) {
        if (!is_array($e) || ($d = er2_wb_day($e['d'] ?? null)) === '' || isset($out[$d])) continue;
        $om = er2_wb_int($e['om'] ?? null, 0, 32);
        if ($om === null) continue;
        $out[$d] = ['d' => $d, 'om' => $om, 'omp' => er2_wb_int($e['omp'] ?? null, 0, 99999), 'src' => $src];
    }
    ksort($out);
    return array_values($out);
}
/** Champs d'une ligne membre du classeur, seulement ceux qui sont renseignés (une case vide n'est jamais « absent »). */
function er2_wb_fields(array $pm): array {
    $f = [];
    if (($t = er2_wb_str($pm['team'] ?? '', 12)) !== '') $f['team'] = $t;
    if (is_string($pm['c'] ?? null) && $pm['c'] !== '') $f['c'] = $pm['c'];
    if (($r = er2_wb_str($pm['r'] ?? '', 12)) !== '') $f['r'] = $r;
    foreach (['since', 'x'] as $k) if (($v = er2_wb_day($pm[$k] ?? null)) !== '') $f[$k] = $v;
    if (($om = er2_wb_int($pm['om'] ?? null, 1, 32)) !== null) $f['om'] = $om;
    if (($omp = er2_wb_int($pm['omp'] ?? null, 0, 99999)) !== null) $f['omp'] = $omp;
    if (($t = er2_wb_str($pm['tdg'] ?? '', 40)) !== '') $f['tdg'] = $t;
    $l = $pm['loan'] ?? null;
    if (is_array($l) && ($c = er2_wb_str($l['clan'] ?? '', 40)) !== '') {
        $f['loan'] = ['clan' => $c, 'from' => er2_wb_day($l['from'] ?? null), 'to' => er2_wb_day($l['to'] ?? null)];
    }
    if (in_array($pm['oflag'] ?? '', ER2_WB_OFLAGS, true)) $f['oflag'] = $pm['oflag'];
    return $f;
}
/** Valeur lisible d'un champ (aperçu). */
function er2_wb_show(string $k, $v): string {
    if ($k === 'loan' && is_array($v)) return trim($v['clan'] . ($v['from'] !== '' ? ' du ' . $v['from'] : '') . ($v['to'] !== '' ? ' au ' . $v['to'] : ''));
    if (is_array($v)) return json_encode($v, JSON_UNESCAPED_UNICODE);
    return (string)$v;
}
/** Case V2 vide pour ce champ ? */
function er2_wb_empty(array $m, string $k): bool {
    $v = $m[$k] ?? null;
    if ($k === 'om') return !is_int($v) || $v < 1;
    if ($k === 'omp') return !is_int($v);
    if ($k === 'loan') return !is_array($v) || (string)($v['clan'] ?? '') === '';
    return $v === null || $v === '';
}

/* ---------- fichier de travail (envoi par morceaux) ---------- */

/**
 * Range le morceau i (0..n-1) d'un paquet d'empreinte sha. Les morceaux arrivent dans l'ordre ; un renvoi du même
 * morceau (nouvel essai) remplace le précédent. Au dernier, le paquet est recollé, vérifié puis gardé décodé.
 */
function er2_wb_stage(int $i, int $n, string $chunk, string $sha): array {
    $res = er2_update(ER2_WB_STAGE, function (&$s) use ($i, $n, $chunk, $sha) {
        // Dernier morceau renvoyé alors que le paquet est déjà recollé (réponse perdue) : rien à refaire
        if (is_array($s['pack'] ?? null) && ($s['sha'] ?? '') === $sha && $i === $n - 1) return ['got' => $n, 'done' => true];
        if ($i === 0 || ($s['sha'] ?? '') !== $sha || (int)($s['n'] ?? 0) !== $n || !is_array($s['parts'] ?? null)) {
            if ($i !== 0) return ['err' => 'order'];
            $s = ['sha' => $sha, 'n' => $n, 'parts' => [], 'ts' => time()];
        }
        $got = count($s['parts']);
        if ($i > $got) return ['err' => 'order'];
        $s['parts'] = array_slice($s['parts'], 0, $i);
        $s['parts'][] = $chunk;
        $s['ts'] = time();
        if ($i + 1 < $n) return ['got' => $i + 1];
        $raw = implode('', $s['parts']);
        $p = hash_equals($sha, hash('sha256', $raw)) ? json_decode($raw, true) : null;
        if (!is_array($p)) { $s = []; return ['err' => 'hash']; }
        if (($p['format'] ?? '') !== ER2_WB_FORMAT || !is_array($p['members'] ?? null)) { $s = []; return ['err' => 'format']; }
        $s = ['sha' => $sha, 'ts' => time(), 'bytes' => strlen($raw), 'pack' => $p];
        return ['got' => $n, 'done' => true];
    }, fn() => []);
    if (($res['err'] ?? '') === 'order') er2_fail(409, 'Envoi interrompu : choisis à nouveau le fichier.');
    if (($res['err'] ?? '') === 'hash') er2_fail(400, 'Fichier abîmé pendant l\'envoi (empreinte différente) : recommence.');
    if (($res['err'] ?? '') === 'format') er2_fail(400, 'Ce fichier n\'est pas un paquet de reprise du classeur (format ' . ER2_WB_FORMAT . ').');
    return ['got' => (int)$res['got'], 'n' => $n, 'done' => !empty($res['done'])];
}
/** Paquet complet envoyé, ou null. */
function er2_wb_pack(): ?array {
    $s = er2_read(ER2_WB_STAGE);
    return is_array($s['pack'] ?? null) ? $s['pack'] : null;
}
/** Supprime le fichier de travail (sous son verrou). */
function er2_wb_clear(): void {
    $lock = @fopen(ER2_DIR . '/' . ER2_WB_STAGE . '.lock', 'c');
    if ($lock) flock($lock, LOCK_EX);
    foreach (['php', 'tmp'] as $ext) if (is_file(ER2_DIR . '/' . ER2_WB_STAGE . ".$ext")) @unlink(ER2_DIR . '/' . ER2_WB_STAGE . ".$ext");
    if ($lock) { flock($lock, LOCK_UN); fclose($lock); }
}

/* ---------- plan ---------- */

/**
 * Plan de reprise du paquet $p contre la base $d (aucune écriture).
 * Références : un membre est un identifiant V2 ou « new:<i> » (ligne i du classeur à créer) ; un joueur allié « y… » ou « ynew:<j> ».
 */
function er2_wb_plan(array $d, array $p): array {
    $V2 = er2_map($d['members'] ?? null);
    $teams = er2_map($d['teams'] ?? null);
    $plan = ['matched' => [], 'create' => [], 'fill' => [], 'diffs' => [], 'mains' => [], 'presence' => [],
        'events' => [], 'att' => [], 'ans' => [], 'allyNew' => [], 'allyFill' => [], 'archAlly' => [], 'clans' => [],
        'draft' => ['create' => false, 'name' => '', 'moves' => []], 'conflicts' => [], 'missing' => [], 'uncertain' => []];
    $conf = function (string $kind, string $n, string $why) use (&$plan) { $plan['conflicts'][] = ['kind' => $kind, 'n' => $n, 'why' => $why]; };
    $miss = function (string $where, string $n) use (&$plan) {     // noms non rattachés, regroupés
        $k = $where . '|' . er2_norm($n);
        if (!isset($plan['missing'][$k])) $plan['missing'][$k] = ['where' => $where, 'n' => $n, 'count' => 0];
        $plan['missing'][$k]['count']++;
    };
    $lay = er2_layout('g', er2_map($d['settings'] ?? null));
    $cap = $lay['id'] === '12' ? (int)$lay['max'] : 10;
    $room = [];
    foreach ($V2 as $m) if (is_array($m) && !empty($m['a']) && ($m['team'] ?? '') !== '') $room[$m['team']] = ($room[$m['team']] ?? 0) + 1;
    $teamOk = function (string $t, string $who) use ($teams, &$room, $cap, $conf): bool {
        if (!isset($teams[$t])) { $conf('member', $who, "équipe $t inconnue en V2 : équipe non reprise"); return false; }
        if (($room[$t] ?? 0) >= $cap) { $conf('member', $who, "équipe $t complète ($cap) : équipe non reprise"); return false; }
        $room[$t] = ($room[$t] ?? 0) + 1;
        return true;
    };

    // ---- 1. rapprochement des membres : pseudo, puis autres écritures, contre pseudo / ancien / court / alias V2 ----
    $idx = [];
    foreach ($V2 as $id => $m) if (is_array($m)) foreach (er2_wb_names($m) as $k) $idx[$k][(string)$id] = 1;
    $cand = fn(string $k) => $k === '' ? [] : array_map('strval', array_keys($idx[$k] ?? []));
    $rows = [];
    $taken = [];
    foreach (er2_map($p['members'] ?? null) as $i => $pm) {
        if (!is_array($pm)) continue;
        $n = er2_wb_str($pm['n'] ?? '', 30);
        $kn = er2_norm($n);
        if ($kn === '' || $kn === 'admin') { $conf('member', $n ?: '(sans pseudo)', 'pseudo inutilisable en V2'); continue; }
        $aka = [];
        foreach (er2_map($pm['aka'] ?? null) as $a) {
            $k = er2_norm(er2_wb_str($a, 64));
            if ($k !== '' && $k !== $kn && mb_strlen($k) <= 32) $aka[$k] = 1;
        }
        $aka = array_map('strval', array_keys($aka));
        $c = $cand($kn);
        $how = 'n';
        if (!$c) {
            $u = [];
            foreach ($aka as $k) foreach ($cand($k) as $x) $u[$x] = 1;
            $c = array_map('strval', array_keys($u));
            $how = 'aka';
        }
        $rows[$i] = ['i' => $i, 'n' => $n, 'aka' => $aka, 'pm' => $pm, 'to' => null, 'how' => $how];
        if (count($c) > 1) {
            $conf('member', $n, 'plusieurs membres V2 correspondent : ' . implode(', ', array_map(fn($x) => (string)$V2[$x]['n'], $c)));
            $rows[$i]['to'] = false;
        } elseif ($c) {
            $rows[$i]['to'] = $c[0];
            $taken[$c[0]][] = $i;
        }
    }
    // Plusieurs lignes pour un même membre V2 : la seule trouvée par son pseudo est gardée, les autres sont en conflit
    foreach ($taken as $id => $is) {
        if (count($is) < 2) continue;
        $byName = array_values(array_filter($is, fn($i) => $rows[$i]['how'] === 'n'));
        $keep = count($byName) === 1 ? $byName[0] : null;
        foreach ($is as $i) {
            if ($i === $keep) continue;
            $conf('member', $rows[$i]['n'], 'plusieurs lignes du classeur correspondent à « ' . $V2[$id]['n'] . ' » en V2'
                . ($keep !== null ? ' : la ligne « ' . $rows[$keep]['n'] . ' » est gardée' : ''));
            $rows[$i]['to'] = false;
            // Ligne écartée mais qui vise sûrement le même membre que la ligne gardée (ex. ДРЕКСТАР / APEKCTAP) :
            // sa fiche n'est pas reprise, mais ses présences et son archive vont au membre gardé
            if ($keep !== null) $rows[$i]['alt'] = (string)$id;
        }
    }
    // Pseudos d'un rapprochement douteux (« À confirmer ») : jamais créés
    $unsure = [];
    foreach (er2_map($p['uncertain'] ?? null) as $e) if (is_array($e)) foreach (['a', 'b'] as $x) {
        if (($k = er2_norm(er2_wb_str($e[$x] ?? '', 30))) !== '') $unsure[$k] = 1;
    }
    // Lignes à créer : un même pseudo deux fois dans le classeur est un conflit
    $newName = [];
    foreach ($rows as $i => $r) {
        if ($r['to'] !== null) continue;
        $kn = er2_norm($r['n']);
        if (isset($unsure[$kn])) { $conf('member', $r['n'], 'à confirmer (rapprochement douteux) : membre non créé'); $rows[$i]['to'] = false; continue; }
        if (isset($newName[$kn])) { $conf('member', $r['n'], 'pseudo présent deux fois dans le classeur'); $rows[$i]['to'] = false; continue; }
        $newName[$kn] = $i;
    }

    // ---- 2. fiches : création ou complément des cases vides ----
    $akaTo = [];        // alias déjà donnés par ce plan : alias => id
    foreach ($rows as $i => $r) {
        if ($r['to'] === false) continue;
        $pm = $r['pm'];
        $f = er2_wb_fields($pm);
        if (isset($f['c']) && !in_array($f['c'], er2_classes(), true)) { $conf('member', $r['n'], 'classe « ' . $f['c'] . ' » inconnue : non reprise'); unset($f['c']); }
        $omh = er2_wb_omh($pm['omh'] ?? null, 'classeur');
        if ($r['to'] === null) {
            $active = !empty($pm['active']);
            $new = ['i' => $i, 'n' => $r['n'], 'a' => $active ? 1 : 0, 'c' => $f['c'] ?? '', 'r' => $f['r'] ?? '', 'team' => '', 'note' => ''];
            if (isset($f['team'])) {
                if ($active && $teamOk($f['team'], $r['n'])) $new['team'] = $f['team'];
                elseif (!$active && isset($teams[$f['team']])) $new['lt'] = $f['team'];
            }
            foreach (['since', 'om', 'omp', 'tdg', 'loan', 'oflag'] as $k) if (isset($f[$k])) $new[$k] = $f[$k];
            if (!$active && isset($f['x'])) $new['x'] = $f['x'];
            if (!$active && !isset($f['x'])) $new['note'] = 'date de sortie inconnue';
            if ($new['c'] === '') $new['note'] = trim($new['note'] . ($new['note'] ? ' · ' : '') . 'classe inconnue');
            if ($omh) $new['omh'] = array_slice($omh, -60);
            if ($r['aka']) $new['aka'] = array_slice($r['aka'], 0, 10);
            $plan['create'][] = $new;
            continue;
        }
        $id = $r['to'];
        $m = $V2[$id];
        $mn = (string)$m['n'];
        $plan['matched'][] = ['id' => $id, 'n' => $mn, 'wb' => $r['n'], 'how' => $r['how']];
        // Alias du classeur qui sont le pseudo (ou un alias) d'un AUTRE membre V2 : conflit, ni alias ni équipe repris
        $own = er2_wb_names($m);
        $clash = [];
        foreach (array_merge([er2_norm($r['n'])], $r['aka']) as $k) {
            if ($k === '' || in_array($k, $own, true)) continue;
            $o = array_diff(array_map('strval', array_keys($idx[$k] ?? [])), [(string)$id]);
            if (!$o && isset($akaTo[$k]) && $akaTo[$k] !== (string)$id) $o = [$akaTo[$k]];
            if ($o) $clash[$k] = (string)reset($o);
        }
        foreach ($clash as $k => $o) $conf('member', $mn, "« $k » est déjà le pseudo d'un autre membre V2 (" . $V2[$o]['n'] . ') : alias et équipe non repris');
        $diff = function (string $k, $v2, $wb) use (&$plan, $id, $mn) {
            $plan['diffs'][] = ['id' => $id, 'n' => $mn, 'field' => $k, 'v2' => er2_wb_show($k, $v2), 'wb' => er2_wb_show($k, $wb)];
        };
        if (er2_norm($r['n']) !== er2_norm($mn)) $diff('pseudo', $mn, $r['n']);   // « Vané » et « Vane » : même pseudo
        if (!empty($pm['active']) !== !empty($m['a'])) $diff('statut', !empty($m['a']) ? 'membre' : 'ancien', !empty($pm['active']) ? 'membre' : 'ancien');
        foreach (['team', 'c', 'r', 'since', 'x', 'tdg', 'loan', 'oflag', 'om', 'omp'] as $k) {
            if (!array_key_exists($k, $f)) continue;
            $wb = $f[$k];
            if (!er2_wb_empty($m, $k)) {
                if (er2_wb_show($k, $m[$k]) !== er2_wb_show($k, $wb)) $diff($k, $m[$k], $wb);
                continue;
            }
            if ($k === 'team' && ($clash || empty($m['a']) || !$teamOk($wb, $mn))) continue;     // jamais d'équipe pour un ancien
            if ($k === 'x' && !empty($m['a'])) continue;                               // date de sortie : anciens seulement
            $plan['fill'][] = ['id' => $id, 'n' => $mn, 'field' => $k, 'v' => $wb];
        }
        // Historique Ombre : fusion par date (une date déjà notée en V2 est gardée)
        $have = [];
        foreach (er2_map($m['omh'] ?? null) as $e) if (is_array($e)) $have[(string)($e['d'] ?? '')] = 1;
        $add = array_values(array_filter($omh, fn($e) => !isset($have[$e['d']])));
        if ($add) $plan['fill'][] = ['id' => $id, 'n' => $mn, 'field' => 'omh', 'v' => $add];
        // Alias : union (le pseudo du classeur s'il diffère, puis ses autres écritures), 10 au plus
        $aka = array_values(array_filter(er2_map($m['aka'] ?? null), 'is_string'));
        $add = [];
        foreach (array_merge([er2_norm($r['n'])], $r['aka']) as $k) {
            if ($k !== '' && mb_strlen($k) <= 32 && !in_array($k, $own, true) && !isset($clash[$k]) && !in_array($k, $add, true) && count($aka) + count($add) < 10) $add[] = $k;
        }
        foreach ($add as $k) $akaTo[$k] = (string)$id;
        if ($add) $plan['fill'][] = ['id' => $id, 'n' => $mn, 'field' => 'aka', 'v' => $add];
    }

    // ---- résolution d'un nom (présences, archive, comptes principaux, brouillon) ----
    $res = [];
    foreach ($rows as $i => $r) {
        $to = isset($r['alt']) ? $r['alt'] : ($r['to'] === false ? '!' : ($r['to'] ?? "new:$i"));
        foreach (array_merge([er2_norm($r['n'])], $r['aka']) as $k) $res[$k][$to] = 1;
    }
    $who = function ($name) use ($res, $cand): ?string {
        $k = er2_norm(er2_wb_str($name, 64));
        if ($k === '') return null;
        if (isset($res[$k])) { $t = array_keys($res[$k]); return count($t) === 1 && $t[0] !== '!' ? (string)$t[0] : null; }
        $c = $cand($k);
        return count($c) === 1 ? $c[0] : null;
    };
    $created = [];
    foreach ($plan['create'] as $c) $created['new:' . $c['i']] = $c;
    $nameOf = fn(string $ref) => isset($created[$ref]) ? $created[$ref]['n'] : (string)($V2[$ref]['n'] ?? $ref);
    $isActive = fn(string $ref) => isset($created[$ref]) ? !empty($created[$ref]['a']) : !empty($V2[$ref]['a']);

    // ---- comptes principaux (rerolls) : seulement si la case V2 est vide, jamais de chaîne ----
    $want = [];
    foreach ($rows as $i => $r) {
        if ($r['to'] === false || ($mainName = er2_wb_str($r['pm']['main'] ?? '', 30)) === '') continue;
        $ref = $r['to'] ?? "new:$i";
        $t = $who($mainName);
        $self = $nameOf($ref);
        if ($t === null) { $conf('main', $self, "compte principal « $mainName » introuvable ou ambigu"); continue; }
        if ($t === $ref) continue;
        $cur = isset($created[$ref]) ? '' : (string)($V2[$ref]['main'] ?? '');
        if ($cur === $t) continue;
        if ($cur !== '') { $plan['diffs'][] = ['id' => $ref, 'n' => $self, 'field' => 'main', 'v2' => $nameOf($cur), 'wb' => $nameOf($t)]; continue; }
        if (!$isActive($t)) { $conf('main', $self, 'compte principal « ' . $nameOf($t) . ' » : ancien membre'); continue; }
        if (!isset($created[$t]) && (string)($V2[$t]['main'] ?? '') !== '') { $conf('main', $self, 'compte principal « ' . $nameOf($t) . ' » : est lui-même un reroll'); continue; }
        $want[$ref] = $t;
    }
    $targets = [];
    foreach ($want as $t) $targets[$t] = 1;
    foreach ($V2 as $id => $m) if (is_array($m) && (string)($m['main'] ?? '') !== '') $targets[(string)$m['main']] = 1;
    foreach ($want as $ref => $t) {
        if (isset($targets[$ref]) || isset($want[$t])) { $conf('main', $nameOf($ref), 'ce compte a lui-même des rerolls : compte principal non repris'); continue; }
        $plan['mains'][] = ['ref' => $ref, 'n' => $nameOf($ref), 'to' => $t, 'tn' => $nameOf($t)];
    }

    // ---- présences V2 (à partir du 26/11) : seulement les cases vides ----
    $seen = [];
    foreach (er2_map($p['presence'] ?? null) as $e) {
        if (!is_array($e)) continue;
        $date = er2_wb_day($e['date'] ?? null);
        $k = $e['k'] ?? ''; $v = $e['v'] ?? '';
        if ($date === '' || $date < ER2_WAR_START || !in_array($k, ['p', 'v'], true) || !in_array($v, ['oui', 'non'], true)) continue;
        $n = er2_wb_str($e['n'] ?? '', 30);
        $to = $who($n);
        if ($to === null) { $miss('présences', $n); continue; }
        if (isset($seen["$to|$date|$k"])) continue;
        $seen["$to|$date|$k"] = 1;
        $cell = isset($created[$to]) ? [] : er2_map($d['presence'][$to][$date] ?? null);
        $cur = (string)($cell[$k] ?? '');
        if ($cur !== '' && $cur !== $v) { $conf('presence', $nameOf($to), "$date · " . ($k === 'p' ? 'GdO' : 'Veillée / Rite') . " : V2 « $cur » gardé, classeur « $v »"); continue; }
        if ($cur === '') $plan['presence'][] = ['to' => $to, 'n' => $nameOf($to), 'date' => $date, 'k' => $k, 'v' => $v];
        $t = er2_wb_str($e['t'] ?? '', 12);
        if ($t !== '' && isset($teams[$t]) && (string)($cell['t'] ?? '') === '' && !isset($seen["$to|$date|t"])) {
            $seen["$to|$date|t"] = 1;
            $plan['presence'][] = ['to' => $to, 'n' => $nameOf($to), 'date' => $date, 'k' => 't', 'v' => $t];
        }
    }

    // ---- archive (avant le 26/11) : événements, présences constatées, réponses ----
    $arc = er2_map($d['archive'] ?? null);
    $known = [];
    foreach (er2_map($arc['events'] ?? null) as $k => $e) $known[(string)$k] = 1;
    $A = er2_map($p['archive'] ?? null);
    foreach (er2_map($A['events'] ?? null) as $e) {
        if (!is_array($e)) continue;
        $key = is_string($e['key'] ?? null) ? $e['key'] : '';
        $date = er2_wb_day($e['date'] ?? null);
        $type = $e['type'] ?? '';
        if (!preg_match('/^a-(g|r|tw)-(\d{4}-\d{2}-\d{2})(-\d{1,3})?$/', $key, $x) || $x[1] !== $type || $x[2] !== $date || $date >= ER2_WAR_START) {
            $conf('archive', $key ?: '(sans clé)', 'événement d\'archive invalide (clé, type ou date)');
            continue;
        }
        if (isset($known[$key])) continue;
        $label = in_array($e['label'] ?? '', ER2_WB_LABELS[$type], true) ? $e['label'] : ER2_WB_LABELS[$type][0];
        $known[$key] = 1;
        $plan['events'][] = ['key' => $key, 'date' => $date, 'type' => $type, 'label' => $label];
    }
    foreach (['att' => ['oui', 'non', 'pe'], 'ans' => ['oui', 'non', 'pas_sur']] as $sec => $allowed) {
        $seenA = [];
        foreach (er2_map($A[$sec] ?? null) as $e) {
            if (!is_array($e)) continue;
            $key = is_string($e['key'] ?? null) ? $e['key'] : '';
            $v = $e['v'] ?? '';
            if (!isset($known[$key]) || !in_array($v, $allowed, true)) continue;
            $n = er2_wb_str($e['n'] ?? '', 30);
            $to = $who($n);
            if ($to === null) { $miss($sec === 'att' ? 'présences d\'archive' : 'réponses d\'archive', $n); continue; }
            if (isset($seenA["$key|$to"])) continue;
            $seenA["$key|$to"] = 1;
            $cur = isset($created[$to]) ? '' : (string)($arc[$sec][$key][$to] ?? '');
            if ($cur === $v) continue;
            if ($cur !== '') { $conf('archive', $nameOf($to), "$key : V2 « $cur » gardé, classeur « $v »"); continue; }
            $plan[$sec][] = ['key' => $key, 'to' => $to, 'v' => $v];
        }
    }

    // ---- joueurs des clans alliés (rapprochés par clan + pseudo) ----
    $players = er2_map($d['allies']['players'] ?? null);
    $aidx = [];
    foreach ($players as $id => $pl) if (is_array($pl)) $aidx[er2_norm($pl['clan'] ?? '') . '|' . er2_norm($pl['n'] ?? '')] = (string)$id;
    $count = count($players);
    $ally = function ($clan, $n, $c = '', $r = '') use (&$aidx, &$plan, &$count, $players, $conf): ?string {
        $clan = er2_wb_str($clan, 40); $n = er2_wb_str($n, 30);
        $k = er2_norm($clan) . '|' . er2_norm($n);
        if (er2_norm($clan) === '' || er2_norm($n) === '') return null;
        $c = in_array($c, er2_classes(), true) ? $c : '';
        $r = er2_wb_str($r, 12);
        if (isset($aidx[$k])) {
            $ref = $aidx[$k];
            if (strpos($ref, 'ynew:') === 0) {                      // déjà prévu : compléter la ligne prévue
                $j = (int)substr($ref, 5);
                foreach (['c' => $c, 'r' => $r] as $f => $v) if ($v !== '' && $plan['allyNew'][$j][$f] === '') $plan['allyNew'][$j][$f] = $v;
                return $ref;
            }
            foreach (['c' => $c, 'r' => $r] as $f => $v) {
                if ($v === '') continue;
                $cur = (string)($players[$ref][$f] ?? '');
                if ($cur === '') $plan['allyFill'][] = ['id' => $ref, 'n' => "$clan · $n", 'field' => $f, 'v' => $v];
                elseif ($cur !== $v) $plan['diffs'][] = ['id' => $ref, 'n' => "$clan · $n", 'field' => $f, 'v2' => $cur, 'wb' => $v];
            }
            return $ref;
        }
        if ($count >= ER2_WB_ALLY_MAX) { $conf('ally', "$clan · $n", ER2_WB_ALLY_MAX . ' joueurs alliés au maximum'); return null; }
        $count++;
        $j = count($plan['allyNew']);
        $plan['allyNew'][$j] = ['j' => $j, 'clan' => $clan, 'n' => $n, 'c' => $c, 'r' => $r];
        return $aidx[$k] = "ynew:$j";
    };
    foreach (er2_map($p['allies'] ?? null) as $e) if (is_array($e)) $ally($e['clan'] ?? '', $e['n'] ?? '', $e['c'] ?? '', $e['r'] ?? '');
    $seenY = [];
    foreach (er2_map($A['ally'] ?? null) as $e) {
        $key = is_array($e) && is_string($e['key'] ?? null) ? $e['key'] : '';
        if (!isset($known[$key])) continue;
        $v = in_array($e['v'] ?? 'oui', ['oui', 'pe'], true) ? ($e['v'] ?? 'oui') : 'oui';      // « oui » par défaut, « pe » permis
        $ref = $ally($e['clan'] ?? '', $e['n'] ?? '');
        if ($ref === null || isset($seenY["$key|$ref"])) continue;
        $seenY["$key|$ref"] = 1;
        if (strpos($ref, 'ynew:') !== 0 && isset($arc['ally'][$key][$ref])) continue;
        $plan['archAlly'][] = ['key' => $key, 'ref' => $ref, 'v' => $v];
    }

    // ---- clans alliés : même liste que le lot D (settings.allianceClans, puis Statistiques › Alliance) ----
    $kc = [];
    foreach (er2_map($d['settings']['allianceClans'] ?? null) as $n) if (is_string($n)) $kc[er2_norm($n)] = 1;
    foreach (er2_map($d['allianceClans'] ?? null) as $c) if (is_array($c)) $kc[er2_norm((string)($c['name'] ?? ''))] = 1;
    foreach (er2_map($p['allianceClans'] ?? null) as $n) {
        $n = er2_wb_str($n, 40);
        $k = er2_norm($n);
        if ($k === '' || isset($kc[$k])) continue;
        $kc[$k] = 1;
        $plan['clans'][] = $n;
    }

    // ---- brouillon d'équipes : mouvements ajoutés pour les membres qui n'en ont pas ----
    $dr = er2_map($p['draft'] ?? null);
    $cur = is_array($d['teamDraft'] ?? null) ? $d['teamDraft'] : null;
    $seenD = [];
    foreach (er2_map($dr['moves'] ?? null) as $e) {
        if (!is_array($e)) continue;
        $n = er2_wb_str($e['n'] ?? '', 30);
        $t = er2_wb_str($e['team'] ?? '', 12);
        $to = $who($n);
        if ($to === null) { $miss('brouillon', $n); continue; }
        if (!$isActive($to)) { $conf('draft', $nameOf($to), 'ancien membre : mouvement non repris'); continue; }
        if ($t !== '' && !isset($teams[$t])) { $conf('draft', $nameOf($to), "équipe $t inconnue en V2"); continue; }
        if (isset($seenD[$to])) continue;
        $seenD[$to] = 1;
        $now = isset($created[$to]) ? (string)$created[$to]['team'] : (string)($V2[$to]['team'] ?? '');
        if ($now === $t) continue;                                   // déjà dans cette équipe : rien à proposer
        if (!isset($created[$to]) && $cur && array_key_exists($to, er2_map($cur['moves'] ?? null))) {
            $old = (string)$cur['moves'][$to];
            if ($old !== $t) $conf('draft', $nameOf($to), 'brouillon V2 « ' . ($old ?: 'sans équipe') . ' » gardé, classeur « ' . ($t ?: 'sans équipe') . ' »');
            continue;
        }
        $plan['draft']['moves'][] = ['to' => $to, 'n' => $nameOf($to), 'team' => $t];
    }
    if ($plan['draft']['moves'] && !$cur) {
        $plan['draft']['create'] = true;
        $plan['draft']['name'] = er2_wb_str($dr['name'] ?? '', 40) ?: 'Proposition du classeur';
    }

    // ---- rapprochements douteux : listés, jamais appliqués ----
    foreach (er2_map($p['uncertain'] ?? null) as $e) {
        if (is_array($e)) $plan['uncertain'][] = ['a' => er2_wb_str($e['a'] ?? '', 30), 'b' => er2_wb_str($e['b'] ?? '', 30), 'why' => er2_wb_str($e['why'] ?? '', 120)];
    }
    $plan['missing'] = array_values($plan['missing']);
    return $plan;
}

/** Nombres du plan (présences : sans l'équipe du moment). */
function er2_wb_counts(array $plan): array {
    $act = count(array_filter($plan['create'], fn($c) => $c['a']));
    return ['matched' => count($plan['matched']), 'createActive' => $act, 'createOld' => count($plan['create']) - $act,
        'fill' => count($plan['fill']) + count($plan['mains']), 'diffs' => count($plan['diffs']),
        'presence' => count(array_filter($plan['presence'], fn($o) => $o['k'] !== 't')),
        'events' => count($plan['events']), 'att' => count($plan['att']) + count($plan['ans']) + count($plan['archAlly']),
        'allies' => count($plan['allyNew']) + count($plan['allyFill']), 'clans' => count($plan['clans']),
        'draft' => count($plan['draft']['moves']), 'conflicts' => count($plan['conflicts']) + count($plan['missing']),
        'uncertain' => count($plan['uncertain'])];
}
/** Total de ce qui sera écrit. */
function er2_wb_total(array $c): int {
    return $c['createActive'] + $c['createOld'] + $c['fill'] + $c['presence'] + $c['events'] + $c['att'] + $c['allies'] + $c['clans'] + $c['draft'];
}
/** Empreinte de ce qui sera écrit : l'import refuse si elle a changé depuis l'aperçu. */
function er2_wb_sig(array $plan): string {
    $w = array_intersect_key($plan, array_flip(['create', 'fill', 'mains', 'presence', 'events', 'att', 'ans', 'allyNew', 'allyFill', 'archAlly', 'clans', 'draft']));
    return substr(sha1(json_encode($w, JSON_UNESCAPED_UNICODE)), 0, 16);
}

/** Vue de l'aperçu (lecture seule) : nombres, extraits, conflits, rapprochements douteux, empreinte. */
function er2_wb_view(array $plan, array $p): array {
    $c = er2_wb_counts($plan);
    $cut = fn(array $l) => array_slice(array_values($l), 0, ER2_WB_SAMPLE);
    $byDate = [];
    foreach ($plan['presence'] as $o) if ($o['k'] !== 't') {
        $byDate[$o['date']] = $byDate[$o['date']] ?? ['date' => $o['date'], 'p' => 0, 'v' => 0];
        $byDate[$o['date']][$o['k']]++;
    }
    ksort($byDate);
    $fill = array_map(fn($o) => ['n' => $o['n'], 'field' => $o['field'], 'v' => $o['field'] === 'omh' ? count($o['v']) . ' relevé(s)'
        : ($o['field'] === 'aka' ? implode(', ', $o['v']) : er2_wb_show($o['field'], $o['v']))], $plan['fill']);
    foreach ($plan['mains'] as $o) $fill[] = ['n' => $o['n'], 'field' => 'main', 'v' => $o['tn']];
    $evs = [];
    foreach ($plan['events'] as $e) $evs[] = ['key' => $e['key'], 'date' => $e['date'], 'label' => $e['label']];
    return ['staged' => true, 'source' => er2_wb_str($p['source'] ?? '', 80), 'built' => er2_wb_day($p['built'] ?? null),
        'counts' => $c, 'total' => er2_wb_total($c), 'sig' => er2_wb_sig($plan),
        'matched' => $cut(array_filter($plan['matched'], fn($m) => $m['how'] === 'aka' || er2_norm($m['wb']) !== er2_norm($m['n']))),
        'create' => $cut(array_map(fn($m) => array_intersect_key($m, array_flip(['n', 'a', 'c', 'team', 'note'])), $plan['create'])),
        'fill' => $cut($fill), 'diffs' => $cut($plan['diffs']), 'presenceByDate' => $cut($byDate),
        'events' => $cut($evs), 'archive' => ['att' => count($plan['att']), 'ans' => count($plan['ans']), 'ally' => count($plan['archAlly'])],
        'allies' => $cut(array_merge(array_map(fn($a) => ['n' => $a['clan'] . ' · ' . $a['n'], 'what' => 'nouveau'], $plan['allyNew']),
            array_map(fn($a) => ['n' => $a['n'], 'what' => ($a['field'] === 'c' ? 'classe ' : 'réso ') . $a['v']], $plan['allyFill']))),
        'clans' => $plan['clans'], 'draft' => ['create' => $plan['draft']['create'], 'name' => $plan['draft']['name'],
            'moves' => $cut(array_map(fn($m) => ['n' => $m['n'], 'team' => $m['team']], $plan['draft']['moves']))],
        'conflicts' => $cut($plan['conflicts']), 'missing' => $cut($plan['missing']), 'uncertain' => $cut($plan['uncertain'])];
}

/* ---------- import ---------- */

/** Applique un plan sur $d (sous le verrou). Renvoie les nouveaux membres [id, n]. */
function er2_wb_apply(array &$d, array $plan, string $by): array {
    $map = [];
    $added = [];
    foreach ($plan['create'] as $m) {
        do { $d['seq'] = (int)($d['seq'] ?? 0) + 1; $id = 'm' . $d['seq']; } while (isset($d['members'][$id]));
        $row = ['id' => $id, 'n' => $m['n'], 'c' => $m['c'], 'r' => $m['r'], 'a' => $m['a'], 'team' => $m['team'],
            'pin' => '', 'discord' => '', 'discordId' => '', 'btag' => ''];
        foreach (['since', 'x', 'lt', 'om', 'omp', 'omh', 'tdg', 'loan', 'oflag', 'aka'] as $k) if (isset($m[$k])) $row[$k] = $m[$k];
        $d['members'][$id] = $row;
        if ($m['a']) er2_set_code($d, $id);
        $map['new:' . $m['i']] = $id;
        $added[] = ['id' => $id, 'n' => $m['n']];
    }
    $ref = fn(string $r) => $map[$r] ?? $r;
    $ok = function (string $id) use (&$d): bool { return is_array($d['members'][$id] ?? null); };
    foreach ($plan['fill'] as $o) {
        if (!$ok($o['id'])) continue;
        $m = &$d['members'][$o['id']];
        if ($o['field'] === 'omh') {
            $l = array_merge(array_values(array_filter(er2_map($m['omh'] ?? null), 'is_array')), $o['v']);
            usort($l, fn($a, $b) => strcmp((string)($a['d'] ?? ''), (string)($b['d'] ?? '')));
            $m['omh'] = array_slice($l, -60);
        } elseif ($o['field'] === 'aka') {
            $m['aka'] = array_slice(array_values(array_unique(array_merge(array_values(array_filter(er2_map($m['aka'] ?? null), 'is_string')), $o['v']))), 0, 10);
        } elseif (er2_wb_empty($m, $o['field'])) {
            $m[$o['field']] = $o['v'];
        }
        unset($m);
    }
    foreach ($plan['mains'] as $o) {
        $id = $ref($o['ref']); $to = $ref($o['to']);
        if ($ok($id) && $ok($to) && (string)($d['members'][$id]['main'] ?? '') === '') $d['members'][$id]['main'] = $to;
    }
    if (!is_array($d['presence'] ?? null)) $d['presence'] = [];
    foreach ($plan['presence'] as $o) {
        $id = $ref($o['to']);
        if ($ok($id) && (string)($d['presence'][$id][$o['date']][$o['k']] ?? '') === '') $d['presence'][$id][$o['date']][$o['k']] = $o['v'];
    }
    // Archive
    $arc = er2_map($d['archive'] ?? null);
    foreach (['events', 'att', 'ans', 'ally'] as $k) $arc[$k] = er2_map($arc[$k] ?? null);
    foreach ($plan['events'] as $e) if (!isset($arc['events'][$e['key']])) {
        $arc['events'][$e['key']] = ['date' => $e['date'], 'type' => $e['type'], 'label' => $e['label'], 'note' => ''];
    }
    foreach (['att', 'ans'] as $sec) foreach ($plan[$sec] as $o) {
        $id = $ref($o['to']);
        if ($ok($id) && !isset($arc[$sec][$o['key']][$id])) $arc[$sec][$o['key']][$id] = $o['v'];
    }
    // Joueurs alliés
    $al = er2_map($d['allies'] ?? null);
    $al['seq'] = (int)($al['seq'] ?? 0);
    $al['players'] = er2_map($al['players'] ?? null);
    $ymap = [];
    foreach ($plan['allyNew'] as $a) {
        do { $al['seq']++; $id = 'y' . $al['seq']; } while (isset($al['players'][$id]));
        $al['players'][$id] = ['id' => $id, 'clan' => $a['clan'], 'n' => $a['n'], 'c' => $a['c'], 'r' => $a['r'], 'note' => ''];
        $ymap['ynew:' . $a['j']] = $id;
    }
    foreach ($plan['allyFill'] as $o) {
        if (is_array($al['players'][$o['id']] ?? null) && (string)($al['players'][$o['id']][$o['field']] ?? '') === '') $al['players'][$o['id']][$o['field']] = $o['v'];
    }
    foreach ($plan['archAlly'] as $o) {
        $id = $ymap[$o['ref']] ?? $o['ref'];
        if (is_array($al['players'][$id] ?? null) && !isset($arc['ally'][$o['key']][$id])) $arc['ally'][$o['key']][$id] = $o['v'];
    }
    if ($plan['allyNew'] || $plan['allyFill'] || is_array($d['allies'] ?? null)) $d['allies'] = $al;
    if ($plan['events'] || $plan['att'] || $plan['ans'] || $plan['archAlly'] || is_array($d['archive'] ?? null)) $d['archive'] = $arc;
    // Clans alliés (noms)
    if ($plan['clans']) {
        $l = array_values(array_filter(er2_map($d['settings']['allianceClans'] ?? null), 'is_string'));
        $d['settings']['allianceClans'] = array_merge($l, $plan['clans']);
    }
    // Brouillon d'équipes
    if ($plan['draft']['moves']) {
        $dr = is_array($d['teamDraft'] ?? null) ? $d['teamDraft']
            : ['name' => $plan['draft']['name'], 'ts' => time(), 'by' => $by, 'moves' => []];
        $moves = er2_map($dr['moves'] ?? null);
        foreach ($plan['draft']['moves'] as $o) {
            $id = $ref($o['to']);
            if ($ok($id) && !array_key_exists($id, $moves)) $moves[$id] = $o['team'];
        }
        $dr['moves'] = $moves;
        $d['teamDraft'] = $dr;
    }
    return $added;
}

/** Import sous le verrou : sauvegarde de db.php, écriture, journal. Renvoie les nombres et le total écrit. */
function er2_wb_import(array &$d, ER2Ctx $ctx, array $plan): array {
    $c = er2_wb_counts($plan);
    $total = er2_wb_total($c);
    if ($total > 0) {
        er2_backup('import-classeur');
        $added = er2_wb_apply($d, $plan, $ctx->identity()['name']);
        foreach ($added as $m) $ctx->log('member.add', ['id' => $m['id'], 'n' => $m['n'], 'src' => 'classeur']);
        $ctx->log('import.workbook', ['members' => $c['createActive'] + $c['createOld'], 'fill' => $c['fill'], 'presence' => $c['presence'],
            'events' => $c['events'], 'att' => $c['att'], 'allies' => $c['allies'], 'clans' => $c['clans'], 'draft' => $c['draft'], 'conflicts' => $c['conflicts']]);
    }
    return ['counts' => $c, 'total' => $total];
}

/* ======================================================================================================
 * Export Excel (lot X3) : données en lecture seule pour ER2XlsxExport.build (off-xlsx-export.js).
 * Officiers seulement. Jamais de code, pin, login, discordId ni rôle technique ; la note privée « onote » EST exportée
 * (l'interface prévient que le fichier contient des notes privées).
 * ====================================================================================================== */

/** Données de l'export : membres (actifs et anciens), équipes, événements V2 passés et leurs cases, archive, alliés, brouillon. */
function er2_wb_export(array $db): array {
    $today = date('Y-m-d');
    $members = er2_map($db['members'] ?? null);
    $nameOf = fn($id) => is_string($id) && is_array($members[$id] ?? null) ? (string)($members[$id]['n'] ?? '') : '';
    $txt = fn($v, int $max) => is_string($v) || is_int($v) || is_float($v) ? mb_substr((string)$v, 0, $max) : '';

    // ---- membres : liste blanche de champs ----
    $outM = [];
    foreach ($members as $id => $m) {
        if (!is_array($m)) continue;
        $id = (string)$id;
        $loan = is_array($m['loan'] ?? null) ? ['clan' => $txt($m['loan']['clan'] ?? '', 40), 'from' => er2_wb_day($m['loan']['from'] ?? null),
            'to' => er2_wb_day($m['loan']['to'] ?? null)] : null;
        if ($loan && $loan['clan'] === '') $loan = null;
        // Absence en cours ou à venir la plus proche (colonnes Statut / Début / Fin prévue de « Liste joueur + reso »)
        $abs = null;
        foreach (er2_map($db['absences'][$id] ?? null) as $a) {
            if (!is_array($a) || ($to = er2_wb_day($a['to'] ?? null)) === '' || $to < $today) continue;
            $from = er2_wb_day($a['from'] ?? null);
            if (!$abs || $from < $abs['from']) $abs = ['from' => $from, 'to' => $to];
        }
        $omh = [];
        foreach (er2_map($m['omh'] ?? null) as $h) {
            if (!is_array($h) || er2_wb_day($h['d'] ?? null) === '') continue;
            $omh[] = ['d' => $h['d'], 'om' => er2_wb_int($h['om'] ?? null, 0, 32) ?? 0, 'omp' => er2_wb_int($h['omp'] ?? null, 0, 99999)];
        }
        $outM[] = [
            'id' => $id, 'n' => $txt($m['n'] ?? '', 40), 'aka' => array_values(array_filter(er2_map($m['aka'] ?? null), 'is_string')),
            'a' => empty($m['a']) ? 0 : 1, 'team' => $txt($m['team'] ?? '', 12), 'lt' => $txt($m['lt'] ?? '', 12),
            'c' => $txt($m['c'] ?? '', 4), 'r' => $txt($m['r'] ?? '', 12),
            'since' => er2_wb_day($m['since'] ?? null), 'x' => er2_wb_day($m['x'] ?? null),
            'om' => er2_wb_int($m['om'] ?? null, 0, 32) ?? 0, 'omp' => er2_wb_int($m['omp'] ?? null, 0, 99999), 'omh' => $omh,
            'tdg' => $txt($m['tdg'] ?? '', 40), 'loan' => $loan, 'oflag' => in_array($m['oflag'] ?? '', ER2_WB_OFLAGS, true) ? $m['oflag'] : '',
            'onote' => $txt($m['onote'] ?? '', 500), 'main' => $nameOf($m['main'] ?? null),
            // Discord : OUI / NON seulement (l'identifiant Discord n'est jamais exporté)
            'dc' => ((string)($m['discord'] ?? '') !== '' || (string)($m['discordId'] ?? '') !== '') ? 1 : 0,
            'discord' => $txt($m['discord'] ?? '', 40), 'btag' => $txt($m['btag'] ?? '', 40), 'abs' => $abs,
        ];
    }

    // ---- équipes (ordre de la base), chef → pseudo ----
    $teams = [];
    foreach (er2_map($db['teams'] ?? null) as $t => $team) {
        $teams[] = ['t' => (string)$t, 'name' => $txt($team['name'] ?? '', 40), 'leader' => $nameOf($team['leader'] ?? null)];
    }

    // ---- événements V2 passés (GdO et Veillée / Rite, du début des guerres à aujourd'hui) ----
    // Colonnes : occurrences non annulées, plus toute date déjà saisie (p / v) hors calendrier : aucune présence ne se perd.
    $evs = [];
    foreach (er2_events($db, ER2_WAR_START, $today, ['types' => ['g', 'r'], 'cancelled' => false]) as $e) {
        $k = er2_ev_keys($e['key'], $db);
        if (!$k) continue;
        $evs[$e['key']] = ['key' => $e['key'], 'date' => $e['date'], 'type' => $e['type'], 'label' => $e['label'], 'pk' => $k['p'], 'ak' => $k['a']];
    }
    $pres = []; $ans = [];
    foreach (er2_map($db['presence'] ?? null) as $id => $byDate) {
        foreach (er2_map($byDate) as $date => $cell) {
            $date = (string)$date;
            if ($date < ER2_WAR_START || $date > $today || !is_array($cell)) continue;
            foreach (er2_slot_filter($cell) as $sk => $v) {
                if (!is_string($v) || $v === '') continue;
                $pres[(string)$id][$date][(string)$sk] = $v;
                if ($sk !== 'p' && $sk !== 'v') continue;
                $type = $sk === 'p' ? 'g' : 'r';
                if (!isset($evs["$type-$date"])) {
                    $evs["$type-$date"] = ['key' => "$type-$date", 'date' => $date, 'type' => $type,
                        'label' => er2_type_label($type, er2_map($db['settings'] ?? null)), 'pk' => $sk, 'ak' => $type];
                }
            }
        }
    }
    foreach (er2_map($db['avail'] ?? null) as $id => $byDate) {
        foreach (er2_map($byDate) as $date => $cell) {
            $date = (string)$date;
            if ($date < ER2_WAR_START || $date > $today || !is_array($cell)) continue;
            foreach (er2_slot_filter($cell) as $sk => $v) if (is_string($v) && $v !== '') $ans[(string)$id][$date][(string)$sk] = $v;
        }
    }
    $evs = array_values($evs);
    usort($evs, fn($a, $b) => [$a['date'], $a['type'] === 'g' ? 0 : 1, $a['key']] <=> [$b['date'], $b['type'] === 'g' ? 0 : 1, $b['key']]);

    // ---- archive, alliés, clans alliés, brouillon ----
    $arc = er2_map($db['archive'] ?? null);
    $archive = [];
    foreach (['events', 'att', 'ans', 'ally'] as $k) $archive[$k] = (object)er2_map($arc[$k] ?? null);
    $allies = [];
    foreach (er2_map($db['allies']['players'] ?? null) as $yid => $p) {
        if (!is_array($p)) continue;
        $allies[] = ['id' => (string)$yid, 'clan' => $txt($p['clan'] ?? '', 40), 'n' => $txt($p['n'] ?? '', 40), 'c' => $txt($p['c'] ?? '', 4),
            'r' => $txt($p['r'] ?? '', 12), 'note' => $txt($p['note'] ?? '', 500)];
    }
    // Même liste que le lot D (er2_ally_clans) : settings.allianceClans puis Statistiques › Alliance, sans doublon
    $clans = []; $seen = [];
    $addClan = function ($n) use (&$clans, &$seen) {
        $n = is_string($n) ? trim($n) : '';
        $k = er2_norm($n);
        if ($n === '' || $k === '' || isset($seen[$k])) return;
        $seen[$k] = 1; $clans[] = $n;
    };
    foreach (er2_map($db['settings']['allianceClans'] ?? null) as $n) $addClan($n);
    foreach (er2_map($db['allianceClans'] ?? null) as $c) if (is_array($c)) $addClan($c['name'] ?? '');
    $draft = null;
    if (is_array($db['teamDraft'] ?? null)) {
        $moves = [];
        foreach (er2_map($db['teamDraft']['moves'] ?? null) as $id => $t) if (is_string($t)) $moves[(string)$id] = $t;
        $draft = ['name' => $txt($db['teamDraft']['name'] ?? '', 60), 'ts' => (int)($db['teamDraft']['ts'] ?? 0),
            'by' => $txt($db['teamDraft']['by'] ?? '', 60), 'moves' => (object)$moves];
    }

    return ['format' => 'er2-export-1', 'date' => $today, 'warStart' => ER2_WAR_START, 'members' => $outM, 'teams' => $teams,
        'events' => $evs, 'presence' => (object)$pres, 'answers' => (object)$ans, 'archive' => $archive, 'allies' => $allies,
        'clans' => $clans, 'draft' => $draft];
}
