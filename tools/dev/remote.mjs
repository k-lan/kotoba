export function previewStorage(home, key) {
  async function send(body, query = "", missing = false) {
    const headers = { Authorization: "Bearer " + (key || "preview") };
    const response = await fetch(home + "/preview/data" + query, { method: "POST", headers, body, redirect: "error", signal: AbortSignal.timeout(15000) });
    if (!response.ok && !(missing && response.status === 404)) throw new Error("the Preview answered " + response.status);
    return response;
  }
  const query = async statements => (await send(JSON.stringify(statements.map(({ sql, args }) => ({ sql, args }))))).json();
  const prepare = (sql, args = []) => ({
    sql,
    args,
    bind: (...values) => prepare(sql, values),
    all: async () => (await query([{ sql, args }]))[0],
    run: async () => (await query([{ sql, args }]))[0],
    async first(column) {
      const row = (await query([{ sql, args }]))[0].results[0];
      return row === undefined ? null : column ? row[column] : row;
    },
  });
  const file = (action, key, more = {}) => "?" + new URLSearchParams({ action, key, ...more });
  return {
    DB: { prepare, batch: query },
    MEDIA: {
      put: (name, bytes) => send(bytes, file("put", name)),
      delete: name => send(null, file("delete", name)),
      async get(name, { range }) {
        const response = await send(null, file("get", name, range), true);
        return response.status === 404 ? null : { body: response.body };
      },
    },
  };
}
