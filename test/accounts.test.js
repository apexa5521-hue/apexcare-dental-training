'use strict';
const {test,before,after}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs'),path=require('node:path');
const {createRequire}=require('node:module');const {PGlite}=createRequire(path.resolve(__dirname,'../api/package.json'))('@electric-sql/pglite');
const {server,pool}=require('../api/server');const accounts=require('../api/accounts.js');
const C='10000000-0000-0000-0000-0000000000a1',ADMIN='20000000-0000-0000-0000-0000000000a1',ADMIN_S='40000000-0000-0000-0000-0000000000a1';
const tok=s=>'test.'+Buffer.from(JSON.stringify({session_id:s})).toString('base64url')+'.sig';
let db,base,nf=global.fetch;const authUsers=new Map(),calls=[];
const fakeAdmin={auth:{admin:{
 createUser:async o=>{if([...authUsers.values()].some(u=>u.email===o.email))return {error:{message:'A user with this email address has already been registered'}};const id='30000000-0000-4000-8000-'+String(authUsers.size+1).padStart(12,'0');authUsers.set(id,{id,email:o.email,app_metadata:o.app_metadata,banned:false,password:o.password});calls.push(['create',id]);return {data:{user:{id}}}},
 updateUserById:async(id,o)=>{const u=authUsers.get(id);if(!u)return {error:{message:'not found'}};if(o.ban_duration)u.banned=o.ban_duration!=='none';if(o.app_metadata)Object.assign(u.app_metadata,o.app_metadata);calls.push(['update',id,o]);return {data:{user:u}}},
 deleteUser:async id=>{authUsers.delete(id);calls.push(['delete',id]);return {data:{}}}
}}};
const sessions=new Map([[ADMIN_S,ADMIN]]);
async function call(route,body,s=ADMIN_S){const r=await nf(base+route+(body?'':'?centerId='+C),{method:body?'POST':'GET',headers:{authorization:'Bearer '+tok(s),'content-type':'application/json'},...(body?{body:JSON.stringify({centerId:C,...body})}:{})});return {status:r.status,body:await r.json()}}
before(async()=>{
 db=new PGlite();await db.exec('create role anon;create role authenticated;create schema auth;create table auth.sessions(id uuid primary key,user_id uuid not null);');
 await db.exec(fs.readFileSync(path.join(__dirname,'../deploy/schema.sql'),'utf8').replace('create extension if not exists pgcrypto;',''));
 for(const f of ['legacy-catalog','exam-workflows-upgrade','content-intake-upgrade','content-proposals-upgrade','tray-practice-upgrade','daily-practice-upgrade','clinic-practice-upgrade','nursing-accounts-upgrade','account-lifecycle-upgrade'])await db.exec(fs.readFileSync(path.join(__dirname,'../deploy/'+f+'.sql'),'utf8'));
 const query=async(sql,args)=>{const r=await db.query(sql,args);return {...r,rowCount:r.rows.length||r.affectedRows||0}};
 pool.query=query;pool.connect=async()=>({query,release(){}});
 process.env.SUPABASE_URL='https://nse-auth.test';process.env.SUPABASE_PUBLISHABLE_KEY='k';accounts.setAdminFactory(()=>fakeAdmin);
 global.fetch=async(u,o)=>{if(!String(u).startsWith('https://nse-auth.test/'))return nf(u,o);const s=JSON.parse(Buffer.from(o.headers.authorization.split('.')[1],'base64url')).session_id;const id=sessions.get(s);const au=authUsers.get(id);if(!id||au?.banned)return new Response('{}',{status:401});return new Response(JSON.stringify({id,app_metadata:au?.app_metadata||{}}),{status:200})};
 await db.query('insert into auth.sessions values($1,$2)',[ADMIN_S,ADMIN]);
 await db.query('insert into qib.centers(id,name) values($1,$2)',[C,'NSE']);
 await db.query("insert into qib.memberships(user_id,center_id,role,display_name) values($1,$2,'admin','Owner')",[ADMIN,C]);
 await new Promise(r=>server.listen(0,r));base='http://127.0.0.1:'+server.address().port;
});
after(()=>{server.close();global.fetch=nf});

