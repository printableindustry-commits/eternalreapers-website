<?php
defined('ER2') || exit;
// Eternal Reapers V2 — journal d'activité : qui fait quoi (membre, chef de guerre, officier, root) sur les grandes fonctions du site.
// Une ligne par action réussie, dans un fichier par mois (data/activity-AAAA-MM.php : garde PHP puis une ligne JSON par action).
// Aucun secret : jamais de code, de mot de passe ni de contenu libre ; seulement des repères (pseudo, événement, date, valeur).
// Durée de conservation réglable (Paramètres › Conservation des données). Lecture réservée aux officiers (actions/activity.php).

const ER2_ACT_KEEP_CHOICES = [3, 6, 12, 24, 36];   // mois de conservation proposés (réglage actKeepMonths, 12 par défaut)
const ER2_ACT_PER_PAGE = 30;
const ER2_ACT_MAX_BYTES = 8 * 1024 * 1024;   // plafond de lecture d'un mois

/** Grandes fonctionnalités (filtre) : id => libellé. */
const ER2_ACT_CATS = [
    'connexion' => 'Connexion', 'reponses' => 'Disponibilités', 'absences' => 'Absences', 'presences' => 'Présences et résultats',
    'captures' => 'Captures', 'equipes' => 'Équipes et placement', 'membres' => 'Membres et accès', 'evenements' => 'Événements',
    'remontees' => 'Remontées des chefs', 'parametres' => 'Paramètres', 'alliance' => 'Alliance et alliés', 'archive' => 'Archive et imports',
];
/** Action => [fonctionnalité, libellé]. Les actions absentes ne sont pas journalisées. */
const ER2_ACT_MAP = [
    'login' => ['connexion', 's\'est connecté'], 'loginPassword' => ['connexion', 'a ouvert l\'espace officiers'], 'setLoginId' => ['connexion', 'a choisi son mot de passe'],
    'setAvail' => ['reponses', 'a répondu à un événement'], 'setMemberAvail' => ['reponses', 'a modifié la réponse d\'un joueur'], 'setEventChar' => ['reponses', 'a choisi le personnage joué'],
    'subTake' => ['reponses', 'a pris un remplacement'], 'subDrop' => ['reponses', 'a rendu un remplacement'],
    'addAbsence' => ['absences', 'a déclaré une absence'], 'removeAbsence' => ['absences', 'a retiré une absence'],
    'setPresence' => ['presences', 'a noté une présence'], 'setPresenceBatch' => ['presences', 'a enregistré les présences d\'une partie'], 'setResult' => ['presences', 'a saisi un résultat'],
    'captureApply' => ['captures', 'a validé une lecture de capture ou ajouté un joueur'], 'captureGuestRemove' => ['captures', 'a retiré un joueur ajouté'], 'captureResolve' => ['captures', 'a associé un pseudo non reconnu'],
    'resolveDetection' => ['captures', 'a traité une détection'], 'validateDetections' => ['captures', 'a validé des détections'],
    'move' => ['equipes', 'a déplacé un joueur'], 'place' => ['equipes', 'a placé un joueur'], 'addPart' => ['equipes', 'a ajouté une partie'], 'removePart' => ['equipes', 'a retiré une partie'],
    'assignPart' => ['equipes', 'a réaffecté une partie'], 'setPartLeader' => ['equipes', 'a changé un chef de partie'], 'setLeader' => ['equipes', 'a changé un chef de groupe'],
    'setBattleLeader' => ['equipes', 'a changé un chef de bataille'], 'setRound' => ['presences', 'a saisi l\'issue d\'une guerre'],
    'updateTeam' => ['equipes', 'a modifié un groupe'], 'placementMode' => ['equipes', 'a changé le mode de placement'], 'groupReset' => ['equipes', 'a réinitialisé un groupe'],
    'draftSet' => ['equipes', 'a modifié le brouillon d\'équipes'], 'draftReset' => ['equipes', 'a effacé le brouillon d\'équipes'], 'draftApply' => ['equipes', 'a appliqué le brouillon d\'équipes'],
    'addMember' => ['membres', 'a ajouté un membre'], 'updateMember' => ['membres', 'a modifié une fiche'], 'removeMember' => ['membres', 'a retiré un membre'], 'restoreMember' => ['membres', 'a réintégré un membre'],
    'transferMember' => ['membres', 'a réuni deux fiches'], 'recovDismiss' => ['membres', 'a écarté une demande d\'accès'], 'newCode' => ['membres', 'a régénéré un code d\'accès'], 'resetMemberCode' => ['membres', 'a réinitialisé l\'accès d\'un joueur'], 'setRank' => ['membres', 'a changé un rang'], 'setChief' => ['membres', 'a changé un chef'],
    'setAliases' => ['membres', 'a modifié des alias'], 'setMemberAka' => ['membres', 'a modifié des pseudos en jeu'], 'linkReroll' => ['membres', 'a lié un reroll'], 'unlinkReroll' => ['membres', 'a délié un reroll'],
    'setMain' => ['membres', 'a défini un compte principal'], 'setMyMain' => ['membres', 'a lié son compte principal'], 'setMyClass' => ['membres', 'a changé sa classe'],
    'setMemberReso' => ['membres', 'a saisi la résonance d\'un joueur'], 'setProfile' => ['membres', 'a modifié son profil'], 'setNote' => ['membres', 'a modifié une note'],
    'createEvent' => ['evenements', 'a créé un événement'], 'updateEvent' => ['evenements', 'a modifié un événement'], 'cancelEvent' => ['evenements', 'a annulé un événement'],
    'restoreEvent' => ['evenements', 'a rétabli un événement'], 'deleteEvent' => ['evenements', 'a supprimé un événement'], 'genLink' => ['evenements', 'a créé un lien d\'événement'], 'revokeLink' => ['evenements', 'a révoqué un lien d\'événement'],
    'chefReport' => ['remontees', 'a envoyé une remontée'], 'reportMark' => ['remontees', 'a marqué une remontée lue'], 'reportReply' => ['remontees', 'a répondu à une remontée'],
    'setSettings' => ['parametres', 'a modifié le calendrier'], 'setStrictRanks' => ['parametres', 'a changé la hiérarchie des rangs'], 'setCamp' => ['parametres', 'a changé le camp du clan'],
    'setClanInfo' => ['parametres', 'a modifié les infos du clan'], 'setEmojis' => ['parametres', 'a modifié les emojis'], 'setInvite' => ['parametres', 'a modifié le message d\'invitation'],
    'setNotify' => ['parametres', 'a modifié les notifications'], 'setPublications' => ['parametres', 'a modifié les publications'], 'setAllianceName' => ['parametres', 'a renommé l\'alliance'],
    'allianceClan' => ['alliance', 'a modifié un clan allié'], 'alliancePoints' => ['alliance', 'a saisi des points d\'alliance'], 'allianceDelPoints' => ['alliance', 'a supprimé des points d\'alliance'],
    'addPoints' => ['alliance', 'a saisi des points'], 'deletePoints' => ['alliance', 'a supprimé des points'], 'allySave' => ['alliance', 'a enregistré un joueur allié'], 'allyDelete' => ['alliance', 'a supprimé un joueur allié'],
    'archiveDelete' => ['archive', 'a supprimé un événement archivé'], 'archiveEventEdit' => ['archive', 'a corrigé un événement archivé'], 'importV1' => ['archive', 'a importé la V1'],
    'v1Import' => ['archive', 'a importé la V1'], 'workbookImport' => ['archive', 'a importé le classeur Excel'],
];
const ER2_ACT_ROLES = ['membre' => 'Membre', 'chef' => 'Chef de guerre', 'officier' => 'Officier', 'root' => 'Root'];

