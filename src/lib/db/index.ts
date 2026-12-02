/**
 * 数据访问层占位。
 *
 * 目前只定义契约，不引入任何具体数据库驱动或 ORM。
 * 确定数据库类型（PostgreSQL / MySQL / MongoDB 等）后：
 *   1. 安装对应依赖；
 *   2. 在 initDb() 中创建连接池并实现 Database 接口；
 *   3. 在应用启动时调用 initDb()（例如 instrumentation.ts）。
 */

export interface Database {
  query<T>(sql: string, params?: unknown[]): Promise<T[]>;
  close(): Promise<void>;
}

let instance: Database | null = null;

export function initDb(db: Database): void {
  instance = db;
}

export function getDb(): Database {
  if (!instance) {
    throw new Error('数据库尚未接入：请在 src/lib/db/index.ts 中实现并初始化 Database。');
  }
  return instance;
}
