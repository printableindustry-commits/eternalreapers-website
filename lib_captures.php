<?php
defined('ER2') || exit;
// Eternal Reapers V2.5 — captures d'écran (lot L8) : stockage, contrôle et ré-encodage des images, droits de lecture,
// rapprochement des pseudos lus par l'IA, vue des détections, purge (appelée par le cron via function_exists).
// Index et détections : data/media.php (er2_media_read / er2_media_update). Fichiers : data/captures/<eventKey>/<id>.php.

const ER2_CAP_MAX_BYTES = 3 * 1024 * 1024;          // fichier envoyé
const ER2_CAP_MAX_BODY = 3670016;                   // 3,5 Mo : corps de la requête d'envoi
const ER2_CAP_MAX_SIDE = 4096;
const ER2_CAP_MAX_PIXELS = 16 * 1024 * 1024;        // anti-bombe de décompression
const ER2_CAP_PER_PART = 12;
const ER2_CAP_PER_LEAD = 2;                          // captures déposées par un chef pour sa partie, par événement (officiers : non concernés)
const ER2_CAP_PER_LEAD25 = 4;                        // GdO en 25v25 : le tableau de 25 joueurs demande plusieurs captures
const ER2_CAP_PER_EVENT = 80;
const ER2_CAP_TOTAL = 300 * 1024 * 1024;            // dossier data/captures
const ER2_CAP_RATE = [30, 600];                     // envois par uid
const ER2_DET_MAX = 300;
const ER2_DET_KEEP_DAYS = 180;

function er2_cap_root(): string { return ER2_DIR . '/captures'; }
/** Quota disque des captures. En mode test seulement (data/.test ET ER2_TEST=1), data/.test peut le réduire : {"capTotal": n}. */
function er2_cap_total(): int {
    if (er2_test_mode()) {
        $t = json_decode((string)@file_get_contents(ER2_DIR . '/.test'), true);
        if (is_array($t) && is_int($t['capTotal'] ?? null)) return $t['capTotal'];
    }
    return ER2_CAP_TOTAL;
}
/** Clé d'événement utilisable comme nom de dossier. */
function er2_cap_key_ok(string $key): bool { return (bool)preg_match('/^(g|r)-\d{4}-\d{2}-\d{2}$|^e\d{1,6}$/', $key); }
function er2_cap_id_ok($id): bool { return is_string($id) && (bool)preg_match('/^[0-9a-f]{32}$/', $id); }
function er2_cap_path(string $key, string $id): string {
    if (!er2_cap_key_ok($key) || !er2_cap_id_ok($id)) er2_fail(400, 'capture invalide');
    return er2_cap_root() . "/$key/$id.php";
}

/** Libellé d'une partie : « Partie 4.2 », « Partie unique ». */
function er2_cap_part_label(string $part): string { return $part === 'T' ? 'Partie unique' : "Partie $part"; }
/** Nom du groupe qui joue cette partie (récurrent : nom d'affichage de l'équipe), ou ''. */
function er2_cap_part_name(array $db, array $ev, string $part): string {
    $t = er2_part_team($db, $ev, $part);
    return $t !== null ? (string)($db['teams'][$t]['name'] ?? '') : '';
}

/** Captures qu'un chef peut déposer pour une partie de cet événement. */
function er2_cap_per_lead(array $ev, string $part): int { return er2_battle_of($ev, $part) !== null ? ER2_CAP_PER_LEAD25 : ER2_CAP_PER_LEAD; }

/** Parties visibles par cette personne pour cet événement (officier : toutes). */
function er2_cap_scope(array $db, array $ev, array $u): array { return er2_event_scope($db, $ev, $u); }

