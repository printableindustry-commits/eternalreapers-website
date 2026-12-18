<?php
// Eternal Reapers V2 — stockage, comptes et droits.

const ER2_DIR = __DIR__ . '/data';
const ER2_GUARD = "<?php http_response_code(404); exit; ?>\n"; // les données restent illisibles même sans .htaccess
const ER2_WAR_START = '2026-11-26';
const ER2_TZ = 'Europe/Paris';
const ER2_SESSION_DAYS = 400; // membres : durée maximale acceptée par les navigateurs, prolongée à chaque visite
const ER2_OFFICER_DAYS = 30;  // espace officiers (mot de passe)

date_default_timezone_set(ER2_TZ);

function er2_out($d, $code = 200) {
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Robots-Tag: noindex, nofollow');
    header('X-Content-Type-Options: nosniff');
    echo json_encode($d, JSON_UNESCAPED_UNICODE);
    exit;
}
function er2_fail($code, $msg) { er2_out(['error' => $msg], $code); }

function er2_classes() { return ['T', 'De', 'C', 'Ne', 'Bk', 'M', 'D', 'Dh', 'B', 'S']; }

/* ---------- fichiers de données ---------- */

function er2_read($name) {
    if (!preg_match('/^[a-z][a-z0-9_-]{0,31}$/', (string)$name)) er2_fail(500, 'nom de données invalide');
    $f = ER2_DIR . "/$name.php";
    if (!is_file($f)) return null;
    $raw = file_get_contents($f);
    $j = json_decode(substr($raw, strlen(ER2_GUARD)), true);
    if (!is_array($j)) er2_fail(500, 'données illisibles'); // ne jamais réinitialiser par-dessus un fichier abîmé
    return $j;
}

/** Lecture-modification-écriture sous verrou, écriture atomique. $fn reçoit les données par référence. */
function er2_update($name, callable $fn, ?callable $init = null) {
    if (!is_dir(ER2_DIR)) @mkdir(ER2_DIR, 0755, true);
    $lock = fopen(ER2_DIR . "/$name.lock", 'c');
    if (!$lock || !flock($lock, LOCK_EX)) er2_fail(500, 'stockage indisponible');
    $cur = er2_read($name);
    $isNew = $cur === null;
    if ($isNew) $cur = $init ? $init() : [];
    $before = $cur;
    $res = $fn($cur);
    if ($isNew || $cur !== $before) {
        $tmp = ER2_DIR . "/$name.tmp";
        if (file_put_contents($tmp, ER2_GUARD . json_encode($cur, JSON_UNESCAPED_UNICODE)) === false
            || !rename($tmp, ER2_DIR . "/$name.php")) er2_fail(500, 'écriture impossible');
    }
    flock($lock, LOCK_UN);
    fclose($lock);
    return $res;
}

const ER2_DB_VERSION = 2;

/** Base principale, migrée au besoin (additive, sauvegardée une fois avant la montée de version). */
function er2_db() {
    $db = er2_read('db');                                  // 500 si illisible (jamais de réinitialisation)
    $v = (int)($db['v'] ?? 1);
    if ($db !== null && $v > ER2_DB_VERSION) er2_fail(500, 'Données plus récentes que le code : restaurer le code à jour.');
    if ($db !== null && !empty($db['ranksSet']) && $v === ER2_DB_VERSION) return $db;
    if ($db !== null && $v < ER2_DB_VERSION) er2_backup('pre-v' . ER2_DB_VERSION);   // copie brute, une seule fois
    $from = $db === null ? 0 : $v;
    $res = er2_update('db', function (&$d) {
        if ((int)($d['v'] ?? 1) > ER2_DB_VERSION) er2_fail(500, 'Données plus récentes que le code : restaurer le code à jour.');
        er2_default_ranks($d);
        er2_migrate($d);
        return $d;
    }, 'er2_build_from_v1');
    if ($from > 0 && $from < ER2_DB_VERSION) er2_log('migrate', ['from' => $from, 'to' => ER2_DB_VERSION], 'système');
    return $res;
}

/** Additive et idempotente : n'ajoute que des clés absentes et ne modifie aucune valeur existante. */
function er2_migrate(array &$d): void {
    if ((int)($d['v'] ?? 1) < 2) {
        $d['events']   = er2_map($d['events'] ?? null) + ['seq' => 0, 'over' => [], 'list' => []];
        $d['absences'] = er2_map($d['absences'] ?? null);
        foreach (['points', 'allianceClans', 'campLog'] as $k) $d[$k] = is_array($d[$k] ?? null) ? $d[$k] : [];
        foreach (['seqAbs', 'seqPts', 'seqCl'] as $k) $d[$k] = (int)($d[$k] ?? 0);
        $d['settings'] = er2_map($d['settings'] ?? null) + er2_settings_defaults_v2();
        $d['v'] = 2;
    }
    // if ($d['v'] < 3) { … }   // montées futures, toujours additives
}
function er2_map($x): array { return is_array($x) ? $x : []; }
/** Messages de relance enregistrés par un chef : [{id, n, t}] (clé relTpl de db, par identifiant de compte). */
function er2_rel_tpls(array $db, string $uid): array {
    $out = [];
    foreach (er2_map(er2_map($db['relTpl'] ?? null)[$uid] ?? null) as $t)
        if (is_array($t) && is_string($t['id'] ?? null) && is_string($t['n'] ?? null) && is_string($t['t'] ?? null)) $out[] = ['id' => $t['id'], 'n' => $t['n'], 't' => $t['t']];
    return $out;
}

/** Réglages ajoutés par la v2 (valeurs par défaut). */
function er2_settings_defaults_v2(): array {
    return [
        'clanName' => 'Eternal Reapers', 'alliance' => '', 'contactUrl' => '', 'publicPage' => true, 'allianceShow' => false,
        'strictRanks' => false, 'camp' => 'immortel', 'campChangedAt' => null,
        'times' => ['g' => '20:30', 'r' => '21:00'],
        'labels' => ['g' => 'Guerre des ombres', 'r' => 'Veillée / Rite'],
        'vis' => ['g' => 'public', 'r' => 'public'],
        'layouts' => ['g' => '12', 'r' => '12', 'vl' => '12', 'tw' => '1x10', 'o' => '1x30', 'ombre' => []],
        'notify' => ['absOn' => true, 'remOn' => false, 'remDelay' => 120, 'remKinds' => ['g', 'r', 'vl', 'tw', 'o']],
        'retentionDays' => 60,
    ];
}

/**
 * Copie brute de db.php dans data/backup/db-<YYYYmmdd-His>-<raison>.php.
 * « pre-v2 » (et toute raison « pre-… ») n'est faite qu'une fois et n'est jamais purgée ;
 * les autres raisons (« daily ») sont gardées par 7.
 */
