<?php
defined('ER2') || exit;
// Eternal Reapers V2 — outils du répartiteur : contexte d'une requête (entrée, personne connectée) et aides communes.

const ER2_ROLES = ['public', 'session', 'member', 'lead', 'chief', 'officer'];

/**
 * Contrôle du rôle déclaré par une action (fait avant l'exécution, puis refait sous le verrou pour une écriture).
 * public : sans session ; session : connecté ; member : session membre (pas admin) ;
 * lead : membre ou officier, le handler vérifie er2_event_scope ; chief : chef ou officier ; officer : officier.
 */
function er2_require(?array $u, string $role): void {
    if ($role === 'public') return;
    if (!$u) er2_fail(401, 'non connecté');
    if ($role === 'member' && $u['id'] === 'admin') er2_fail(403, 'accès refusé');
    if ($role === 'chief' && !er2_is_chief($u)) er2_fail(403, 'accès refusé');
    if ($role === 'officer' && !er2_is_officer($u)) er2_fail(403, 'accès refusé');
}

/** Nom du chef d'une équipe, s'il en fait toujours partie. */
function er2_leader_name(array $d, string $t): string {
    $id = $d['teams'][$t]['leader'] ?? null;
    $m = $id ? ($d['members'][$id] ?? null) : null;
    return $m && !empty($m['a']) && $m['team'] === $t ? $m['n'] : '';
}
/** Retire à ce membre le rôle de chef : d'une équipe donnée, ou de toutes. */
function er2_drop_leader(array &$d, string $id, ?string $only = null): void {
    foreach ($d['teams'] as $t => $team) {
        if (($only === null || (string)$t === $only) && ($team['leader'] ?? null) === $id) $d['teams'][$t]['leader'] = null;
    }
}

/** Un chef de guerre peut-il redonner un accès à ce joueur ? Son équipe seulement, jamais lui-même, un gradé ni un autre chef. */
function er2_chief_can_reset(array $db, array $u, string $id): bool {
    $m = $db['members'][$id] ?? null;
    return $m && !empty($m['a']) && $id !== ($u['id'] ?? null) && in_array($m['team'], (array)($u['scope'] ?? []), true)
        && er2_rank_level($m['rank'] ?? '') === 0 && !er2_leads($db, $id);
}

/** Événements annulés (g-DATE, r-DATE, eN) : ils ne comptent dans aucune statistique de présence. */
function er2_cancelled_keys(array $d): array {
    $out = [];
    foreach (er2_map($d['events']['over'] ?? null) as $k => $o) if (is_array($o) && !empty($o['cancelled']) && strpos((string)$k, 'g-') === 0) $out[] = (string)$k;
    foreach ((array)(er2_settings($d['settings'] ?? [])['noRite'] ?? []) as $date) if (is_string($date)) $out[] = "r-$date";
    foreach (er2_map($d['events']['list'] ?? null) as $k => $e) if (is_array($e) && !empty($e['cancelled'])) $out[] = (string)$k;
    return $out;
}

/** Vue complète des officiers (garde les PIN et login ; jamais d'URL de webhook, de hash ni de jeton).
 *  Mot de passe personnel : jamais son empreinte (lid), seulement lidOn = 1 et sa date (lidTs). */