/** Captures d'un événement, visibles par cette personne : [{id, part, partName, by, mine, ts, w, h}]. */
function er2_cap_list(array $db, array $ev, array $u, ?array $media = null): array {
    $media = $media ?? er2_media_read();
    $scope = er2_cap_scope($db, $ev, $u);
    $officer = er2_is_officer($u);
    $out = [];
    foreach (er2_map($media['caps'][$ev['key']] ?? null) as $c) {
        if (!is_array($c) || !in_array((string)($c['part'] ?? ''), $scope, true)) continue;
        $by = (string)($c['by'] ?? '');
        $mine = $by === $u['id'];
        // Un chef ne voit que son propre nom : jamais celui d'un autre joueur
        $name = $officer ? (string)($c['byName'] ?? '') : ($mine ? $u['n'] : null);
        $out[] = ['id' => (string)$c['id'], 'part' => (string)$c['part'], 'partName' => er2_cap_part_name($db, $ev, (string)$c['part']),
            'by' => $name === '' ? null : $name, 'mine' => $mine, 'ts' => (int)($c['ts'] ?? 0), 'w' => (int)($c['w'] ?? 0), 'h' => (int)($c['h'] ?? 0)];
    }
    return $out;
}

/** Recherche d'une capture par identifiant : [eventKey, entrée] ou null. */
function er2_cap_find(array $media, string $id): ?array {
    foreach (er2_map($media['caps'] ?? null) as $key => $list) {
        foreach (er2_map($list) as $c) if (is_array($c) && ($c['id'] ?? '') === $id) return [(string)$key, $c];
    }
    return null;
}

/** Octets d'une capture (après la garde), ou null. */
function er2_cap_bytes(string $key, string $id): ?string {
    $f = er2_cap_path($key, $id);
    if (!is_file($f)) return null;
    $raw = file_get_contents($f);
    if ($raw === false || strncmp($raw, ER2_GUARD, strlen(ER2_GUARD)) !== 0) return null;
    return substr($raw, strlen(ER2_GUARD));
}

/** Taille totale du dossier des captures. */
function er2_captures_bytes(): int {
    $root = er2_cap_root();
    if (!is_dir($root)) return 0;
    $n = 0;
    foreach (new RecursiveIteratorIterator(new RecursiveDirectoryIterator($root, FilesystemIterator::SKIP_DOTS)) as $f) if ($f->isFile()) $n += $f->getSize();
    return $n;
}

/**
 * Contrôle et ré-encodage d'une image envoyée. Renvoie ['bytes','mime','w','h'] ou échoue (400, 503).
 * Seuls JPEG, PNG et WebP sont acceptés ; le ré-encodage GD retire l'EXIF et tout contenu caché.
 */
function er2_cap_reencode(string $raw): array {
    if (!function_exists('imagecreatefromstring')) er2_fail(503, 'Module image manquant');
    if ($raw === '' || strlen($raw) > ER2_CAP_MAX_BYTES) er2_fail(400, 'Image trop lourde (3 Mo au maximum).');
    $mime = '';
    if (function_exists('finfo_open')) {
        $fi = finfo_open(FILEINFO_MIME_TYPE);
        $mime = (string)finfo_buffer($fi, $raw);
        finfo_close($fi);
    }
    $types = ['image/jpeg' => IMAGETYPE_JPEG, 'image/png' => IMAGETYPE_PNG, 'image/webp' => IMAGETYPE_WEBP];
    if (!isset($types[$mime])) er2_fail(400, 'Format refusé : seulement JPEG, PNG ou WebP.');
    // Contenu actif caché dans une image (polyglotte) : refusé même si le ré-encodage l'enlèverait
    if (preg_match('/<\?(php|=)|<script|<svg|<html|<!doctype|<iframe|__halt_compiler/i', $raw)) er2_fail(400, 'Image refusée : contenu suspect.');
    $info = @getimagesizefromstring($raw);
    if (!$info || (int)$info[2] !== $types[$mime]) er2_fail(400, 'Image illisible ou incohérente.');
    [$w, $h] = [(int)$info[0], (int)$info[1]];
    if ($w < 1 || $h < 1 || $w > ER2_CAP_MAX_SIDE || $h > ER2_CAP_MAX_SIDE || $w * $h > ER2_CAP_MAX_PIXELS) er2_fail(400, 'Image trop grande (4096 × 4096 au maximum).');
    if ((int)ini_get('memory_limit') > 0 && (int)ini_get('memory_limit') < 256) @ini_set('memory_limit', '256M');
    $im = @imagecreatefromstring($raw);
    if (!$im) er2_fail(400, 'Image illisible.');
    if (!imageistruecolor($im)) imagepalettetotruecolor($im);
    imagealphablending($im, false);
    imagesavealpha($im, true);
    ob_start();
    $ok = function_exists('imagewebp') ? imagewebp($im, null, 82) : imagejpeg($im, null, 85);
    $out = (string)ob_get_clean();
    imagedestroy($im);
    if (!$ok || $out === '') er2_fail(500, 'Ré-encodage impossible.');
    return ['bytes' => $out, 'mime' => function_exists('imagewebp') ? 'image/webp' : 'image/jpeg', 'w' => $w, 'h' => $h];
}

