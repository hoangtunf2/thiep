import { describe, it, expect } from "vitest";
import { env, exports } from "cloudflare:workers";
import { createApp } from "../../src/worker";
import { checkRateLimit } from "../../src/security/rate-limit";

const db = (env as Env).DB;
const BASE = "http://127.0.0.1:8787/api/v1";
const BOOTSTRAP_KEY = "test-bootstrap-key-0123456789";

async function call(
  method: string,
  path: string,
  body?: unknown,
  token?: string,
  extra: Record<string, string> = {},
) {
  const r = await exports.default.fetch(BASE + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...extra,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await r.text();
  let data: any = text;
  try {
    data = JSON.parse(text);
  } catch {}
  return { status: r.status, data, headers: r.headers };
}

async function setupWedding(slug: string, publish = true) {
  const email = `${slug}@example.com`;
  const password = "Password123!";
  await call(
    "POST",
    "/admin/auth/bootstrap",
    { email, password, displayName: `Studio ${slug}` },
    undefined,
    { "X-Bootstrap-Key": BOOTSTRAP_KEY },
  );
  const login = await call("POST", "/admin/auth/login", { email, password });
  const token = login.data.token as string;
  const wRes = await call(
    "POST",
    "/admin/weddings",
    { slug, title: `Wedding ${slug}`, brideName: "Minh Anh", groomName: "Hoàng Nam" },
    token,
  );
  const weddingId = wRes.data.wedding.id as string;
  const evtRes = await call(
    "POST",
    `/admin/weddings/${weddingId}/events`,
    {
      slug: "event-a",
      side: "both",
      title: "Tiệc Cưới A",
      localDatetime: "2027-06-15T11:00:00",
      timezone: "Asia/Ho_Chi_Minh",
      venue: "Trung tâm Mẫu",
    },
    token,
  );
  const eventId = evtRes.data.event.id as string;
  if (publish) {
    const pub = await call("POST", `/admin/weddings/${weddingId}/publish`, undefined, token);
    expect(pub.status).toBe(200);
  }
  return { token, weddingId, eventId };
}

function makeCsv(count: number, prefix = "Guest"): string {
  const rows = ["display_name,salutation,party_size_limit,event_slugs"];
  for (let i = 0; i < count; i++) {
    rows.push(`${prefix} ${i},Thân mời,2,event-a`);
  }
  return rows.join("\n");
}


import { submitPublicRsvp } from "../../src/domain/rsvp/service";
import { submitPublicWish } from "../../src/domain/wishes/service";
import { runLifecycleCleanup } from "../../src/security/rate-limit";
const raw=(url:string)=>url.split("/i/")[1]!;
async function imported(slug:string) {
 const s=await setupWedding(slug);
 const p="/admin/weddings/"+s.weddingId;
 const res=await call("POST",p+"/import/commit",{csv:makeCsv(1,"Round2"),idempotencyKey:"round2-seed-key"},s.token);
 expect(res.status).toBe(201);
 return {...s,p,invite:res.data.invites[0],guestToken:raw(res.data.invites[0].inviteUrl)};
}



import {recordExplicitInvitationOpen} from "../../src/domain/invitations/service";
function pauseBefore(db: D1Database, match:(sql:string)=>boolean, method:"run"|"all", pause:()=>Promise<void>): D1Database {
 return new Proxy(db,{get(target,prop,receiver){
   if(prop==="prepare")return (sql:string)=>{
     const stmt=db.prepare(sql);
     if(!match(sql))return stmt;
     return new Proxy(stmt,{get(t,p,r){
       if(p==="bind")return (...args:unknown[])=>{
         const bound=stmt.bind(...args);
         return new Proxy(bound,{get(bt,bp,br){
           if(bp===method)return async()=>{await pause();return bound[method]();};
           return Reflect.get(bt,bp,br);
         }});
       };
       return Reflect.get(t,p,r);
     }});
   };
   return Reflect.get(target,prop,receiver);
 }});
}
async function expireNaturally(s:Awaited<ReturnType<typeof imported>>){
 const deadline=Date.now()+700;
 await db.prepare("UPDATE weddings SET expires_at=? WHERE id=?").bind(new Date(deadline).toISOString(),s.weddingId).run();
 let injected=false;
 return {deadline,get injected(){return injected;},wait:async()=>{injected=true;await new Promise(r=>setTimeout(r,Math.max(0,deadline-Date.now()+60)));}};
}
it("R5 in-flight public open cannot record a view after wedding deadline",async()=>{
 const s=await imported("r5-expire-open");
 const clock=await expireNaturally(s);
 const wrapped=pauseBefore(db,sql=>sql.includes("UPDATE invitation_tokens")&&sql.includes("last_opened_at"),"run",clock.wait);
 const r=await recordExplicitInvitationOpen(wrapped,s.guestToken);
 const row=await db.prepare("SELECT last_opened_at FROM invitation_tokens WHERE id=?").bind(s.invite.inviteId).first<{last_opened_at:string|null}>();
 console.log("open after deadline",clock.injected,r.ok,Boolean(row?.last_opened_at));
 expect([clock.injected,r.ok,row?.last_opened_at]).toEqual([true,false,null]);
});
it("R5 in-flight public resolve cannot disclose guest after wedding deadline",async()=>{
 const s=await imported("r5-expire-resolve");
 const clock=await expireNaturally(s);
 const wrapped=pauseBefore(db,sql=>sql.includes("SELECT event_id, status, party_size, updated_at"),"all",clock.wait);
 const r=await createApp().request(BASE+"/public/invitation/resolve",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({token:s.guestToken})},{...env,DB:wrapped});
 const body=await r.text();
 console.log("resolve after deadline",clock.injected,r.status,body.includes("Round2 0"));
 expect([clock.injected,r.status,body.includes("Round2 0")]).toEqual([true,404,false]);
});
it("R5 in-flight admin PATCH cannot mutate expired wedding before cleanup",async()=>{
 const s=await imported("r5-expire-patch");
 const clock=await expireNaturally(s);
 const wrapped=pauseBefore(db,sql=>sql.includes("UPDATE weddings")&&sql.includes("SET title ="),"run",clock.wait);
 const r=await createApp().request(BASE+s.p,{method:"PATCH",headers:{"Content-Type":"application/json",Authorization:"Bearer "+s.token},body:JSON.stringify({title:"Synthetic Late Update"})},{...env,DB:wrapped});
 const row=await db.prepare("SELECT title FROM weddings WHERE id=?").bind(s.weddingId).first<{title:string}>();
 console.log("patch after deadline",clock.injected,r.status,row?.title);
 expect([clock.injected,r.status,row?.title]).toEqual([true,410,"Wedding r5-expire-patch"]);
});
it("R5 earlier archive-retention purge must not prevent full expiry cleanup",async()=>{
 const s=await imported("r5-archive-first");
 await db.prepare("UPDATE weddings SET status='archived', updated_at='2020-01-01T00:00:00.000Z', retention_days=7 WHERE id=?").bind(s.weddingId).run();
 const a=await runLifecycleCleanup(db,{weddingId:s.weddingId});
 expect(a.purgedArchivedWeddings).toBe(1);
 await db.prepare("UPDATE weddings SET expires_at='2020-01-02T00:00:00.000Z' WHERE id=?").bind(s.weddingId).run();
 await runLifecycleCleanup(db,{weddingId:s.weddingId});
 const row=await db.prepare("SELECT title,bride_name,published_revision_id FROM weddings WHERE id=?").bind(s.weddingId).first<{title:string; bride_name:string; published_revision_id:string|null}>();
 const events=(await db.prepare("SELECT COUNT(*) n FROM wedding_events WHERE wedding_id=?").bind(s.weddingId).first<{n:number}>())!.n;
 const revisions=(await db.prepare("SELECT COUNT(*) n FROM publication_revisions WHERE wedding_id=?").bind(s.weddingId).first<{n:number}>())!.n;
 console.log("archive-first then expires",row?.title,Boolean(row?.published_revision_id),events,revisions);
 expect([row?.title,row?.bride_name,row?.published_revision_id,events,revisions]).toEqual(["[PURGED]","[PURGED]",null,0,0]);
});