function er2_backup(string $reason): ?string {
    $reason = preg_replace('/[^a-z0-9-]/', '', strtolower($reason)) ?: 'manuel';
    $src = ER2_DIR . '/db.php';
    if (!is_file($src)) return null;
    $dir = ER2_DIR . '/backup';
    if (!is_dir($dir) && !@mkdir($dir, 0755, true) && !is_dir($dir)) er2_fail(500, 'sauvegarde impossible');
    $once = strpos($reason, 'pre-') === 0;
    if ($once && glob($dir . "/db-*-$reason.php")) return null;
    $dst = $dir . '/db-' . date('Ymd-His') . "-$reason.php";
    if (!@copy($src, $dst)) er2_fail(500, 'sauvegarde impossible');
    if (!$once) {
        $all = glob($dir . "/db-*-$reason.php") ?: [];
        sort($all);
        while (count($all) > 7) @unlink(array_shift($all));
    }
    return $dst;
}
/** Chef de clan et officiers de départ, posés une seule fois ; ensuite ils se gèrent dans l'espace officiers. */
function er2_default_ranks(&$d) {
    if (!empty($d['ranksSet'])) return;
    $defaults = ['landric' => 'chef_clan', 'vane' => 'officier', 'misskha' => 'officier', 'marlboro' => 'officier', 'ariraya' => 'officier'];
    foreach ($d['members'] as $id => $m) {
        $rank = $defaults[er2_norm($m['n'])] ?? null;
        if ($rank && !empty($m['a'])) $d['members'][$id]['rank'] = $rank;
    }
    $d['ranksSet'] = 1;
}

/* ---------- noms et codes ---------- */

/** Minuscules, sans accents ni ponctuation : « Vané » et « vane » sont identiques. */
function er2_norm($s) {
    $s = (string)$s;
    if (class_exists('Normalizer')) {
        $d = Normalizer::normalize($s, Normalizer::FORM_D);
        if ($d !== false) $s = preg_replace('/\p{Mn}+/u', '', $d);
    } else {
        $s = strtr($s, ['à'=>'a','â'=>'a','ä'=>'a','é'=>'e','è'=>'e','ê'=>'e','ë'=>'e','î'=>'i','ï'=>'i','ô'=>'o','ö'=>'o','ù'=>'u','û'=>'u','ü'=>'u','ç'=>'c',
                       'À'=>'a','Â'=>'a','É'=>'e','È'=>'e','Ê'=>'e','Î'=>'i','Ô'=>'o','Û'=>'u','Ç'=>'c']);
    }
    return preg_replace('/[^\p{L}\p{N}]+/u', '', mb_strtolower($s));
}

/**
 * Nouveau code d'activation « Pseudo-1234 ». Il garde le pseudo du moment : un renommage ne le casse pas.
 * Le mot de passe personnel est effacé : la personne en choisira un nouveau après sa connexion par ce code.
 */
function er2_set_code(&$db, $id) {
    $m = $db['members'][$id];
    do {
        $pin = str_pad((string)random_int(0, 9999), 4, '0', STR_PAD_LEFT);
        $clash = false;
        $code = er2_norm($m['n']) . $pin;
        foreach ($db['members'] as $o) {
            if ($o['id'] !== $id && ($o['pin'] ?? '') !== '' && er2_code_key($o) === $code) $clash = true;
        }
    } while ($clash);
    $db['members'][$id]['pin'] = $pin;
    $db['members'][$id]['login'] = $m['n'];
    unset($db['members'][$id]['lid'], $db['members'][$id]['lidTs']);
    er2_recov_clear($db, (string)$id);            // la demande « mot de passe oublié » est servie
}

/* ---------- « Mot de passe oublié » : demandes d'un nouvel accès (db.recov : identifiant => heure de la demande) ----------
 * Une demande ne change rien au compte et ne donne rien à la personne qui la fait : elle prévient les officiers (et le chef de
 * guerre de l'équipe), qui envoient un nouveau code au joueur qu'ils connaissent déjà. Elle s'efface quand le joueur se reconnecte,
 * quand un nouveau code est créé, quand un officier l'écarte, ou au bout de ER2_RECOV_DAYS jours. */
const ER2_RECOV_DAYS = 14;
/** Demandes en attente, la plus ancienne d'abord : [{id, ts}] (membres actifs seulement). */
function er2_recov_list(array $db): array {
    $out = [];
    foreach (er2_map($db['recov'] ?? null) as $id => $ts) {
        if (empty($db['members'][$id]['a']) || (int)$ts < time() - ER2_RECOV_DAYS * 86400) continue;
        $out[] = ['id' => (string)$id, 'ts' => (int)$ts];
    }
    usort($out, fn($a, $b) => $a['ts'] <=> $b['ts']);
    return $out;
}
function er2_recov_clear(array &$db, string $id): void {
    unset($db['recov'][$id]);
    if (isset($db['recov']) && !$db['recov']) unset($db['recov']);
}

/* ---------- mot de passe personnel (champ « lid » : seulement son empreinte ; l'ancien ID de connexion en tient lieu) ---------- */

/**
 * Clé serveur des empreintes de mots de passe personnels, gardée dans data/secrets.php (jamais dans db.php, jamais renvoyée).
 * $create = true : la crée si besoin (à n'appeler que sans autre verrou tenu). Renvoie '' si absente et non créée.
 */
function er2_lid_secret(bool $create = false): string {
    $k = (string)(er2_secrets_read()['lidKey'] ?? '');
    if ($k !== '' || !$create) return $k;
    return (string)er2_secrets_update(function (&$s) {
        if (!is_string($s['lidKey'] ?? null) || strlen($s['lidKey']) !== 64) $s['lidKey'] = bin2hex(random_bytes(32));
        return $s['lidKey'];
    });
}
/** Empreinte d'un mot de passe personnel déjà normalisé (er2_norm). */
function er2_lid_hash(string $norm, string $key): string { return hash_hmac('sha256', $norm, $key); }
/** Ce qui est enregistré dans lid : bcrypt de l'empreinte, lent à calculer. Un vol des fichiers ne permet plus d'essayer des millions de mots de passe. */
function er2_lid_store(string $h): string { return password_hash($h, PASSWORD_BCRYPT, ['cost' => 10]); }
function er2_lid_slow($lid): bool { return is_string($lid) && strpos($lid, '$2y$') === 0; }
/** $h (er2_lid_hash de la saisie) est-il le mot de passe enregistré ? Ancien format (jusqu'à la 7.9) : l'empreinte elle-même.
 *  Même durée sans compte ou sans mot de passe enregistré (empreinte factice) : le temps de réponse ne dit pas si un pseudo existe. */
function er2_lid_ok($lid, string $h): bool {
    $slow = er2_lid_slow($lid);
    $ok = password_verify($h, $slow ? $lid : ER2_ROOT_DUMMY);
    return $slow ? $ok && $h !== '' : $h !== '' && is_string($lid) && $lid !== '' && hash_equals($lid, $h);
}
/**
 * Passe au format lent les mots de passe encore à l'ancien format : $first d'abord, puis d'autres comptes, $max au plus.
 * L'empreinte déjà enregistrée suffit : personne n'a rien à refaire. Appelée après une connexion et par la tâche planifiée.
 * Le calcul se fait hors verrou ; un mot de passe changé entre-temps n'est pas touché. Renvoie le nombre de comptes passés.
 */
function er2_lid_harden(int $max, string $first = ''): int {
    $old = [];
    foreach (er2_map(er2_db()['members'] ?? null) as $id => $m)
        if (is_string($m['lid'] ?? null) && $m['lid'] !== '' && !er2_lid_slow($m['lid'])) $old[(string)$id] = $m['lid'];
    if (!$old) return 0;
    if (isset($old[$first])) $old = [$first => $old[$first]] + $old;
    $new = [];
    foreach (array_slice($old, 0, $max, true) as $id => $h) $new[$id] = [$h, er2_lid_store($h)];
    return er2_update('db', function (&$d) use ($new) {
        $n = 0;
        foreach ($new as $id => [$h, $s]) if (($d['members'][$id]['lid'] ?? null) === $h) { $d['members'][$id]['lid'] = $s; $n++; }
        return $n;
    });
}