/** Supprime les fichiers d'une liste de captures d'un événement (puis le dossier s'il est vide). */
function er2_cap_unlink(string $key, array $ids): void {
    foreach ($ids as $id) if (er2_cap_id_ok($id)) @unlink(er2_cap_path($key, $id));
    $dir = er2_cap_root() . "/$key";
    if (er2_cap_key_ok($key) && is_dir($dir) && !array_diff(scandir($dir) ?: [], ['.', '..'])) @rmdir($dir);
}

/**
 * Purge (cron) : captures plus anciennes que retentionDays (60 j par défaut), dossiers vides,
 * détections de plus de 180 j. Les détections validées et les présences sont conservées.
 * Renvoie ['caps' => n, 'det' => n].
 */
function er2_captures_purge(?int $days = null): array {
    if ($days === null) {
        $db = er2_read('db');
        $days = (int)(er2_settings($db['settings'] ?? [])['retentionDays'] ?? 60);
    }
    $days = max(1, $days);
    $limit = time() - $days * 86400;
    $detLimit = time() - ER2_DET_KEEP_DAYS * 86400;
    $gone = [];
    $nDet = 0;
    er2_media_update(function (&$m) use ($limit, $detLimit, &$gone, &$nDet) {
        foreach (er2_map($m['caps']) as $key => $list) {
            $keep = [];
            foreach (er2_map($list) as $c) {
                if (is_array($c) && (int)($c['ts'] ?? 0) >= $limit) $keep[] = $c;
                elseif (is_array($c) && er2_cap_id_ok($c['id'] ?? null)) $gone[(string)$key][] = $c['id'];
            }
            if ($keep) $m['caps'][$key] = $keep; else unset($m['caps'][$key]);
        }
        foreach (er2_map($m['det']) as $key => $det) {
            if ((int)($det['ts'] ?? 0) < $detLimit) { unset($m['det'][$key]); $nDet++; }
        }
    });
    $n = 0;
    foreach ($gone as $key => $ids) { er2_cap_unlink((string)$key, $ids); $n += count($ids); }
    // Fichiers orphelins (index perdu) et dossiers vides
    $root = er2_cap_root();
    if (is_dir($root)) {
        foreach (scandir($root) ?: [] as $d) {
            if (!er2_cap_key_ok($d) || !is_dir("$root/$d")) continue;
            foreach (glob("$root/$d/*.php") ?: [] as $f) if (filemtime($f) < $limit) { @unlink($f); }
            foreach (glob("$root/$d/*.tmp") ?: [] as $f) if (filemtime($f) < time() - 3600) @unlink($f);
            if (!array_diff(scandir("$root/$d") ?: [], ['.', '..'])) @rmdir("$root/$d");
        }
    }
    return ['caps' => $n, 'det' => $nDet];
}

/* ---------- rapprochement des pseudos ---------- */

/** Membres placés dans l'événement : [id => ['id','n','part','keys'=>[norm…]]]. */
function er2_cap_roster(array $db, array $ev): array {
    $out = [];
    foreach ($ev['parts'] as $p) {
        foreach (er2_event_members($db, $ev, (string)$p) as $id) {
            $m = $db['members'][$id];
            $keys = [er2_norm($m['n'])];
            foreach (er2_map($m['aka'] ?? null) as $a) if (is_string($a)) $keys[] = er2_norm($a);
            foreach (['k', 'o'] as $k) if (is_string($m[$k] ?? null)) $keys[] = er2_norm($m[$k]);
            $out[$id] = ['id' => $id, 'n' => $m['n'], 'part' => (string)$p, 'name' => er2_norm($m['n']),
                'aka' => array_values(array_filter(er2_map($m['aka'] ?? null), 'is_string')),
                'keys' => array_values(array_unique(array_filter($keys, fn($k) => $k !== '')))];
        }
    }
    return $out;
}

