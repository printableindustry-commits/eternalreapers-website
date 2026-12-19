<?php
defined('ER2') || exit;
// Eternal Reapers V2 — actions existantes (déplacées depuis l'ancien api.php) et leurs extensions v2.
// Lecture : fn($db, $ctx) ; écriture ('write' => true) : fn(&$d, $ctx) sous le verrou de db, droits relus.

/** Nom de pseudo valide et unique parmi les actifs. */
function er2_core_name(array $d, $v, $self = null): string {
    $n = trim(preg_replace('/[\x00-\x1f\x7f]/u', '', (string)$v) ?? '');
    if ($n === '' || mb_strlen($n) > 30) er2_fail(400, 'pseudo invalide (1 à 30 caractères)');
    if (er2_norm($n) === '' || er2_norm($n) === 'admin') er2_fail(400, 'pseudo non utilisable');
    foreach ($d['members'] as $o) if ($o['id'] !== $self && !empty($o['a']) && er2_norm($o['n']) === er2_norm($n)) er2_fail(400, 'ce pseudo existe déjà');
    return $n;
}

/** Événement facultatif d'une action (entrée 'event'), ou null. */
function er2_core_opt_event(ER2Ctx $ctx): ?array {
    return array_key_exists('event', $ctx->in) && $ctx->in['event'] !== null && $ctx->in['event'] !== '' ? $ctx->event('event') : null;
}

/** Événements de la fenêtre ouverte, vus par un membre (pas d'autre pseudo que le chef de sa partie). */
function er2_core_member_events(array $db, string $uid): array {
    $s = er2_settings($db['settings']);
    $open = [];
    foreach (er2_open_dates($s) as $o) $open[$o['date']] = $o;
    $out = [];
    foreach (er2_events($db, er2_window_start(), er2_window_end($s)) as $e) {
        if (!$e['created'] && !isset($open[$e['date']])) continue;            // semaine masquée
        if ($e['created'] && in_array(er2_monday($e['date']), $s['hiddenWeeks'], true)) continue;
        $ev = er2_event($db, $e['key']);
        if (!$ev) continue;
        $st = er2_member_status($db, $ev, $uid);
        $ann = er2_announced($db, $uid, $ev['date'], $ev['keys']['a']);
        $row = ['key' => $ev['key'], 'type' => $ev['type'], 'label' => $ev['label'], 'date' => $ev['date'], 'time' => $ev['time'],
            'vis' => $ev['vis'], 'cancelled' => $ev['cancelled'], 'st' => $st,
            'rsvp' => (string)($db['avail'][$uid][$ev['date']][$ev['keys']['a']] ?? ''), 'abs' => $ann['abs'], 'open' => !$ev['cancelled'],
            'locked' => er2_answers_locked($db, $ev['date'])];
        $ch = er2_account_pick($db, $uid, $ev['key']);
        if ($ch !== '' && $st !== 'private') $row['ch'] = $ch;                  // personnage annoncé (compte avec rerolls)
        if ($st === 'private') {
            $row['label'] = 'Événement privé';
        } elseif ($st === 'placed') {
            $part = er2_part_of($db, $ev, $uid);
            $t = er2_part_team($db, $ev, $part);
            $lid = er2_part_leader($db, $ev, $part);
            $row['part'] = $part;
            $row['partName'] = $t !== null ? (string)($db['teams'][$t]['name'] ?? '') : '';
            $row['leader'] = $lid ? $db['members'][$lid]['n'] : '';
            $bt = er2_battle_of($ev, $part);
            if ($bt !== null) {                                                 // 25v25 : bataille commune à trois escouades
                $bl = er2_battle_leader($db, $bt);
                $row['battle'] = $bt; $row['battleParts'] = er2_battle_parts($ev, $bt);
                $row['battleLeader'] = $bl !== null ? (string)$db['members'][$bl]['n'] : '';
            }
        }
        $out[] = $row;
    }
    return $out;
}

/** Contrôles d'une réponse (RSVP) à un événement : ouvert, non annulé, pas privé sauf si placé. */
function er2_core_check_rsvp(array $d, array $ev, string $uid): void {
    if ($ev['cancelled']) er2_fail(400, 'cet événement est annulé');
    if (!er2_event_open($d, $ev)) er2_fail(400, 'cette date n\'est pas ouverte');
    if (!$ev['created']) {
        $open = null;
        foreach (er2_open_dates($d['settings']) as $o) if ($o['date'] === $ev['date']) $open = $o;
        if (!$open || !$open[$ev['type']]) er2_fail(400, 'cette date n\'est pas ouverte');
    }
    if (er2_member_status($d, $ev, $uid) === 'private') er2_fail(403, 'événement privé');
}

/** La date est ouverte aux réponses pour ce type (g ou r). */
function er2_core_is_open(array $d, string $date, string $k): bool {
    foreach (er2_open_dates($d['settings']) as $o) if ($o['date'] === $date) return !empty($o[$k]);
    return false;
}
/** Ancien format {date, k} : la date doit être ouverte pour ce type ; une GdO annulée n'accepte plus de réponse. */
function er2_core_check_open(array $d, string $date, string $k): void {
    if (!er2_core_is_open($d, $date, $k)) er2_fail(400, 'cette date n\'est pas ouverte');
    if ($k === 'g' && !empty($d['events']['over']["g-$date"]['cancelled'])) er2_fail(400, 'cette guerre est annulée');
}

/** Date stricte AAAA-MM-JJ ou '' (date d'entrée, prêt : peut précéder le début des guerres). */
function er2_core_ymd($v, string $label): string {
    if ($v === null || $v === '') return '';
    if (!is_string($v) || !preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $v, $x) || !checkdate((int)$x[2], (int)$x[3], (int)$x[1]) || $v < '2000-01-01') er2_fail(400, "$label : date invalide");
    return $v;
}
/** Texte court d'officier (clan TDG, clan du prêt) : contrôles et bords retirés, 40 caractères au plus. */
function er2_core_short($v, string $label): string {
    if ($v === null) return '';
    if (!is_string($v)) er2_fail(400, "$label invalide");
    $v = trim(preg_replace('/[\x00-\x1f\x7f]/u', '', $v) ?? '');
    if (mb_strlen($v) > 40) er2_fail(400, "$label : 40 caractères au plus");
    return $v;
}
/** Historique Ombre après une saisie : une ligne « saisie » par jour (la dernière remplace celle du jour), triée par date, 60 au plus. */
function er2_core_omh(array $m): array {
    $e = ['d' => date('Y-m-d'), 'om' => (int)($m['om'] ?? 0), 'omp' => isset($m['omp']) ? (int)$m['omp'] : null, 'src' => 'saisie'];
    $l = array_values(array_filter(er2_map($m['omh'] ?? null), fn($h) => is_array($h) && !(($h['d'] ?? '') === $e['d'] && ($h['src'] ?? '') === 'saisie')));
    $l[] = $e;
    usort($l, fn($a, $b) => strcmp((string)($a['d'] ?? ''), (string)($b['d'] ?? '')));
    return array_slice($l, -60);
}

/** Écriture officier : renvoie la vue complète à jour. */
function er2_core_officer(callable $fn): array {
    return ['role' => 'officer', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) use ($fn) {
        $fn($d, $ctx);
        return er2_admin_view($d, $ctx->u);
    }];
}

