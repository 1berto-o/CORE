import * as dns from 'dns/promises';
import * as http from 'http';
import * as https from 'https';
import * as net from 'net';

export class SsrfValidationError extends Error {
  constructor(
    message: string,
    public readonly code: string = 'SSRF_BLOCKED',
  ) {
    super(message);
    this.name = 'SsrfValidationError';
  }
}

export class WebhookTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`Timeout após ${timeoutMs}ms`);
    this.name = 'WebhookTimeoutError';
  }
}

export interface DnsResolvedAddress {
  address: string;
  family: 4 | 6;
}

export type DnsLookupFn = (hostname: string) => Promise<DnsResolvedAddress[]>;

export interface SsrfValidationOptions {
  allowPrivate: boolean;
  isProduction: boolean;
  requireDnsResolution?: boolean;
  dnsLookup?: DnsLookupFn;
}

export interface ValidatedWebhookTarget {
  url: URL;
  hostname: string;
  protocol: 'http:' | 'https:';
  port: number;
  resolvedAddresses: DnsResolvedAddress[];
  pinnedAddress: DnsResolvedAddress;
}

export interface PinnedWebhookRequestResult {
  statusCode: number;
  headers: http.IncomingHttpHeaders;
  body: string;
  pinnedIp: string;
  attemptedIps?: string[];
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata',
]);

function ipv4ToInt(ip: string): number {
  const octets = ip.split('.');
  if (octets.length !== 4) return -1;
  const nums = octets.map((part) => {
    if (!/^\d+$/.test(part)) return -1;
    const n = Number(part);
    return n >= 0 && n <= 255 ? n : -1;
  });
  if (nums.some((n) => n < 0)) return -1;
  return ((nums[0] << 24) | (nums[1] << 16) | (nums[2] << 8) | nums[3]) >>> 0;
}

function isPrivateIpv4Int(val: number): boolean {
  if (val < 0) return true;
  const inRange = (cidrBase: string, prefix: number) => {
    const base = ipv4ToInt(cidrBase);
    const mask = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0;
    return (val & mask) === (base & mask);
  };
  return (
    inRange('0.0.0.0', 8) || // Current network
    inRange('10.0.0.0', 8) || // RFC 1918
    inRange('100.64.0.0', 10) || // CGNAT (RFC 6598)
    inRange('127.0.0.0', 8) || // Loopback
    inRange('169.254.0.0', 16) || // Link-local / Cloud metadata
    inRange('172.16.0.0', 12) || // RFC 1918
    inRange('192.0.0.0', 24) || // IETF protocol assignments
    inRange('192.0.2.0', 24) || // TEST-NET-1
    inRange('192.88.99.0', 24) || // 6to4 relay anycast
    inRange('192.168.0.0', 16) || // RFC 1918
    inRange('198.18.0.0', 15) || // Benchmarking
    inRange('198.51.100.0', 24) || // TEST-NET-2
    inRange('203.0.113.0', 24) || // TEST-NET-3
    inRange('224.0.0.0', 4) || // Multicast
    inRange('240.0.0.0', 4) // Reserved / broadcast
  );
}

/**
 * Parses an IPv6 string (compressed or full, with optional embedded IPv4 tail)
 * into eight 16-bit groups. Returns null when invalid.
 */
function parseIpv6Groups(raw: string): number[] | null {
  if (raw.includes('%')) return null; // Reject zone identifiers
  const lower = raw.toLowerCase();
  const doubleColonParts = lower.split('::');
  if (doubleColonParts.length > 2) return null;

  const parseSegmentList = (seg: string): number[] | null => {
    if (!seg) return [];
    const parts = seg.split(':');
    const out: number[] = [];
    for (let i = 0; i < parts.length; i += 1) {
      const p = parts[i];
      if (p.includes('.')) {
        if (i !== parts.length - 1) return null;
        const v4 = ipv4ToInt(p);
        if (v4 < 0) return null;
        out.push((v4 >>> 16) & 0xffff, v4 & 0xffff);
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(p)) return null;
        out.push(parseInt(p, 16));
      }
    }
    return out;
  };

  if (doubleColonParts.length === 1) {
    const groups = parseSegmentList(doubleColonParts[0]);
    return groups && groups.length === 8 ? groups : null;
  }

  const head = parseSegmentList(doubleColonParts[0]);
  const tail = parseSegmentList(doubleColonParts[1]);
  if (!head || !tail) return null;
  const missing = 8 - (head.length + tail.length);
  if (missing < 1) return null;
  return [...head, ...new Array<number>(missing).fill(0), ...tail];
}

