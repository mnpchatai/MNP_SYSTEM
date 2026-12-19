// ฐานข้อมูลของโมดูล "สต็อกสินค้า" (#/stock) สำหรับ npm run pilot:harness — รัน migration จริงใน PGlite (Postgres แบบ WASM) จึงไม่มีกติกาสต็อกชุดที่สอง
//
// เปิดใช้เมื่อตั้ง STOCK_PGLITE_DIR (โฟลเดอร์ที่มี node_modules/@electric-sql/pglite อยู่นอก repo: npm i @electric-sql/pglite ในโฟลเดอร์ชั่วคราว)
//   STODO_BACKUP=<ไฟล์ .bp2>      นำเข้าให้ตั้งแต่เริ่ม (ไม่ตั้ง = เริ่มว่าง นำเข้าเองจากหน้าเว็บได้)
//   STODO_PHOTOS_DIR=<โฟลเดอร์>    โฟลเดอร์รูป + manifest.json เสิร์ฟจากเครื่องนี้โดยไม่ย่อ
// ข้อมูลอยู่ในหน่วยความจำของ process นี้: โหลดหน้าใหม่แล้วยังอยู่ ปิด harness แล้วหาย · ไฟล์จริงอยู่นอก repo เสมอ อ่านอย่างเดียว
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";

const MIGRATIONS = ["20270224010000_stk_stock_module.sql", "20270225010000_stk_manager_write.sql"];
const BUCKET = "stk-test-files";
const uuidOf = (text) => createHash("md5").update(text).digest("hex").replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");

// ส่วนของฐานจริงที่ migration พึ่ง (ย่อ): บทบาท ตารางพนักงาน โหมดทดสอบ lab-only Storage
const PRELUDE = `
  create role anon; create role authenticated;
  create schema auth; create schema private; create schema storage;
  grant usage on schema public, auth, private, storage to authenticated;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('harness.uid', true), '')::uuid $$;
  grant execute on function auth.uid() to authenticated, anon;
  create table public.departments (id uuid primary key, code text unique);
  create table public.roles (id uuid primary key, code text unique);
  create table public.employees (id uuid primary key, employee_no text, first_name text, last_name text, department_id uuid, role_id uuid, auth_user_id uuid, is_active boolean default true, is_test boolean default false);
  create table public.audit_logs (id bigint generated always as identity primary key, actor_id uuid, action text not null, entity_type text not null, entity_id text, metadata jsonb not null default '{}', created_at timestamptz not null default now());
  create table public.client_error_logs (id int); create table public.bom_items (id int); create table public.hrlv_requests (id int);
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner_id text, unique (bucket_id, name));
  alter table storage.objects enable row level security;
  grant select, insert, delete on storage.objects to authenticated;
  create function private.sandbox_persona() returns public.employees language sql stable security definer as $$ select e.* from public.employees e where e.id = nullif(current_setting('harness.persona', true), '')::uuid and e.is_test $$;
  create function private.sandbox_admin() returns public.employees language plpgsql stable security definer as $$
    declare v public.employees%rowtype; begin
      select * into v from public.employees e where e.auth_user_id = auth.uid() and not e.is_test; if v.id is null then raise exception 'NOT_AUTHORIZED'; end if; return v; end $$;
  create function private.employee_role_code(p uuid) returns text language sql stable security definer as $$ select r.code from public.employees e join public.roles r on r.id = e.role_id where e.id = p $$;
  create function private.is_lab_only_caller() returns boolean language sql stable as $$ select false $$;
  create function private.lab_only_block() returns void language sql stable as $$ select null::void $$;
  create function private.lab_only_guard_table(p regclass) returns void language plpgsql as $$ begin execute format('alter table %s enable row level security', p); end $$;
  create function private.sandbox_unguarded_tables() returns text[] language sql stable as $$ select array['client_error_logs','bom_items','hrlv_requests'] $$;
  insert into public.roles select md5('role:' || c)::uuid, c from unnest(array['admin','staff','department_manager','assistant_department_manager','general_manager','factory_manager','assistant_factory_manager']) c;
  insert into public.employees (id, employee_no, first_name, last_name, role_id, auth_user_id) values (md5('harness-admin')::uuid, 'ADMIN', 'ผู้ดูแล', 'ทดลอง', md5('role:admin')::uuid, md5('harness-auth')::uuid);
`;

