<?php
declare(strict_types=1);

ini_set('display_errors', '0');
ini_set('log_errors', '0');

const PROVIDER_DOMAIN = 'avito-provider-read:v1:';
const PROVIDER_INPUT_MAX = 65536;
const PROVIDER_RAW_MAX = 1048576;
const PROVIDER_ENVELOPE_MAX = 1572864;

function providerReject(int $status = 503): void
{
    http_response_code($status);
    header('Content-Type: application/json');
    header('Cache-Control: no-store, private');
    header('Referrer-Policy: no-referrer');
    header('X-Content-Type-Options: nosniff');
    echo '{"ok":false,"error":"provider_transport_unavailable"}';
    exit;
}

function providerConfig(): array
{
    $root = realpath((string) ($_SERVER['DOCUMENT_ROOT'] ?? ''));
    if ($root === false || !is_dir($root)) throw new RuntimeException('configuration');
    $requested = getenv('AVITO_RELAY_CONFIG');
    $file = $requested !== false && $requested !== '' ? $requested : dirname($root) . DIRECTORY_SEPARATOR . '.avito-relay.php';
    if (!preg_match('~^(?:[a-z]:[\\\\/]|/)~i', $file)) throw new RuntimeException('configuration');
    $resolved = realpath($file);
    if ($resolved === false || !is_file($resolved) || !is_readable($resolved)) throw new RuntimeException('configuration');
    $compareRoot = rtrim(str_replace('\\', '/', $root), '/');
    $compareFile = str_replace('\\', '/', $resolved);
    if (DIRECTORY_SEPARATOR === '\\') { $compareRoot = strtolower($compareRoot); $compareFile = strtolower($compareFile); }
    if ($compareFile === $compareRoot || strpos($compareFile, $compareRoot . '/') === 0) throw new RuntimeException('configuration');
    ob_start();
    try { $config = require $resolved; } finally { ob_end_clean(); }
    $secret = is_array($config) ? ($config['AVITO_RELAY_SECRET'] ?? null) : null;
    if (!is_string($secret) || !preg_match('/^[\x21-\x7e]{32,256}$/D', $secret) || strpos($secret, 'REPLACE_') === 0) throw new RuntimeException('configuration');
    return [$secret, dirname($resolved)];
}

function providerAad(string $direction, array $box): string
{
    return PROVIDER_DOMAIN . $direction . "\n" . $box['ts'] . "\n" . $box['nonce'];
}

function providerProof(string $secret, string $direction, array $box): string
{
    return hash_hmac('sha256', providerAad($direction, $box) . "\n" . $box['iv'] . "\n" . $box['tag'] . "\n" . $box['ciphertext'], $secret);
}

function providerOpen(string $secret, array $box, int $now): array
{
    $keys = array_keys($box); sort($keys);
    if ($keys !== ['ciphertext', 'iv', 'nonce', 'proof', 'tag', 'ts', 'v'] || $box['v'] !== 1 || !is_int($box['ts']) || abs($now - $box['ts']) > 60
        || !is_string($box['nonce']) || !preg_match('/^[a-f0-9]{32}$/D', $box['nonce']) || !is_string($box['proof']) || !preg_match('/^[a-f0-9]{64}$/D', $box['proof'])) throw new RuntimeException('envelope');
    foreach (['iv', 'tag', 'ciphertext'] as $name) if (!is_string($box[$name]) || !preg_match('~^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$~D', $box[$name])) throw new RuntimeException('envelope');
    if (!hash_equals(providerProof($secret, 'request', $box), $box['proof'])) throw new RuntimeException('proof');
    $iv = base64_decode($box['iv'], true); $tag = base64_decode($box['tag'], true); $ciphertext = base64_decode($box['ciphertext'], true);
    if ($iv === false || strlen($iv) !== 12 || $tag === false || strlen($tag) !== 16 || $ciphertext === false || strlen($ciphertext) > 32768) throw new RuntimeException('envelope');
    $plain = openssl_decrypt($ciphertext, 'aes-256-gcm', hash('sha256', PROVIDER_DOMAIN . 'request:' . $secret, true), OPENSSL_RAW_DATA, $iv, $tag, providerAad('request', $box));
    if ($plain === false || strlen($plain) > 32768) throw new RuntimeException('envelope');
    $payload = json_decode($plain, true, 16);
    if (!is_array($payload) || json_last_error() !== JSON_ERROR_NONE) throw new RuntimeException('payload');
    return $payload;
}