export function isPrivateOrReservedIp(ip: string): boolean {
  let clean = ip.trim().toLowerCase();
  if (clean.startsWith('[') && clean.endsWith(']')) {
    clean = clean.slice(1, -1);
  }
  if (!clean || clean.includes('%')) return true;

  const version = net.isIP(clean);
  if (version === 4) {
    return isPrivateIpv4Int(ipv4ToInt(clean));
  }
  if (version === 6) {
    const groups = parseIpv6Groups(clean);
    if (!groups) return true;

    const isAllZeroPrefix = (count: number) =>
      groups.slice(0, count).every((g) => g === 0);

    // :: (unspecified) and ::1 (loopback)
    if (isAllZeroPrefix(7) && (groups[7] === 0 || groups[7] === 1)) {
      return true;
    }
    // ::ffff:0:0/96 (IPv4-mapped IPv6) — handles both ::ffff:127.0.0.1 and ::ffff:7f00:1
    if (isAllZeroPrefix(5) && groups[5] === 0xffff) {
      const mappedIpv4 = ((groups[6] << 16) | groups[7]) >>> 0;
      return isPrivateIpv4Int(mappedIpv4);
    }
    // ::/96 (IPv4-compatible IPv6 deprecated)
    if (isAllZeroPrefix(6)) {
      const compatIpv4 = ((groups[6] << 16) | groups[7]) >>> 0;
      return isPrivateIpv4Int(compatIpv4);
    }
    // 64:ff9b::/96 (NAT64 well-known) and 64:ff9b:1::/48 (NAT64 local-use)
    if (groups[0] === 0x0064 && groups[1] === 0xff9b) {
      return true;
    }
    // 100::/64 (Discard-only)
    if (groups[0] === 0x0100 && groups[1] === 0 && groups[2] === 0 && groups[3] === 0) {
      return true;
    }
    // 2001::/32 (Teredo) and 2001:db8::/32 (Documentation)
    if (groups[0] === 0x2001 && (groups[1] === 0x0000 || groups[1] === 0x0db8)) {
      return true;
    }
    // 2002::/16 (6to4 — embeds IPv4 in groups[1..2], block whole range to avoid tunneling)
    if (groups[0] === 0x2002) {
      return true;
    }
    // fc00::/7 (Unique Local Addresses: fc00..fdff)
    if ((groups[0] & 0xfe00) === 0xfc00) {
      return true;
    }
    // fe80::/10 (Link-Local unicast: fe80..febf)
    if ((groups[0] & 0xffc0) === 0xfe80) {
      return true;
    }
    // ff00::/8 (Multicast)
    if ((groups[0] & 0xff00) === 0xff00) {
      return true;
    }
    return false;
  }

  return true;
}

async function defaultDnsLookup(hostname: string): Promise<DnsResolvedAddress[]> {
  const entries = await dns.lookup(hostname, { all: true, verbatim: true });
  return entries.map((e) => ({
    address: e.address,
    family: e.family === 6 ? 6 : 4,
  }));
}