/**
 * Rapprochement d'un pseudo lu : pseudo, puis alias appris, puis alias V1 → present ;
 * sinon Levenshtein ≤ 2 (5 caractères ou plus) → assoc avec suggestion ; sinon assoc seul.
 */
function er2_match_read(array $roster, string $read): array {
    $r = er2_norm($read);
    if ($r === '') return ['st' => 'assoc', 'mid' => null, 'suggest' => null];
    foreach ($roster as $id => $m) if ($m['name'] === $r) return ['st' => 'present', 'mid' => $id, 'suggest' => null];
    foreach ($roster as $id => $m) if (in_array($r, $m['keys'], true)) return ['st' => 'present', 'mid' => $id, 'suggest' => null];
    $best = null; $dist = 3;
    if (mb_strlen($r) >= 5) {
        foreach ($roster as $id => $m) {
            foreach ($m['keys'] as $k) {
                if (mb_strlen($k) < 3) continue;
                $d = levenshtein($r, $k);
                if ($d < $dist) { $dist = $d; $best = $id; }
            }
        }
    }
    return ['st' => 'assoc', 'mid' => null, 'suggest' => $best];
}

/** Libellé du groupe d'une partie pour l'affichage (« Aube », sinon « Partie 4.2 »). */
function er2_cap_group(array $db, array $ev, ?string $part): string {
    if ($part === null || $part === '') return '';
    $n = er2_cap_part_name($db, $ev, $part);
    return $n !== '' ? $n : er2_cap_part_label($part);
}

/**
 * Vue officier des détections d'un événement :
 * {event,label,date,time,clan,noteClan,exists,ts,by,items[…+n,home,group,sn],enemies,validated,notseen,roster,counts,parts}
 */
function er2_det_view(array $db, array $ev, ?array $media = null): array {
    $media = $media ?? er2_media_read();
    $det = er2_map($media['det'][$ev['key']] ?? null);
    $roster = er2_cap_roster($db, $ev);
    $items = [];
    $present = [];
    $withItem = [];
    $counts = ['present' => 0, 'assoc' => 0, 'notseen' => 0, 'ignored' => 0];
    foreach (er2_map($det['items'] ?? null) as $it) {
        if (!is_array($it)) continue;
        $mid = is_string($it['mid'] ?? null) && isset($roster[$it['mid']]) ? $it['mid'] : null;
        $sug = is_string($it['suggest'] ?? null) && isset($roster[$it['suggest']]) ? $it['suggest'] : null;
        $st = in_array($it['st'] ?? '', ['present', 'assoc', 'notseen', 'ignored'], true) ? $it['st'] : 'assoc';
        if ($st === 'present' && !$mid) $st = 'assoc';
        $read = (string)($it['read'] ?? '');
        $rp = is_string($it['part'] ?? null) ? $it['part'] : null;
        $row = ['i' => (int)($it['i'] ?? count($items)), 'read' => $read, 'part' => $rp, 'st' => $st, 'mid' => $mid, 'suggest' => $sug,
            'manual' => !empty($it['manual']),
            'n' => $mid ? $roster[$mid]['n'] : null, 'home' => $mid ? $roster[$mid]['part'] : null,
            'group' => $mid ? er2_cap_group($db, $ev, $roster[$mid]['part']) : '',
            'sn' => $sug ? $roster[$sug]['n'] : null, 'sgroup' => $sug ? er2_cap_group($db, $ev, $roster[$sug]['part']) : ''];
        if ($mid) $withItem[$mid] = true;
        if ($st === 'present') $present[$mid] = true;
        $counts[$st]++;
        $items[] = $row;
    }
    $notseen = [];
    foreach ($roster as $id => $m) {
        if (isset($present[$id])) continue;
        $notseen[] = ['id' => $id, 'n' => $m['n'], 'part' => $m['part'], 'group' => er2_cap_group($db, $ev, $m['part']), 'item' => isset($withItem[$id])];
    }
    usort($notseen, fn($a, $b) => strcasecmp($a['n'], $b['n']));
    $rosterOut = array_values(array_map(fn($m) => ['id' => $m['id'], 'n' => $m['n'], 'part' => $m['part'], 'group' => er2_cap_group($db, $ev, $m['part'])], $roster));
    usort($rosterOut, fn($a, $b) => strcasecmp($a['n'], $b['n']));
    $parts = [];
    foreach ($ev['parts'] as $p) $parts[] = ['p' => (string)$p, 'name' => er2_cap_part_name($db, $ev, (string)$p), 'label' => er2_cap_part_label((string)$p)];
    return ['event' => $ev['key'], 'label' => $ev['label'], 'date' => $ev['date'], 'time' => $ev['time'], 'type' => $ev['type'],
        'exists' => (bool)$det, 'ts' => (int)($det['ts'] ?? 0), 'by' => (string)($det['by'] ?? ''),
        'clan' => (string)($det['clan'] ?? ''), 'noteClan' => (string)($db['notes'][$ev['keys']['rk']]['clan'] ?? ''),
        'items' => $items, 'enemies' => array_values(array_filter(er2_map($det['enemies'] ?? null), 'is_string')),
        'validated' => isset($det['validated']) && $det['validated'] ? (int)$det['validated'] : null,
        'notseen' => $notseen, 'roster' => $rosterOut, 'counts' => $counts + ['notseenMembers' => count($notseen)], 'parts' => $parts];
}