function providerSeal(string $secret, array $request, int $status, string $type, string $body): array
{
    $box = ['v' => 1, 'ts' => $request['ts'], 'nonce' => $request['nonce']];
    $iv = random_bytes(12); $tag = '';
    $metadata = json_encode(['status' => $status, 'content_type' => $type], JSON_UNESCAPED_SLASHES);
    if ($metadata === false || strlen($metadata) > 1024 || strlen($body) > PROVIDER_RAW_MAX) throw new RuntimeException('response');
    $ciphertext = openssl_encrypt($metadata . "\n" . $body, 'aes-256-gcm', hash('sha256', PROVIDER_DOMAIN . 'response:' . $secret, true), OPENSSL_RAW_DATA, $iv, $tag, providerAad('response', $box), 16);
    if ($ciphertext === false || strlen($tag) !== 16) throw new RuntimeException('response');
    $box += ['iv' => base64_encode($iv), 'tag' => base64_encode($tag), 'ciphertext' => base64_encode($ciphertext)];
    $box['proof'] = providerProof($secret, 'response', $box);
    return $box;
}

function providerAllowed(array $payload, int $nowMs): bool
{
    $keys = array_keys($payload); sort($keys);
    if ($keys !== ['authorization', 'body', 'deadline', 'method', 'path'] || !is_string($payload['path']) || strlen($payload['path']) > 2048
        || !is_string($payload['authorization']) || strlen($payload['authorization']) > 4096 || !preg_match('/^Bearer [A-Za-z0-9._~+\/-]+=*$/iD', $payload['authorization'])
        || !is_int($payload['deadline']) || $payload['deadline'] <= $nowMs || $payload['deadline'] > $nowMs + 95000) return false;
    $parts = explode('?', $payload['path'], 2); $path = $parts[0]; $query = $parts[1] ?? '';
    $id = '[1-9][0-9]{0,24}';
    if ($payload['method'] === 'GET') {
        if ($payload['body'] !== null) return false;
        if (in_array($path, ['/core/v1/accounts/self', '/tariff/info/1'], true) || preg_match('~^/core/v1/accounts/' . $id . '/balance/$~D', $path)) return $query === '';
        if (preg_match('~^/cpxpromo/1/getBids/' . $id . '$~D', $path) || preg_match('~^/core/v1/accounts/' . $id . '/items/' . $id . '/$~D', $path)) return $query === '';
        if ($path === '/core/v1/items') return preg_match('~^page=(?:[1-9][0-9]{0,2}|100[0-9]|101[01])&per_page=99&status=active$~D', $query) === 1;
        $page = 'limit=(?:[1-9][0-9]?|100)&offset=(?:0|[1-9][0-9]{0,2}|1000)';
        if (preg_match('~^/messenger/v2/accounts/' . $id . '/chats$~D', $path)) return preg_match('~^' . $page . '&chat_types=u2i%2Cu2u$~D', $query) === 1;
        if (!preg_match('~^/messenger/v3/accounts/' . $id . '/chats/([^/]+)/messages/$~D', $path, $match) || !preg_match('~^' . $page . '$~D', $query)) return false;
        $chat = rawurldecode($match[1]);
        $canonical = strtr(rawurlencode($chat), ['%21' => '!', '%27' => "'", '%28' => '(', '%29' => ')', '%2A' => '*']);
        return $chat !== '' && strlen($chat) <= 147 && preg_match('//u', $chat) === 1 && !preg_match('~[\p{Cc}\\\\/%?#]~u', $chat) && !in_array($chat, ['.', '..'], true) && $canonical === $match[1];
    }
    if ($payload['method'] !== 'POST' || $query !== '' || !is_string($payload['body']) || strlen($payload['body']) > 16384) return false;
    $body = json_decode($payload['body']);
    if (!is_object($body) || json_last_error() !== JSON_ERROR_NONE) return false;
    if ($path === '/cpa/v3/balanceInfo') return count(get_object_vars($body)) === 0;
    if ($path === '/cpxpromo/1/getPromotionsByItemIds') {
        if (array_keys(get_object_vars($body)) !== ['itemIDs'] || !is_array($body->itemIDs) || count($body->itemIDs) < 1 || count($body->itemIDs) > 200 || count(array_unique($body->itemIDs, SORT_REGULAR)) !== count($body->itemIDs)) return false;
        foreach ($body->itemIDs as $item) if (!is_int($item) || $item <= 0 || $item > 9007199254740991) return false;
        return true;
    }
    if (in_array($path, ['/cpxpromo/1/setManual', '/cpxpromo/1/setAuto', '/cpxpromo/1/remove'], true)) {
        $keys = array_keys(get_object_vars($body)); sort($keys);
        if (!isset($body->itemID) || !is_int($body->itemID) || $body->itemID <= 0 || $body->itemID > 9007199254740991) return false;
        if ($path === '/cpxpromo/1/remove') return $keys === ['itemID'];
        if (!isset($body->actionTypeID) || !in_array($body->actionTypeID, [1, 5, 7], true)) return false;
        if ($path === '/cpxpromo/1/setManual') return $keys === ['actionTypeID','bidPenny','itemID','limitPenny']
            && is_int($body->bidPenny) && $body->bidPenny > 0 && $body->bidPenny <= 100000000000
            && is_int($body->limitPenny) && $body->limitPenny > 0 && $body->limitPenny <= 100000000000;
        return $keys === ['actionTypeID','budgetPenny','budgetType','itemID']
            && is_int($body->budgetPenny) && $body->budgetPenny > 0 && $body->budgetPenny <= 100000000000
            && in_array($body->budgetType, ['1d','7d','30d'], true);
    }
    if (!preg_match('~^/stats/v[12]/accounts/' . $id . '/items$~D', $path)) return false;
    $bodyKeys = array_keys(get_object_vars($body)); sort($bodyKeys);
    $statisticsV1 = strpos($path, '/stats/v1/') === 0;
    if ($statisticsV1) {
        if ($bodyKeys !== ['dateFrom', 'dateTo', 'fields', 'itemIds', 'periodGrouping'] || !in_array($body->periodGrouping, ['month', 'day'], true)
            || $body->fields !== ['uniqContacts', 'uniqViews', 'uniqFavorites'] || !is_array($body->itemIds) || count($body->itemIds) < 1 || count($body->itemIds) > 200
            || count(array_unique($body->itemIds, SORT_REGULAR)) !== count($body->itemIds)) return false;
        foreach ($body->itemIds as $item) if (!is_int($item) || $item <= 0 || $item > 9007199254740991) return false;
    } else {
        if ($bodyKeys !== ['dateFrom', 'dateTo', 'grouping', 'limit', 'metrics', 'offset'] || $body->grouping !== 'day' || $body->limit !== 1000 || $body->offset !== 0
            || !is_array($body->metrics) || count($body->metrics) < 1 || count($body->metrics) > 6 || count(array_unique($body->metrics, SORT_REGULAR)) !== count($body->metrics)) return false;
        foreach ($body->metrics as $metric) if (!is_string($metric) || !in_array($metric, ['views', 'contacts', 'contactsShowPhone', 'contactsMessenger', 'favorites', 'spending'], true)) return false;
    }
    foreach ([$body->dateFrom, $body->dateTo] as $date) {
        if (!is_string($date) || !preg_match('/^(20[0-9]{2})-([0-9]{2})-([0-9]{2})$/D', $date, $match) || !checkdate((int) $match[2], (int) $match[3], (int) $match[1])) return false;
    }
    $from = strtotime($body->dateFrom . 'T00:00:00Z'); $to = strtotime($body->dateTo . 'T00:00:00Z');
    return $to >= $from && $to - $from <= ($statisticsV1 ? ($body->periodGrouping === 'day' ? 29 : 269) : 92) * 86400;
}

