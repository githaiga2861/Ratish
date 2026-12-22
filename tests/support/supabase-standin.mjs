// TEST ONLY. A small stand-in for the Supabase API, for machines without Docker.
// It covers just the calls this app makes. Data requests run on real Postgres as the real `authenticated` role with
// the caller's claims, so row-level security is genuinely exercised. Sign-in is imitated: use `supabase start`
// to test against the real Supabase Auth before release.
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import pg from "pg";
import QRCode from "qrcode";

pg.types.setTypeParser(20, Number);
pg.types.setTypeParser(1700, Number);
pg.types.setTypeParser(1082, (v) => v);
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const base32 = (buf) => [...buf].map((b) => b.toString(2).padStart(8, "0")).join("").match(/.{5}/g).map((b) => B32[parseInt(b, 2)]).join("");
export function totp(secret, at = Date.now()) {
  const bits = [...secret].map((c) => B32.indexOf(c).toString(2).padStart(5, "0")).join("");
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30000)));
  const h = createHmac("sha1", key).update(counter).digest();
  const o = h[19] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, "0");
}

export const SERVICE_KEY = "local-service-key";

export async function startStandin(databaseUrl, port) {
  const pool = new pg.Pool({ connectionString: databaseUrl });
  const secret = randomBytes(32);
  const refresh = new Map();
  const live = new Set();
  const b64 = (o) => Buffer.from(typeof o === "string" ? o : JSON.stringify(o)).toString("base64url");
  const sign = (body) => createHmac("sha256", secret).update(body).digest();
  const verify = (token) => {
    const [h, p, s] = (token ?? "").split(".");
    if (!s) return null;
    const mac = Buffer.from(s, "base64url"), want = sign(`${h}.${p}`);
    if (mac.length !== want.length || !timingSafeEqual(mac, want)) return null;
    const claims = JSON.parse(Buffer.from(p, "base64url").toString());
    return claims.exp > Date.now() / 1000 && live.has(claims.session_id) ? claims : null;
  };
  const one = async (sql, params) => (await pool.query(sql, params)).rows[0];
  const userJson = async (id) => {
    const u = await one("select id, aud, role, email, email_confirmed_at, raw_user_meta_data user_metadata, created_at from auth.users where id=$1", [id]);
    u.factors = (await pool.query("select id, friendly_name, factor_type, status, created_at, updated_at from auth.mfa_factors where user_id=$1", [id])).rows;
    return u;
  };
  const session = async (id, aal, sid = randomUUID()) => {
    live.add(sid);
    const now = Math.floor(Date.now() / 1000);
    const body = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: id, role: "authenticated", aud: "authenticated", aal, session_id: sid, iat: now, exp: now + 900, amr: [{ method: "password", timestamp: now }] })}`;
    const refresh_token = randomBytes(12).toString("hex");
    refresh.set(refresh_token, { id, aal, sid });
    return { access_token: `${body}.${sign(body).toString("base64url")}`, token_type: "bearer", expires_in: 900, expires_at: now + 900, refresh_token, user: await userJson(id) };
  };
  const fail = (status, code, message) => Object.assign(new Error(message), { status, body: { code: status, error_code: code, msg: message } });

  // Real emails need the real service, so the link is printed instead.
  const announce = (to, link) => console.log(`[email] Confirm the account: ${to}&token_hash=${link}&type=email`);

  async function auth(path, method, body, claims, query) {
    if (path === "/token" && query.get("grant_type") === "password") {
      const u = await one("select id, encrypted_password = extensions.crypt($2, encrypted_password) valid from auth.users where email=lower($1)", [body.email, body.password]);
      if (!u) throw fail(400, "invalid_credentials", "Invalid login credentials");
      const d = (await one("select app.hook_password_verification($1) d", [{ user_id: u.id, valid: u.valid }])).d;
      if (d.decision === "reject") throw fail(400, "hook_reject", d.message);
      if (!u.valid) throw fail(400, "invalid_credentials", "Invalid login credentials");
      return session(u.id, "aal1");
    }
    if (path === "/token") {
      const r = refresh.get(body.refresh_token);
      if (!r || !live.has(r.sid)) throw fail(400, "refresh_token_not_found", "Invalid Refresh Token");
      refresh.delete(body.refresh_token);
      return session(r.id, r.aal, r.sid);
    }
    if (path === "/recover") return {};
    if (path === "/signup") {
      const known = await one("select id from auth.users where email=lower($1)", [body.email]);
      const id = known?.id ?? randomUUID(), link = randomBytes(16).toString("hex");
      if (!known) {
        await pool.query(`insert into auth.users (id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,confirmation_token)
          values ($1,'authenticated','authenticated',lower($2),extensions.crypt($3,extensions.gen_salt('bf')),'{}',$4,now(),now(),$5)`, [id, body.email, body.password, body.data ?? {}, link]);
        announce(query.get("redirect_to"), link);
      }
      return { id, aud: "authenticated", role: "authenticated", email: body.email, user_metadata: body.data, created_at: new Date().toISOString() };
    }
    if (path === "/resend") {
      const u = await one("select confirmation_token t from auth.users where email=lower($1) and email_confirmed_at is null", [body.email]);
      if (u) announce(query.get("redirect_to"), u.t);
      return {};
    }
    if (path === "/verify") {
      const u = await one("update auth.users set email_confirmed_at=now(), confirmation_token='' where confirmation_token=$1 and confirmation_token<>'' returning id", [body.token_hash]);
      if (!u) throw fail(403, "otp_expired", "Email link is invalid or has expired");
      return session(u.id, "aal1");
    }
    if (!claims) throw fail(401, "bad_jwt", "Invalid token");
    if (path === "/user" && method === "GET") return userJson(claims.sub);
    if (path === "/user") {
      await pool.query("update auth.users set encrypted_password=extensions.crypt($2, extensions.gen_salt('bf')) where id=$1", [claims.sub, body.password]);
      return userJson(claims.sub);
    }
    if (path === "/logout") { if (query.get("scope") !== "others") live.delete(claims.session_id); return null; }
    if (path === "/factors" && method === "POST") {
      const id = randomUUID(), key = base32(randomBytes(20));
      await pool.query("insert into auth.mfa_factors (id,user_id,friendly_name,factor_type,status,secret) values ($1,$2,$3,'totp','unverified',$4)", [id, claims.sub, body.friendly_name, key]);
      const uri = `otpauth://totp/CareSync?secret=${key}&issuer=CareSync`;
      return { id, type: "totp", friendly_name: body.friendly_name, totp: { qr_code: await QRCode.toString(uri, { type: "svg" }), secret: key, uri } };
    }
    const m = path.match(/^\/factors\/([0-9a-f-]+)(?:\/(challenge|verify))?$/);
    const factor = m && (await one("select * from auth.mfa_factors where id=$1 and user_id=$2", [m[1], claims.sub]));
    if (!factor) throw fail(404, "mfa_factor_not_found", "Factor not found");
    if (method === "DELETE") { await pool.query("delete from auth.mfa_factors where id=$1", [factor.id]); return { id: factor.id }; }
    if (m[2] === "challenge") return { id: randomUUID(), type: "totp", expires_at: Math.floor(Date.now() / 1000) + 300 };
    if (![0, -30000, 30000].some((d) => totp(factor.secret, Date.now() + d) === body.code)) throw fail(422, "mfa_verification_failed", "Invalid TOTP code entered");
    await pool.query("update auth.mfa_factors set status='verified' where id=$1", [factor.id]);
    return session(claims.sub, "aal2", claims.session_id);
  }

  const ident = (s) => { if (!/^[a-z_][a-z0-9_]*$/.test(s)) throw new Error(`Unsupported identifier ${s}`); return `"${s}"`; };
  async function rest(path, method, body, claims, query, headers) {
    const params = [];
    const p = (v) => `$${params.push(v && typeof v === "object" && (!Array.isArray(v) || typeof v[0] === "object") ? JSON.stringify(v) : v)}`;
    const where = () => {
      const parts = [];
      for (const [k, v] of query) {
        if (["select", "order", "limit", "columns"].includes(k)) continue;
        const [, op, val] = v.match(/^(eq|neq|lt|lte|gt|gte|is)\.(.*)$/) ?? [];
        if (!op || (op === "is" && val !== "null")) throw new Error(`Unsupported filter ${k}=${v}`);
        parts.push(op === "is" ? `${ident(k)} is null` : `${ident(k)} ${{ eq: "=", neq: "<>", lt: "<", lte: "<=", gt: ">", gte: ">=" }[op]} ${p(val)}`);
      }
      return parts.length ? ` where ${parts.join(" and ")}` : "";
    };
    const cols = () => (query.get("select") ?? "*").split(",").map((c) => (c.trim() === "*" ? "*" : ident(c.trim()))).join(",");
    let sql;
    if (path.startsWith("/rpc/")) sql = `select * from public.${ident(path.slice(5))}(${Object.entries(body ?? {}).map(([k, v]) => `${ident(k)} => ${p(v)}`).join(",")})`;
    else {
      const table = `public.${ident(path.slice(1))}`;
      if (method === "GET") {
        sql = `select ${cols()} from ${table}${where()}`;
        const [col, dir] = (query.get("order") ?? "").split(".");
        if (col) sql += ` order by ${ident(col)} ${dir === "desc" ? "desc" : "asc"}`;
        if (query.get("limit")) sql += ` limit ${Number(query.get("limit"))}`;
      } else if (method === "POST") {
        const rows = [body].flat(), keys = Object.keys(rows[0]);
        sql = `insert into ${table} (${keys.map(ident).join(",")}) values ${rows.map((r) => `(${keys.map((k) => p(r[k])).join(",")})`).join(",")}`;
      } else if (method === "PATCH") sql = `update ${table} set ${Object.entries(body).map(([k, v]) => `${ident(k)}=${p(v)}`).join(",")}${where()}`;
      else if (method === "DELETE" && where().length) { params.length = 0; sql = `delete from ${table}${where()}`; }
      else throw new Error(`Unsupported method ${method}`);
      if (method !== "GET" && query.get("select")) sql += ` returning ${cols()}`;
    }
    const role = headers.authorization === `Bearer ${SERVICE_KEY}` ? "service_role" : claims ? "authenticated" : "anon";
    const c = await pool.connect();
    try {
      await c.query("begin");
      await c.query("select set_config('request.jwt.claims',$1,true), set_config('request.headers',$2,true)", [JSON.stringify(claims ?? { role }), JSON.stringify(headers)]);
      await c.query(`set local role ${role}`);
      const rows = (await c.query(sql, params)).rows;
      let single = null;
      if (path.startsWith("/rpc/")) {
        // Like PostgREST: a function that returns one value sends that value alone, not a list of rows.
        await c.query("reset role");
        single = (await c.query("select not proretset one, prorettype='void'::regtype none, typtype='c' or proargmodes is not null row from pg_proc join pg_type t on t.oid=prorettype where proname=$1 and pronamespace='public'::regnamespace", [path.slice(5)])).rows[0];
      }
      await c.query("commit");
      if (single?.none) return null;
      if (single?.one && !single.row) return Object.values(rows[0])[0];
      if (!/pgrst\.object/.test(headers.accept ?? "")) return rows;
      if (rows.length !== 1) throw Object.assign(new Error("not one row"), { status: 406, body: { code: "PGRST116", message: "Expected one row" } });
      return rows[0];
    } catch (e) {
      await c.query("rollback");
      if (e.body || !e.code) throw e;
      throw Object.assign(e, { status: e.code === "42501" ? 403 : 400, body: { code: e.code, message: e.message, details: null, hint: null } });
    } finally { c.release(); }
  }

  const mail = []; // stands in for the email service during browser tests
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    const chunks = [];
    for await (const ch of req) chunks.push(ch);
    try {
      if (url.pathname === "/auth/v1/health" || url.pathname === "/rest/v1/") return void res.writeHead(200).end("{}");
      const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : null;
      const json = (x) => void res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(x));
      if (url.pathname === "/__mail") return req.method === "POST" ? (mail.push(body), json({ id: "1" })) : json(mail);
      if (/^\/__paddle\/customers\/[^/]+\/portal-sessions$/.test(url.pathname)) return json({ data: { urls: { general: { overview: `https://customer-portal.paddle.com/${body.subscription_ids[0]}` } } } });
      const claims = verify(req.headers.authorization?.replace("Bearer ", ""));
      const area = url.pathname.startsWith("/auth/v1") ? auth : rest;
      const out = await area(url.pathname.replace(/^\/(auth|rest)\/v1/, ""), req.method, body, claims, url.searchParams, req.headers);
      res.writeHead(out === null ? 204 : 200, { "content-type": "application/json" }).end(out === null ? undefined : JSON.stringify(out));
    } catch (e) {
      if (!e.status) console.error("[stand-in]", req.method, req.url, e.message);
      res.writeHead(e.status ?? 500, { "content-type": "application/json" }).end(JSON.stringify(e.body ?? { message: e.message }));
    }
  });
  await new Promise((r) => server.listen(port, "127.0.0.1", r));
  return { pool, close: async () => { server.closeAllConnections(); server.close(); await pool.end(); } };
}
