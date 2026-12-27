import session, { type SessionData } from "express-session";
import type { Pool, RowDataPacket } from "mysql2/promise";

export interface MySQLSessionStoreOptions {
  pool: Pool;
  tableName?: string;
  ttlMs?: number;
  cleanupIntervalMs?: number;
}

/**
 * Persistent MySQL / TiDB session store matching express-mysql-session's exact DDL:
 *
 *   CREATE TABLE `express_sessions` (
 *     `session_id` varchar(128) COLLATE utf8mb4_bin NOT NULL,
 *     `expires` int unsigned NOT NULL,
 *     `data` mediumtext COLLATE utf8mb4_bin,
 *     PRIMARY KEY (`session_id`)
 *   );
 *
 * NOTE: Intentionally does NOT run DDL automatically (migrations manage schema).
 */
export class MySQLSessionStore extends session.Store {
  private pool: Pool;
  private tableName: string;
  private ttlMs: number;
  private cleanupTimer?: NodeJS.Timeout;

  constructor(options: MySQLSessionStoreOptions) {
    super();
    this.pool = options.pool;
    this.tableName = options.tableName ?? "express_sessions";
    if (!/^[a-zA-Z0-9_]+$/.test(this.tableName)) {
      throw new Error("Invalid session table name.");
    }
    this.ttlMs = options.ttlMs ?? 7 * 24 * 60 * 60 * 1000;

    const cleanupIntervalMs = options.cleanupIntervalMs ?? 15 * 60 * 1000;
    this.cleanupTimer = setInterval(() => {
      void this.clearExpired().catch((err) => {
        console.error("[sessionStore] clearExpired error:", (err as Error)?.message);
      });
    }, cleanupIntervalMs);
    this.cleanupTimer.unref?.();
  }

  private getExpiresUnixSec(sess: SessionData): number {
    const cookieExpires = sess.cookie?.expires;
    if (cookieExpires) {
      return Math.floor(new Date(cookieExpires).getTime() / 1000);
    }
    const maxAge = sess.cookie?.maxAge ?? this.ttlMs;
    return Math.floor((Date.now() + maxAge) / 1000);
  }

  async clearExpired(): Promise<void> {
    const nowSec = Math.floor(Date.now() / 1000);
    await this.pool.query(
      `DELETE FROM \`${this.tableName}\` WHERE \`expires\` < ?`,
      [nowSec],
    );
  }

  get(
    sid: string,
    callback: (err: unknown, session?: SessionData | null) => void,
  ): void {
    const nowSec = Math.floor(Date.now() / 1000);
    this.pool
      .query<RowDataPacket[]>(
        `SELECT \`data\`, \`expires\` FROM \`${this.tableName}\` WHERE \`session_id\` = ? LIMIT 1`,
        [sid],
      )
      .then(([rows]) => {
        if (!rows || rows.length === 0) return callback(null, null);
        const row = rows[0];
        if (Number(row.expires) < nowSec) {
          void this.pool
            .query(`DELETE FROM \`${this.tableName}\` WHERE \`session_id\` = ?`, [sid])
            .catch((err) => {
              console.error("[sessionStore] expired cleanup error:", (err as Error)?.message);
            });
          return callback(null, null);
        }
        const parsed = JSON.parse(String(row.data)) as SessionData;
        return callback(null, parsed);
      })
      .catch((err) => callback(err));
  }

  set(
    sid: string,
    sess: SessionData,
    callback?: (err?: unknown) => void,
  ): void {
    const expires = this.getExpiresUnixSec(sess);
    const data = JSON.stringify(sess);
    this.pool
      .query(
        `INSERT INTO \`${this.tableName}\` (\`session_id\`, \`expires\`, \`data\`)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE \`expires\` = VALUES(\`expires\`), \`data\` = VALUES(\`data\`)`,
        [sid, expires, data],
      )
      .then(() => callback?.())
      .catch((err) => callback?.(err));
  }

  touch(
    sid: string,
    sess: SessionData,
    callback?: (err?: unknown) => void,
  ): void {
    const expires = this.getExpiresUnixSec(sess);
    this.pool
      .query(
        `UPDATE \`${this.tableName}\` SET \`expires\` = ? WHERE \`session_id\` = ?`,
        [expires, sid],
      )
      .then(() => callback?.())
      .catch((err) => callback?.(err));
  }

  destroy(sid: string, callback?: (err?: unknown) => void): void {
    this.pool
      .query(`DELETE FROM \`${this.tableName}\` WHERE \`session_id\` = ?`, [sid])
      .then(() => callback?.())
      .catch((err) => callback?.(err));
  }

  destroyAllForUser(userId: string): Promise<void> {
    // Uses safe JSON_EXTRACT check against serialized session data
    return this.pool
      .query(
        `DELETE FROM \`${this.tableName}\` WHERE JSON_UNQUOTE(JSON_EXTRACT(\`data\`, '$.userId')) = ?`,
        [userId],
      )
      .then(() => undefined);
  }

  close(): void {
    if (this.cleanupTimer) clearInterval(this.cleanupTimer);
  }
}