function er2_act_file(string $ym): string { return ER2_DIR . "/activity-$ym.php"; }

/** Repères lisibles d'une action : pseudo cible, événement, date, équipe, valeur. Liste blanche : rien d'autre n'est jamais gardé. */
function er2_act_detail(?array $db, array $in): string {
    $out = [];
    $name = fn($id) => is_string($id) && $db && isset($db['members'][$id]) ? (string)$db['members'][$id]['n'] : '';
    if (($n = $name($in['id'] ?? null)) !== '') $out[] = $n;
    if (is_string($in['event'] ?? null) && preg_match('/^(?:[gr]-\d{4}-\d{2}-\d{2}|e\d{1,6})$/', $in['event'])) {
        $ev = $db ? er2_event($db, $in['event']) : null;
        $out[] = $ev ? $ev['label'] . ' ' . substr($ev['date'], 8, 2) . '/' . substr($ev['date'], 5, 2) : $in['event'];
    }
    if (is_string($in['date'] ?? null) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $in['date'])) $out[] = substr($in['date'], 8, 2) . '/' . substr($in['date'], 5, 2);
    foreach (['team', 'part'] as $k) if (is_string($in[$k] ?? null) && preg_match('/^[\w.-]{1,12}$/', $in[$k])) { $out[] = ($k === 'team' ? 'équipe ' : 'partie ') . $in[$k]; break; }
    foreach (['v' => '', 'result' => ''] as $k => $_) if (is_string($in[$k] ?? null) && preg_match('/^(oui|non|pas_sur|gagne|perdu)$/', $in[$k])) { $out[] = ['oui' => 'présent / oui', 'non' => 'absent / non', 'pas_sur' => 'pas sûr', 'gagne' => 'gagné', 'perdu' => 'perdu'][$in[$k]]; break; }
    if (is_string($in['from'] ?? null) && is_string($in['to'] ?? null) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $in['from'] . '') && preg_match('/^\d{4}-\d{2}-\d{2}$/', $in['to'] . '')) {
        $out[] = 'du ' . substr($in['from'], 8, 2) . '/' . substr($in['from'], 5, 2) . ' au ' . substr($in['to'], 8, 2) . '/' . substr($in['to'], 5, 2);
    }
    return mb_substr(implode(' · ', $out), 0, 120);
}

