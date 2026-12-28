import { DatabaseSync } from "node:sqlite";

export function memoryD1() {
  const sql = new DatabaseSync(":memory:");
  return {
    sql,
    prepare(query) {
      const statement = sql.prepare(query);
      let args = [];
      return {
        bind(...values) { args = values; return this; },
        first(key) { const row = statement.get(...args) ?? null; return key && row ? row[key] : row; },
        all() { return {results:statement.all(...args)}; },
        run() { return statement.columns().length ? this.all() : {meta:statement.run(...args)}; },
      };
    },
    batch(statements) {
      sql.exec("BEGIN");
      try {
        const results = statements.map(s => s.run());
        sql.exec("COMMIT");
        return results;
      } catch (error) {
        sql.exec("ROLLBACK");
        throw error;
      }
    },
  };
}
