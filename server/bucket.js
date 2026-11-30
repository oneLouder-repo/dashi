/**
 * A small client for an S3-compatible bucket (Tigris on Fly.io, or any
 * other S3 service), written on Node's own http and crypto so Dashi still
 * needs nothing installed. It does only what media storage needs: put a
 * file (streamed, never held in memory), check, read (with ranges), delete,
 * list, and make short-lived signed links.
 *
 * Requests use path-style addresses (https://endpoint/bucket/key) by default, and AWS
 * Signature Version 4 with an unsigned payload, which Tigris, R2, B2,
 * MinIO and S3 all accept.
 */
import { createHash, createHmac } from 'node:crypto';
import { createReadStream, statSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';

const UNSIGNED = 'UNSIGNED-PAYLOAD';
const sha256 = (s) => createHash('sha256').update(s).digest('hex');
const hmac = (key, s) => createHmac('sha256', key).update(s).digest();
/** RFC 3986 encoding, as Signature Version 4 wants it. */
const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
const encPath = (key) => key.split('/').map(enc).join('/');
const stamp = (d) => d.toISOString().replace(/[:-]|\.\d{3}/g, '');

export class BucketError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

/**
 * `bucket({ endpoint, bucket, region, accessKey, secretKey })`.
 * `agent` (tests) is passed to every request.
 * @param {{ endpoint: string, bucket: string, region?: string, accessKey: string, secretKey: string, agent?: any, virtualHost?: boolean }} opts
 */
export function bucketClient({ endpoint, bucket, region = 'auto', accessKey, secretKey, agent, virtualHost = false }) {
  const base = new URL(endpoint);
  const lib = base.protocol === 'http:' ? http : https;
  // virtualHost: https://bucket.endpoint/key instead of https://endpoint/bucket/key.
  const host = virtualHost ? `${bucket}.${base.host}` : base.host;
  const hostname = virtualHost ? `${bucket}.${base.hostname}` : base.hostname;
  const pathOf = (key) => (virtualHost ? `/${key == null ? '' : encPath(key)}` : `/${enc(bucket)}${key == null ? '' : `/${encPath(key)}`}`);

  function scope(date) {
    const day = stamp(date).slice(0, 8);
    return { day, scope: `${day}/${region}/s3/aws4_request` };
  }
  function signingKey(day) {
    return hmac(hmac(hmac(hmac(`AWS4${secretKey}`, day), region), 's3'), 'aws4_request');
  }
  const canonicalQuery = (query) => Object.keys(query).sort().map((k) => `${enc(k)}=${enc(String(query[k]))}`).join('&');

  /** Signed headers for a request. */
  function sign(method, path, query, headers, date = new Date()) {
    const amzDate = stamp(date);
    const { day, scope: sc } = scope(date);
    const all = { ...headers, host, 'x-amz-content-sha256': UNSIGNED, 'x-amz-date': amzDate };
    const names = Object.keys(all).map((n) => n.toLowerCase()).sort();
    const lower = Object.fromEntries(Object.entries(all).map(([k, v]) => [k.toLowerCase(), String(v).trim()]));
    const canonical = [method, path, canonicalQuery(query), names.map((n) => `${n}:${lower[n]}\n`).join(''), names.join(';'), UNSIGNED].join('\n');
    const toSign = ['AWS4-HMAC-SHA256', amzDate, sc, sha256(canonical)].join('\n');
    const signature = createHmac('sha256', signingKey(day)).update(toSign).digest('hex');
    return { ...all, authorization: `AWS4-HMAC-SHA256 Credential=${accessKey}/${sc}, SignedHeaders=${names.join(';')}, Signature=${signature}` };
  }

  /** One request; resolves with the response (its body unread) once headers arrive. */
  function send(method, key, { query = {}, headers = {}, body = null } = {}) {
    const path = pathOf(key);
    const qs = canonicalQuery(query);
    return new Promise((resolve, reject) => {
      const req = lib.request({ protocol: base.protocol, hostname, port: base.port || undefined, method, path: qs ? `${path}?${qs}` : path, headers: sign(method, path, query, headers), agent }, resolve);
      req.on('error', reject);
      if (body && typeof body.pipe === 'function') {
        body.on('error', (err) => req.destroy(err));
        body.pipe(req);
      } else req.end(body ?? undefined);
    });
  }
  const text = (res) => new Promise((resolve, reject) => {
    const chunks = [];
    res.on('data', (c) => chunks.push(c));
    res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    res.on('error', reject);
  });
  async function check(res, what) {
    if (res.statusCode < 300) return res;
    const body = await text(res).catch(() => '');
    const code = body.match(/<Code>([^<]+)<\/Code>/)?.[1];
    throw new BucketError(res.statusCode, `${what}: ${res.statusCode}${code ? ` ${code}` : ''}`);
  }

  return {
    bucket,
    /** Upload a file from disk, streamed. */
    async putFile(key, file, { type = 'application/octet-stream' } = {}) {
      const size = statSync(file).size;
      const res = await send('PUT', key, { headers: { 'content-type': type, 'content-length': size }, body: createReadStream(file, { highWaterMark: 1 << 20 }) });
      await check(res, `put ${key}`);
      res.resume();
      return { size };
    },
    /** Upload bytes held in memory (small files). */
    async putBytes(key, bytes, { type = 'application/octet-stream' } = {}) {
      const res = await send('PUT', key, { headers: { 'content-type': type, 'content-length': bytes.length }, body: bytes });
      await check(res, `put ${key}`);
      res.resume();
      return { size: bytes.length };
    },
    /** { size, type } or null when the object isn't there. */
    async head(key) {
      const res = await send('HEAD', key);
      res.resume();
      if (res.statusCode === 404) return null;
      await check(res, `head ${key}`);
      return { size: Number(res.headers['content-length']), type: res.headers['content-type'] };
    },
    /**
     * The object's response (status 200 or 206), to pipe on. `range` is a Range header value.
     * @param {string} key
     * @param {{ range?: string }} [opts]
     */
    async get(key, { range } = {}) {
      const res = await send('GET', key, { headers: range ? { range } : {} });
      if (res.statusCode === 416) return res;
      return check(res, `get ${key}`);
    },
    async del(key) {
      const res = await send('DELETE', key);
      res.resume();
      if (res.statusCode !== 404) await check(res, `delete ${key}`);
    },
    /** Every key under a prefix. */
    async list(prefix) {
      const keys = [];
      let token;
      do {
        const res = await check(await send('GET', null, { query: { 'list-type': 2, prefix, ...(token ? { 'continuation-token': token } : {}) } }), `list ${prefix}`);
        const xml = await text(res);
        for (const m of xml.matchAll(/<Key>([^<]+)<\/Key>/g)) keys.push(m[1].replace(/&amp;/g, '&'));
        token = /<IsTruncated>true<\/IsTruncated>/.test(xml) ? xml.match(/<NextContinuationToken>([^<]+)<\/NextContinuationToken>/)?.[1] : undefined;
      } while (token);
      return keys;
    },
    /**
     * A link anyone can open for `seconds`, signed now. `response` sets the
     * headers the bucket answers with: { type, disposition, cache }.
     * @param {string} key
     * @param {{ seconds?: number, response?: { type?: string, disposition?: string, cache?: string }, date?: Date }} [opts]
     */
    signedUrl(key, { seconds = 600, response = {}, date = new Date() } = {}) {
      const path = pathOf(key);
      const { day, scope: sc } = scope(date);
      const amzDate = stamp(date);
      const query = {
        'X-Amz-Algorithm': 'AWS4-HMAC-SHA256', 'X-Amz-Credential': `${accessKey}/${sc}`, 'X-Amz-Date': amzDate,
        'X-Amz-Expires': Math.max(1, Math.min(604800, Math.round(seconds))), 'X-Amz-SignedHeaders': 'host',
        ...(response.type && { 'response-content-type': response.type }),
        ...(response.disposition && { 'response-content-disposition': response.disposition }),
        ...(response.cache && { 'response-cache-control': response.cache }),
      };
      const canonical = ['GET', path, canonicalQuery(query), `host:${host}\n`, 'host', UNSIGNED].join('\n');
      const toSign = ['AWS4-HMAC-SHA256', amzDate, sc, sha256(canonical)].join('\n');
      const signature = createHmac('sha256', signingKey(day)).update(toSign).digest('hex');
      return `${base.protocol}//${host}${path}?${canonicalQuery(query)}&X-Amz-Signature=${signature}`;
    },
  };
}