/** Ajoute une ligne au journal d'activité. Ne lève jamais d'erreur (le journal ne doit pas casser une action réussie). */
function er2_activity_log(string $role, string $who, string $action, array $in = [], ?array $db = null, string $uid = ''): void {
    try {
        if (!isset(ER2_ACT_MAP[$action]) || !isset(ER2_ACT_ROLES[$role])) return;
        [$cat, ] = ER2_ACT_MAP[$action];
        $row = ['ts' => time(), 'u' => $uid, 'n' => mb_substr($who, 0, 40), 'r' => $role, 'c' => $cat, 'a' => $action, 'd' => er2_act_detail($db, $in)];
        // Repères structurés (suivi de la saisie des chefs par les officiers) : événement et partie, valeurs contrôlées uniquement
        if (is_string($in['event'] ?? null) && preg_match('/^(?:[gr]-\d{4}-\d{2}-\d{2}|e\d{1,6})$/', $in['event'])) $row['ev'] = $in['event'];
        if (is_string($in['part'] ?? null) && preg_match('/^[\w.-]{1,12}$/', $in['part'])) $row['pt'] = $in['part'];
        // Équipe du chef au moment de l'action (suivi de la saisie des chefs par les officiers)
        if ($role === 'chef' && $db) {
            $tm = $uid === 'sys-chef' ? (er2_sys_teams($db)[0] ?? '') : (string)($db['members'][$uid]['team'] ?? '');
            if ($tm !== '' && preg_match('/^[\w.-]{1,12}$/', $tm)) $row['tm'] = $tm;
        }
        $line = json_encode($row, JSON_UNESCAPED_UNICODE);
        if ($line === false) return;
        if (!is_dir(ER2_DIR)) @mkdir(ER2_DIR, 0755, true);
        $f = er2_act_file(date('Y-m'));
        $new = !is_file($f);
        $h = @fopen($f, 'ab');
        if (!$h) return;
        if (flock($h, LOCK_EX)) {
            if ($new || filesize($f) === 0) fwrite($h, ER2_GUARD);
            fwrite($h, $line . "\n");
            flock($h, LOCK_UN);
        }
        fclose($h);
        // Ménage rare (un tirage sur 200) : mois plus vieux que la durée de conservation réglée
        if (random_int(1, 200) === 1) er2_act_purge(er2_act_keep_months(er2_read('db') ?: []));
    } catch (Throwable $e) { /* jamais bloquant */ }
}