export async function resolveAndValidateWebhookTarget(
  rawUrl: string,
  options: SsrfValidationOptions,
): Promise<ValidatedWebhookTarget> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new SsrfValidationError('URL de destino inválida.', 'INVALID_URL');
  }

  if (parsed.username || parsed.password) {
    throw new SsrfValidationError(
      'Credenciais embutidas na URL do webhook não são permitidas.',
      'CREDENTIALS_IN_URL',
    );
  }

  const protocol = parsed.protocol.toLowerCase();
  if (protocol !== 'https:' && protocol !== 'http:') {
    throw new SsrfValidationError(
      'Apenas protocolos HTTP/HTTPS são aceitos para webhooks.',
      'INVALID_PROTOCOL',
    );
  }
  if (options.isProduction && !options.allowPrivate && protocol !== 'https:') {
    throw new SsrfValidationError(
      'Webhooks em produção exigem protocolo HTTPS.',
      'HTTPS_REQUIRED',
    );
  }

  const hostname = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!hostname) {
    throw new SsrfValidationError('Hostname ausente na URL do webhook.', 'MISSING_HOST');
  }

  const port = parsed.port ? Number(parsed.port) : protocol === 'https:' ? 443 : 80;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new SsrfValidationError('Porta inválida na URL do webhook.', 'INVALID_PORT');
  }

  if (!options.allowPrivate) {
    if (
      BLOCKED_HOSTNAMES.has(hostname) ||
      hostname.endsWith('.local') ||
      hostname.endsWith('.internal') ||
      hostname.endsWith('.localhost') ||
      hostname.endsWith('.arpa')
    ) {
      throw new SsrfValidationError(
        `Destino interno bloqueado pela política SSRF (${hostname}).`,
        'SSRF_HOST_BLOCKED',
      );
    }
  }

  const ipVersion = net.isIP(hostname);
  if (ipVersion !== 0) {
    if (!options.allowPrivate && isPrivateOrReservedIp(hostname)) {
      throw new SsrfValidationError(
        `Endereço IP privado ou reservado bloqueado (${hostname}).`,
        'SSRF_IP_BLOCKED',
      );
    }
    const pinned: DnsResolvedAddress = {
      address: hostname,
      family: ipVersion === 6 ? 6 : 4,
    };
    return {
      url: parsed,
      hostname,
      protocol,
      port,
      resolvedAddresses: [pinned],
      pinnedAddress: pinned,
    };
  }

  const lookupFn = options.dnsLookup ?? defaultDnsLookup;
  let addresses: DnsResolvedAddress[] = [];
  try {
    addresses = await lookupFn(hostname);
  } catch (err) {
    if (err instanceof SsrfValidationError) throw err;
    if (options.requireDnsResolution) {
      throw new SsrfValidationError(
        `Não foi possível resolver DNS com segurança para ${hostname}.`,
        'DNS_RESOLUTION_FAILED',
      );
    }
    return {
      url: parsed,
      hostname,
      protocol,
      port,
      resolvedAddresses: [],
      pinnedAddress: { address: hostname, family: 4 },
    };
  }

  if (!addresses || addresses.length === 0) {
    if (options.requireDnsResolution) {
      throw new SsrfValidationError(
        `Nenhum registro DNS válido encontrado para ${hostname}.`,
        'DNS_RESOLUTION_FAILED',
      );
    }
    return {
      url: parsed,
      hostname,
      protocol,
      port,
      resolvedAddresses: [],
      pinnedAddress: { address: hostname, family: 4 },
    };
  }

  if (!options.allowPrivate) {
    for (const entry of addresses) {
      if (isPrivateOrReservedIp(entry.address)) {
        throw new SsrfValidationError(
          `Hostname resolve para endereço IP privado/reservado (${entry.address}).`,
          'SSRF_DNS_PRIVATE_IP',
        );
      }
    }
  }

  // Prefer IPv4 first among already-validated addresses for socket compatibility; all records were checked.
  const pinnedAddress = addresses.find((a) => a.family === 4) || addresses[0];
  return {
    url: parsed,
    hostname,
    protocol,
    port,
    resolvedAddresses: addresses,
    pinnedAddress,
  };
}

export async function validateWebhookTargetUrl(
  rawUrl: string,
  options: SsrfValidationOptions,
): Promise<URL> {
  const validated = await resolveAndValidateWebhookTarget(rawUrl, options);
  return validated.url;
}