function er2_admin_view(array $d, ?array $u = null): array {
    $members = [];
    foreach ($d['members'] as $m) {
        if (!empty($m['lid'])) $m['lidOn'] = 1; else unset($m['lidTs']);
        unset($m['rSet'], $m['role'], $m['scope'], $m['lid']);
        $m += ['main' => '', 'aka' => []];
        $members[] = $m;
    }
    $teams = [];
    foreach ($d['teams'] as $t => $team) {
        $teams[] = ['t' => (string)$t, 'leader' => $team['leader'] ?? null, 'name' => (string)($team['name'] ?? ''), 'tech' => (string)($team['tech'] ?? '')];
    }
    $settings = er2_settings($d['settings'] ?? []);
    $layouts = [];
    foreach (ER2_EVENT_TYPES as $type) $layouts[$type] = er2_layout($type, $settings);
    $sec = er2_secrets_read();
    $active = 0; $last = 0;
    foreach (er2_map($sec['mcp'] ?? null) as $t) {
        if (!is_array($t) || !empty($t['revoked']) || (int)($t['exp'] ?? 0) < time()) continue;
        $active++;
        $last = max($last, (int)($t['last'] ?? 0));
    }
    $hook = fn($w) => array_intersect_key(er2_hook_state($sec, $w), array_flip(['set', 'label', 'broken']));
    $battles = [];
    foreach (ER2_BATTLES as $b) $battles[] = ['b' => $b, 'leader' => er2_battle_leader($d, $b)];
    return ['members' => $members, 'teams' => $teams, 'battles' => $battles, 'presence' => (object)er2_map($d['presence'] ?? null), 'avail' => (object)er2_map($d['avail'] ?? null),
        'results' => (object)er2_map($d['results'] ?? null), 'notes' => (object)er2_map($d['notes'] ?? null), 'settings' => $settings,
        'discordReady' => is_file(__DIR__ . '/discord_config.php'),
        'absences' => (object)er2_map($d['absences'] ?? null), 'points' => array_values(er2_map($d['points'] ?? null)),
        'allianceClans' => array_values(er2_map($d['allianceClans'] ?? null)), 'campLog' => array_values(er2_map($d['campLog'] ?? null)),
        'identity' => er2_officer_identity($d), 'layouts' => $layouts,
        'hooks' => ['abs' => $hook('abs'), 'rem' => $hook('rem')], 'mcp' => ['active' => $active, 'lastUse' => $last],
        'cancelled' => er2_cancelled_keys($d), 'recov' => er2_recov_list($d),
        // Remontées des chefs non lues (badge de l'onglet Événements)
        'reportsUnread' => count(array_filter(er2_map($d['reports'] ?? null), fn($r) => is_array($r) && empty($r['read'])))];
}

/** Contexte d'une requête : entrée, personne, base courante (référence sous le verrou), effets à appliquer après. */
class ER2Ctx {
    public $in;
    public $u;
    public $db;
    public $action = '';
    /** Membres dont les sessions sont à couper après l'écriture. */
    public $revoke = [];
    /** Entrées de journal à écrire après l'écriture de db : [type, data]. */
    public $logs = [];
    /** Fonctions à exécuter après relâchement du verrou de db (écritures annexes séquentielles). */
    public $after = [];
    /** En-têtes HTTP ajoutés à la réponse (ex. 'Cache-Control: public, max-age=60'). */
    public $headers = [];

    function __construct(array $in) { $this->in = $in; }

    function has(string $k): bool { return array_key_exists($k, $this->in); }

