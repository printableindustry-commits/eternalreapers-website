<?php
defined('ER2') || exit;
// Membres, groupes et rôles (lot L6, SPEC §5.8) : nom et chef d'un groupe, compte principal d'un reroll, alias appris,
// hiérarchie stricte des rangs. Toutes les actions sont réservées aux officiers et renvoient la vue complète à jour.

/** Écriture officier qui renvoie la vue admin (même contrat que les actions officier existantes). */
function er2_members_officer(callable $fn): array {
    return ['role' => 'officer', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) use ($fn) {
        $fn($d, $ctx);
        return er2_admin_view($d, $ctx->u);
    }];
}

/** Un chef de clan actif existe-t-il ? */
function er2_members_has_chief(array $d): bool {
    foreach ($d['members'] as $o) if (!empty($o['a']) && ($o['rank'] ?? '') === 'chef_clan') return true;
    return false;
}

/**
 * Alias appris (pseudos en jeu lus sur les captures) d'un membre, règles communes à setAliases (officiers) et setMemberAka
 * (chef de guerre) : liste de 10 au plus, chaque entrée 64 caractères bruts au plus, normalisée (er2_norm), 32 caractères
 * normalisés au plus, sans doublon ; un alias égal au pseudo du membre est ignoré. Collision : un alias NOUVEAU pour ce membre
 * ne peut pas être le pseudo ou l'alias d'un autre membre actif (la lecture des captures ne saurait plus à qui l'attribuer).
 * $names : le message d'erreur nomme l'autre membre (officiers) ; sinon message neutre (un chef ne voit pas les autres équipes).
 * Écrit dans $d et renvoie la liste enregistrée.
 */
function er2_members_aka(array &$d, array $m, $list, bool $names): array {
    if (!is_array($list) || count($list) > 10) er2_fail(400, '10 alias maximum');
    $id = (string)$m['id'];
    $own = er2_norm($m['n'] ?? '');
    $had = array_values(array_filter(er2_map($m['aka'] ?? null), 'is_string'));
    $aka = [];
    foreach ($list as $a) {
        if (!is_string($a) || mb_strlen($a) > 64) er2_fail(400, 'alias invalide');
        $n = er2_norm(preg_replace('/[\x00-\x1f\x7f]/u', '', $a) ?? '');
        if ($n === '' || $n === $own) continue;
        if (mb_strlen($n) > 32) er2_fail(400, 'alias trop long (32 caractères maximum)');
        if (!in_array($n, $aka, true)) $aka[] = $n;
    }
    foreach ($aka as $n) {
        if (in_array($n, $had, true)) continue;
        foreach ($d['members'] as $oid => $o) {
            if ((string)$oid === $id || empty($o['a'])) continue;
            $hit = er2_norm($o['n'] ?? '') === $n ? 'le pseudo' : null;
            if (!$hit) foreach (er2_map($o['aka'] ?? null) as $x) if (is_string($x) && er2_norm($x) === $n) { $hit = 'un alias'; break; }
            if ($hit) er2_fail(400, $names ? "« $n » est déjà $hit de " . ($o['n'] ?? '?') . '.' : "« $n » est déjà utilisé par un autre joueur du clan.");
        }
    }
    if ($aka) $d['members'][$id]['aka'] = $aka;
    else unset($d['members'][$id]['aka']);
    return $aka;
}