/**
 * Explicit redirect target validator (even though redirects remain disabled by default).
 * Enforces hop limits, rejects HTTPS->HTTP downgrades in production, and re-runs full DNS/IP SSRF checks.
 */
export async function validateWebhookRedirectHop(params: {
  currentUrl: URL;
  locationHeader: string | undefined;
  hopNumber: number;
  maxRedirects: number;
  options: SsrfValidationOptions;
}): Promise<ValidatedWebhookTarget> {
  if (params.hopNumber > params.maxRedirects) {
    throw new SsrfValidationError('Limite máximo de redirecionamentos excedido.', 'REDIRECT_LIMIT');
  }
  if (!params.locationHeader) {
    throw new SsrfValidationError('Redirecionamento sem cabeçalho Location.', 'REDIRECT_INVALID');
  }

  let nextUrl: URL;
  try {
    nextUrl = new URL(params.locationHeader, params.currentUrl);
  } catch {
    throw new SsrfValidationError('URL de redirecionamento inválida.', 'REDIRECT_INVALID');
  }

  if (
    params.options.isProduction &&
    params.currentUrl.protocol === 'https:' &&
    nextUrl.protocol === 'http:'
  ) {
    throw new SsrfValidationError(
      'Downgrade de HTTPS para HTTP bloqueado durante redirecionamento.',
      'REDIRECT_DOWNGRADE_BLOCKED',
    );
  }

  return resolveAndValidateWebhookTarget(nextUrl.toString(), {
    ...params.options,
    requireDnsResolution: true,
  });
}

export function classifyWebhookTransportError(err: unknown): {
  code: string;
  message: string;
} {
  if (err instanceof SsrfValidationError) {
    return { code: err.code, message: err.message };
  }
  if (err instanceof WebhookTimeoutError || (err instanceof Error && err.name === 'AbortError')) {
    return { code: 'TIMEOUT', message: err.message || 'Timeout na requisição do webhook' };
  }
  if (err && typeof err === 'object') {
    const code = 'code' in err && typeof err.code === 'string' ? err.code : '';
    const msg = err instanceof Error ? err.message : 'Erro de rede';
    if (
      code.startsWith('ERR_TLS_') ||
      code.includes('CERT') ||
      code === 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' ||
      code === 'DEPTH_ZERO_SELF_SIGNED_CERT' ||
      code === 'SELF_SIGNED_CERT_IN_CHAIN' ||
      /certificate|hostname\/ip does not match|self[- ]signed|unable to verify/i.test(msg)
    ) {
      return {
        code: 'TLS_ERROR',
        message: `Falha de verificação TLS: ${msg.slice(0, 380)}`,
      };
    }
  }
  const message = err instanceof Error ? err.message.slice(0, 450) : 'Erro de rede';
  return { code: 'NETWORK_ERROR', message };
}

function isFailoverEligibleTransportError(err: unknown): boolean {
  if (err instanceof SsrfValidationError) return false;
  const classified = classifyWebhookTransportError(err);
  if (classified.code === 'TLS_ERROR') return false;
  if (err instanceof WebhookTimeoutError) return true;
  if (err && typeof err === 'object' && 'code' in err && typeof err.code === 'string') {
    return new Set([
      'ECONNREFUSED',
      'ENETUNREACH',
      'EHOSTUNREACH',
      'ECONNRESET',
      'ETIMEDOUT',
      'EPIPE',
      'EHOSTDOWN',
    ]).has(err.code);
  }
  return false;
}

function selectValidatedCandidateIps(target: ValidatedWebhookTarget, maxCandidates = 4): DnsResolvedAddress[] {
  const pool =
    target.resolvedAddresses.length > 0 ? target.resolvedAddresses : [target.pinnedAddress];
  const ordered = [
    ...pool.filter((a) => a.family === 4),
    ...pool.filter((a) => a.family !== 4),
  ];
  const seen = new Set<string>();
  const unique: DnsResolvedAddress[] = [];
  for (const item of ordered) {
    if (!seen.has(item.address)) {
      seen.add(item.address);
      unique.push(item);
      if (unique.length >= maxCandidates) break;
    }
  }
  return unique;
}