export async function createStockBackend({ root, env = process.env, log = console.log }) {
  if (!env.STOCK_PGLITE_DIR) return null;
  const fromDir = createRequire(join(env.STOCK_PGLITE_DIR, "package.json"));
  const { PGlite } = await import(pathToFileURL(fromDir.resolve("@electric-sql/pglite")).href);
  const db = new PGlite();
  await db.exec(PRELUDE);
  for (const name of MIGRATIONS) await db.exec(await readFile(join(root, "supabase", "migrations", name), "utf8"));
  const signatures = new Map((await db.query(`
    select p.proname as name, p.proargnames as names, array(select format_type(t, null) from unnest(p.proargtypes::oid[]) with ordinality x(t, o) order by o) as types
    from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'app\\_stk\\_%' or p.proname = 'app_sandbox_purge_stk')`)).rows.map((row) => [row.name, row]));
  const files = new Map(); // path ในบัคเก็ต → { data } หรือ { file } ของรูปจริงในเครื่อง

  // บัญชีทดสอบที่หน้า harness เลือกอยู่ ({ id, employee_no, first_name, last_name, role, department })
  async function ensurePersona(tx, persona) {
    const dept = String(persona?.department?.code ?? "NONE");
    const role = String(persona?.role?.code ?? "staff");
    const id = uuidOf(`persona:${persona?.id ?? "none"}`);
    await tx.query("insert into public.departments (id, code) values ($1, $2) on conflict do nothing", [uuidOf(`dept:${dept}`), dept]);
    await tx.query("insert into public.roles (id, code) values ($1, $2) on conflict do nothing", [uuidOf(`role:${role}`), role]);
    await tx.query(`insert into public.employees (id, employee_no, first_name, last_name, department_id, role_id, is_test)
      values ($1, $2, $3, $4, (select d.id from public.departments d where d.code = $5), (select r.id from public.roles r where r.code = $6), true)
      on conflict (id) do update set department_id = excluded.department_id, role_id = excluded.role_id, first_name = excluded.first_name, last_name = excluded.last_name`,
    [id, String(persona?.employee_no ?? ""), String(persona?.first_name ?? ""), String(persona?.last_name ?? ""), dept, role]);
    return id;
  }
  // ทุกคำสั่งรันด้วย role authenticated เหมือน PostgREST: สิทธิ์เรียกฟังก์ชันและ policy ของ Storage ถูกใช้จริง
  async function asUser(persona, work) {
    return db.transaction(async (tx) => {
      const id = await ensurePersona(tx, persona);
      await tx.query("select set_config('harness.persona', $1, true), set_config('harness.uid', $2, true)", [id, uuidOf("harness-auth")]);
      await tx.exec("set local role authenticated");
      return work(tx);
    });
  }
  async function rpc(name, args = {}, persona = null) {
    const signature = signatures.get(name);
    if (!signature) return { data: null, error: { code: "PGRST202", message: `Could not find the function public.${name}` } };
    const names = Object.keys(args ?? {}).filter((key) => args[key] !== undefined);
    const unknown = names.find((key) => !(signature.names ?? []).includes(key));
    if (unknown) return { data: null, error: { code: "PGRST202", message: `Could not find the parameter ${unknown} of public.${name}` } };
    const values = names.map((key) => (signature.types[signature.names.indexOf(key)] === "jsonb" && args[key] !== null ? JSON.stringify(args[key]) : args[key]));
    const call = names.map((key, index) => `${key} => $${index + 1}::${signature.types[signature.names.indexOf(key)]}`).join(", ");
    try {
      const { rows } = await asUser(persona, (tx) => tx.query(`select public.${name}(${call}) as data`, values));
      return { data: rows[0].data, error: null };
    } catch (error) {
      return { data: null, error: { code: error.code ?? "P0001", message: error.message, details: error.detail ?? null, hint: error.hint ?? null } };
    }
  }

  const seeder = { id: "harness-seed", employee_no: "SBX-WH-STAFF", first_name: "ผู้นำเข้า", last_name: "ทดลอง", role: { code: "staff" }, department: { code: "WH" } };
  async function seedPhotos(dir, source) {
    let manifest;
    try { manifest = JSON.parse(await readFile(join(dir, "manifest.json"), "utf8")); } catch { log("Pilot harness: stock photos skipped (manifest.json not found)"); return; }
    let count = 0;
    for (const item of manifest) {
      if (item.error || !item.file) continue;
      const file = join(dir, basename(item.file));
      let hash;
      try { hash = createHash("sha256").update(await readFile(file)).digest("hex"); } catch { continue; }
      for (const link of item.goods ?? []) {
        const cloudId = source.cloudIdOf(link.goods_id);
        if (!cloudId) continue;
        const goods = uuidOf(`stodo:goods:${cloudId}`);
        const id = uuidOf(`photo:${goods}:${hash}`);
        const paths = [`${goods}/${id}.jpg`, `${goods}/${id}_t.jpg`];
        for (const path of paths) files.set(path, { file });
        await db.query("insert into storage.objects (bucket_id, name) select $1, unnest($2::text[]) on conflict do nothing", [BUCKET, paths]);
        const { data } = await rpc("app_stk_photo_add", { p_id: id, p_goods_id: goods, p_path: paths[0], p_thumb_path: paths[1], p_is_main: Boolean(link.main), p_content_hash: hash }, seeder);
        if (data && !data.duplicate) count += 1;
      }
    }
    log(`Pilot harness: stock photos ${count} from ${dir}`);
  }
  async function seed() {
    if (!env.STODO_BACKUP) return;
    const requireModule = createRequire(import.meta.url);
    const bytes = await readFile(env.STODO_BACKUP);
    const tables = requireModule("../modules/stock-sqlite.js").readTables(bytes);
    const backupDate = /\d{4}-\d{2}-\d{2}/.exec(basename(env.STODO_BACKUP))?.[0];
    const payload = requireModule("../modules/stock-import.js").buildPayload(tables, { fileName: basename(env.STODO_BACKUP), backupDate });
    const started = Date.now();
    const { data, error } = await rpc("app_stk_import_stodo", { p_payload: payload }, seeder);
    if (error) throw new Error(`stock import failed: ${error.message} ${error.details ?? ""}`);
    log(`Pilot harness: stock import ${JSON.stringify(data.totals)} adjustments ${JSON.stringify(data.adjustments)} in ${Date.now() - started} ms`);
    if (env.STODO_PHOTOS_DIR) {
      const cloudIds = new Map(tables.tovars.map((row) => [Number(row._id), row.cloud_id]));
      await seedPhotos(env.STODO_PHOTOS_DIR, { cloudIdOf: (id) => cloudIds.get(Number(id)) });
    }
  }
  await seed();

  const readBody = async (request) => { const chunks = []; for await (const chunk of request) chunks.push(chunk); return Buffer.concat(chunks); };
  const send = (response, status, type, body) => { response.writeHead(status, { "content-type": type, "cache-control": "no-store" }); response.end(body); };
  // true = ตอบแล้ว · รับเฉพาะหน้าเว็บของ harness เอง (เช็ก origin กันหน้าอื่นในเครื่องยิงมา)
  async function handle(request, response, url) {
    if (!url.pathname.startsWith("/harness-stock/")) return false;
    const origin = request.headers.origin;
    if (origin && origin !== `http://${request.headers.host}`) { send(response, 403, "text/plain", "forbidden"); return true; }
    const path = decodeURIComponent(url.pathname.slice("/harness-stock/".length));
    if (path === "rpc" && request.method === "POST") {
      const { name, args, persona } = JSON.parse((await readBody(request)).toString("utf8"));
      send(response, 200, "application/json; charset=utf-8", JSON.stringify(await rpc(name, args, persona)));
      return true;
    }
    if (path === "remove" && request.method === "POST") {
      const { paths, persona } = JSON.parse((await readBody(request)).toString("utf8"));
      const { rows } = await asUser(persona, (tx) => tx.query("delete from storage.objects where bucket_id = $1 and name = any($2::text[]) returning name", [BUCKET, paths]));
      for (const row of rows) files.delete(row.name);
      send(response, 200, "application/json; charset=utf-8", JSON.stringify({ data: rows, error: null }));
      return true;
    }
    if (path.startsWith("file/")) {
      const name = path.slice("file/".length);
      if (request.method === "PUT") {
        const data = await readBody(request);
        try {
          const persona = JSON.parse(decodeURIComponent(request.headers["x-harness-persona"] ?? "null"));
          await asUser(persona, (tx) => tx.query("insert into storage.objects (bucket_id, name, owner_id) values ($1, $2, (select auth.uid())::text)", [BUCKET, name]));
          files.set(name, { data });
          send(response, 200, "application/json; charset=utf-8", JSON.stringify({ data: { path: name }, error: null }));
        } catch (error) {
          send(response, 200, "application/json; charset=utf-8", JSON.stringify({ data: null, error: { message: error.message } }));
        }
        return true;
      }
      const item = files.get(name);
      if (!item) { send(response, 404, "text/plain", "not found"); return true; }
      send(response, 200, "image/jpeg", item.data ?? (await readFile(item.file)));
      return true;
    }
    send(response, 404, "text/plain", "not found");
    return true;
  }
  return { handle, rpc, db };
}