/** Durée de conservation réglée (mois), parmi les choix proposés ; 12 par défaut. */
function er2_act_keep_months(array $db): int {
    $n = (int)(er2_settings($db['settings'] ?? [])['actKeepMonths'] ?? 12);
    return in_array($n, ER2_ACT_KEEP_CHOICES, true) ? $n : 12;
}
/** Supprime les fichiers mensuels plus vieux que $months mois pleins (le mois en cours compte). Renvoie le nombre de fichiers supprimés. */
function er2_act_purge(int $months): int {
    $limit = date('Y-m', strtotime('first day of -' . max(1, $months - 1) . ' months'));
    $n = 0;
    foreach (glob(ER2_DIR . '/activity-*.php') ?: [] as $old) {
        if (preg_match('/activity-(\d{4}-\d{2})\.php$/', $old, $m) && $m[1] < $limit && @unlink($old)) $n++;
    }
    return $n;
}

/** Rôle affiché d'une personne connectée (compte du dispatcher). */
function er2_act_role(array $u, ER2Ctx $ctx): array {
    if (er2_is_officer($u)) {
        $id = $ctx->identity();
        return !empty($id['root']) ? ['root', 'Root', ''] : ['officier', (string)$id['name'], (string)($id['id'] ?? '')];
    }
    return [$u['role'] === 'chef' ? 'chef' : 'membre', (string)$u['n'], (string)$u['id']];
}

/** Actions de saisie d'un tableau de présence (suivi de la saisie du chef de guerre). */
const ER2_ACT_ENTRY = ['setPresence', 'setPresenceBatch', 'setResult', 'captureApply', 'captureGuestRemove', 'captureResolve'];
/**
 * Saisies faites sur une GdO par ses chefs de guerre, par partie : {partie: {n, last, who, tracked}}.
 * $leaders : partie => id du chef (pour rattacher une saisie sans partie précisée). Lit le mois de l'événement et le suivant.
 */
function er2_act_entries(string $evKey, string $date, array $leaders): array {
    $out = [];
    $months = array_unique([substr($date, 0, 7), date('Y-m', strtotime($date . ' +1 month')), date('Y-m')]);
    foreach ($months as $ym) {
        $f = er2_act_file($ym);
        if (!is_file($f) || filesize($f) > ER2_ACT_MAX_BYTES) continue;
        foreach (file($f, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) ?: [] as $i => $l) {
            if ($i === 0 && str_starts_with($l, '<?php')) continue;
            $e = json_decode($l, true);
            if (!is_array($e) || ($e['ev'] ?? '') !== $evKey || ($e['r'] ?? '') !== 'chef' || !in_array($e['a'] ?? '', ER2_ACT_ENTRY, true)) continue;
            $pt = (string)($e['pt'] ?? '');
            if ($pt === '' || !isset($leaders[$pt])) { $pt = ''; foreach ($leaders as $p => $lid) if ($lid !== '' && $lid === ($e['u'] ?? '')) { $pt = (string)$p; break; } }
            if ($pt === '') continue;
            $o = &$out[$pt];
            $o = $o ?? ['n' => 0, 'last' => 0, 'who' => ''];
            $o['n']++;
            if ((int)$e['ts'] >= $o['last']) { $o['last'] = (int)$e['ts']; $o['who'] = (string)($e['n'] ?? ''); }
            unset($o);
        }
    }
    return $out;
}