return [

    // Groupe (équipe permanente) : nom d'affichage, nom technique (officiers seulement) et chef. Les clés d'équipe sont fixes.
    'updateTeam' => er2_members_officer(function (&$d, ER2Ctx $ctx) {
        $t = $ctx->team($ctx->in['t'] ?? null);
        $name = $ctx->str('name', 24);
        $tech = $ctx->str('tech', 24, '/^[a-z0-9_]*$/');
        $d['teams'][$t]['name'] = $name;
        $d['teams'][$t]['tech'] = $tech;
        $leader = $d['teams'][$t]['leader'] ?? null;
        if ($ctx->has('leader')) {
            $id = $ctx->in['leader'];
            if ($id === null || $id === '') {
                $d['teams'][$t]['leader'] = null;
                $leader = null;
            } else {
                $m = $ctx->memberById($id);
                if (empty($m['a']) || $m['team'] !== $t) er2_fail(400, 'le chef doit faire partie du groupe');
                er2_drop_leader($d, $m['id']);           // un chef ne dirige qu'un groupe
                $d['teams'][$t]['leader'] = $m['id'];
                $leader = $m['id'];
            }
        }
        $ctx->log('team.update', ['t' => $t, 'name' => $name, 'leader' => $leader]);
    }),

    // Reroll : main = '' (compte principal) ou un compte actif, différent, qui n'est pas lui-même un reroll ;
    // un compte qui a déjà des rerolls ne peut pas devenir un reroll (ni chaîne ni cycle).
    'setMain' => er2_members_officer(function (&$d, ER2Ctx $ctx) {
        $m = $ctx->member('id');
        $main = $ctx->in['main'] ?? null;
        if ($main === '' || $main === null) {
            unset($d['members'][$m['id']]['main']);
            return;
        }
        if (!is_string($main)) er2_fail(400, 'compte principal invalide');
        $p = $ctx->memberById($main);
        if ($p['id'] === $m['id']) er2_fail(400, 'un compte ne peut pas être son propre reroll');
        if (empty($p['a'])) er2_fail(400, 'le compte principal doit être actif');
        if ((string)($p['main'] ?? '') !== '') er2_fail(400, 'ce compte est lui-même un reroll');
        foreach ($d['members'] as $o) {
            if ($o['id'] !== $m['id'] && (string)($o['main'] ?? '') === $m['id']) er2_fail(400, 'ce compte a déjà des rerolls');
        }
        $d['members'][$m['id']]['main'] = $p['id'];
    }),

    // Alias appris (lecture des captures) : règles communes dans er2_members_aka (même validation que le chef de guerre).
    'setAliases' => er2_members_officer(function (&$d, ER2Ctx $ctx) {
        $m = $ctx->member('id');
        er2_members_aka($d, $m, $ctx->in['aka'] ?? null, true);
    }),

    // Le chef de guerre saisit les pseudos en jeu (alias lus sur les captures) des joueurs de SON équipe. Mêmes règles que
    // setAliases (er2_members_aka). Journal member.aka (auteur = le chef).
    'setMemberAka' => ['role' => 'chief', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $m = $ctx->inScope($ctx->in['id'] ?? null);
        $old = array_values(array_filter(er2_map($m['aka'] ?? null), 'is_string'));
        $aka = er2_members_aka($d, $m, $ctx->in['aka'] ?? null, er2_is_officer($ctx->u));
        if ($aka !== $old) $ctx->log('member.aka', ['id' => $m['id'], 'aka' => $aka]);
        return ['ok' => true, 'id' => $m['id'], 'aka' => $aka];
    }],

    // Le chef de guerre réinitialise l'accès d'un joueur de SON équipe (mot de passe oublié, compte à refaire) : nouveau code d'activation
    // (Pseudo-1234), mot de passe effacé, appareils déconnectés ; le joueur en choisira un nouveau. Le code n'est renvoyé qu'au chef,
    // une seule fois. Refusé pour un membre qui a un rang, pour un autre chef de guerre et pour soi-même : sinon un chef pourrait
    // prendre la place d'un officier (le code ouvre le compte membre, qui ouvre ensuite l'espace officiers avec son mot de passe).
    'resetMemberCode' => ['role' => 'chief', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        if (er2_is_officer($ctx->u)) er2_fail(403, 'Les officiers génèrent les codes depuis Membres et groupes.');
        $m = $ctx->inScope($ctx->in['id'] ?? null);
        if ($m['id'] === ($ctx->u['id'] ?? null)) er2_fail(403, 'Demande à un officier de réinitialiser ton propre accès.');
        if (er2_rank_level($m['rank'] ?? '') > 0 || er2_leads($d, $m['id'])) er2_fail(403, 'Cet accès est réinitialisé par un officier.');
        if (!er2_rate('resetcode:' . $ctx->u['id'], 20, 3600)) er2_fail(429, 'Trop de réinitialisations : réessaie dans une heure.');
        er2_set_code($d, $m['id']);
        $ctx->revoke[] = $m['id'];
        $ctx->log('member.code', ['id' => $m['id'], 'n' => $m['n'], 'by' => 'chef']);
        return ['ok' => true, 'id' => $m['id'], 'n' => $m['n'], 'code' => ($d['members'][$m['id']]['login'] ?? $m['n']) . '-' . $d['members'][$m['id']]['pin']];
    }],

    // Officier : écarte une demande « mot de passe oublié » (le joueur a retrouvé son mot de passe, ou ce n'était pas lui). Son accès ne change pas.
    'recovDismiss' => ['role' => 'officer', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $m = $ctx->member('id');
        er2_recov_clear($d, (string)$m['id']);
        return er2_admin_view($d, $ctx->u);
    }],

    // Pseudos en jeu des joueurs actifs des équipes du chef (page Équipe de chef.html) : {id: [alias…]}.
    'teamAka' => ['role' => 'chief', 'fn' => function ($db, ER2Ctx $ctx) {
        $out = [];
        foreach ($db['members'] as $id => $m) {
            if (empty($m['a']) || !in_array($m['team'], $ctx->u['scope'] ?? [], true)) continue;
            $out[(string)$id] = array_values(array_filter(er2_map($m['aka'] ?? null), 'is_string'));
        }
        return ['aka' => (object)$out];
    }],

    // Hiérarchie stricte des rangs (§4.6, Q8). L'activer est toujours permis ; la désactiver demande le chef de clan
    // (secours : sans chef de clan actif, n'importe quel officier). Journalisé.
    'setStrictRanks' => er2_members_officer(function (&$d, ER2Ctx $ctx) {
        $on = $ctx->bool('on');
        $cur = !empty(er2_settings($d['settings'])['strictRanks']);
        if ($cur === $on) return;
        if (!$on && er2_members_has_chief($d) && $ctx->identity()['level'] < 3) er2_fail(403, 'Seul le chef de clan peut désactiver la hiérarchie stricte.');
        $d['settings']['strictRanks'] = $on;
        $ctx->log('rank.strict', ['on' => $on]);
    }),
];