/** Saisie à la main d'une présence : la marque « automatique » (venue d'une capture) est retirée pour cette clé. */
function er2_core_manual(array &$d, string $id, string $date, string $k): void {
    foreach (['au', 'an'] as $x) {
        $l = array_values(array_diff(er2_map($d['presence'][$id][$date][$x] ?? null), [$k]));
        if ($l) $d['presence'][$id][$date][$x] = $l; else unset($d['presence'][$id][$date][$x]);
    }
}

return [

    /* ---------- connexion ---------- */
    // {n: pseudo, code: mot de passe personnel ou code d'activation}. Le code complet « Pseudo-1234 » marche aussi sans pseudo.
    'login' => ['role' => 'public', 'nodb' => true, 'fn' => function ($db, ER2Ctx $ctx) {
        $r = er2_login($ctx->in['code'] ?? '', $ctx->in['n'] ?? '');
        // Pseudo du compte connecté (après succès seulement) ; needId : pas encore de mot de passe personnel
        if (er2_is_sys($r['id'])) return ['ok' => true, 'n' => ER2_SYS[$r['id']]['n'], 'via' => 'sys', 'needId' => false];
        $m = er2_db()['members'][$r['id']] ?? [];
        er2_activity_log(er2_leads(er2_db(), $r['id']) ? 'chef' : 'membre', (string)($m['n'] ?? ''), 'login', [], null, (string)$r['id']);
        return ['ok' => true, 'n' => (string)($m['n'] ?? ''), 'via' => $r['via'], 'needId' => empty($m['lid'])];
    }],
    /* Mot de passe personnel choisi par la personne connectée (membre ou chef). Stocké seulement sous forme d'empreinte (lid) ;
     * le code d'activation est alors désactivé et ses autres appareils déconnectés (la session en cours est gardée).
     * Pas d'écriture du répartiteur : débit et clé secrète sont traités AVANT de prendre le verrou de db (un verrou à la fois). */
    'setLoginId' => ['role' => 'session', 'fn' => function ($db, ER2Ctx $ctx) {
        $uid = $ctx->u['id'];
        if ($uid === 'admin' || !isset($db['members'][$uid])) er2_fail(403, 'Choisis ton mot de passe depuis ton espace membre.');
        $raw = $ctx->in['id'] ?? null;
        er2_lid_check($db, $uid, $raw);                       // règles lisibles d'abord (sans compter d'essai)
        // Aucun contrôle d'unicité : un refus révélerait le mot de passe d'un autre membre
        if (!er2_rate("lid:$uid", 10, 3600)) er2_fail(429, 'Trop d\'essais. Réessaie dans une heure.');
        $key = er2_lid_secret(true);
        $keep = er2_session_hash('membre');
        $s = er2_lid_store(er2_lid_hash(er2_norm($raw), $key));  // calcul lent : avant le verrou
        er2_update('db', function (&$d) use ($uid, $raw, $s) {
            if ((int)($d['v'] ?? 1) > ER2_DB_VERSION) er2_fail(500, 'Données plus récentes que le code : restaurer le code à jour.');
            er2_migrate($d);
            $u = er2_user($d, false);                         // droits relus sous le verrou
            if (!$u || $u['id'] !== $uid) er2_fail(401, 'non connecté');
            er2_lid_check($d, $uid, $raw);
            $d['members'][$uid]['lid'] = $s;
            $d['members'][$uid]['lidTs'] = date('Y-m-d');
            $d['members'][$uid]['pin'] = '';                  // le code d'activation ne marche plus
            er2_recov_clear($d, (string)$uid);
        }, 'er2_build_from_v1');
        $ctx->db = er2_read('db');
        $ctx->after[] = function () use ($uid, $keep) { er2_revoke($uid, $keep); };
        $ctx->log('member.loginid', ['id' => $uid]);          // jamais le mot de passe
        return ['ok' => true, 'loginId' => ['set' => true, 'since' => date('Y-m-d')]];
    }],
    'loginPassword' => ['role' => 'public', 'nodb' => true, 'fn' => function ($db, ER2Ctx $ctx) {
        // Réservé aux membres qui ont un rang, connectés avec leur code ou leur mot de passe sur cet appareil (er2_officer_gate),
        // sauf mot de passe root du propriétaire : il ouvre une session root sans passer par la porte (même champ, mêmes réponses)
        $root = er2_login_password($ctx->in['password'] ?? null, er2_officer_gate(er2_db()), $ctx->in['n'] ?? '');
        if ($root) er2_log('root.login', [], 'Root');                       // jamais le mot de passe
        $wid = $root ? null : er2_officer_member($ctx->in['password'] ?? null, $ctx->in['n'] ?? '');
        $wn = $wid !== null ? (string)(er2_db()['members'][$wid]['n'] ?? 'Officiers') : 'Officiers';
        er2_activity_log($root ? 'root' : 'officier', $root ? 'Root' : $wn, 'loginPassword', [], null, (string)$wid);
        return ['ok' => true];
    }],
    // Actualisation automatique : les écrans en direct demandent régulièrement si les données ont changé (lecture seule, très léger)
    'pulse' => ['role' => 'session', 'fn' => function ($db, ER2Ctx $ctx) { return ['rev' => er2_rev()]; }],
    'logout' => ['role' => 'public', 'nodb' => true, 'fn' => function ($db, ER2Ctx $ctx) {
        er2_session_destroy();
        return ['ok' => true];
    }],

    /* ---------- qui suis-je / ma fiche ---------- */
    'me' => ['role' => 'session', 'fn' => function ($db, ER2Ctx $ctx) {
        $u = $ctx->u;
        $s = er2_settings($db['settings']);
        $me = ['id' => $u['id'], 'n' => $u['n'], 'role' => $u['role'], 'scope' => $u['scope']];
        $sec = er2_secrets_read();
        $abs = er2_hook_state($sec, 'abs');
        $out = ['user' => $me, 'settings' => array_intersect_key($s, array_flip(['riteDays', 'weeks', 'riteOn', 'noRite', 'lockBefore', 'lockAfter'])),
            'warStart' => ER2_WAR_START, 'gdo25' => ER2_GDO25_START, 'today' => date('Y-m-d'),
            'officerSession' => er2_officer_session_ok($db),
            'clan' => ['name' => (string)$s['clanName'], 'alliance' => (string)$s['alliance'], 'camp' => (string)$s['camp'],
                'absNotify' => $abs['set'] && !$abs['broken'] && !empty($s['notify']['absOn']), 'allianceShow' => (bool)$s['allianceShow']]];
        $thOf = fn($id) => $id !== null && in_array($db['members'][$id]['theme'] ?? '', ['nouveau', 'classique', 'sanctuaire'], true) ? $db['members'][$id]['theme'] : '';
        if ($u['id'] === 'admin') {
            $out['identity'] = er2_officer_identity($db);
            $out['theme'] = $thOf($out['identity']['id']);
            return $out;
        }
        // Compte de consultation : espace vide, rien n'est lu ni écrit dans la base du clan
        if (!empty($u['sys'])) {
            $out += ['theme' => '', 'count' => ['gdo' => 0, 'rite' => 0, 'other' => 0], 'streak' => 0, 'sys' => true,
                'profile' => ['n' => $u['n'], 'c' => '', 'r' => '', 'team' => (string)($u['scope'][0] ?? ''), 'discord' => '', 'btag' => '', 'leader' => '', 'leads' => $u['scope'], 'rank' => ''],
                'loginId' => ['set' => true, 'since' => ''], 'dates' => er2_open_dates($db['settings']), 'avail' => (object)[], 'events' => [], 'next' => null, 'absences' => [], 'leadsEvents' => []];
            return $out;
        }
        $out['theme'] = $thOf($u['id']);
        $m = $db['members'][$u['id']];
        $t = $m['team'];
        // Compteur : présences constatées par les chefs et officiers (historique : p et v ; événements créés à part)
        $count = ['gdo' => 0, 'rite' => 0, 'other' => 0];
        foreach (er2_map($db['presence'][$u['id']] ?? null) as $p) {
            foreach (er2_slot_filter($p) as $k => $v) {
                if ($v !== 'oui') continue;
                if ($k === 'p') $count['gdo']++;
                elseif ($k === 'v') $count['rite']++;
                elseif ($k[0] === 'e') $count['other']++;
            }
        }
        $out['count'] = $count;
        // Série actuelle de GdO (lot L13, lib_badges.php) : petite flamme à côté de son propre compteur
        $out['streak'] = function_exists('er2_badges_streak') ? er2_badges_streak($db, $u['id']) : 0;
        $out['profile'] = ['n' => $m['n'], 'c' => $m['c'], 'r' => $m['r'], 'team' => $t, 'discord' => $m['discord'], 'btag' => $m['btag'],
            'leader' => $t !== '' ? er2_leader_name($db, $t) : '', 'leads' => $u['scope'], 'rank' => $m['rank'] ?? ''];
        // Mot de passe personnel : seulement « posé ou non » et sa date (jamais l'empreinte)
        // Chef de guerre : joueurs de son équipe qui ont oublié leur mot de passe et à qui il peut redonner un accès
        if ($u['role'] === 'chef') $out['asks'] = count(array_filter(er2_recov_list($db), fn($r) => er2_chief_can_reset($db, $u, $r['id'])));
        $out['loginId'] = ['set' => !empty($m['lid']), 'since' => !empty($m['lid']) ? (string)($m['lidTs'] ?? '') : ''];
        $out['dates'] = er2_open_dates($db['settings']);
        $out['avail'] = (object)er2_map($db['avail'][$u['id']] ?? null);
        // Compte avec rerolls : ses personnages, pour dire avec lequel il vient à chaque événement
        $chars = er2_account_chars($db, $u['id']);
        if (count($chars) > 1) $out['chars'] = array_map(fn($id) => ['id' => $id, 'n' => (string)$db['members'][$id]['n'], 'c' => (string)($db['members'][$id]['c'] ?? ''),
            'main' => $id === er2_account_root($db, $u['id'])], $chars);
        $events = er2_core_member_events($db, $u['id']);
        $out['events'] = $events;
        $next = null;
        foreach ($events as $e) if (!$e['cancelled'] && $e['st'] === 'placed') { $next = $e['key']; break; }
        if ($next === null) foreach ($events as $e) if (!$e['cancelled']) { $next = $e['key']; break; }
        $out['next'] = $next;
        $out['absences'] = array_values(array_map(fn($a) => ['id' => (string)$a['id'], 'from' => (string)$a['from'], 'to' => (string)$a['to']],
            array_filter(er2_map($db['absences'][$u['id']] ?? null), 'is_array')));
        $leads = [];
        $led = er2_battle_led($db, $u['id']);                                  // chef de bataille (25v25) : ses GdO ouvrent l'espace chef
        foreach (er2_events($db, er2_window_start(), er2_window_end($s), ['cancelled' => false]) as $e) {
            if ($e['mode'] !== 'adhoc' && !($led !== null && $e['type'] === 'g' && $e['date'] >= ER2_GDO25_START)) continue;
            $ev = er2_event($db, $e['key']);
            if ($ev && er2_event_scope($db, $ev, $u)) $leads[] = $e['key'];
        }
        $out['leadsEvents'] = $leads;
        return $out;
    }],

    // Réponse du membre : ancien format {date, k:'g'|'r', v} ou RSVP {event, v}
    'setAvail' => ['role' => 'member', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $uid = $ctx->u['id'];
        if (array_key_exists('event', $ctx->in)) {
            $ev = $ctx->event('event');
            $v = $ctx->pick('v', ['', 'oui', 'non', 'pas_sur']);
            er2_core_check_rsvp($d, $ev, $uid);
            $date = $ev['date'];
            $k = $ev['keys']['a'];
        } else {
            $date = $ctx->date('date');
            $k = $ctx->pick('k', ['g', 'r']);
            $v = $ctx->pick('v', ['', 'oui', 'non', 'pas_sur']);
            er2_core_check_open($d, $date, $k);
        }
        er2_require_answers_open($d, $date);
        er2_avail_set($d, $uid, $date, $k, $v);
        return ['ok' => true];
    }],

    // Personnage avec lequel le compte vient à un événement (principal ou reroll) ; '' = non précisé
    'setEventChar' => ['role' => 'member', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $uid = $ctx->u['id'];
        $ev = $ctx->event('event');
        er2_core_check_rsvp($d, $ev, $uid);
        er2_require_answers_open($d, $ev['date']);
        $ch = $ctx->str('ch', 40);
        $chars = er2_account_chars($d, $uid);
        if (count($chars) < 2) er2_fail(400, 'Ajoute d\'abord un reroll dans Moi › Mes personnages.');
        if ($ch !== '' && !in_array($ch, $chars, true)) er2_fail(403, 'Ce personnage n\'est pas à toi.');
        $root = er2_account_root($d, $uid);
        $map = er2_map($d['charPick'][$root] ?? null);
        if ($ch === '') unset($map[$ev['key']]); else $map[$ev['key']] = $ch;
        // Garde les choix récents seulement (événements des 60 derniers jours et à venir)
        $lim = date('Y-m-d', strtotime('-60 days'));
        foreach (array_keys($map) as $k) { $e = er2_event($d, (string)$k); if (!$e || $e['date'] < $lim) unset($map[$k]); }
        if ($map) $d['charPick'][$root] = $map; else unset($d['charPick'][$root]);
        return ['ok' => true, 'ch' => $ch];
    }],

    'setProfile' => ['role' => 'member', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $set = $ctx->cleanProfile();
        foreach ($set as $k => $v) $d['members'][$ctx->u['id']][$k] = $v;
        if (isset($set['r'])) $d['members'][$ctx->u['id']]['rSet'] = 1;
        return ['ok' => true, 'saved' => (object)$set];
    }],

    /* Thème du site enregistré dans le profil : il suit la personne d'un appareil à l'autre.
     * Officiers : dans le profil du membre connecté sur le même navigateur (identité), sinon rien côté serveur. */
    'setTheme' => ['role' => 'session', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $t = $ctx->pick('theme', ['nouveau', 'classique', 'sanctuaire']);
        $id = $ctx->u['id'] === 'admin' ? er2_officer_identity($d)['id'] : $ctx->u['id'];
        if ($id === null || !isset($d['members'][$id])) return ['ok' => true, 'saved' => false];
        $d['members'][$id]['theme'] = $t;
        return ['ok' => true, 'saved' => true];
    }],

    /* ---------- guerres : chefs de guerre (leur équipe) et officiers ---------- */
    'war' => ['role' => 'chief', 'fn' => function ($db, ER2Ctx $ctx) {
        $u = $ctx->u;
        $officer = er2_is_officer($u);
        $ev = er2_core_opt_event($ctx);
        if ($ev && $ev['created']) {
            // Événement créé (eN) : clé eN dans avail/presence, résultats et notes sous date#eN
            $k = $ev['keys'];
            $scope = er2_event_scope($db, $ev, $u);
            if (!$scope) er2_fail(403, 'accès refusé');
            $rows = [];
            foreach ($scope as $part) {
                foreach (er2_event_members($db, $ev, $part) as $id) {
                    $m = $db['members'][$id];
                    $p = er2_map($db['presence'][$id][$k['date']] ?? null);
                    $rows[] = ['id' => $id, 'n' => $m['n'], 'c' => $m['c'], 'r' => $m['r'], 'team' => $part, 'part' => $part, 'ex' => false,
                        'lead' => er2_part_leader($db, $ev, $part) === $id, 'ag' => '', 'ar' => '', 'p' => '', 'v' => '',
                        'ae' => er2_announced($db, $id, $k['date'], $k['a'])['v'], 'pe' => (string)($p[$k['p']] ?? '')];
                }
            }
            $teams = [];
            foreach ($scope as $part) {
                $res = $db['results'][$k['rk']][$part] ?? [];
                $lid = er2_part_leader($db, $ev, $part);
                $teams[] = ['t' => $part, 'chef' => $res['c'] ?? ($lid ? $db['members'][$lid]['n'] : ''), 'res' => $res['r'] ?? ''];
            }
            $battles = null;
            if (er2_battles($ev)) {                                              // 25v25 : un résultat par bataille
                $battles = [];
                foreach (er2_battles($ev) as $b) {
                    if (!array_intersect(er2_battle_parts($ev, $b), $scope)) continue;
                    $bl = er2_battle_leader($db, $b);
                    $battles[] = ['t' => 'B' . $b, 'label' => "Bataille $b", 'res' => er2_battle_result($db, $ev, $b),
                        'chef' => $db['results'][$k['rk']]['B' . $b]['c'] ?? ($bl !== null ? (string)$db['members'][$bl]['n'] : '')];
                }
            }
            return ['battles' => $battles, 'date' => $k['date'], 'event' => $ev['key'], 'label' => $ev['label'], 'gdo' => false, 'rite' => false, 'other' => true,
                'rows' => $rows, 'teams' => $teams, 'note' => (object)($officer ? er2_map($db['notes'][$k['rk']] ?? null) : []), 'dates' => []];
        }
        $date = $ev ? $ev['date'] : $ctx->date('date');
        $rows = [];
        foreach ($db['members'] as $id => $m) {
            $p = er2_map($db['presence'][$id][$date] ?? null);
            $has = !empty($p['p']) || !empty($p['v']);
            if ($officer) {
                // Les officiers voient aussi l'historique (anciens, sans équipe, déplacés)
                $current = !empty($m['a']) && $m['team'] !== '';
                if (!$current && !$has) continue;
                $team = ($has && !empty($p['t'])) ? $p['t'] : ($m['team'] !== '' ? $m['team'] : ($m['lt'] ?? ''));
            } else {
                if (empty($m['a']) || !in_array($m['team'], $u['scope'], true)) continue;
                $team = $m['team'];
            }
            $av = er2_map($db['avail'][$id][$date] ?? null);
            $rows[] = ['id' => $id, 'n' => $m['n'], 'c' => $m['c'], 'r' => $m['r'], 'team' => $team, 'ex' => empty($m['a']),
                'lead' => $team !== '' && ($db['teams'][$team]['leader'] ?? null) === $id,
                'ag' => $av['g'] ?? '', 'ar' => $av['r'] ?? '', 'p' => $p['p'] ?? '', 'v' => $p['v'] ?? ''];
        }
        $teams = [];
        foreach ($u['scope'] as $t) {
            $res = $db['results'][$date][$t] ?? [];
            $teams[] = ['t' => $t, 'chef' => $res['c'] ?? er2_leader_name($db, $t), 'res' => $res['r'] ?? ''];
        }
        // Clan affronté et commentaire : officiers uniquement. Les clés date#eN ne sont pas des dates de guerre.
        $notes = er2_map($db['notes']); $results = er2_map($db['results']);
        $dates = $officer ? array_keys($notes + $results)
            : array_keys(array_filter($results, fn($r) => array_intersect_key(er2_map($r), array_flip($u['scope']) + array_flip(array_map(fn($t) => 'B' . er2_battle_tier((string)$t), $u['scope'])))));
        foreach (er2_map($db['presence']) as $id => $byDate) {
            if (!$officer && !in_array($db['members'][$id]['team'] ?? '', $u['scope'], true)) continue;
            foreach (er2_map($byDate) as $dd => $p) if (!empty($p['p']) || !empty($p['v'])) $dates[] = $dd;
        }
        $dates = array_values(array_filter(array_unique(array_map('strval', $dates)), fn($x) => strpos($x, '#') === false));
        // GdO en 25v25 : un résultat par bataille (celles de son périmètre), à la place des résultats par équipe
        $battles = null;
        $gev = er2_is_gdo_occ($date) && $date >= ER2_GDO25_START ? er2_event($db, "g-$date") : null;
        if ($gev) {
            $sc = er2_event_scope($db, $gev, $u); $battles = [];
            foreach (er2_battles($gev) as $b) {
                if (!array_intersect(er2_battle_parts($gev, $b), $sc)) continue;
                $bl = er2_battle_leader($db, $b);
                $battles[] = ['t' => 'B' . $b, 'label' => "Bataille $b", 'res' => er2_battle_result($db, $gev, $b),
                    'chef' => $db['results'][$date]['B' . $b]['c'] ?? ($bl !== null ? (string)$db['members'][$bl]['n'] : '')];
            }
        }
        return ['battles' => $battles, 'date' => $date, 'gdo' => er2_is_gdo($date), 'rite' => er2_is_rite($date, $db['settings']),
            'rows' => $rows, 'teams' => $teams, 'note' => (object)($officer ? er2_map($db['notes'][$date] ?? null) : []), 'dates' => $dates];
    }],

    'setPresence' => ['role' => 'chief', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $ev = er2_core_opt_event($ctx);
        if ($ev && $ev['created']) {
            $v = $ctx->pick('v', ['', 'oui', 'non']);
            $m = $ctx->memberById($ctx->in['id'] ?? null);
            $part = er2_part_of($d, $ev, $m['id']);
            if ($part === null || !in_array($part, er2_event_scope($d, $ev, $ctx->u), true)) er2_fail(403, 'ce joueur n\'est pas dans tes équipes');
            $date = $ev['date'];
            er2_require_entry_open($d, $date, $ctx->u);
            $d['presence'][$m['id']][$date][$ev['keys']['p']] = $v;
            er2_core_manual($d, $m['id'], $date, $ev['keys']['p']);
            // t : équipe (ou partie) du moment, jamais réécrite
            if (empty($d['presence'][$m['id']][$date]['t'])) $d['presence'][$m['id']][$date]['t'] = $m['team'] !== '' ? $m['team'] : $part;
            return ['ok' => true];
        }
        $date = $ev ? $ev['date'] : $ctx->date('date');
        $k = $ev ? $ev['keys']['p'] : $ctx->pick('k', ['p', 'v']);
        $v = $ctx->pick('v', ['', 'oui', 'non']);
        $m = $ctx->inScope($ctx->in['id'] ?? null);
        er2_require_entry_open($d, $date, $ctx->u);
        $d['presence'][$m['id']][$date][$k] = $v;
        er2_core_manual($d, $m['id'], $date, $k);
        // Mémorise l'équipe du moment : un déplacement ultérieur ne réécrit pas l'historique
        if (empty($d['presence'][$m['id']][$date]['t']) && $m['team'] !== '') $d['presence'][$m['id']][$date]['t'] = $m['team'];
        return ['ok' => true];
    }],

    // Rôle « lead » : un chef de partie à la volée (sans équipe permanente) peut saisir le résultat de sa partie
    'setResult' => ['role' => 'lead', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $u = $ctx->u;
        $ev = er2_core_opt_event($ctx);
        $res = $ctx->pick('result', ['', 'gagne', 'perdu']);
        // GdO en 25v25 : résultat de la bataille, désignée par 'B8' ou par l'une de ses équipes / parties. Saisi par un officier,
        // le chef de bataille ou l'un des trois chefs d'escouade.
        $tp = $ctx->in['part'] ?? ($ctx->in['team'] ?? null);
        $gev = $ev; $bt = null;
        if (!$gev && is_string($ctx->in['date'] ?? null) && $ctx->in['date'] >= ER2_GDO25_START && er2_is_gdo_occ($ctx->date('date'))) $gev = er2_event($d, 'g-' . $ctx->date('date'));
        if ($gev && is_string($tp)) {
            if (preg_match('/^B([8421])$/', $tp, $x)) {
                if (!in_array($x[1], er2_battles($gev), true)) er2_fail(404, 'bataille introuvable');
                $bt = $x[1];
            } else {
                $p = isset($ctx->in['part']) || $gev['mode'] === 'adhoc' ? $tp : (string)er2_team_part($gev, $tp);
                $bt = er2_battle_of($gev, $p);
            }
        }
        if ($bt !== null) {
            if (!array_intersect(er2_battle_parts($gev, $bt), er2_event_scope($d, $gev, $u))) er2_fail(403, 'cette bataille n\'est pas la tienne');
            er2_require_entry_open($d, $gev['date'], $u);
            $rk = $gev['keys']['rk'];
            $bl = er2_battle_leader($d, $bt);
            if ($res === '') unset($d['results'][$rk]['B' . $bt]);
            else $d['results'][$rk]['B' . $bt] = ['r' => $res, 'c' => $bl !== null ? (string)$d['members'][$bl]['n'] : ''];
            if (empty($d['results'][$rk])) unset($d['results'][$rk]);
            return ['ok' => true, 'battle' => $bt];
        }
        if ($ev && $ev['mode'] === 'adhoc') {
            $part = $ctx->in['part'] ?? ($ctx->in['team'] ?? null);
            if (!is_string($part) || !in_array($part, $ev['parts'], true)) er2_fail(404, 'partie introuvable');
            if (!in_array($part, er2_event_scope($d, $ev, $u), true)) er2_fail(403, 'cette partie n\'est pas la tienne');
            $rk = $ev['keys']['rk'];
            er2_require_entry_open($d, $ev['date'], $u);
            $lid = er2_part_leader($d, $ev, $part);
            if ($res === '') unset($d['results'][$rk][$part]);
            else $d['results'][$rk][$part] = ['r' => $res, 'c' => $lid ? $d['members'][$lid]['n'] : ''];
            if (empty($d['results'][$rk])) unset($d['results'][$rk]);
            return ['ok' => true];
        }
        $date = $ev ? $ev['date'] : $ctx->date('date');
        er2_require_entry_open($d, $date, $u);
        $rk = $ev ? $ev['keys']['rk'] : $date;
        $t = $ctx->team($ctx->in['team'] ?? null);
        if (!er2_is_chief($u) || !in_array($t, $u['scope'], true)) er2_fail(403, 'cette équipe n\'est pas la tienne');
        if ($res === '') unset($d['results'][$rk][$t]);
        else $d['results'][$rk][$t] = ['r' => $res, 'c' => er2_leader_name($d, $t)];
        if (empty($d['results'][$rk])) unset($d['results'][$rk]);
        return ['ok' => true];
    }],

    // Issue de la guerre en cas d'égalité 2-2 (25v25) : le jeu départage au score, l'officier recopie ce qu'il voit
    'setRound' => ['role' => 'officer', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $ev = $ctx->event('event');
        $v = $ctx->pick('v', ['', 'gagne', 'perdu']);
        if (!er2_battles($ev)) er2_fail(400, 'Cette GdO n\'est pas au format 25 contre 25.');
        $rk = $ev['keys']['rk'];
        if ($v === '') unset($d['notes'][$rk]['round']); else $d['notes'][$rk]['round'] = $v;
        if (empty($d['notes'][$rk])) unset($d['notes'][$rk]);
        return ['ok' => true, 'round' => er2_round($d, $ev)];
    }],

    'setNote' => ['role' => 'officer', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $ev = er2_core_opt_event($ctx);
        $rk = $ev ? $ev['keys']['rk'] : $ctx->date('date');
        $set = [];
        if ($ctx->has('clan')) $set['clan'] = $ctx->str('clan', 60);
        if ($ctx->has('note')) {
            if (!is_string($ctx->in['note']) || mb_strlen($ctx->in['note']) > 2000) er2_fail(400, 'commentaire trop long');
            $set['note'] = preg_replace('/[\x00-\x09\x0b-\x1f\x7f]/u', '', $ctx->in['note']) ?? '';
        }
        $row = array_filter(array_merge(er2_map($d['notes'][$rk] ?? null), $set), fn($v) => trim($v) !== '');
        if ($row) $d['notes'][$rk] = $row; else unset($d['notes'][$rk]);
        return ['ok' => true];
    }],

    /* ---------- mon équipe : disponibilités à venir (chef de guerre) ---------- */
    'teamAvail' => ['role' => 'chief', 'fn' => function ($db, ER2Ctx $ctx) {
        $u = $ctx->u;
        $open = er2_open_dates($db['settings']);
        // Colonnes : le prochain jeudi et le prochain samedi de GDO (dans l'ordre), puis la prochaine Veillée/Rite
        $cols = [];
        foreach ($open as $o) {
            $wd = er2_weekday($o['date']);
            if ($o['g'] && !isset($cols["g$wd"])) $cols["g$wd"] = ['date' => $o['date'], 'k' => 'g'];
        }
        $cols = array_values($cols);
        foreach ($open as $o) if ($o['r']) { $cols[] = ['date' => $o['date'], 'k' => 'r', 'label' => (string)(er2_event($db, 'r-' . $o['date'])['label'] ?? '')]; break; }
        $rows = [];
        $ask = array_column(er2_recov_list($db), 'ts', 'id');         // « mot de passe oublié » : le chef peut redonner un accès
        foreach ($db['members'] as $id => $m) {
            if (empty($m['a']) || !in_array($m['team'], $u['scope'], true)) continue;
            // Annonce effective : une absence déclarée donne « non » (marqueur abs, sans les dates)
            $ann = array_map(fn($c) => er2_announced($db, $id, $c['date'], $c['k']), $cols);
            $rows[] = ['id' => $id, 'n' => $m['n'], 'c' => $m['c'], 'r' => $m['r'], 'team' => $m['team'],
                'lead' => ($db['teams'][$m['team']]['leader'] ?? null) === $id, 'ranked' => er2_rank_level($m['rank'] ?? '') > 0, 'ask' => (int)($ask[$id] ?? 0),
                'avail' => array_map(fn($x) => $x['v'], $ann), 'abs' => array_map(fn($x) => $x['abs'], $ann)];
        }
        return ['cols' => $cols, 'teams' => $u['scope'], 'rows' => $rows];
    }],

    // Le chef peut répondre à la place d'un joueur de son équipe (réponse reçue sur Discord, par exemple)
    'setMemberAvail' => ['role' => 'chief', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $date = $ctx->date('date');
        $k = $ctx->pick('k', ['g', 'r']);
        $v = $ctx->pick('v', ['', 'oui', 'non', 'pas_sur']);
        $m = $ctx->inScope($ctx->in['id'] ?? null);
        er2_core_check_open($d, $date, $k);
        er2_require_entry_open($d, $date, $ctx->u);
        er2_avail_set($d, $m['id'], $date, $k, $v);
        return ['ok' => true];
    }],

    'setMemberReso' => ['role' => 'chief', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $r = $ctx->str('r', 12);
        $m = $ctx->inScope($ctx->in['id'] ?? null);
        $d['members'][$m['id']]['r'] = $r;
        $d['members'][$m['id']]['rSet'] = 1;
        return ['ok' => true];
    }],

    /* ---------- mes joueurs (chef de guerre) ---------- */
    'squad' => ['role' => 'chief', 'fn' => function ($db, ER2Ctx $ctx) {
        $u = $ctx->u;
        $rows = [];
        foreach ($db['members'] as $m) {
            if (empty($m['a']) || !in_array($m['team'], $u['scope'], true)) continue;
            $rows[] = ['id' => $m['id'], 'n' => $m['n'], 'c' => $m['c'], 'r' => $m['r'], 'team' => $m['team'], 'discord' => $m['discord'],
                'discordId' => $m['discordId'], 'btag' => $m['btag'], 'lead' => ($db['teams'][$m['team']]['leader'] ?? null) === $m['id']];
        }
        return ['teams' => $u['scope'], 'rows' => $rows];
    }],

    /* ---------- messages de relance enregistrés (chef de guerre) : les siens seulement, 8 au plus ---------- */
    'relanceTpls' => ['role' => 'chief', 'fn' => function ($db, ER2Ctx $ctx) {
        return ['list' => er2_rel_tpls($db, (string)$ctx->u['id'])];
    }],
    'relanceSave' => ['role' => 'chief', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $uid = (string)$ctx->u['id'];
        $list = er2_rel_tpls($d, $uid);
        $del = $ctx->in['delete'] ?? null;
        if ($del !== null) {
            if (!is_string($del)) er2_fail(400, 'Message inconnu.');
            $list = array_values(array_filter($list, fn($t) => $t['id'] !== $del));
        } else {
            $n = is_string($ctx->in['name'] ?? null) ? trim(preg_replace('/\s+/u', ' ', $ctx->in['name'])) : '';
            $t = is_string($ctx->in['text'] ?? null) ? trim(str_replace("\r", '', $ctx->in['text'])) : '';
            if ($n === '') er2_fail(400, 'Donne un nom au message.');
            if (mb_strlen($n) > 30) er2_fail(400, 'Nom trop long (30 caractères au plus).');
            if ($t === '') er2_fail(400, 'Le message est vide.');
            if (mb_strlen($t) > 800) er2_fail(400, 'Message trop long (800 caractères au plus).');
            $same = null;
            foreach ($list as $i => $x) if (mb_strtolower($x['n']) === mb_strtolower($n)) $same = $i;
            if ($same !== null) $list[$same] = ['id' => $list[$same]['id'], 'n' => $n, 't' => $t];   // même nom : remplacé
            else {
                if (count($list) >= 8) er2_fail(400, 'Tu as déjà 8 messages enregistrés : supprimes-en un.');
                $d['seqRel'] = (int)($d['seqRel'] ?? 0) + 1;
                $list[] = ['id' => 'm' . $d['seqRel'], 'n' => $n, 't' => $t];
            }
        }
        $all = er2_map($d['relTpl'] ?? null);
        if ($list) $all[$uid] = $list; else unset($all[$uid]);
        $d['relTpl'] = $all;
        return ['ok' => true, 'list' => $list];
    }],

    'move' => ['role' => 'officer', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) { // un chef de guerre n'a qu'une équipe
        $m = $ctx->member('id');
        $to = $ctx->in['team'] ?? null;
        if ($to !== '') $to = $ctx->team($to);
        if (empty($m['a'])) er2_fail(400, 'membre ancien');
        if ($m['team'] === $to) return ['ok' => true];
        er2_drop_leader($d, $m['id']); // il quitte son équipe : il n'en est plus le chef
        $d['members'][$m['id']]['team'] = $to;
        // Chef de bataille parti sur un autre niveau : la place se libère
        foreach (er2_map($d['battles'] ?? null) as $k => $id) if ($id === $m['id'] && 'B' . er2_battle_tier((string)$to) !== $k) unset($d['battles'][$k]);
        return ['ok' => true];
    }],

    /* ---------- officiers ---------- */
    'admin' => ['role' => 'officer', 'fn' => function ($db, ER2Ctx $ctx) { return er2_admin_view($db, $ctx->u); }],

    'addMember' => er2_core_officer(function (&$d, ER2Ctx $ctx) {
        $n = er2_core_name($d, $ctx->in['n'] ?? '');
        $c = $ctx->pick('c', er2_classes());
        $t = ($ctx->in['team'] ?? '') === '' ? '' : $ctx->team($ctx->in['team']);
        do { $d['seq']++; $id = 'm' . $d['seq']; } while (isset($d['members'][$id]));
        $d['members'][$id] = ['id' => $id, 'n' => $n, 'c' => $c, 'r' => '', 'a' => 1, 'team' => $t,
            'pin' => '', 'discord' => '', 'discordId' => '', 'btag' => ''];
        er2_set_code($d, $id);
        $ctx->log('member.add', ['id' => $id, 'n' => $n]);
    }),
    'updateMember' => er2_core_officer(function (&$d, ER2Ctx $ctx) {
        $set = $ctx->cleanProfile();
        $m = $ctx->member('id');
        if (isset($ctx->in['n'])) {
            $n = er2_core_name($d, $ctx->in['n'], $m['id']);
            if ($n !== $m['n']) unset($d['members'][$m['id']]['o'], $d['members'][$m['id']]['k']);
            // Changement de pseudo : l'ancien reste connu (connexion, captures, imports)
            if (er2_norm($n) !== er2_norm($m['n'])) {
                $aka = array_filter(er2_map($m['aka'] ?? null), fn($a) => is_string($a) && er2_norm($a) !== er2_norm($n) && er2_norm($a) !== er2_norm($m['n']));
                $d['members'][$m['id']]['aka'] = array_slice(array_merge(array_values($aka), [(string)$m['n']]), -10);
            }
            $d['members'][$m['id']]['n'] = $n;
        }
        if (isset($ctx->in['c'])) $d['members'][$m['id']]['c'] = $ctx->pick('c', er2_classes());
        if ($ctx->has('discordId')) $d['members'][$m['id']]['discordId'] = $ctx->str('discordId', 20, '/^\d{15,20}$/');
        // Rang Ombre : 1 (Novice I) à 32 (Murmure IV), vide = effacé ; points d'Ombre : 0 à 99999, vide = effacé
        $om0 = [$m['om'] ?? null, $m['omp'] ?? null];
        if ($ctx->has('om')) {
            $v = $ctx->in['om'];
            if ($v === '' || $v === null || $v === 0 || $v === '0') unset($d['members'][$m['id']]['om']);
            elseif ((is_int($v) || (is_string($v) && ctype_digit($v))) && (int)$v >= 1 && (int)$v <= 32) $d['members'][$m['id']]['om'] = (int)$v;
            else er2_fail(400, 'rang Ombre invalide');
        }
        if ($ctx->has('omp')) {
            $v = $ctx->in['omp'];
            if ($v === '' || $v === null) unset($d['members'][$m['id']]['omp']);
            elseif ((is_int($v) || (is_string($v) && preg_match('/^\d{1,5}$/', $v))) && (int)$v >= 0 && (int)$v <= 99999) $d['members'][$m['id']]['omp'] = (int)$v;
            else er2_fail(400, 'Points d\'Ombre : 5 chiffres au plus.');
        }
        $mm = $d['members'][$m['id']];
        if ([$mm['om'] ?? null, $mm['omp'] ?? null] !== $om0) $d['members'][$m['id']]['omh'] = er2_core_omh($mm);
        // Fiche des officiers (jamais montrée aux membres ni aux chefs) : valeur vide = champ retiré
        $put = function (string $k, $v) use (&$d, $m) { if ($v === '' || $v === null) unset($d['members'][$m['id']][$k]); else $d['members'][$m['id']][$k] = $v; };
        if ($ctx->has('since')) $put('since', er2_core_ymd($ctx->in['since'], 'Date d\'entrée'));
        if ($ctx->has('tdg')) $put('tdg', er2_core_short($ctx->in['tdg'], 'Clan de Guerre des tours'));
        if ($ctx->has('oflag')) {
            if (!in_array($ctx->in['oflag'], ['', 'surveiller', 'degager', 'virer'], true)) er2_fail(400, 'repère invalide');
            $put('oflag', $ctx->in['oflag']);
        }
        if ($ctx->has('onote')) {
            $v = $ctx->in['onote'];
            if ($v !== null && !is_string($v)) er2_fail(400, 'note invalide');
            $v = trim(preg_replace('/[\x00-\x09\x0b-\x1f\x7f]/u', '', str_replace(["\r\n", "\r"], "\n", (string)$v)) ?? '');
            if (mb_strlen($v) > 500) er2_fail(400, 'Note des officiers : 500 caractères au plus.');
            $put('onote', $v);
        }
        if ($ctx->has('loan')) {
            $l = $ctx->in['loan'];
            if ($l === null || $l === '') $put('loan', null);
            elseif (!is_array($l)) er2_fail(400, 'prêt invalide');
            else {
                $clan = er2_core_short($l['clan'] ?? '', 'Clan du prêt');
                $from = er2_core_ymd($l['from'] ?? '', 'Début du prêt');
                $to = er2_core_ymd($l['to'] ?? '', 'Fin du prêt');
                if ($from !== '' && $to !== '' && $to < $from) er2_fail(400, 'La fin du prêt est avant son début.');
                $put('loan', $clan === '' ? null : ['clan' => $clan, 'from' => $from, 'to' => $to]);
            }
        }
        foreach ($set as $k => $v) $d['members'][$m['id']][$k] = $v;
        if (isset($set['r'])) $d['members'][$m['id']]['rSet'] = 1;
        // Reroll : '' ou un compte actif, ni lui-même, ni un reroll, et lui-même n'est le principal de personne (pas de chaîne)
        if ($ctx->has('main')) {
            $main = $ctx->in['main'];
            if ($main === '' || $main === null) unset($d['members'][$m['id']]['main']);
            else {
                $p = $ctx->memberById($main);
                if ($p['id'] === $m['id'] || empty($p['a']) || (string)($p['main'] ?? '') !== '') er2_fail(400, 'compte principal invalide');
                foreach ($d['members'] as $o) if ((string)($o['main'] ?? '') === $m['id']) er2_fail(400, 'ce compte a déjà des rerolls');
                $d['members'][$m['id']]['main'] = $p['id'];
            }
        }
    }),
    'newCode' => er2_core_officer(function (&$d, ER2Ctx $ctx) {
        $m = $ctx->member('id');
        if (empty($m['a'])) er2_fail(400, 'membre ancien');
        // Nouveau code d'activation : le mot de passe personnel est effacé (er2_set_code), toutes les sessions coupées
        er2_set_code($d, $m['id']);
        $ctx->revoke[] = $m['id'];
        $ctx->log('member.code', ['id' => $m['id'], 'n' => $m['n']]);
    }),
    'removeMember' => er2_core_officer(function (&$d, ER2Ctx $ctx) { // quitte le clan : accès coupé, historique conservé
        $m = $ctx->member('id');
        er2_drop_leader($d, $m['id']);
        $d['members'][$m['id']] = array_merge($m, ['a' => 0, 'x' => date('Y-m-d'), 'lt' => $m['team'], 'team' => '', 'pin' => '', 'rank' => '']);
        $ctx->revoke[] = $m['id'];
        $ctx->log('member.remove', ['id' => $m['id'], 'n' => $m['n']]);
    }),
    'restoreMember' => er2_core_officer(function (&$d, ER2Ctx $ctx) {
        $m = $ctx->member('id');
        if (!empty($m['a'])) return;
        er2_core_name($d, $m['n'], $m['id']);
        $m['a'] = 1;
        unset($m['x']);
        $d['members'][$m['id']] = $m;
        er2_set_code($d, $m['id']);
    }),
    'setLeader' => er2_core_officer(function (&$d, ER2Ctx $ctx) { // ♛ sur la page des équipes
        $m = $ctx->member('id');
        if (empty($m['a']) || $m['team'] === '') er2_fail(400, 'ce membre n\'a pas d\'équipe');
        $d['teams'][$m['team']]['leader'] = $m['id'];
    }),
    // {battle: '8'|'4'|'2'|'1', id|null} : chef de bataille (25v25), choisi parmi les trois équipes du niveau
    'setBattleLeader' => er2_core_officer(function (&$d, ER2Ctx $ctx) {
        $b = $ctx->pick('battle', ER2_BATTLES);
        if (($ctx->in['id'] ?? null) === null) { unset($d['battles']['B' . $b]); return; }
        $m = $ctx->member('id');
        if (empty($m['a']) || er2_battle_tier((string)$m['team']) !== $b) er2_fail(400, "Choisis un joueur des équipes $b.1, $b.2 ou $b.3");
        $d['battles']['B' . $b] = (string)$m['id'];
    }),
    'setChief' => er2_core_officer(function (&$d, ER2Ctx $ctx) { // case « chef de guerre » de la fiche : porte sur l'équipe du joueur
        $m = $ctx->member('id');
        if (empty($m['a'])) er2_fail(400, 'membre ancien');
        if (!is_bool($ctx->in['chief'] ?? null)) er2_fail(400, 'valeur invalide');
        if ($ctx->in['chief'] && $m['team'] === '') er2_fail(400, 'ce membre n\'a pas d\'équipe');
        er2_drop_leader($d, $m['id']);
        if ($ctx->in['chief']) $d['teams'][$m['team']]['leader'] = $m['id'];
    }),
    'setInvite' => er2_core_officer(function (&$d, ER2Ctx $ctx) { // message copié par le bouton « Inviter », commun à tous les officiers
        $text = $ctx->in['text'] ?? null;
        if (!is_string($text) || mb_strlen($text) > 1500) er2_fail(400, 'message trop long (1500 caractères maximum)');
        $text = preg_replace('/[\x00-\x09\x0b-\x1f\x7f]/u', '', $text) ?? '';
        // kind = 'chef' : message d'un chef de guerre (lien vers son espace chef) ; sinon message d'un membre
        $key = ($ctx->in['kind'] ?? '') === 'chef' ? 'inviteChef' : 'invite';
        $d['settings'][$key] = trim($text) === '' ? '' : $text;
    }),
    // Titres : chef de clan (un seul), chef adjoint, officier. Simple étiquette, sans effet sur les accès.
    // Avec strictRanks : le niveau de l'identité doit dépasser le rang visé et le rang actuel de la cible
    // (secours : sans chef de clan actif, n'importe quel officier peut en nommer un).
    'setRank' => er2_core_officer(function (&$d, ER2Ctx $ctx) {
        $rank = $ctx->pick('rank', ['', 'chef_clan', 'chef_adjoint', 'officier']);
        $m = $ctx->member('id');
        if (empty($m['a'])) er2_fail(400, 'membre ancien');
        if (!empty(er2_settings($d['settings'])['strictRanks'])) {
            $hasChief = false;
            foreach ($d['members'] as $o) if (!empty($o['a']) && ($o['rank'] ?? '') === 'chef_clan') $hasChief = true;
            $idt = $ctx->identity();
            $lvl = $idt['level'];
            // Session root (propriétaire) : accès de secours, la hiérarchie stricte ne la bloque pas
            $rescue = ($rank === 'chef_clan' && !$hasChief) || !empty($idt['root']);
            if (!$rescue && ($lvl <= er2_rank_level($rank) || $lvl <= er2_rank_level($m['rank'] ?? ''))) er2_fail(403, 'Ton rang ne permet pas ce changement.');
        }
        if ($rank === 'chef_clan') {
            foreach ($d['members'] as $id => $o) if (($o['rank'] ?? '') === 'chef_clan') $d['members'][$id]['rank'] = '';
        }
        $d['members'][$m['id']]['rank'] = $rank;
        $ctx->log('rank.set', ['id' => $m['id'], 'n' => $m['n'], 'from' => (string)($m['rank'] ?? ''), 'to' => $rank]);
    }),
    'setEmojis' => er2_core_officer(function (&$d, ER2Ctx $ctx) { // emojis personnalisés du serveur Discord proposés dans l'éditeur
        $list = $ctx->in['emojis'] ?? null;
        if (!is_array($list) || count($list) > 60) er2_fail(400, '60 emojis maximum');
        foreach ($list as $e) {
            if (!is_string($e) || !preg_match('/^<a?:[A-Za-z0-9_]{2,32}:\d{15,22}>$/', $e)) er2_fail(400, 'code d\'emoji invalide');
        }
        $d['settings']['emojis'] = array_values(array_unique($list));
    }),
    'setSettings' => er2_core_officer(function (&$d, ER2Ctx $ctx) {
        $in = $ctx->in;
        $days = $in['riteDays'] ?? null;
        $weeks = $in['weeks'] ?? null;
        if (!is_array($days) || array_diff($days, [0, 1, 2, 3, 4, 5, 6]) || !is_int($weeks) || $weeks < 1 || $weeks > 12) er2_fail(400, 'réglages invalides');
        $set = ['riteDays' => array_values(array_unique($days)), 'weeks' => $weeks];
        if (array_key_exists('riteOn', $in)) {
            if (!is_bool($in['riteOn'])) er2_fail(400, 'réglages invalides');
            $set['riteOn'] = $in['riteOn'];
        }
        // Semaines masquées (leur lundi) et dates sans Veillée/Rite ; les semaines passées sont oubliées
        $monday = er2_monday(date('Y-m-d'));
        foreach (['hiddenWeeks', 'noRite'] as $k) {
            if (!array_key_exists($k, $in)) continue;
            if (!is_array($in[$k]) || count($in[$k]) > 100) er2_fail(400, 'réglages invalides');
            $dates = [];
            foreach ($in[$k] as $v) {
                if (!is_string($v) || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $v) || strtotime($v) === false) er2_fail(400, 'date invalide');
                if ($k === 'hiddenWeeks' && er2_weekday($v) !== 1) er2_fail(400, 'semaine invalide');
                if ($v >= $monday) $dates[] = $v;
            }
            $set[$k] = array_values(array_unique($dates));
        }
        // Verrous de saisie : réponses figées N jours avant (0 à 7), saisie rétroactive fermée N jours après (0 à 30) ; 0 = sans verrou
        foreach (['lockBefore' => 7, 'lockAfter' => 30] as $k => $max) {
            if (!array_key_exists($k, $in)) continue;
            if (!is_int($in[$k]) || $in[$k] < 0 || $in[$k] > $max) er2_fail(400, 'réglages invalides');
            $set[$k] = $in[$k];
        }
        // Nature du créneau par date : { "YYYY-MM-DD": "rite" | "veillee" } ; l'annulation reste dans noRite (source unique)
        if (array_key_exists('riteKind', $in)) {
            if (!is_array($in['riteKind']) || count($in['riteKind']) > 200) er2_fail(400, 'réglages invalides');
            $no = $set['noRite'] ?? er2_settings($d['settings'])['noRite'];
            $kinds = [];
            foreach ($in['riteKind'] as $date => $kind) {
                $date = (string)$date;
                if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $date) || !DateTime::createFromFormat('!Y-m-d', $date)
                    || DateTime::createFromFormat('!Y-m-d', $date)->format('Y-m-d') !== $date) er2_fail(400, 'date invalide');
                if (!in_array($kind, ['rite', 'veillee'], true)) er2_fail(400, 'réglages invalides');
                if ($date >= $monday && !in_array($date, $no, true)) $kinds[$date] = $kind;
            }
            ksort($kinds);
            $set['riteKind'] = $kinds;
        }
        $d['settings'] = array_merge($d['settings'], $set);
    }),
    // Ancien point d'entrée : même reprise prudente que Paramètres › Reprise des données de la V1 (jamais par identifiant seul)
    'importV1' => ['role' => 'officer', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        require_once __DIR__ . '/../lib_v1sync.php';
        $src = er2_v1s_source();
        $count = $src ? er2_v1s_import($d, $ctx, er2_v1s_plan($d, $src, er2_v1s_v2made()))['total'] : 0;
        return er2_admin_view($d, $ctx->u) + ['imported' => $count];
    }],
    'discordMembers' => ['role' => 'officer', 'fn' => function ($db, ER2Ctx $ctx) {
        return ['members' => er2_discord_members()];
    }],
];