function providerGuard(string $parent, string $secret, array $box, int $now)
{
    $dir = $parent . DIRECTORY_SEPARATOR . '.avito-provider-read-v1';
    if (is_link($dir) || (!is_dir($dir) && !mkdir($dir, 0700)) || !is_dir($dir)) throw new RuntimeException('guard');
    if (!chmod($dir, 0700)) throw new RuntimeException('guard');
    $statePath = $dir . DIRECTORY_SEPARATOR . 'guard.json';
    if (is_link($statePath)) throw new RuntimeException('guard');
    $file = fopen($statePath, 'c+');
    if ($file === false) throw new RuntimeException('guard');
    if (!chmod($statePath, 0600)) { fclose($file); throw new RuntimeException('guard'); }
    try {
        if (!flock($file, LOCK_EX)) throw new RuntimeException('guard');
        $raw = stream_get_contents($file, 131073);
        if ($raw === false || strlen($raw) > 131072) throw new RuntimeException('guard');
        $state = $raw === '' ? ['window' => $now, 'count' => 0, 'nonces' => []] : json_decode($raw, true, 4);
        if (!is_array($state) || !isset($state['window'], $state['count'], $state['nonces']) || !is_int($state['window']) || !is_int($state['count']) || !is_array($state['nonces'])) throw new RuntimeException('guard');
        foreach ($state['nonces'] as $key => $time) {
            if (!is_int($time)) throw new RuntimeException('guard');
            if ($time < $now - 120) unset($state['nonces'][$key]);
        }
        $nonce = hash_hmac('sha256', $box['nonce'], $secret);
        if (isset($state['nonces'][$nonce])) throw new RuntimeException('replay');
        if ($state['window'] <= $now - 60) { $state['window'] = $now; $state['count'] = 0; }
        if ($state['count'] >= 300 || count($state['nonces']) >= 1000) throw new RuntimeException('rate');
        $state['count']++; $state['nonces'][$nonce] = $now;
        $encoded = json_encode($state);
        if ($encoded === false || strlen($encoded) > 131072 || !rewind($file) || !ftruncate($file, 0) || fwrite($file, $encoded) !== strlen($encoded) || !fflush($file)) throw new RuntimeException('guard');
    } finally { flock($file, LOCK_UN); fclose($file); }
    for ($slot = 0; $slot < 8; $slot++) {
        $slotPath = $dir . DIRECTORY_SEPARATOR . 'slot-' . $slot;
        if (is_link($slotPath)) throw new RuntimeException('guard');
        $handle = fopen($slotPath, 'c+');
        if ($handle === false) throw new RuntimeException('guard');
        if (!chmod($slotPath, 0600)) { fclose($handle); throw new RuntimeException('guard'); }
        if (flock($handle, LOCK_EX | LOCK_NB)) return $handle;
        fclose($handle);
    }
    throw new RuntimeException('concurrency');
}

