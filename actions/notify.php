<?php
defined('ER2') || exit;
// Notifications Discord (lot L9, SPEC §5.11) : réglages des webhooks, test d'envoi, clé de la tâche planifiée.
// Les URL, la clé cron et son empreinte ne sont jamais renvoyées : seulement l'état (configuré, libellé, fin d'URL, cassé).
if (!function_exists('er2_outbox_flush')) require_once __DIR__ . '/../lib_notify.php';

if (!function_exists('er2_notify_label')) {
    /** Libellé de salon : texte court, « #absences » par exemple. */
    function er2_notify_label(ER2Ctx $ctx, string $k): ?string {
        if (!$ctx->has($k)) return null;
        return $ctx->str($k, 40);
    }
}

return [
    'notifyGet' => ['role' => 'officer', 'fn' => function ($db, ER2Ctx $ctx) {
        return er2_notify_state($db['settings'] ?? [], er2_secrets_read());
    }],

    // Réglages : db (absOn, remOn, délai, types) puis secrets (URL, libellés), dans cet ordre et sans verrous imbriqués
    'setNotify' => ['role' => 'officer', 'write' => true, 'files' => ['db', 'secrets'], 'fn' => function (&$d, ER2Ctx $ctx) {
        $urls = [];
        foreach (['abs' => 'absUrl', 'rem' => 'remUrl'] as $w => $k) {
            if (!$ctx->has($k)) continue;
            $u = $ctx->str($k, 300);
            if ($u !== '' && !er2_hook_url_ok($u)) er2_fail(400, 'Adresse de webhook invalide : colle l\'URL copiée dans Discord (Paramètres du salon > Intégrations > Webhooks).');
            $urls[$w] = $u;
        }
        $labels = array_filter(['abs' => er2_notify_label($ctx, 'absLabel'), 'rem' => er2_notify_label($ctx, 'remLabel')], fn($v) => $v !== null);
        $n = er2_settings($d['settings'] ?? [])['notify'];
        if ($ctx->has('absOn')) $n['absOn'] = $ctx->bool('absOn');
        if ($ctx->has('remOn')) $n['remOn'] = $ctx->bool('remOn');
        if ($ctx->has('remDelay')) $n['remDelay'] = $ctx->pick('remDelay', ER2_REM_DELAYS);
        if ($ctx->has('remKinds')) {
            $k = $ctx->in['remKinds'];
            if (!is_array($k) || count($k) > count(ER2_EVENT_TYPES) || array_diff($k, ER2_EVENT_TYPES)) er2_fail(400, 'valeur remKinds invalide');
            $n['remKinds'] = array_values(array_intersect(ER2_EVENT_TYPES, $k));
        }
        $d['settings']['notify'] = $n;

        // État prévu des secrets (pour la réponse), écrit après relâchement du verrou de db
        $apply = function (array &$s) use ($urls, $labels) {
            foreach (['abs', 'rem'] as $w) {
                $h = er2_map($s['hooks'][$w] ?? null) + ['url' => '', 'label' => '', 'broken' => false, 'fails' => 0];
                if (array_key_exists($w, $urls)) {
                    if ($urls[$w] === '') $h = ['url' => '', 'label' => '', 'broken' => false, 'fails' => 0];
                    elseif ($urls[$w] !== $h['url']) { $h['url'] = $urls[$w]; $h['broken'] = false; $h['fails'] = 0; }
                }
                if (isset($labels[$w]) && $h['url'] !== '') $h['label'] = $labels[$w];
                if ($h['url'] === '') unset($s['hooks'][$w]); else $s['hooks'][$w] = $h;
            }
        };
        $site = er2_site_url();
        $ctx->after[] = function () use ($apply, $site) {
            er2_secrets_update(function (&$s) use ($apply, $site) { $apply($s); $s['site'] = $site; });
        };
        $pred = er2_secrets_read();
        $apply($pred);
        $what = [];
        foreach ($urls as $w => $u) $what[$w] = $u === '' ? 'retiré' : 'nouvelle adresse';
        $ctx->log('notify.set', ['hooks' => (object)$what, 'absOn' => $n['absOn'], 'remOn' => $n['remOn'], 'remDelay' => $n['remDelay'], 'remKinds' => $n['remKinds']]);
        return er2_notify_state($d['settings'], $pred);
    }],

    // Message de test, envoyé tout de suite (hors verrou). Un 401 / 404 marque le salon comme introuvable ; un succès le rétablit.
    'testWebhook' => ['role' => 'officer', 'files' => ['secrets'], 'fn' => function ($db, ER2Ctx $ctx) {
        $w = $ctx->pick('which', ['abs', 'rem']);
        $sec = er2_secrets_read();
        $url = (string)($sec['hooks'][$w]['url'] ?? '');
        if ($url === '') er2_fail(409, 'Aucun salon configuré : colle d\'abord l\'adresse du webhook.');
        er2_rate_or_429('hook:test', 5, 3600);
        $what = $w === 'abs' ? 'les absences déclarées par les membres' : 'les rappels avant les événements';
        $code = er2_webhook_send($url, er2_webhook_payload("✅ Test des notifications Eternal Reapers : ce salon recevra $what."));
        $ok = $code >= 200 && $code < 300;
        if ($ok && !empty($sec['hooks'][$w]['broken'])) er2_hook_mark($w, false);
        if ($code === 401 || $code === 404) er2_hook_mark($w, true);
        if (!$ok) er2_log('hook.fail', ['hook' => $w, 'status' => $code, 'reason' => 'test'], $ctx->identity()['name']);
        return ['ok' => $ok, 'status' => $code];
    }],

    // Clé de la tâche planifiée (appel par URL) : affichée une seule fois, conservée en sha256
    'genCronKey' => ['role' => 'officer', 'files' => ['secrets'], 'fn' => function ($db, ER2Ctx $ctx) {
        $key = rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
        $site = er2_site_url();
        er2_secrets_update(function (&$s) use ($key, $site) { $s['cronHash'] = hash('sha256', $key); $s['site'] = $site; });
        er2_log('notify.set', ['cronKey' => 'nouvelle'], $ctx->identity()['name']);
        return ['key' => $key, 'url' => $site . 'cron.php?k=' . $key];
    }],
];