/** Liste des membres du serveur Discord via le bot (nécessite l'option « Server Members Intent »). */
function er2_discord_members() {
    $file = __DIR__ . '/../discord_config.php';
    if (!is_file($file)) er2_fail(400, 'Bot Discord non configuré (voir les réglages).');
    $cfg = require $file;
    if (!preg_match('/^\d{15,20}$/', (string)($cfg['guild_id'] ?? '')) || empty($cfg['bot_token'])) er2_fail(400, 'discord_config.php incomplet');
    if (!function_exists('curl_init')) er2_fail(500, 'extension curl absente');
    $all = [];
    $after = '0';
    for ($page = 0; $page < 10; $page++) {
        $ch = curl_init("https://discord.com/api/v10/guilds/{$cfg['guild_id']}/members?limit=1000&after=$after");
        curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 15,
            CURLOPT_HTTPHEADER => ['Authorization: Bot ' . $cfg['bot_token'], 'User-Agent: DiscordBot (clan-tool, 2.0)']]);
        $body = curl_exec($ch);
        $status = curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);
        if ($status === 403) er2_fail(502, 'Discord refuse : active « Server Members Intent » et vérifie que le bot est sur le serveur.');
        if ($status !== 200) er2_fail(502, "Discord a répondu $status");
        $list = json_decode($body, true);
        if (!is_array($list) || !$list) break;
        foreach ($list as $x) {
            if (!empty($x['user']['bot'])) continue;
            $all[] = ['id' => $x['user']['id'], 'username' => $x['user']['username'], 'display' => $x['nick'] ?? ($x['user']['global_name'] ?? '')];
            $after = $x['user']['id'];
        }
        if (count($list) < 1000) break;
        $after = end($list)['user']['id'];
    }
    return $all;
}
