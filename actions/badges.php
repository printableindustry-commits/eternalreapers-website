<?php
defined('ER2') || exit;
// Eternal Reapers V2.5 — séries et badges discrets (lot L13) : voir lib_badges.php.
// Rôle « member » : la personne connectée ne reçoit que SES séries et badges. Aucun autre joueur, aucun classement.
require_once __DIR__ . '/../lib_badges.php';

return [
    'myBadges' => ['role' => 'member', 'fn' => function ($db, ER2Ctx $ctx) {
        $uid = $ctx->u['id'];
        if (!isset($db['members'][$uid])) er2_fail(403, 'accès refusé');
        return er2_badges_compute($db, $uid, date('Y-m-d')) + ['today' => date('Y-m-d')];
    }],
];