function dispatchSinglePinnedAttempt(params: {
  target: ValidatedWebhookTarget;
  pinned: DnsResolvedAddress;
  headers: Record<string, string>;
  body: string;
  timeoutMs: number;
  allowPrivate: boolean;
  maxResponseBytes: number;
}): Promise<PinnedWebhookRequestResult> {
  const { target, pinned, headers, body, timeoutMs, allowPrivate, maxResponseBytes } = params;

  if (!net.isIP(pinned.address)) {
    return Promise.reject(
      new SsrfValidationError(
        `Destino não possui endereço IP validado para conexão direta (${target.hostname}).`,
        'DNS_RESOLUTION_FAILED',
      ),
    );
  }
  if (!allowPrivate && isPrivateOrReservedIp(pinned.address)) {
    return Promise.reject(
      new SsrfValidationError(
        `Conexão bloqueada para IP privado/reservado (${pinned.address}).`,
        'SSRF_IP_BLOCKED',
      ),
    );
  }

  return new Promise<PinnedWebhookRequestResult>((resolve, reject) => {
    let settled = false;
    const finishErr = (err: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(hardTimer);
      reject(err);
    };
    const finishOk = (res: PinnedWebhookRequestResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(hardTimer);
      resolve(res);
    };

    const pinnedLookup: http.RequestOptions['lookup'] = (reqHost, opts, cb) => {
      const normalized = reqHost.replace(/^\[|\]$/g, '').toLowerCase();
      if (normalized !== target.hostname && normalized !== pinned.address.toLowerCase()) {
        const err = new SsrfValidationError(
          `Divergência de host durante abertura de socket (${normalized}).`,
          'SSRF_HOST_MISMATCH',
        );
        cb(err as unknown as NodeJS.ErrnoException, '', 4);
        return;
      }
      if (!allowPrivate && isPrivateOrReservedIp(pinned.address)) {
        const err = new SsrfValidationError(
          `IP fixado bloqueado pela política SSRF (${pinned.address}).`,
          'SSRF_IP_BLOCKED',
        );
        cb(err as unknown as NodeJS.ErrnoException, '', 4);
        return;
      }
      if (opts && typeof opts === 'object' && 'all' in opts && opts.all) {
        (cb as unknown as (e: null, addrs: Array<{ address: string; family: number }>) => void)(
          null,
          [{ address: pinned.address, family: pinned.family }],
        );
        return;
      }
      cb(null, pinned.address, pinned.family);
    };

    const commonHeaders: Record<string, string> = {
      ...headers,
      Host: target.url.host,
      'Content-Length': String(Buffer.byteLength(body, 'utf8')),
    };

    const baseOptions: http.RequestOptions & { autoSelectFamily?: boolean } = {
      protocol: target.protocol,
      hostname: target.hostname,
      port: target.port,
      path: `${target.url.pathname}${target.url.search}` || '/',
      method: 'POST',
      headers: commonHeaders,
      agent: false, // Never delegate to HTTP_PROXY/HTTPS_PROXY agents
      lookup: pinnedLookup,
      family: pinned.family,
      autoSelectFamily: false,
      timeout: timeoutMs,
    };

    const handleResponse = (res: http.IncomingMessage) => {
      const chunks: Buffer[] = [];
      let received = 0;

      res.on('data', (chunk: Buffer) => {
        if (received < maxResponseBytes) {
          const remaining = maxResponseBytes - received;
          chunks.push(chunk.subarray(0, remaining));
          received += Math.min(chunk.length, remaining);
        }
      });

      res.on('end', () => {
        finishOk({
          statusCode: res.statusCode ?? 0,
          headers: res.headers,
          body: Buffer.concat(chunks).toString('utf8'),
          pinnedIp: pinned.address,
        });
      });

      res.on('error', (err) => finishErr(err));
    };

    const req =
      target.protocol === 'https:'
        ? https.request(
            {
              ...baseOptions,
              // Only set TLS SNI for domain hostnames (RFC 6066 forbids IP literals in SNI)
              ...(net.isIP(target.hostname) === 0 ? { servername: target.hostname } : {}),
              rejectUnauthorized: true,
            },
            handleResponse,
          )
        : http.request(baseOptions, handleResponse);

    const hardTimer = setTimeout(() => {
      req.destroy(new WebhookTimeoutError(timeoutMs));
    }, timeoutMs);

    req.on('timeout', () => {
      req.destroy(new WebhookTimeoutError(timeoutMs));
    });
    req.on('error', (err) => finishErr(err));

    req.write(body, 'utf8');
    req.end();
  });
}