function providerReadMain(): void
{
    $slot = null;
    try {
        if (!in_array(strtolower((string) ($_SERVER['HTTPS'] ?? '')), ['on', '1'], true) || !preg_match('/^avitoboss\.online(?::443)?$/iD', (string) ($_SERVER['HTTP_HOST'] ?? ''))
            || ($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST' || ($_SERVER['REQUEST_URI'] ?? '') !== '/integrations/avito-accounts/provider-read.php' || ($_SERVER['QUERY_STRING'] ?? '') !== '' || !preg_match('~^application/json(?:\s*;\s*charset=utf-8)?$~iD', trim((string) ($_SERVER['CONTENT_TYPE'] ?? '')))) providerReject(400);
        if (!extension_loaded('curl') || !extension_loaded('openssl')) providerReject();
        [$secret, $privateParent] = providerConfig();
        $raw = file_get_contents('php://input', false, null, 0, PROVIDER_INPUT_MAX + 1);
        if ($raw === false || strlen($raw) > PROVIDER_INPUT_MAX) providerReject(413);
        $box = json_decode($raw, true, 12);
        if (!is_array($box) || json_last_error() !== JSON_ERROR_NONE) providerReject(400);
        $payload = providerOpen($secret, $box, time());
        $nowMs = (int) floor(microtime(true) * 1000);
        if (!providerAllowed($payload, $nowMs)) providerReject(400);
        $slot = providerGuard($privateParent, $secret, $box, time());
        $headers = ['Accept: application/json', 'Authorization: ' . $payload['authorization'], 'Accept-Encoding: identity'];
        if ($payload['method'] === 'POST') $headers[] = 'Content-Type: application/json';
        if ($payload['path'] === '/cpa/v3/balanceInfo') $headers[] = 'X-Source: AVITOBOSS';
        $response = ''; $responseType = ''; $headerBytes = 0;
        $curl = curl_init('https://api.avito.ru' . $payload['path']);
        if ($curl === false) throw new RuntimeException('transport');
        $budget = strpos($payload['path'], '/messenger/') === 0 ? 35000 : 15000;
        if (strpos($payload['path'], '/tariff/') === 0) $budget = 4000;
        if (strpos($payload['path'], '/stats/') === 0 || strpos($payload['path'], '/cpa/') === 0 || strpos($payload['path'], '/core/v1/items?') === 0) $budget = 8000;
        $remaining = min($budget, $payload['deadline'] - (int) floor(microtime(true) * 1000));
        if ($remaining <= 0) throw new RuntimeException('deadline');
        curl_setopt_array($curl, [
            CURLOPT_CUSTOMREQUEST => $payload['method'], CURLOPT_HTTPHEADER => $headers,
            CURLOPT_CONNECTTIMEOUT_MS => min(5000, $remaining), CURLOPT_TIMEOUT_MS => $remaining,
            CURLOPT_HTTP_VERSION => CURL_HTTP_VERSION_1_1, CURLOPT_FOLLOWLOCATION => false, CURLOPT_MAXREDIRS => 0,
            CURLOPT_SSL_VERIFYPEER => true, CURLOPT_SSL_VERIFYHOST => 2,
            CURLOPT_PROTOCOLS => CURLPROTO_HTTPS, CURLOPT_REDIR_PROTOCOLS => CURLPROTO_HTTPS,
            CURLOPT_PROXY => '', CURLOPT_RETURNTRANSFER => false, CURLOPT_ENCODING => 'identity',
            CURLOPT_HEADERFUNCTION => function ($handle, string $line) use (&$headerBytes, &$responseType): int {
                $headerBytes += strlen($line);
                if ($headerBytes > 16384) return 0;
                if (preg_match('~^HTTP/[0-9.]+ ~', $line)) $responseType = '';
                elseif (stripos($line, 'Content-Type:') === 0) {
                    if ($responseType !== '') return 0;
                    $responseType = trim(substr($line, 13));
                    if (strlen($responseType) > 256 || preg_match('/[\r\n\x00]/', $responseType)) return 0;
                }
                return strlen($line);
            },
            CURLOPT_WRITEFUNCTION => function ($handle, string $chunk) use (&$response): int {
                if (strlen($response) + strlen($chunk) > PROVIDER_RAW_MAX) return 0;
                $response .= $chunk;
                return strlen($chunk);
            }
        ]);
        if ($payload['method'] === 'POST') curl_setopt($curl, CURLOPT_POSTFIELDS, $payload['body']);
        try { $ok = curl_exec($curl); $status = (int) curl_getinfo($curl, CURLINFO_RESPONSE_CODE); }
        finally { curl_close($curl); }
        if ($ok === false || $status < 200 || $status > 599 || $status >= 300 && $status < 400) throw new RuntimeException('transport');
        $sealed = providerSeal($secret, $box, $status, $responseType, $response);
        $output = json_encode($sealed, JSON_UNESCAPED_SLASHES);
        if ($output === false || strlen($output) > PROVIDER_ENVELOPE_MAX) throw new RuntimeException('response');
        header('Content-Type: application/json'); header('Cache-Control: no-store, private'); header('Referrer-Policy: no-referrer'); header('X-Content-Type-Options: nosniff');
        http_response_code(200);
        echo $output;
    } catch (Throwable $error) { providerReject(); }
    finally { if (is_resource($slot)) { flock($slot, LOCK_UN); fclose($slot); } }
}

if (!debug_backtrace()) providerReadMain();