/** Mots trop courants : refusés seuls ou entourés de chiffres (« diablo2026 », « 123azerty »). */
const ER2_PW_COMMON = ['diablo', 'diabloimmortal', 'immortal', 'immortel', 'eternal', 'eternalreaper', 'eternalreapers', 'reaper', 'reapers', 'blizzard',
    'password', 'passw0rd', 'motdepasse', 'motdepass', 'mdp', 'azerty', 'azertyuiop', 'qwerty', 'qwertyuiop', 'admin', 'administrateur', 'officier', 'membre',
    'bonjour', 'salut', 'soleil', 'loulou', 'doudou', 'chouchou', 'coucou', 'jetaime', 'iloveyou', 'football', 'marseille', 'france', 'test', 'welcome',
    'barbare', 'sorcier', 'moine', 'croise', 'necromancien', 'demonhunter', 'bloodknight', 'tempete', 'druide', 'demoniste', 'abc', 'abcd', 'abcdef', 'a', 'aa', 'aaa'];

/**
 * Contrôle du mot de passe personnel proposé par le membre $id. Renvoie la forme normalisée, ou échoue (400) avec un message clair.
 * Règles : 8 à 40 caractères, pas d'espace au début ni à la fin, au moins 8 lettres ou chiffres ; différent du pseudo et des alias ;
 * ne contient pas le pseudo entier ; pas un mot trop courant. Deux membres peuvent avoir le même : rien n'est dit à ce sujet, car
 * un refus apprendrait à l'un le mot de passe de l'autre. La connexion se fait avec le pseudo, les comptes ne se mélangent pas.
 */
function er2_lid_check(array $db, string $id, $raw): string {
    if (!is_string($raw)) er2_fail(400, 'Mot de passe invalide.');
    if (preg_match('/[\x00-\x1f\x7f]/u', $raw) || !mb_check_encoding($raw, 'UTF-8')) er2_fail(400, 'Le mot de passe contient un caractère non permis.');
    if ($raw !== trim($raw)) er2_fail(400, 'Pas d\'espace au début ni à la fin du mot de passe.');
    $len = mb_strlen($raw);
    if ($len < 8 || $len > 40) er2_fail(400, 'Le mot de passe doit faire de 8 à 40 caractères.');
    $n = er2_norm($raw);
    if (mb_strlen($n) < 8) er2_fail(400, 'Le mot de passe doit contenir au moins 8 lettres ou chiffres.');
    if (!preg_match('/\p{L}/u', $n) || !preg_match('/\p{N}/u', $n)) er2_fail(400, 'Le mot de passe doit contenir au moins une lettre et un chiffre.');
    $m = $db['members'][$id];
    $names = [er2_norm($m['n'] ?? ''), er2_norm($m['login'] ?? '')];
    foreach (er2_map($m['aka'] ?? null) as $a) if (is_string($a)) $names[] = er2_norm($a);
    foreach (array_filter($names) as $x) if ($n === $x) er2_fail(400, 'Le mot de passe doit être différent de ton pseudo et de tes pseudos en jeu.');
    $self = er2_norm($m['n'] ?? '');
    if ($self !== '' && mb_strpos($n, $self) !== false) er2_fail(400, 'Le mot de passe ne doit pas contenir ton pseudo.');
    $core = preg_replace('/^\p{N}+|\p{N}+$/u', '', $n);
    if (in_array($core, ER2_PW_COMMON, true) || count(array_unique(mb_str_split($n))) < 4) er2_fail(400, 'Ce mot de passe est trop facile à deviner : choisis-en un autre.');
    return $n;
}
/** Forme comparable du code d'un membre. */
function er2_code_key($m) { return er2_norm($m['login'] ?? $m['n']) . $m['pin']; }

/* ---------- initialisation depuis la V1 (la V1 est seulement lue) ---------- */

function er2_v1_json($name) {
    $f = __DIR__ . "/../eternalreapers/data/$name.json";
    if (!is_file($f)) return null;
    $j = json_decode(file_get_contents($f), true);
    return is_array($j) ? $j : null;
}

function er2_v1_roster() {
    $r = er2_v1_json('roster');
    if ($r && ($r['v'] ?? 1) >= 2) return $r;
    $lib = __DIR__ . '/../eternalreapers/lib.php';
    if (!is_file($lib)) return null;
    require_once $lib;
    if (!$r) $r = er_seed();
    er_migrate($r); // sur une copie en mémoire : rien n'est écrit dans la V1
    return $r;
}

function er2_build_from_v1() {
    $v1 = er2_v1_roster();
    if (!$v1) er2_fail(500, 'liste de départ introuvable (dossier eternalreapers manquant)');
    $db = ['v' => 1, 'seq' => 0, 'teams' => [], 'members' => [], 'presence' => [], 'avail' => [],
           'results' => [], 'notes' => [], 'settings' => ['riteDays' => [4, 6], 'weeks' => 4]];
    $add = function ($m, $team) use (&$db) {
        $id = $m['id'];
        $db['members'][$id] = ['id' => $id, 'n' => $m['n'], 'c' => $m['c'], 'r' => (string)($m['r'] ?? ''),
            'a' => empty($m['a']) ? 0 : 1, 'team' => $team, 'pin' => '',
            'discord' => '', 'discordId' => '', 'btag' => ''];
        foreach (['o', 'k', 'x', 'lt'] as $k) if (isset($m[$k])) $db['members'][$id][$k] = $m[$k];
        if (preg_match('/^m(\d+)$/', $id, $x)) $db['seq'] = max($db['seq'], (int)$x[1]);
    };
    foreach ($v1['teams'] as $t => $team) {
        $t = (string)$t;
        $db['teams'][$t] = ['leader' => $team['leader'] ?? null];
        foreach ($team['m'] as $m) $add($m, $t);
        if (!$db['teams'][$t]['leader']) {
            foreach ($team['m'] as $m) if (!empty($m['a'])) { $db['teams'][$t]['leader'] = $m['id']; break; }
        }
    }
    foreach ($v1['pool'] ?? [] as $m) $add($m, '');
    foreach (array_keys($db['members']) as $id) if (!empty($db['members'][$id]['a'])) er2_set_code($db, $id);
    er2_import_v1($db);
    return $db;
}

/** Reprend l'historique V1. Une valeur déjà saisie en V2 n'est jamais écrasée. */
function er2_import_v1(&$db) {
    $n = 0;
    foreach (er2_v1_json('presence') ?? [] as $id => $row) {
        if (!isset($db['members'][$id])) continue;
        if (isset($row['r']) && $row['r'] !== '' && empty($db['members'][$id]['rSet'])) $db['members'][$id]['r'] = (string)$row['r'];
        foreach ($row['d'] ?? [] as $date => $e) {
            foreach (['p', 'v', 't'] as $k) {
                if (!empty($e[$k]) && empty($db['presence'][$id][$date][$k])) { $db['presence'][$id][$date][$k] = $e[$k]; if ($k !== 't') $n++; }
            }
        }
    }
    foreach (er2_v1_json('results') ?? [] as $date => $teams) {
        foreach ($teams as $t => $res) if (!isset($db['results'][$date][$t])) { $db['results'][$date][$t] = $res; $n++; }
    }
    foreach (er2_v1_json('notes') ?? [] as $date => $row) {
        foreach (['clan', 'note'] as $k) if (!empty($row[$k]) && empty($db['notes'][$date][$k])) { $db['notes'][$date][$k] = $row[$k]; $n++; }
    }
    return $n;
}