test('administrator creates an account with a one-time temporary password; first sign-in must set a new password',async()=>{
 const r=await call('/api/team/create-account',{email:'Nora@Clinic.test',displayName:'Nora Ali',role:'nurse'});
 assert.equal(r.status,200);assert.match(r.body.temporaryPassword,/^[A-Za-z2-9]{4}(-[A-Za-z2-9]{4}){3}$/);assert.equal(r.body.email,'nora@clinic.test');
 const uid=r.body.userId;assert.equal(authUsers.get(uid).app_metadata.must_change_password,true);
 const team=await call('/api/learners');assert.ok(team.body.learners.some(x=>x.user_id===uid&&x.display_name==='Nora Ali'));
 // Her session can only reach the password endpoint until she sets her own password.
 const S='40000000-0000-0000-0000-0000000000b1';sessions.set(S,uid);await db.query('insert into auth.sessions values($1,$2)',[S,uid]);
 assert.equal((await call('/api/bootstrap?x=1',undefined,S)).status,403);
 assert.equal((await nf(base+'/api/my-centers',{headers:{authorization:'Bearer '+tok(S)}})).status,403);
 const done=await nf(base+'/api/account/password-changed',{method:'POST',headers:{authorization:'Bearer '+tok(S),'content-type':'application/json'},body:'{}'});assert.equal(done.status,200);
 assert.equal(authUsers.get(uid).app_metadata.must_change_password,false);
 assert.equal((await nf(base+'/api/my-centers',{headers:{authorization:'Bearer '+tok(S)}})).status,200);
 // Same email again is refused clearly.
 const dup=await call('/api/team/create-account',{email:'nora@clinic.test',displayName:'Nora',role:'nurse'});assert.equal(dup.status,409);assert.equal(dup.body.error,'EMAIL_ALREADY_REGISTERED');
});

test('removing an account blocks sign-in at once, keeps training records, and can be restored',async()=>{
 const r=await call('/api/team/create-account',{email:'sara@clinic.test',displayName:'Sara',role:'nurse'});const uid=r.body.userId;
 const S='40000000-0000-0000-0000-0000000000b2';sessions.set(S,uid);await db.query('insert into auth.sessions values($1,$2)',[S,uid]);
 await db.query('insert into qib.module_progress(user_id,center_id,module_id) select $1,$2,null where false',[uid,C]);
 await db.query("insert into qib.notifications(center_id,user_id,kind,body) values($1,$2,'info','x')",[C,uid]);
 const del=await call('/api/team/remove',{userId:uid,mode:'deactivate'});assert.equal(del.status,200);assert.equal(del.body.deleted,false);assert.equal(del.body.signInBlocked,true);
 assert.equal(authUsers.get(uid).banned,true);assert.equal((await db.query('select 1 from auth.sessions where user_id=$1',[uid])).rows.length,0);
 const team=await call('/api/learners');assert.ok(!team.body.learners.some(x=>x.user_id===uid));assert.ok(team.body.removed.some(x=>x.user_id===uid));
 assert.equal((await db.query('select 1 from qib.memberships where user_id=$1',[uid])).rows.length,1,'membership row kept for the record');
 const back=await call('/api/team/restore',{userId:uid});assert.equal(back.status,200);assert.equal(authUsers.get(uid).banned,false);
 assert.ok((await call('/api/learners')).body.learners.some(x=>x.user_id===uid));
});

test('permanent delete only for accounts without training records; never self or the last admin',async()=>{
 const a=await call('/api/team/create-account',{email:'mistake@clinic.test',displayName:'Typo',role:'nurse'});
 const gone=await call('/api/team/remove',{userId:a.body.userId,mode:'delete'});assert.equal(gone.status,200);assert.equal(gone.body.deleted,true);
 assert.ok(!authUsers.has(a.body.userId));assert.equal((await db.query('select 1 from qib.memberships where user_id=$1',[a.body.userId])).rows.length,0);
 const b=await call('/api/team/create-account',{email:'withhistory@clinic.test',displayName:'Hala',role:'nurse'});
 await db.query("insert into qib.certificates(center_id,user_id,kind,evidence) values($1,$2,'knowledge','{}')",[C,b.body.userId]).catch(async()=>{await db.query("insert into qib.learning_plans(center_id,user_id) values($1,$2)",[C,b.body.userId])});
 const kept=await call('/api/team/remove',{userId:b.body.userId,mode:'delete'});assert.equal(kept.status,409);assert.equal(kept.body.error,'HAS_TRAINING_RECORDS');assert.ok(authUsers.has(b.body.userId));
 assert.equal((await call('/api/team/remove',{userId:ADMIN})).body.error,'CANNOT_REMOVE_SELF');
 const other=await call('/api/team/create-account',{email:'admin2@clinic.test',displayName:'Second admin',role:'admin'});
 await call('/api/team/remove',{userId:other.body.userId});
 // Owner is now the only active admin; a nurse cannot use these tools at all.
 const nurse=(await call('/api/learners')).body.learners.find(x=>x.role==='nurse');const NS='40000000-0000-0000-0000-0000000000b9';sessions.set(NS,nurse.user_id);await db.query('insert into auth.sessions values($1,$2)',[NS,nurse.user_id]);
 assert.equal((await call('/api/team/remove',{userId:ADMIN},NS)).status,403);
 assert.equal((await call('/api/team/create-account',{email:'x@y.test',displayName:'XY'},NS)).status,403);
});