// ส่วนฝั่งหน้าเว็บ: ต่อ app_stk_* และบัคเก็ตรูปของ sb จำลองเข้ากับ backend ข้างบน (โหลดหลัง stub ของ app.js)
export const STOCK_CLIENT_SCRIPT = `
  (function connectHarnessStock() {
    const post = (path, body) => fetch("/harness-stock/" + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((response) => response.json());
    const persona = () => { const e = state.employee || {}; return { id: e.id, employee_no: e.employee_no, first_name: e.first_name, last_name: e.last_name, role: { code: e.role && e.role.code }, department: { code: e.department && e.department.code } }; };
    const baseRpc = sb.rpc;
    sb.rpc = (name, args) => (/^app_stk_|^app_sandbox_purge_stk$/.test(name) ? post("rpc", { name, args: args || {}, persona: persona() }) : baseRpc(name, args));
    const link = (path) => "/harness-stock/file/" + path.split("/").map(encodeURIComponent).join("/");
    const bucket = {
      upload: (path, file) => fetch(link(path), { method: "PUT", headers: { "x-harness-persona": encodeURIComponent(JSON.stringify(persona())) }, body: file }).then((response) => response.json()),
      remove: (paths) => post("remove", { paths, persona: persona() }),
      createSignedUrls: async (paths) => ({ data: paths.map((path) => ({ path, signedUrl: link(path), error: null })), error: null }),
      createSignedUrl: async (path) => ({ data: { signedUrl: link(path) }, error: null }),
    };
    const baseStorage = sb.storage;
    sb.storage = { from: (name) => (name === "${BUCKET}" ? bucket : baseStorage && baseStorage.from(name)) };
  })();
`;
