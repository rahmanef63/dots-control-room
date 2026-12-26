import { DatabaseSync } from 'node:sqlite';
import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import { openSync, closeSync, fsyncSync, writeFileSync, readFileSync, renameSync,
  lstatSync, realpathSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

export const digest = value => createHash('sha256').update(JSON.stringify(value,
  (_, x) => x && typeof x === 'object' && !Array.isArray(x)
    ? Object.fromEntries(Object.keys(x).sort().map(k => [k, x[k]])) : x)).digest('hex');
export class Fault extends Error {
  constructor(code) { super(code); this.code = code; }
}
export function check(ok, code = 'INVALID') { if (!ok) throw new Fault(code); }
export function sanitized(e) { return e instanceof Fault ? e : new Fault('INTEGRATION_FAILURE'); }

// The host supplies a secret from its protected key store and a dedicated local directory.
// A separate per-run SQLite transaction is an OS-released process lock. Each checkpoint
// commits independently, including intent BEFORE any network or dispatch side effect.
export function journal(dir, key, scope) {
  check(Buffer.isBuffer(key) && key.length === 32 && /^[\da-f]{64}$/.test(scope), 'STORE_SETUP');
  function privatePath(path, directory) {
    const s = lstatSync(path);
    check((directory ? s.isDirectory() : s.isFile() && s.nlink === 1) &&
      s.uid === process.getuid() && (s.mode & 0o077) === 0, 'STORE_PERMISSIONS');
  }
  check(realpathSync(dir) === resolve(dir), 'STORE_PATH');
  privatePath(dir, true);
  const data = join(dir, scope + '.sealed'), lock = join(dir, scope + '.lock');
  const aad = Buffer.from('native-v1:' + scope);
  function read() {
    if (!existsSync(data)) return null;
    privatePath(data, false);
    try {
      const bytes = readFileSync(data);
      const c = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
      c.setAAD(aad);
      c.setAuthTag(bytes.subarray(12, 28));
      return JSON.parse(Buffer.concat([c.update(bytes.subarray(28)), c.final()]));
    } catch { throw new Fault('STORE_INTEGRITY'); }
  }
  function save(value) {
    const nonce = randomBytes(12), c = createCipheriv('aes-256-gcm', key, nonce);
    c.setAAD(aad);
    const bytes = Buffer.concat([c.update(JSON.stringify(value)), c.final()]);
    const tmp = data + '.' + randomUUID();
    const f = openSync(tmp, 'wx', 0o600);
    try { writeFileSync(f, Buffer.concat([nonce, c.getAuthTag(), bytes])); fsyncSync(f); }
    finally { closeSync(f); }
    renameSync(tmp, data);
    const d = openSync(dir, 'r');
    try { fsyncSync(d); } finally { closeSync(d); }
  }
  return async function locked(fn) {
    try {
      privatePath(dir, true);
      try { closeSync(openSync(lock, 'wx', 0o600)); }
      catch (e) { if (e.code !== 'EEXIST') throw e; }
      privatePath(lock, false);
      const db = new DatabaseSync(lock, { timeout: 0 });
      try {
        const deadline = Date.now() + 1500;
        for (;;) {
          try { db.exec('BEGIN IMMEDIATE'); break; }
          catch (e) {
            if (e.errcode !== 5 || Date.now() > deadline) throw new Fault('BUSY');
            await wait(15);
          }
        }
        return await fn(read(), save);
      } finally { db.close(); }
    } catch (e) { throw sanitized(e); }
  };
}