/** Mois disponibles (AAAA-MM, du plus récent au plus ancien). */
function er2_act_months(): array {
    $out = [];
    foreach (glob(ER2_DIR . '/activity-*.php') ?: [] as $f) if (preg_match('/activity-(\d{4}-\d{2})\.php$/', $f, $m)) $out[] = $m[1];
    rsort($out);
    return $out;
}

/**
 * Lecture d'un mois : filtres (rôle, fonctionnalité, recherche), tri, page de 30.
 * Renvoie {rows, total, page, pages, month, months, cats}.
 */
function er2_act_query(string $month, string $role, string $cat, string $q, string $order, int $page, string $day = '', string $team = '', string $uid = ''): array {
    $months = er2_act_months();
    $rows = [];
    $days = [];
    $f = er2_act_file($month);
    if (is_file($f) && filesize($f) <= ER2_ACT_MAX_BYTES) {
        $q = er2_norm($q);
        foreach (file($f, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) ?: [] as $i => $l) {
            if ($i === 0 && str_starts_with($l, '<?php')) continue;
            $e = json_decode($l, true);
            if (!is_array($e) || !isset(ER2_ACT_MAP[$e['a'] ?? ''])) continue;
            if ($role !== '' && ($e['r'] ?? '') !== $role) continue;
            if ($cat !== '' && ($e['c'] ?? '') !== $cat) continue;
            if (($team !== '' || $uid !== '') && ($e['c'] ?? '') === 'connexion') continue;   // suivi de saisie : sans les connexions
            if (($team !== '' || $uid !== '') && !(($team !== '' && ($e['tm'] ?? '') === $team) || ($uid !== '' && ($e['u'] ?? '') === $uid))) continue;
            $label = ER2_ACT_MAP[$e['a']][1];
            if ($q !== '' && strpos(er2_norm(($e['n'] ?? '') . ' ' . $label . ' ' . ($e['d'] ?? '') . ' ' . (ER2_ACT_ROLES[$e['r']] ?? '') . ' ' . (ER2_ACT_CATS[$e['c'] ?? ''] ?? '')), $q) === false) continue;
            $dn = (int)date('j', (int)$e['ts']);
            $days[$dn] = ($days[$dn] ?? 0) + 1;   // jours qui ont de l'activité (calendrier), avant le filtre de jour
            if ($day !== '' && date('Y-m-d', (int)$e['ts']) !== $day) continue;
            $rows[] = ['ts' => (int)$e['ts'], 'n' => (string)$e['n'], 'r' => (string)$e['r'], 'c' => (string)$e['c'], 'a' => $label, 'd' => (string)($e['d'] ?? '')];
        }
    }
    usort($rows, fn($a, $b) => $order === 'asc' ? $a['ts'] <=> $b['ts'] : $b['ts'] <=> $a['ts']);
    $total = count($rows);
    $pages = max(1, (int)ceil($total / ER2_ACT_PER_PAGE));
    $page = min(max(1, $page), $pages);
    return ['rows' => array_slice($rows, ($page - 1) * ER2_ACT_PER_PAGE, ER2_ACT_PER_PAGE), 'total' => $total, 'page' => $page, 'pages' => $pages,
        'perPage' => ER2_ACT_PER_PAGE, 'days' => (object)$days, 'month' => $month, 'months' => $months ?: [date('Y-m')], 'cats' => ER2_ACT_CATS, 'roles' => ER2_ACT_ROLES];
}
