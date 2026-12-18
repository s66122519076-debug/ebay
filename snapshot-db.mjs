// Optional server-side cache for a configured persistent volume. The Free
// Render plan leaves PRODUCT_FINDER_DB_PATH unset and uses memory as before.
export async function openSnapshotDb(path, {now=Date.now}={}) {
  if (!path) return null;
  const {DatabaseSync}=await import('node:sqlite');
  const db=new DatabaseSync(path);
  db.exec('PRAGMA busy_timeout=3000; PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS search_cache (cache_key TEXT PRIMARY KEY, body TEXT NOT NULL, fetched_at INTEGER NOT NULL, expires INTEGER NOT NULL)');
  const select=db.prepare('SELECT body,fetched_at,expires FROM search_cache WHERE cache_key=? AND expires>?');
  const prune=db.prepare('DELETE FROM search_cache WHERE expires<=?');
  const insert=db.prepare('INSERT INTO search_cache VALUES (?,?,?,?) ON CONFLICT(cache_key) DO UPDATE SET body=excluded.body,fetched_at=excluded.fetched_at,expires=excluded.expires');
  const trim=db.prepare('DELETE FROM search_cache WHERE cache_key IN (SELECT cache_key FROM search_cache ORDER BY fetched_at DESC LIMIT -1 OFFSET 300)');
  return {
    get(key){const time=now();prune.run(time);const row=select.get(key,time);return row?{body:row.body,fetchedAt:row.fetched_at,expires:row.expires}:null;},
    put(key,body,ttl){if(!key||!ttl||Buffer.byteLength(body)>750000)return;const time=now();prune.run(time);insert.run(key,body,time,time+ttl);trim.run();},
    close(){db.close();},
  };
}
