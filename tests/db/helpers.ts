import pg from "pg";

export type Aal = "aal1" | "aal2";
export type Query = (sql: string, params?: unknown[]) => Promise<pg.QueryResult>;

/** Runs a query exactly as the API would for a signed-in person, then rolls everything back. */
export async function as<T>(db: pg.Client, userId: string | null, aal: Aal, fn: (q: Query, root: Query) => Promise<T>): Promise<T> {
  const claims = JSON.stringify(userId ? { sub: userId, role: "authenticated", aal } : { role: "anon" });
  const run: Query = (sql, params) => db.query(sql, params);
  const enter = async () => {
    await db.query("select set_config('request.jwt.claims', $1, true)", [claims]);
    await db.query(`set local role ${userId ? "authenticated" : "anon"}`);
  };
  await db.query("begin");
  try {
    await enter();
    // `root` steps out to the database owner to arrange state, then steps back in.
    const root: Query = async (sql, params) => {
      const before = (await db.query("select current_setting('request.jwt.claims') c, current_user u")).rows[0]; // whoever is acting now, not whoever began
      await db.query("reset role");
      await db.query("select set_config('request.jwt.claims', '', true)");
      const result = await db.query(sql, params);
      await db.query("select set_config('request.jwt.claims', $1, true)", [before.c]);
      await db.query(`set local role ${before.u}`);
      return result;
    };
    return await fn(run, root);
  } finally {
    await db.query("rollback");
  }
}

/** Asserts a statement is refused, keeping the transaction usable. */
export async function refused(q: Query, sql: string, params?: unknown[]): Promise<string> {
  await q("savepoint s");
  try {
    await q(sql, params);
  } catch (e) {
    await q("rollback to s");
    return (e as Error).message;
  }
  throw new Error(`Expected this to be refused: ${sql}`);
}