/**
 * Executes an outbound HTTP/HTTPS POST directly to DNS-validated pinned IP addresses
 * with bounded sequential failover across validated candidates:
 * - Bypasses HTTP_PROXY/HTTPS_PROXY via `agent: false`
 * - Disables Node auto-select-family re-resolution via `autoSelectFamily: false`
 * - Injects custom `lookup` pinned strictly to the validated IP (prevents DNS rebinding TOCTOU)
 * - Keeps original hostname for TLS SNI (`servername`) & certificate verification (`rejectUnauthorized: true`)
 * - Never follows HTTP 3xx redirects and never fails over on TLS errors or HTTP responses
 * - Enforces total delivery timeout deadline across all candidate IPs
 */
export async function dispatchPinnedWebhookRequest(params: {
  target: ValidatedWebhookTarget;
  headers: Record<string, string>;
  body: string;
  timeoutMs: number;
  allowPrivate: boolean;
  maxResponseBytes?: number;
}): Promise<PinnedWebhookRequestResult> {
  const { target, headers, body, timeoutMs, allowPrivate } = params;
  const maxResponseBytes = params.maxResponseBytes ?? 64 * 1024;
  const candidates = selectValidatedCandidateIps(target, 4);

  if (candidates.length === 0) {
    throw new SsrfValidationError(
      `Destino não possui endereço IP validado para conexão direta (${target.hostname}).`,
      'DNS_RESOLUTION_FAILED',
    );
  }
  if (!allowPrivate) {
    for (const candidate of candidates) {
      if (isPrivateOrReservedIp(candidate.address)) {
        throw new SsrfValidationError(
          `Conexão bloqueada para IP privado/reservado (${candidate.address}).`,
          'SSRF_IP_BLOCKED',
        );
      }
    }
  }

  const deadlineMs = Date.now() + timeoutMs;
  const attemptedIps: string[] = [];
  let lastError: unknown;

  for (let i = 0; i < candidates.length; i += 1) {
    const candidate = candidates[i];
    const remainingTotalMs = deadlineMs - Date.now();
    if (remainingTotalMs <= 50) {
      throw lastError ?? new WebhookTimeoutError(timeoutMs);
    }

    const remainingCandidates = candidates.length - i;
    const perCandidateTimeoutMs =
      remainingCandidates === 1
        ? remainingTotalMs
        : Math.min(
            remainingTotalMs,
            Math.max(400, Math.floor(remainingTotalMs / remainingCandidates)),
          );

    attemptedIps.push(candidate.address);
    try {
      const result = await dispatchSinglePinnedAttempt({
        target,
        pinned: candidate,
        headers,
        body,
        timeoutMs: perCandidateTimeoutMs,
        allowPrivate,
        maxResponseBytes,
      });
      return { ...result, attemptedIps };
    } catch (err) {
      lastError = err;
      const hasNext = i < candidates.length - 1;
      const enoughBudget = deadlineMs - Date.now() >= 250;
      if (!hasNext || !enoughBudget || !isFailoverEligibleTransportError(err)) {
        throw err;
      }
    }
  }

  throw lastError ?? new WebhookTimeoutError(timeoutMs);
}
