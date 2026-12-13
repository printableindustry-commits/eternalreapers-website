<?php
// Eternal Reapers V2.5 — point d'entrée MCP (lot L8, §6.2). HTTP « streamable » sans état : POST JSON-RPC 2.0,
// réponse application/json (pas de SSE, pas de Mcp-Session-Id). Authentification par jeton personnel d'officier.
define('ER2', 1);
require __DIR__ . '/lib.php';
require __DIR__ . '/lib_events.php';
require __DIR__ . '/lib_api.php';
require __DIR__ . '/lib_captures.php';
require __DIR__ . '/lib_mcp.php';

$method = $_SERVER['REQUEST_METHOD'] ?? '';
if ($method !== 'POST') er2_mcp_http(405, er2_mcp_rpc_error(null, -32000, 'Méthode non permise : POST seulement.'), ['Allow: POST']);
// Navigateur d'un autre site : refusé (les clients sans en-tête Origin sont acceptés)
$origin = $_SERVER['HTTP_ORIGIN'] ?? null;
if ($origin !== null && !in_array(rtrim($origin, '/'), ER2_MCP_ORIGINS, true)) er2_mcp_http(403, er2_mcp_rpc_error(null, -32000, 'Origine refusée.'));
if ((int)($_SERVER['CONTENT_LENGTH'] ?? 0) > ER2_MCP_MAX_BODY) er2_mcp_http(413, er2_mcp_rpc_error(null, -32600, 'Requête trop grande.'));

$tok = er2_mcp_auth();

$raw = file_get_contents('php://input', false, null, 0, ER2_MCP_MAX_BODY + 1);
if ($raw === false || strlen($raw) > ER2_MCP_MAX_BODY) er2_mcp_http(413, er2_mcp_rpc_error(null, -32600, 'Requête trop grande.'));
$in = json_decode($raw, true);
if ($in === null && trim($raw) !== 'null') er2_mcp_http(400, er2_mcp_rpc_error(null, -32700, 'JSON invalide'));

// Lot (tableau de messages) accepté
$batch = is_array($in) && $in !== [] && array_keys($in) === range(0, count($in) - 1);
$msgs = $batch ? $in : [$in];
if (count($msgs) > 50) er2_mcp_http(400, er2_mcp_rpc_error(null, -32600, 'Lot trop grand (50 messages au maximum).'));
$out = [];
// Limite par jeton (§6.2) : 120 appels d'outil par 10 minutes, comptés un par un. La requête HTTP a déjà
// consommé une unité dans er2_mcp_auth ; elle couvre le premier tools/call du lot, chaque suivant en consomme une.
$calls = 0;
foreach ($msgs as $m) {
    if (is_array($m) && ($m['method'] ?? null) === 'tools/call' && array_key_exists('id', $m) && $calls++ > 0
        && !er2_rate('mcpc:' . $tok['id'], 120, 600)) {
        $out[] = er2_mcp_rpc_error($m['id'], -32000, "Trop d'appels (120 par 10 minutes).");
        continue;
    }
    try { $r = er2_mcp_handle($m, $tok); }
    catch (Throwable $e) { $r = er2_mcp_rpc_error(is_array($m) ? ($m['id'] ?? null) : null, -32603, 'Erreur interne'); }
    if ($r !== null) $out[] = $r;
}
if (!$out) er2_mcp_http(202);   // uniquement des notifications : accepté, sans corps
er2_mcp_http(200, $batch ? $out : $out[0]);
