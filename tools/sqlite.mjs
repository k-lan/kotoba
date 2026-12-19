import { DatabaseSync } from "node:sqlite";

export function database(path = ":memory:") {
  const sql = new DatabaseSync(path);
  return {
    sql,
    prepare(query) {
      const statement = sql.prepare(query);
      let args = [];
      return {
        bind(...values) { args = values; return this; },
        first(key) { const row = statement.get(...args); return key ? row?.[key] : row; },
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
