<?php
defined('ER2') || exit;
// Module workbook (lot E, classeur → V2) : reprise du classeur Excel. Officiers seulement.
// Envoi du paquet par morceaux (workbookStage, fichier de travail hors db.php), aperçu en lecture seule (workbookPreview),
// import avec l'empreinte de l'aperçu (workbookImport, 409 si le plan a changé), suppression du fichier de travail (workbookClear).
require_once __DIR__ . '/../lib_workbook.php';

return [
    // Morceau i sur n du paquet (texte JSON ≤ 48 Ko), sha = SHA-256 du paquet entier. N'écrit pas db.php.
    'workbookStage' => ['role' => 'officer', 'fn' => function ($db, ER2Ctx $ctx) {
        $n = $ctx->int('n', 1, ER2_WB_PARTS);
        $i = $ctx->int('i', 0, $n - 1);
        $sha = $ctx->str('sha', 64, '/^[0-9a-f]{64}$/');
        if (strlen($sha) !== 64) er2_fail(400, 'empreinte invalide');
        $chunk = $ctx->in['chunk'] ?? null;     // texte brut : jamais retouché (les espaces font partie du JSON)
        if (!is_string($chunk) || $chunk === '' || strlen($chunk) > ER2_WB_CHUNK) er2_fail(400, 'morceau invalide');
        return er2_wb_stage($i, $n, $chunk, $sha);
    }],

    // Aperçu : plan du paquet envoyé contre la base actuelle (aucune écriture).
    'workbookPreview' => ['role' => 'officer', 'fn' => function ($db, ER2Ctx $ctx) {
        $p = er2_wb_pack();
        if (!$p) return ['staged' => false];
        return er2_wb_view(er2_wb_plan($db, $p), $p);
    }],

    // Import : plan recalculé sous le verrou, refusé si l'empreinte a changé ; sauvegarde avant ; journal « import.workbook ».
    // Après un import réussi, le fichier de travail (pseudos, présences…) est retiré du serveur, une fois db.php écrit.
    'workbookImport' => ['role' => 'officer', 'write' => true, 'fn' => function (&$d, ER2Ctx $ctx) {
        $sig = $ctx->str('sig', 16, '/^[0-9a-f]{16}$/');
        $p = er2_wb_pack();
        if (!$p) er2_fail(404, 'Aucun fichier du classeur envoyé : choisis le fichier puis analyse-le.');
        $plan = er2_wb_plan($d, $p);
        if ($sig !== er2_wb_sig($plan)) er2_fail(409, 'Les données ont changé depuis l\'analyse : relance l\'analyse.');
        $r = er2_wb_import($d, $ctx, $plan);
        if ($r['total'] > 0) $ctx->after[] = fn() => er2_wb_clear();
        return er2_admin_view($d, $ctx->u) + ['imported' => $r['total'], 'done' => $r['counts'], 'cleared' => $r['total'] > 0];
    }],

    // Supprime le fichier de travail (le paquet envoyé).
    'workbookClear' => ['role' => 'officer', 'fn' => function ($db, ER2Ctx $ctx) {
        er2_wb_clear();
        return ['ok' => true];
    }],

    // Export Excel (lecture seule) : tout ce qu'il faut à ER2XlsxExport.build pour refaire les feuilles du classeur.
    // Jamais de code, pin, login ni discordId ; la note privée des officiers (onote) est incluse.
    'workbookExport' => ['role' => 'officer', 'fn' => function ($db, ER2Ctx $ctx) {
        return er2_wb_export($db);
    }],
];