/** Nettoie un pseudo lu (≤ 32 caractères, sans caractères de contrôle). */
function er2_cap_clean_name($v, int $max = 32): string {
    if (!is_string($v)) return '';
    $v = trim(preg_replace('/[\x00-\x1f\x7f]/u', '', $v) ?? '');
    return mb_substr($v, 0, $max);
}

/**
 * Enregistre une proposition de détection (remplace la proposition en attente, jamais une validée).
 * $list : [{name, part?, side, capture_id?}] ; renvoie {present, assoc, notseen, enemies} ou une chaîne d'erreur.
 */
function er2_det_submit(array $db, array $ev, array $list, ?string $clan, string $by) {
    if (count($list) > ER2_DET_MAX) return 'Trop de pseudos (300 au maximum).';
    $roster = er2_cap_roster($db, $ev);
    $items = []; $enemies = [];
    foreach ($list as $x) {
        if (!is_array($x)) continue;
        $name = er2_cap_clean_name($x['name'] ?? '');
        if ($name === '') continue;
        $side = ($x['side'] ?? 'ally') === 'enemy' ? 'enemy' : 'ally';
        if ($side === 'enemy') { if (!in_array($name, $enemies, true)) $enemies[] = $name; continue; }
        $part = is_string($x['part'] ?? null) && in_array($x['part'], $ev['parts'], true) ? $x['part'] : null;
        $m = er2_match_read($roster, $name);
        $it = ['i' => count($items), 'read' => $name, 'part' => $part, 'side' => 'ally', 'mid' => $m['mid'], 'suggest' => $m['suggest'], 'st' => $m['st']];
        if (er2_cap_id_ok($x['capture_id'] ?? null)) $it['cap'] = $x['capture_id'];
        $items[] = $it;
    }
    $enemies = array_slice($enemies, 0, ER2_DET_MAX);
    $err = null;
    er2_media_update(function (&$m) use ($ev, $items, $enemies, $clan, $by, &$err) {
        $cur = er2_map($m['det'][$ev['key']] ?? null);
        if (!empty($cur['validated'])) { $err = 'Ces présences sont déjà validées : la proposition n\'est plus modifiable.'; return; }
        $m['det'][$ev['key']] = ['ts' => time(), 'by' => $by, 'clan' => $clan !== null && $clan !== '' ? $clan : (string)($cur['clan'] ?? ''),
            'items' => $items, 'enemies' => $enemies, 'validated' => null];
    });
    if ($err) return $err;
    $present = [];
    foreach ($items as $it) if ($it['st'] === 'present') $present[$it['mid']] = true;
    return ['present' => count($present), 'assoc' => count(array_filter($items, fn($i) => $i['st'] === 'assoc')),
        'notseen' => count(array_diff_key($roster, $present)), 'enemies' => count($enemies)];
}