/* ---------- sessions persistantes ---------- */

// Deux espaces indépendants, chacun avec son cookie : un officier reste connecté à sa fiche de membre
function er2_space() { return ($_SERVER['HTTP_X_ER2_SPACE'] ?? '') === 'officiers' ? 'officiers' : 'membre'; }
function er2_cookie_name($space) { return $space === 'officiers' ? 'er2o' : 'er2'; }
function er2_days($uid) { return $uid === 'admin' ? ER2_OFFICER_DAYS : ER2_SESSION_DAYS; }
function er2_config() { return require __DIR__ . '/config.php'; }
/** Empreinte du mot de passe : le changer déconnecte tous les officiers. */
function er2_password_mark() { return substr(hash('sha256', er2_config()['password_hash']), 0, 16); }

/* ---------- mot de passe root (accès de secours du propriétaire, espace officiers seulement) ---------- */
// Seule son empreinte bcrypt est gardée : secrets.php « rootHash » (posé depuis l'espace officiers), sinon config.php
// « root_password_hash » (posé à la main sur le serveur). Jamais dans db.php, jamais renvoyée, jamais journalisée.
// Empreinte factice : vérifiée quand aucun mot de passe root n'existe, pour que réponses et durées soient les mêmes.
const ER2_ROOT_DUMMY = '$2y$10$RpzfBIaYhJIdRDggR/9rNORGLw6kIlre44/epiG8f9bQtXCuOuXQu';
function er2_root_hash(): string {
    $h = er2_secrets_read()['rootHash'] ?? '';
    if (!is_string($h) || $h === '') $h = er2_config()['root_password_hash'] ?? '';
    // Seule une empreinte bcrypt de coût 10 est acceptée : même durée de vérification que l'empreinte factice
    // (aucun indice de temps sur l'existence d'un mot de passe root) ; une empreinte mal collée ou d'un autre coût = absente
    if (!is_string($h) || !preg_match('/^\$2y\$10\$[.\/A-Za-z0-9]{53}$/', $h)) return '';
    return $h;
}
const ER2_ROOT_MAX = 72;          // octets : bcrypt ignore la suite
const ER2_ROOT_DAYS = 1;          // session root : 1 jour, jamais prolongée
/** Empreinte courte du mot de passe root ('' s'il n'y en a pas) : le changer déconnecte les sessions root. */
function er2_root_mark(): string {
    $h = er2_root_hash();
    return $h === '' ? '' : substr(hash('sha256', 'root|' . $h), 0, 16);
}
/** Vérification du mot de passe root (toujours un password_verify, même sans mot de passe root). */
function er2_root_verify($password, ?string &$mark = null): bool {
    $h = er2_root_hash();
    $ok = is_string($password) && strlen($password) <= ER2_ROOT_MAX && password_verify($password, $h !== '' ? $h : ER2_ROOT_DUMMY);
    $mark = ($ok && $h !== '') ? substr(hash('sha256', 'root|' . $h), 0, 16) : '';
    return $ok && $h !== '';
}

