<?php
defined('ER2') || exit;
// Journal d'activité (Statistiques › Historique) : qui fait quoi. Officiers seulement. Voir lib_activity.php.
require_once __DIR__ . '/../lib_activity.php';

return [
    'activityList' => ['role' => 'officer', 'fn' => function ($db, ER2Ctx $ctx) {
        $month = $ctx->has('month') && $ctx->in['month'] !== '' ? $ctx->str('month', 7, '/^\d{4}-(0[1-9]|1[0-2])$/') : date('Y-m');
        $role = $ctx->has('role') && $ctx->in['role'] !== '' ? $ctx->pick('role', array_keys(ER2_ACT_ROLES)) : '';
        $cat = $ctx->has('cat') && $ctx->in['cat'] !== '' ? $ctx->pick('cat', array_keys(ER2_ACT_CATS)) : '';
        $q = $ctx->has('q') ? $ctx->str('q', 60) : '';
        $order = ($ctx->in['order'] ?? 'desc') === 'asc' ? 'asc' : 'desc';
        $page = $ctx->has('page') ? $ctx->int('page', 1, 100000) : 1;
        $day = $ctx->has('day') && $ctx->in['day'] !== '' ? $ctx->str('day', 10, '/^\d{4}-\d{2}-\d{2}$/') : '';
        $team = $ctx->has('team') && $ctx->in['team'] !== '' ? $ctx->str('team', 12, '/^[\w.-]{1,12}$/') : '';
        $uid = $ctx->has('uid') && $ctx->in['uid'] !== '' ? $ctx->str('uid', 40, '/^[\w:.-]{1,40}$/') : '';
        $who = $ctx->has('who') && $ctx->in['who'] !== '' ? $ctx->str('who', 40, '/^[\w:.-]{1,40}$/') : '';
        if ($who !== '' && $uid === '') $uid = $who;
        $out = er2_act_query($month, $role, $cat, $q, $order, $page, $day, $team, $uid);
        // Personnes du rôle choisi (liste déroulante « Personne ») : chefs de guerre = chefs de groupe, officiers = membres avec un rang, membres = les autres
        $people = [];
        if ($role !== '') {
            $leaders = [];
            foreach ($db['teams'] as $t) if (!empty($t['leader'])) $leaders[(string)$t['leader']] = true;
            foreach ($db['members'] as $id => $m) {
                if (empty($m['a'])) continue;
                $isOff = !empty($m['rank']); $isLead = isset($leaders[(string)$id]);
                $ok = $role === 'officier' ? $isOff : ($role === 'chef' ? $isLead : ($role === 'membre' && !$isOff && !$isLead));
                if ($ok) $people[] = ['id' => (string)$id, 'n' => (string)$m['n']];
            }
            usort($people, fn($a, $b) => strcasecmp($a['n'], $b['n']));
        }
        $out['people'] = $people;
        return $out;
    }],

    // Durée de conservation des informations : journal d'actions (mois) et captures d'écran (jours). Purge immédiate du journal.
    'setRetention' => ['role' => 'officer', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $set = [];
        if ($ctx->has('actKeepMonths')) $set['actKeepMonths'] = $ctx->pick('actKeepMonths', ER2_ACT_KEEP_CHOICES);
        if ($ctx->has('retentionDays')) $set['retentionDays'] = $ctx->int('retentionDays', 14, 180);
        if (!$set) er2_fail(400, 'réglages invalides');
        $d['settings'] = array_merge(er2_map($d['settings'] ?? null), $set);
        $purged = isset($set['actKeepMonths']) ? er2_act_purge((int)$set['actKeepMonths']) : 0;
        $ctx->log('retention.set', $set + ['purged' => $purged]);
        return er2_admin_view($d, $ctx->u) + ['purged' => $purged];
    }],
];