    /** Texte : caractères de contrôle retirés, espaces de bord retirés, longueur bornée, motif facultatif. */
    function str(string $k, int $max, ?string $pattern = null): string {
        if (!is_string($this->in[$k] ?? null)) er2_fail(400, "champ $k invalide");
        $v = trim(preg_replace('/[\x00-\x1f\x7f]/u', '', $this->in[$k]) ?? '');
        if (mb_strlen($v) > $max) er2_fail(400, "champ $k trop long");
        if ($pattern && $v !== '' && !preg_match($pattern, $v)) er2_fail(400, "format incorrect : $k");
        return $v;
    }
    /** Valeur dans une liste fermée (comparaison stricte). */
    function pick(string $k, array $allowed) {
        if (!in_array($this->in[$k] ?? null, $allowed, true)) er2_fail(400, "valeur $k invalide");
        return $this->in[$k];
    }
    /** Date AAAA-MM-JJ, au plus tôt le début des guerres. */
    function date(string $k): string { return er2_date($this->in[$k] ?? null); }
    function int(string $k, int $min, int $max): int {
        $v = $this->in[$k] ?? null;
        if (!is_int($v) || $v < $min || $v > $max) er2_fail(400, "valeur $k invalide");
        return $v;
    }
    function bool(string $k): bool {
        if (!is_bool($this->in[$k] ?? null)) er2_fail(400, "valeur $k invalide");
        return $this->in[$k];
    }
    /** Membre existant (actif ou ancien) dont l'identifiant est dans $this->in[$k], ou un identifiant donné. */
    function member($k = 'id'): array {
        $id = is_string($k) && array_key_exists($k, $this->in) ? $this->in[$k] : null;
        return $this->memberById($id);
    }
    function memberById($id): array {
        if (!is_string($id) || !isset($this->db['members'][$id])) er2_fail(404, 'membre introuvable');
        return $this->db['members'][$id];
    }
    /** Un chef n'agit que sur les membres actifs de son équipe ; un officier sur tous. */
    function inScope($id): array {
        $u = $this->u;
        if (!er2_is_chief($u)) er2_fail(403, 'accès refusé');
        $m = $this->memberById($id);
        if (!er2_is_officer($u) && (empty($m['a']) || !in_array($m['team'], $u['scope'], true))) er2_fail(403, 'ce joueur n\'est pas dans tes équipes');
        return $m;
    }
    function team($t): string {
        if (!is_string($t) || !isset($this->db['teams'][$t])) er2_fail(404, 'équipe introuvable');
        return $t;
    }
    /** Événement (clé g-DATE, r-DATE ou eN) via er2_event, sinon 404. */
    function event(string $k = 'event'): array {
        $key = $this->in[$k] ?? null;
        $ev = is_string($key) && strlen($key) <= 20 ? er2_event($this->db, $key) : null;
        if (!$ev) er2_fail(404, 'Événement introuvable');
        return $ev;
    }
    /** Identité affichée : officier → er2_officer_identity ; membre → son pseudo. */
    function identity(): array {
        if ($this->u && er2_is_officer($this->u)) return er2_officer_identity($this->db);
        $m = $this->u ? ($this->db['members'][$this->u['id']] ?? null) : null;
        return ['id' => $this->u['id'] ?? null, 'name' => $m['n'] ?? '', 'rank' => $m['rank'] ?? '', 'level' => er2_rank_level($m['rank'] ?? '')];
    }
    /** Journalise après l'écriture (auteur = identité). */
    function log(string $type, array $data = []): void { $this->logs[] = [$type, $data, $this->identity()['name']]; }
    /** Profil modifiable par le membre (et les officiers) : Discord, BattleTag, réso. */
    function cleanProfile(): array {
        $set = [];
        // Nom d'utilisateur Discord (minuscules, chiffres, point, tiret bas) ou ancien format Nom#1234
        if ($this->has('discord')) {
            $v = ltrim($this->str('discord', 40), '@');
            if ($v !== '' && !preg_match('/^(?:[a-z0-9_.]{2,32}|[^@#:\s][^@#:]{0,31}#\d{4})$/iu', $v)) {
                er2_fail(400, 'Ce n\'est pas un nom d\'utilisateur Discord (pas d\'espace ni d\'accent).');
            }
            $set['discord'] = strpos($v, '#') === false ? mb_strtolower($v) : $v;
        }
        if ($this->has('btag')) {
            $v = $this->str('btag', 40);
            if ($v !== '' && !preg_match('/^[\p{L}\p{N}]{2,16}#\d{4,8}$/u', $v)) er2_fail(400, 'BattleTag attendu au format Pseudo#1234');
            $set['btag'] = $v;
        }
        if ($this->has('r')) $set['r'] = $this->str('r', 12);
        return $set;
    }
}

/** Exécute les effets différés d'une écriture : sessions coupées, journal, annexes. */
function er2_ctx_flush(ER2Ctx $ctx): void {
    foreach (array_unique($ctx->revoke) as $id) er2_revoke($id);
    $ctx->revoke = [];
    foreach ($ctx->logs as [$type, $data, $by]) er2_log($type, $data, $by);
    $ctx->logs = [];
    foreach ($ctx->after as $fn) $fn($ctx);
    $ctx->after = [];
}