function er2_cookie($space, $value, $expires) {
    $dir = rtrim(str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? '/')), '/') . '/';
    setcookie(er2_cookie_name($space), $value, ['expires' => $expires, 'path' => $dir, 'httponly' => true, 'samesite' => 'Lax',
        'secure' => !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off']);
}

/** $root : session officiers ouverte par le mot de passe root (marquée root, liée à l'empreinte root). */
function er2_session_create($uid, bool $root = false, string $rootMark = '') {
    $token = bin2hex(random_bytes(32));
    $exp = time() + ($root ? ER2_ROOT_DAYS : er2_days($uid)) * 86400;
    $s = ['uid' => $uid, 'exp' => $exp, 'seen' => time()];
    if ($uid === 'admin') $s['pw'] = er2_password_mark();
    if (er2_is_sys($uid)) $s['pw'] = er2_sys_mark($uid);
    // Session root : liée à l'empreinte VÉRIFIÉE (si le mot de passe a changé entre-temps, la session est déjà invalide)
    if ($uid === 'admin' && $root) { $s['root'] = 1; $s['pw'] = $rootMark !== '' ? $rootMark : er2_root_mark(); }
    er2_update('auth', function (&$a) use ($token, $s) {
        foreach ($a['sessions'] ?? [] as $h => $o) if ($o['exp'] < time()) unset($a['sessions'][$h]);
        $a['sessions'][hash('sha256', $token)] = $s;
    });
    er2_cookie($uid === 'admin' ? 'officiers' : 'membre', $token, $exp);
}

/** Identifiant connecté dans un espace, ou null. Prolonge la session une fois par jour ($touch = false : lecture seule). */
function er2_session_uid($space = null, $touch = true) {
    $space = $space ?? er2_space();
    $g = er2_session_get($space);
    if (!$g) return null;
    [$h, $s] = $g;
    $token = $_COOKIE[er2_cookie_name($space)];
    if ($touch && empty($s['root']) && $s['seen'] < time() - 86400) {
        $exp = time() + er2_days($s['uid']) * 86400;
        er2_update('auth', function (&$a) use ($h, $exp) {
            if (isset($a['sessions'][$h])) { $a['sessions'][$h]['exp'] = $exp; $a['sessions'][$h]['seen'] = time(); }
        });
        er2_cookie($space, $token, $exp);
    }
    return $s['uid'];
}

/** Session valide de la requête dans un espace : [empreinte, enregistrement], ou null. Lecture seule. */
function er2_session_get(string $space): ?array {
    $h = er2_session_hash($space);
    if ($h === null) return null;
    $s = (er2_read('auth')['sessions'] ?? [])[$h] ?? null;
    if (!is_array($s) || $s['exp'] < time()) return null;
    // Une session n'est valable que dans son propre espace
    if (($s['uid'] === 'admin') !== ($space === 'officiers')) return null;
    if ($s['uid'] === 'admin') {
        // Session officiers : liée au mot de passe commun, ou au mot de passe root si elle a été ouverte avec lui
        $mark = !empty($s['root']) ? er2_root_mark() : er2_password_mark();
        if ($mark === '' || !hash_equals($mark, (string)($s['pw'] ?? ''))) return null;
    }
    // Compte de consultation : la session suit l'empreinte de config.php (changée ou retirée = session coupée)
    if (er2_is_sys($s['uid'])) { $mk = er2_sys_mark($s['uid']); if ($mk === '' || !hash_equals($mk, (string)($s['pw'] ?? ''))) return null; }
    return [$h, $s];
}
/** La requête (espace officiers) vient-elle d'une session root valide ? */
function er2_session_is_root(): bool {
    if (er2_space() !== 'officiers') return false;
    $g = er2_session_get('officiers');
    return $g !== null && !empty($g[1]['root']);
}

function er2_session_destroy() {
    $space = er2_space();
    $token = $_COOKIE[er2_cookie_name($space)] ?? '';
    if (is_string($token) && $token !== '') {
        er2_update('auth', function (&$a) use ($token) { unset($a['sessions'][hash('sha256', $token)]); });
    }
    er2_cookie($space, '', time() - 3600);
}

/**
 * Déconnecte une personne de tous ses appareils (nouveau code, départ, changement de rôle).
 * $keep : empreinte d'une session à garder (celle de la requête en cours, après le choix d'un mot de passe).
 */
function er2_revoke($uid, ?string $keep = null) {
    er2_update('auth', function (&$a) use ($uid, $keep) {
        foreach ($a['sessions'] ?? [] as $h => $s) if ($s['uid'] === $uid && $h !== $keep) unset($a['sessions'][$h]);
        foreach (array_keys($a['fails'] ?? []) as $k) if ($k === "u:$uid" || $k === "o:$uid" || strpos((string)$k, "u:$uid@") === 0) unset($a['fails'][$k]);
    });
}
/** Empreinte de la session de la requête dans un espace (clé de auth.sessions), ou null. */
function er2_session_hash($space = null): ?string {
    $token = $_COOKIE[er2_cookie_name($space ?? er2_space())] ?? '';
    return is_string($token) && preg_match('/^[0-9a-f]{64}$/', $token) ? hash('sha256', $token) : null;
}

/* ---------- connexion ---------- */

function er2_recent($auth, $key, $seconds) {
    return count(array_filter($auth['fails'][$key] ?? [], fn($t) => $t > time() - $seconds));
}

/**
 * Essai de connexion. $limits : clé => [maximum sur 15 min, maximum sur 24 h] (0 = pas de limite).
 * Vérification et comptage sous le même verrou : des essais simultanés ne contournent pas la limite.
 */
function er2_attempt($limits, callable $check, $blockedMsg, $badMsg, array $opt = []) {
    $match = null;
    $res = er2_update('auth', function (&$a) use ($limits, $check, &$match) {
        $now = time();
        foreach ($a['fails'] ?? [] as $k => $l) {
            $a['fails'][$k] = array_values(array_filter($l, fn($t) => $t > $now - 86400));
            if (!$a['fails'][$k]) unset($a['fails'][$k]);
        }
        foreach ($limits as $k => [$short, $day]) {
            if (($short && er2_recent($a, $k, 900) >= $short) || ($day && er2_recent($a, $k, 86400) >= $day)) return 'blocked';
        }
        $match = $check();
        if ($match !== null) {
            foreach ($limits as $k => $_) if ($k === "u:$match" || strpos($k, "u:$match@") === 0) unset($a['fails'][$k]);
            return 'ok';
        }
        foreach ($limits as $k => $_) $a['fails'][$k][] = $now;
        return 'bad';
    });
    if ($res === 'blocked') er2_fail(429, $blockedMsg);
    if ($res !== 'ok') { usleep(400000); er2_fail((int)($opt['badCode'] ?? 401), $badMsg); }
    if (isset($opt['create'])) ($opt['create'])($match); else er2_session_create($match);
    return $match;
}

/** Empreinte légère de l'état des données (dates et tailles des fichiers) : change dès qu'une personne enregistre quelque chose. */
function er2_rev(): string {
    $p = [];
    foreach (['db.php', 'media.php', 'activity-' . date('Y-m') . '.php'] as $f) {
        $path = ER2_DIR . '/' . $f;
        clearstatcache(true, $path);
        $p[] = is_file($path) ? filemtime($path) . ':' . filesize($path) : '0';
    }
    return substr(md5(implode('|', $p)), 0, 12);
}
function er2_ip() { return $_SERVER['REMOTE_ADDR'] ?? '?'; }

/** Compte visé par un pseudo saisi : pseudo actuel, sinon pseudo du code (avant un renommage), sinon pseudo en jeu. null si aucun ou ambigu. */
function er2_login_target(array $db, $pseudo): ?string {
    $n = is_string($pseudo) && mb_strlen($pseudo) <= 60 ? er2_norm(trim($pseudo)) : '';
    if ($n === '') return null;
    $by = [[], [], []];
    foreach ($db['members'] as $m) {
        if (empty($m['a'])) continue;
        if (er2_norm($m['n']) === $n) $by[0][] = (string)$m['id'];
        if (er2_norm($m['login'] ?? '') === $n) $by[1][] = (string)$m['id'];
        foreach (er2_map($m['aka'] ?? null) as $a) if (is_string($a) && er2_norm($a) === $n) { $by[2][] = (string)$m['id']; break; }
    }
    foreach ($by as $l) if ($l) return count($l) === 1 ? $l[0] : null;
    return null;
}

/**
 * Membres et chefs de guerre : pseudo + mot de passe personnel (empreinte égale à lid), ou code d'activation « Pseudo-1234 » tant
 * que pin n'est pas vide (avec ou sans pseudo : il le contient). Un mot de passe seul n'ouvre jamais un compte de membre.
 * Limites : 20 essais ratés par adresse en 15 minutes ; par compte visé, 5 (code à 4 chiffres) ou 5 par adresse et 20 en tout
 * (mot de passe : un tiers ne peut pas bloquer facilement un joueur). Renvoie ['id' => membre connecté, 'via' => 'code' | 'id'].
 */
function er2_login($code, $pseudo = '') {
    $msg = 'Pseudo ou mot de passe incorrect. Première fois : entre le code Pseudo-1234 donné par un officier.';
    $code = is_string($code) ? trim($code) : '';
    if ($code === '' || mb_strlen($code) > 80) er2_fail(401, $msg);
    $in = er2_norm($code);
    if ($in === '') er2_fail(401, $msg);
    $db = er2_db();
    $key = er2_lid_secret(false);                 // absente tant qu'aucun mot de passe n'a été choisi
    $h = $key !== '' ? er2_lid_hash($in, $key) : '';
    $ip = er2_ip();
    $limits = ["ip:$ip" => [20, 100]];            // 20 échecs / 15 min et 100 / jour par adresse
    foreach ($db['members'] as $m) {              // comptes visés par un code complet
        if (empty($m['a']) || $m['pin'] === '') continue;
        $k = er2_norm($m['login'] ?? $m['n']);
        if ($k !== '' && strpos($in, $k) === 0 && preg_match('/^(\d{4}|\d{6})$/', substr($in, strlen($k)))) $limits["u:{$m['id']}"] = [5, 15];
    }
    $to = er2_login_target($db, $pseudo);
    if ($to !== null) {
        if (($db['members'][$to]['pin'] ?? '') !== '') $limits["u:$to"] = [5, 15];
        else $limits += ["u:$to" => [20, 60], "u:$to@$ip" => [5, 20]];
    } elseif (is_string($pseudo) && trim($pseudo) !== '') {
        // Pseudo inconnu : même blocage, pour ne pas révéler quels pseudos existent
        $limits['n:' . substr(hash('sha256', er2_norm(mb_substr($pseudo, 0, 60))), 0, 16) . "@$ip"] = [5, 20];
    }
    $via = '';
    $id = er2_attempt($limits, function () use ($db, $in, $h, $code, $to, &$via) {
        // D'abord le compte du pseudo : son mot de passe, ou les chiffres de son code
        $ok = er2_lid_ok($to !== null ? ($db['members'][$to]['lid'] ?? '') : '', $h);
        if ($to !== null) {
            if ($ok) { $via = 'id'; return $to; }
            $m = $db['members'][$to];
            if (($m['pin'] ?? '') !== '' && hash_equals((string)$m['pin'], $in)) { $via = 'code'; return $to; }
        }
        foreach ($db['members'] as $m) {
            if (!empty($m['a']) && $m['pin'] !== '' && hash_equals(er2_code_key($m), $in)) { $via = 'code'; return $m['id']; }
        }
        $sys = er2_sys_verify($code);
        if ($sys !== null) { $via = 'sys'; return $sys; }
        return null;
    }, 'Trop d\'essais ratés. Réessaie dans 15 minutes ou demande un nouveau code à un officier.', $msg);
    if ($via === 'id') er2_lid_harden(3, (string)$id);
    // Le mot de passe est revenu : la demande d'un nouvel accès n'a plus lieu d'être
    if (isset($db['recov'][$id])) er2_update('db', function (&$d) use ($id) { er2_recov_clear($d, (string)$id); });
    return ['id' => $id, 'via' => $via];
}

const ER2_GATE_MSG = 'Accès refusé. Entre ton pseudo et ton mot de passe personnel (ton compte doit avoir un rang d\'officier).';

/** Membre actif qui a un rang, désigné par son pseudo (ou déjà connecté sur cet appareil), dont c'est le mot de passe personnel ; sinon null.
 *  Jamais le code à 4 chiffres. */
function er2_officer_member($password, $pseudo = ''): ?string {
    $key = er2_lid_secret(false);
    $n = is_string($password) ? er2_norm(trim($password)) : '';
    if ($key === '' || $n === '') return null;
    $db = er2_db();
    $id = is_string($pseudo) && trim($pseudo) !== '' ? er2_login_target($db, $pseudo) : er2_session_uid('membre', false);
    $m = $id !== null ? ($db['members'][$id] ?? null) : null;
    return $m && !empty($m['a']) && er2_rank_level($m['rank'] ?? '') > 0
        && er2_lid_ok($m['lid'] ?? '', er2_lid_hash($n, $key)) ? (string)$m['id'] : null;
}

/**
 * Officiers : mot de passe commun, ou mot de passe root (accès de secours du propriétaire). Un seul champ.
 * $gate : résultat de er2_officer_gate. Porte ouverte : root puis mot de passe commun (limites existantes par adresse et
 * globale). Porte fermée : seul le mot de passe root peut ouvrir (limites propres : 5 / 15 min et 20 / jour par adresse,
 * sans plafond global, qu'un inconnu pourrait épuiser) ; un échec répond comme la porte fermée (403). Que le mot de passe root existe ou non, les réponses
 * et le nombre de vérifications bcrypt sont les mêmes. Renvoie true si la session ouverte est root.
 */
function er2_login_password($password, bool $gate = true, $pseudo = ''): bool {
    if (!is_string($password) || $password === '' || strlen($password) > 200) {
        $gate ? er2_fail(401, 'Mot de passe incorrect.') : er2_fail(403, ER2_GATE_MSG);
    }
    $ip = er2_ip();
    $root = false; $mark = '';
    // Un officier entre aussi avec son pseudo et son propre mot de passe : sa session membre est ouverte sur l'appareil (c'est elle que la porte
    // vérifie à chaque requête : retirer son rang ou régénérer son code coupe l'accès), puis l'espace officiers
    $who = null;                                  // calculé dans les essais limités : rien à calculer si l'adresse est bloquée
    // Compte visé : mêmes essais limités que sur la page de connexion, quelle que soit l'adresse
    $aim = er2_login_target(er2_db(), $pseudo) ?? er2_session_uid('membre', false);
    $more = is_string($aim) && !er2_is_sys($aim) ? ["o:$aim" => [20, 60]] : [];
    $create = function ($uid) use (&$root, &$mark, &$who) {
        if ($who !== null && !$root) er2_session_create($who);
        er2_session_create($uid, $root, $mark);
    };
    $blocked = 'Trop d\'essais ratés. Réessaie dans 15 minutes.';
    if ($gate) {
        er2_attempt(["pwip:$ip" => [5, 20], 'pw' => [0, 200]] + $more, function () use ($password, $pseudo, &$root, &$mark, &$who) {
            if (er2_root_verify($password, $mark)) { $root = true; return 'admin'; }
            $who = er2_officer_member($password, $pseudo);
            if ($who !== null) return 'admin';
            return password_verify($password, er2_config()['password_hash']) ? 'admin' : null;
        }, $blocked, 'Mot de passe incorrect.', ['create' => $create]);
    } else {
        er2_attempt(["rootip:$ip" => [5, 20]] + $more, function () use ($password, $pseudo, &$root, &$mark, &$who) {
            if (er2_root_verify($password, $mark)) { $root = true; return 'admin'; }
            $who = er2_officer_member($password, $pseudo);
            return $who !== null ? 'admin' : null;
        }, $blocked, ER2_GATE_MSG, ['create' => $create, 'badCode' => 403]);
    }
    return $root;
}

/* ---------- droits ---------- */

/** Personne connectée, relue à chaque requête : un changement de rôle ou un départ s'applique aussitôt.
 *  $touch = false : sans prolonger la session (lecture seule de auth.php, utilisable sous le verrou de db). */
function er2_user($db, $touch = true) {
    $uid = er2_session_uid(null, $touch);
    if ($uid === null) return null;
    if ($uid === 'admin') {
        // Session root (mot de passe root du propriétaire) : la porte des rangs ne s'applique pas
        $root = er2_session_is_root();
        if (!$root && !er2_officer_gate($db)) return null;   // plus de rang ou plus connecté comme membre : accès coupé
        $u = ['id' => 'admin', 'n' => 'Officiers', 'role' => 'admin', 'scope' => array_map('strval', array_keys($db['teams']))];
        if ($root) $u['root'] = true;
        return $u;
    }
    if (er2_is_sys($uid)) return er2_sys_user($db, $uid);
    $m = $db['members'][$uid] ?? null;
    if (!$m || empty($m['a'])) return null;
    // Chef de guerre = chef d'équipe (♛) : il ne voit et ne gère que sa propre équipe
    $scope = er2_leads($db, $uid);
    return ['id' => $m['id'], 'n' => $m['n'], 'role' => $scope ? 'chef' : 'membre', 'scope' => $scope];
}
/** L'équipe dont ce membre est le chef : uniquement la sienne (liste vide ou d'un seul élément). */
function er2_leads($db, $id) {
    if ($id === 'sys-chef') return er2_sys_teams($db);   // consultation : seulement l'équipe du joueur indiqué
    $t = (string)($db['members'][$id]['team'] ?? '');
    return $t !== '' && ($db['teams'][$t]['leader'] ?? null) === $id ? [$t] : [];
}
function er2_is_officer($u) { return $u['role'] === 'admin'; }

/* ---------- comptes de consultation « Root Membre » / « Root Chef » (cachés, hors base, lecture seule) ----------
 * Définis seulement dans config.php par leur empreinte bcrypt (coût 10) : 'root_member_hash' et 'root_chef_hash'. Aucune fiche
 * dans db.php : ils n'apparaissent ni dans le clan, ni dans les listes, ni dans les statistiques. Root Membre voit l'espace membre
 * (vide, lecture seule) ; Root Chef est le chef du groupe du joueur indiqué ('root_chef_member', Onitsha) : il voit et saisit seulement ce
 * groupe, pour recetter les fonctions de chef (api.php refuse toute action de membre et tout autre rôle).
 * Se connectent par la page de connexion, comme un code. Changer l'empreinte dans config.php coupe la session. */
const ER2_SYS = ['sys-membre' => ['key' => 'root_member_hash', 'n' => 'Root Membre', 'role' => 'membre'],
                 'sys-chef'   => ['key' => 'root_chef_hash',   'n' => 'Root Chef',   'role' => 'chef']];
function er2_is_sys($uid): bool { return is_string($uid) && isset(ER2_SYS[$uid]); }
/** Empreinte bcrypt coût 10 de ce compte, ou '' (absent ou mal formé = compte inactif). */
function er2_sys_hash(string $uid): string {
    $h = er2_config()[ER2_SYS[$uid]['key'] ?? ''] ?? '';
    return is_string($h) && preg_match('/^\$2y\$10\$[.\/A-Za-z0-9]{53}$/', $h) ? $h : '';
}
function er2_sys_mark(string $uid): string { $h = er2_sys_hash($uid); return $h === '' ? '' : substr(hash('sha256', 'sys|' . $uid . '|' . $h), 0, 16); }
/** La saisie est-elle le mot de passe d'un compte de consultation ? Renvoie son identifiant, sinon null. */
function er2_sys_verify($password): ?string {
    if (!is_string($password) || $password === '' || strlen($password) > 72) return null;
    foreach (array_keys(ER2_SYS) as $uid) {
        $h = er2_sys_hash($uid);
        if ($h !== '' && password_verify($password, $h)) return $uid;
    }
    return null;
}
/** Équipes de Root Chef : SEULEMENT celle du membre indiqué (config.php 'root_chef_member', « Onitsha » par défaut).
 *  Si ce membre n'est pas trouvé (inactif, sans équipe, renommé), repli sur toutes les équipes : l'espace n'est jamais vide. */
function er2_sys_teams(array $db): array {
    $teams = array_map('strval', array_keys($db['teams']));
    $want = er2_norm((string)(er2_config()['root_chef_member'] ?? 'Onitsha'));
    if ($want === '') return $teams;
    foreach ($db['members'] as $m) {
        if (empty($m['a']) || (string)($m['team'] ?? '') === '' || er2_norm((string)$m['n']) !== $want) continue;
        if (in_array((string)$m['team'], $teams, true)) return [(string)$m['team']];
    }
    return $teams;
}
function er2_sys_user(array $db, string $uid): array {
    $s = ER2_SYS[$uid];
    return ['id' => $uid, 'n' => $s['n'], 'role' => $s['role'], 'sys' => true,
        'scope' => $uid === 'sys-chef' ? er2_sys_teams($db) : []];
}

/**
 * Porte de l'espace officiers : en plus du mot de passe commun, seule une personne qui a un RANG (officier, chef adjoint,
 * chef de clan) et qui est connectée avec son propre code ou mot de passe dans le même navigateur peut entrer et rester connectée.
 * Démarrage : tant qu'aucun membre actif n'a de rang, le mot de passe seul suffit (pour pouvoir attribuer les rangs).
 * Banc de test (er2_test_mode) : porte ouverte, sauf en-tête X-ER2-Gate-Test: 1 (tests de la porte).
 */
function er2_officer_gate(array $db): bool {
    if (er2_test_mode() && ($_SERVER['HTTP_X_ER2_GATE_TEST'] ?? '') !== '1') return true;
    $ranked = false;
    foreach ($db['members'] as $m) if (!empty($m['a']) && er2_rank_level($m['rank'] ?? '') > 0) { $ranked = true; break; }
    if (!$ranked) return true;
    $uid = er2_session_uid('membre', false);
    $m = $uid ? ($db['members'][$uid] ?? null) : null;
    return $m !== null && !empty($m['a']) && er2_rank_level($m['rank'] ?? '') > 0;
}
/** Session officiers réellement utilisable sur cet appareil : session root, ou session officiers ET porte des rangs ouverte.
 *  Un cookie officiers resté là après un changement de compte ne suffit pas (sinon : boucle connexion <-> officiers). */
function er2_officer_session_ok(array $db): bool {
    $g = er2_session_get('officiers');
    return $g !== null && (!empty($g[1]['root']) || er2_officer_gate($db));
}
function er2_is_chief($u) { return $u['role'] === 'chef' || er2_is_officer($u); }

/* ---------- dates ---------- */

function er2_date($v) {
    if (!is_string($v)) er2_fail(400, 'date invalide');
    $d = DateTime::createFromFormat('!Y-m-d', $v);
    if (!$d || $d->format('Y-m-d') !== $v || $v < ER2_WAR_START) er2_fail(400, 'date invalide');
    return $v;
}
function er2_weekday($date) { return (int)date('w', strtotime($date)); }
function er2_is_gdo($date) { return in_array(er2_weekday($date), [4, 6], true); }
/** Réglages complétés des valeurs par défaut (v1 et v2 ; les sous-tables v2 sont complétées clé par clé). */
function er2_settings($s) {
    $s = er2_map($s);
    $def = ['riteDays' => [4, 6], 'weeks' => 4, 'riteOn' => true, 'hiddenWeeks' => [], 'noRite' => [], 'lockBefore' => 1, 'lockAfter' => 2, 'actKeepMonths' => 12] + er2_settings_defaults_v2();
    $out = array_merge($def, $s);
    foreach (['times', 'labels', 'vis', 'layouts', 'notify'] as $k) $out[$k] = array_merge($def[$k], er2_map($s[$k] ?? null));
    $out['layouts']['ombre'] = er2_map($out['layouts']['ombre'] ?? null);
    return $out;
}
function er2_is_rite($date, $settings) {
    $s = er2_settings($settings);
    return $s['riteOn'] && in_array(er2_weekday($date), $s['riteDays'], true) && !in_array($date, $s['noRite'], true);
}
/** Lundi de la semaine d'une date. */
function er2_monday($date) { return date('Y-m-d', strtotime($date . ' -' . ((int)date('N', strtotime($date)) - 1) . ' days')); }

/**
 * Dates ouvertes à la déclaration : d'aujourd'hui au dimanche de la N-ième semaine suivant la semaine en cours.
 * La fenêtre glisse toute seule : les jours passés sortent, une nouvelle semaine entre chaque lundi.
 */
function er2_open_dates($settings) {
    $out = [];
    $settings = er2_settings($settings);
    $d = new DateTime(max(date('Y-m-d'), ER2_WAR_START));
    $end = (clone $d)->modify('+' . (7 - (int)$d->format('N') + 7 * $settings['weeks']) . ' days')->format('Y-m-d');
    for (; $d->format('Y-m-d') <= $end; $d->modify('+1 day')) {
        $date = $d->format('Y-m-d');
        if (in_array(er2_monday($date), $settings['hiddenWeeks'], true)) continue; // semaine masquée par les officiers
        $g = er2_is_gdo($date);
        $r = er2_is_rite($date, $settings);
        if ($g || $r) $out[] = ['date' => $date, 'g' => $g, 'r' => $r];
    }
    return $out;
}

/* ---------- fichiers annexes (v2) : secrets, médias, file d'envoi, journal, débit ---------- */
// Règle : jamais deux verrous er2_update tenus en même temps (sauf er2_login, inchangé).
// Une action qui touche db et un fichier annexe écrit d'abord db, relâche le verrou, puis écrit l'annexe.

function er2_secrets_default(): array { return ['hooks' => [], 'cronHash' => '', 'mcp' => []]; }
/** Secrets (webhooks, empreinte de la clé cron, jetons MCP hachés). Ne jamais les renvoyer tels quels. */
function er2_secrets_read(): array { return er2_map(er2_read('secrets')) + er2_secrets_default(); }
function er2_secrets_update(callable $fn) {
    return er2_update('secrets', function (&$s) use ($fn) { $s += er2_secrets_default(); return $fn($s); }, 'er2_secrets_default');
}
/** État public d'un webhook : jamais l'URL complète. */
function er2_hook_state(array $secrets, string $which): array {
    $h = er2_map($secrets['hooks'][$which] ?? null);
    $url = (string)($h['url'] ?? '');
    return ['set' => $url !== '', 'label' => (string)($h['label'] ?? ''), 'broken' => !empty($h['broken']),
            'tail' => $url !== '' ? '…' . substr($url, -4) : ''];
}

function er2_media_default(): array { return ['caps' => [], 'det' => [], 'opp' => []]; }
/** Index des captures, détections et adversaires (hors db.php). */
function er2_media_read(): array { return er2_map(er2_read('media')) + er2_media_default(); }
function er2_media_update(callable $fn) {
    return er2_update('media', function (&$m) use ($fn) { $m += er2_media_default(); return $fn($m); }, 'er2_media_default');
}

function er2_outbox_default(): array { return ['queue' => [], 'done' => [], 'cron' => ['lastRun' => 0]]; }
function er2_outbox_read(): array { return er2_map(er2_read('outbox')) + er2_outbox_default(); }
/**
 * Met un message Discord en file d'envoi, une seule fois par clé (registre « done » de 30 jours).
 * Aucun appel réseau ici : l'envoi est fait par er2_outbox_flush (lib_notify.php) après la réponse, ou par le cron.
 */
function er2_notify(string $hook, string $content, string $key): void {
    if (!in_array($hook, ['abs', 'rem'], true) || $key === '') return;
    $content = mb_substr($content, 0, 1800);
    er2_update('outbox', function (&$o) use ($hook, $content, $key) {
        $o += er2_outbox_default();
        $now = time();
        foreach ($o['done'] as $k => $t) if ($t < $now - 30 * 86400) unset($o['done'][$k]);
        if (isset($o['done'][$key])) return;
        foreach ($o['queue'] as $q) if (($q['key'] ?? '') === $key) return;
        $o['queue'][] = ['key' => $key, 'hook' => $hook, 'content' => $content, 'ts' => $now, 'tries' => 0, 'next' => 0];
    }, 'er2_outbox_default');
}
/** Envoi après la réponse : sans effet tant que lib_notify.php (er2_outbox_flush) n'est pas présent. */
function er2_outbox_kick(): void {
    if (!function_exists('er2_outbox_flush')) return;
    $o = er2_outbox_read();
    if (!$o['queue']) return;
    if (function_exists('fastcgi_finish_request')) fastcgi_finish_request();
    er2_outbox_flush(2);
}

/** Empreinte courte et non réversible de l'adresse IP. */
function er2_ip8(): string {
    $salt = (string)(er2_secrets_read()['cronHash'] ?? '');
    return substr(hash('sha256', er2_ip() . '|' . ($salt !== '' ? $salt : 'x')), 0, 8);
}
/**
 * Journal circulaire (500 entrées). Ne jamais y mettre de code, PIN, jeton, mot de passe ni URL de webhook.
 * $by : nom de l'auteur (identité officier, pseudo du membre, « système »…).
 */
const ER2_LOG_MAX = 500;      // journal circulaire (§7.4)
const ER2_LOG_MCP_MAX = 200;  // dont au plus 200 appels MCP
function er2_log(string $type, array $data = [], ?string $by = null): void {
    $e = ['ts' => time(), 'type' => $type, 'by' => (string)($by ?? ''), 'ip8' => er2_ip8(), 'data' => (object)$data];
    er2_update('log', function (&$l) use ($e) {
        $l['entries'] = er2_map($l['entries'] ?? null);
        $l['entries'][] = $e;
        // Les appels MCP (mcp.call, fréquents) ne gardent que leurs 200 derniers : ils ne chassent jamais
        // du journal les entrées sensibles (mcp.create, mcp.revoke, capture.del, detect.validate…).
        if ($e['type'] === 'mcp.call') {
            $n = 0;
            for ($i = count($l['entries']) - 1; $i >= 0; $i--) {
                if (($l['entries'][$i]['type'] ?? '') === 'mcp.call' && ++$n > ER2_LOG_MCP_MAX) unset($l['entries'][$i]);
            }
            $l['entries'] = array_values($l['entries']);
        }
        if (count($l['entries']) > ER2_LOG_MAX) $l['entries'] = array_slice($l['entries'], -ER2_LOG_MAX);
    }, fn() => ['entries' => []]);
}
/** Dernières entrées du journal (les plus récentes d'abord). */
function er2_log_read(int $limit = 200, ?string $type = null): array {
    $l = array_reverse(er2_map(er2_map(er2_read('log'))['entries'] ?? null));
    if ($type !== null && $type !== '') $l = array_values(array_filter($l, fn($e) => ($e['type'] ?? '') === $type));
    return array_slice($l, 0, max(0, $limit));
}

/**
 * Compteur de débit : true si l'appel est permis (et il est alors compté), false au-delà de $max sur $window secondes.
 * Les entrées de plus d'une heure sont purgées : $window ne doit pas dépasser 3600.
 */
function er2_rate(string $key, int $max, int $window): bool {
    return er2_update('rate', function (&$r) use ($key, $max, $window) {
        $now = time();
        foreach ($r as $k => $l) {
            $r[$k] = array_values(array_filter(er2_map($l), fn($t) => $t > $now - 3600));
            if (!$r[$k]) unset($r[$k]);
        }
        $recent = array_filter($r[$key] ?? [], fn($t) => $t > $now - $window);
        if (count($recent) >= $max) return false;
        $r[$key][] = $now;
        return true;
    });
}
/** Variante qui répond 429 au-delà de la limite. */
function er2_rate_or_429(string $key, int $max, int $window): void {
    if (!er2_rate($key, $max, $window)) er2_fail(429, 'Trop de requêtes, réessaie dans quelques minutes.');
}

/* ---------- identité de l'officier (affichage seulement : n'ouvre aucun accès) ---------- */

const ER2_RANK_LEVELS = ['officier' => 1, 'chef_adjoint' => 2, 'chef_clan' => 3];
function er2_rank_level($rank): int { return ER2_RANK_LEVELS[(string)$rank] ?? 0; }

/** Le cookie membre du même navigateur donne le nom et le rang affichés ; à défaut, « Officiers » niveau 1.
 *  Session root : « Root », niveau du chef de clan, root = true (prime sur le cookie membre). */
function er2_officer_identity(array $db): array {
    if (er2_session_is_root()) return ['id' => null, 'name' => 'Root', 'rank' => 'chef_clan', 'level' => 3, 'root' => true];
    $uid = er2_session_uid('membre', false);
    $m = $uid ? ($db['members'][$uid] ?? null) : null;
    $lvl = er2_rank_level($m['rank'] ?? '');
    return ($m && !empty($m['a']) && $lvl)
        ? ['id' => $uid, 'name' => $m['n'], 'rank' => $m['rank'], 'level' => $lvl]
        : ['id' => null, 'name' => 'Officiers', 'rank' => 'officier', 'level' => 1];
}

/** Mode test : data/.test présent ET variable d'environnement ER2_TEST=1 (jamais en production). */
function er2_test_mode(): bool { return is_file(ER2_DIR . '/.test') && getenv('ER2_TEST') === '1'; }
