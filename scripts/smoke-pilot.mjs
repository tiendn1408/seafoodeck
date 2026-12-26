import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {SPECIES,publishGroupDeck} from './qa-group-deck.mjs';
import {refuseNonLocal} from './local-origin.mjs';
const env=Object.fromEntries(readFileSync('.local/pilot.env','utf8').trim().split('\n').map(l=>{const p=l.indexOf('=');return [l.slice(0,p),l.slice(p+1)];}));
const origin=process.env.PILOT_ORIGIN??env.PUBLIC_ORIGIN;
// Phase 2.5e: staff/admin calls go to the Studio host (the learner host answers 404 for them).
const studio=process.env.PILOT_STUDIO_ORIGIN??env.STUDIO_ORIGIN??origin;
// Publishes releases and uploads media: never on the VPS, whose own env file names public origins.
const argv=process.argv.slice(2);
for(const o of new Set([origin,studio])){const refusal=refuseNonLocal(o,argv);if(refusal){console.error(refusal);process.exit(2);}}
const evidence=[];
function pass(name,details={}){evidence.push({name,...details});console.log('PASS',name,JSON.stringify(details));}
class Client {
 cookie='';csrf='';
 constructor(base=origin){this.base=base;}
 async req(path,body,options={}){const headers={...(this.cookie?{Cookie:this.cookie}:{}),...(body===undefined?{}:{'X-CSRF-Token':this.csrf,...(body instanceof FormData?{}:{'Content-Type':'application/json'})}),...options.headers};const response=await fetch(this.base+'/api/v1'+path,{method:body===undefined?'GET':'POST',headers,body:body===undefined?undefined:body instanceof FormData?body:JSON.stringify(body)});const cookie=response.headers.getSetCookie()[0];if(cookie)this.cookie=cookie.split(';')[0];const text=await response.text();let data;try{data=JSON.parse(text);}catch{data={message:text};}if(data.csrf)this.csrf=data.csrf;return {status:response.status,data,bytes:Buffer.byteLength(text),headers:response.headers};}
 async ok(path,body){const r=await this.req(path,body);assert.equal(r.status,body===undefined?200:201,`Unexpected ${r.status} at ${path}: ${r.data.message}`);return r.data;}
 async login(admin=false){await this.ok('/auth/me');return this.ok('/auth/login',admin?{username:env.ADMIN_USERNAME,credential:env.ADMIN_PASSWORD}:{credential:env.LEARNER_INVITE_CODE});}
}
const learner=new Client(),admin=new Client(studio);
assert.equal((await learner.req('/catalog/items')).status,401);
await learner.ok('/auth/me');assert.equal((await learner.req('/auth/login',{credential:env.LEARNER_INVITE_CODE},{headers:{'X-CSRF-Token':''}})).status,403);
await learner.login();assert.equal((await learner.req('/admin/overview')).status,studio===origin?403:404);
pass('invite, cookie scope, CSRF and learner/admin separation');
let at=performance.now();const page=await learner.req('/catalog/items?limit=12');assert.equal(page.status,200);assert.ok(page.data.total>=1000);assert.equal(page.data.items.length,12);assert.ok(page.bytes<100000);const elapsed=performance.now()-at;
const all=await learner.ok('/catalog/items?learnable=true&limit=50');assert.equal(all.items.length,6);
pass('database-backed pagination and learnable filtering',{total:page.data.total,returned:12,bytes:page.bytes,ms:Math.round(elapsed)});
const media=all.items.flatMap(i=>i.media)[0],signed=await learner.ok(`/media/${media.id}/url?thumbnail=true`);
assert.equal((await fetch(signed.url)).status,200);assert.equal((await fetch(signed.url.split('?')[0])).status,403);assert.equal((await fetch(origin+'/seafoodeck-private/?list-type=2')).status,403);
assert.equal((await learner.req('/does-not-exist')).status,404);
pass('S3 signed read works; unsigned objects/listing denied; API has no SPA fallback');
const flash=await learner.ok('/learning/sessions',{mode:'flashcard',revisionId:all.items[0].revisionId});assert.equal(flash.questions.length,3);assert.ok(!JSON.stringify(flash).includes('Atlantic cod'));
const reveal=await learner.ok(`/learning/sessions/${flash.id}/questions/${flash.questions[0].id}/reveal`,{});assert.equal(reveal.label,'Atlantic cod');assert.equal(reveal.audioAssetId,null);
const answer={key:randomUUID(),answer:{rating:'known'}};const url=`/learning/sessions/${flash.id}/questions/${flash.questions[0].id}/attempts`;
const concurrent=await Promise.all([learner.req(url,answer),learner.req(url,answer)]);assert.ok(concurrent.every(r=>r.status===201));assert.deepEqual(concurrent[0].data,concurrent[1].data);assert.equal((await learner.req(url,{...answer,answer:{rating:'again'}})).status,409);
const other=new Client();await other.login();assert.equal((await other.req('/learning/sessions/'+flash.id)).status,404);
pass('flashcard reveal, simultaneous idempotent submit and cross-session ownership');
const pack=JSON.parse(readFileSync('test-fixtures/pilot-pack.json'));
const match=await learner.ok('/learning/sessions',{mode:'match',kind:'en'});const mq=match.questions[0],pairs={};for(const l of mq.left){const name=pack.names.find(n=>n.kind==='vi'&&n.label===l.label);const en=pack.names.find(n=>n.speciesId===name.speciesId&&n.kind==='en').label;pairs[l.id]=mq.right.find(r=>r.label===en).id;}
const wrong={...pairs},ks=Object.keys(wrong);[wrong[ks[0]],wrong[ks[1]]]=[wrong[ks[1]],wrong[ks[0]]];
const mr=await learner.ok(`/learning/sessions/${match.id}/questions/${mq.id}/attempts`,{key:randomUUID(),answer:{pairs:wrong}});assert.equal(mr.correct,false);assert.equal(mr.items.filter(i=>i.correct).length,mr.items.length-2);
const retry=await learner.ok('/learning/sessions',{mode:'review',reviewOf:match.id});assert.notEqual(retry.questions[0].id,mq.id);
const rr=await learner.ok(`/learning/sessions/${retry.id}/questions/${retry.questions[0].id}/attempts`,{key:randomUUID(),answer:{pairs}});assert.equal(rr.correct,true);
const due=await learner.ok('/learning/sessions',{mode:'review',reviewTargets:[{targetId:mr.items[0].targetId,skill:'match:en'}]});assert.equal(due.questions.length,1);
pass('matching per-species scoring, independent retry and due-review reconstruction');
// The pair-by-pair round of the current web; the check above stays for sessions and pages opened before it.
const round=await learner.ok('/learning/sessions',{mode:'match',board:true});assert.deepEqual(round.questions.map(q=>q.board.kind),['en','ja','scientific']);
assert.ok(round.questions.every(q=>q.left.length===5&&q.right.length===6));
assert.ok(!/"(pairs|targets|targetId|explanation|decoys?)":/.test(JSON.stringify(round)),'the key stays on the server');
const leg=round.questions[0],legUrl=`/learning/sessions/${round.id}/questions/${leg.id}`;
const nameOf=(vi,kind)=>pack.names.find(n=>n.kind===kind&&n.speciesId===pack.names.find(v=>v.kind==='vi'&&v.label===vi).speciesId).label;
const solution=leg.left.map(l=>({left:l.id,right:leg.right.find(r=>r.label===nameOf(l.label,'en')).id}));
const missed=await learner.ok(legUrl+'/pairs',{left:solution[0].left,right:solution[1].right});assert.equal(missed.correct,false);assert.ok(!JSON.stringify(missed).includes(solution[0].right),'a miss does not name the right answer');
const close={key:randomUUID(),answer:{board:true}};
assert.equal((await learner.req(legUrl+'/attempts',close)).status,400);
for(const pair of solution){const r=await learner.ok(legUrl+'/pairs',pair);assert.equal(r.correct,true);}
const resent=await learner.ok(legUrl+'/pairs',solution[0]);assert.equal(resent.allSolved,true);assert.equal(resent.board.picks.length,6,'a resent pair is not a new pick');
const closed=await learner.ok(legUrl+'/attempts',close);assert.equal(closed.correct,false);assert.equal(closed.items.length,5);
assert.deepEqual(closed.items.filter(i=>!i.correct).map(i=>i.label),[leg.left[0].label]);
const kept=await learner.ok('/learning/sessions/'+round.id);assert.deepEqual(kept.questions[0].board.picks[0],{left:solution[0].left,correct:false});
const redo=await learner.ok('/learning/sessions',{mode:'review',reviewOf:round.id,board:true});assert.deepEqual(redo.questions.map(q=>q.left.map(l=>l.label)),[[leg.left[0].label]]);
pass('match board: first pick kept, early close refused, key absent, retry asks the miss only');
const images=await learner.ok('/learning/sessions',{mode:'image'});assert.ok(images.questions.length>=3&&images.questions.length<=10);assert.ok(images.questions.every(q=>q.quick&&q.options.length>=3&&q.options.length<=4));assert.equal(new Set(images.questions.map(q=>new URL(q.image.url).pathname)).size,images.questions.length);assert.ok(!/"(correct|correctOption|targetId|source|explanation|assetId)":/.test(JSON.stringify(images)));
for(const q of images.questions){assert.equal((await fetch(q.image.url)).status,200);const skipped=await learner.ok(`/learning/sessions/${images.id}/questions/${q.id}/attempts`,{key:randomUUID(),answer:{skip:true}});assert.equal(skipped.answered,false);assert.equal(skipped.skipped,true);}
pass('distinct opaque quiz images, no answer key before submit, skip not answered');
const hs=await learner.ok('/learning/sessions',{mode:'hs'});assert.equal(hs.questions.length,3);
for(const q of hs.questions){const sample=pack.scenarios.find(s=>q.prompt.startsWith(s.title));const code=pack.tariffs.find(t=>t.id===sample.tariffId).code;const option=q.options.find(o=>sample.answerType==='insufficient'?o.label==='Chưa đủ thông tin':o.label===code);const submission={optionId:option.id};if(sample.answerType==='insufficient'){assert.equal((await learner.req(`/learning/sessions/${hs.id}/questions/${q.id}/attempts`,{key:randomUUID(),answer:submission})).status,400);submission.followUpId=q.followUps.find(o=>o.label===sample.followUps.find(f=>f.id===sample.missingFact).label).id;}const result=await learner.ok(`/learning/sessions/${hs.id}/questions/${q.id}/attempts`,{key:randomUUID(),answer:submission});assert.equal(result.correct,true);}
pass('HS whole/fillet distinct codes and mandatory missing-fact follow-up');
// Everything Home offers: a count opens a round of at least that size, a 0 is refused with a reason.
const HIDDEN=/"(correct|correctOption|correctFollowUp|targetId|targetName|targetLabel|targets|pairs|decoys?|explanation|source|photoSource|assetId|optionNames|optionUses|reveal|trap)":/;
async function checkPractice(client,viNames=[]){
 const {practice}=await client.ok('/catalog/overview');assert.equal(practice[0].group,null,'the whole deck comes first');
 let opened=0,refused=0;
 for(const scope of practice){
  const listening=Object.entries(scope.listening).map(([kind,l])=>[l.count,{mode:'listening',kind}]);
  const quiz=['mix','photo','name'].map(ask=>[scope.quiz[ask],{mode:'quiz',ask,timed:true}]);
  for(const [count,body] of [[scope.flashcard,{mode:'flashcard',speciesCount:3}],[scope.match,{mode:'match',board:true}],...quiz,[scope.lookalike,{mode:'lookalike'}],[scope.hs,{mode:'hs'}],[scope.codes,{mode:'hsform'}],...listening]){
   const at=JSON.stringify({group:scope.group,...body});
   const r=await client.req('/learning/sessions',{...body,...(scope.group?{group:scope.group}:{})});
   if(!count){assert.equal(r.status,400,at);assert.match(r.data.message,/chưa đủ/i,at);refused++;continue;}
   assert.equal(r.status,201,`${at}: ${r.data.message}`);opened++;
   const {questions}=r.data,size=body.mode==='match'?questions[0].left.length:questions.length;
   assert.ok(size>=count,`${at}: ${size} of ${count}`);
   assert.ok(!HIDDEN.test(JSON.stringify(questions)),`${at}: the key stays on the server`);
   if(scope.group)assert.ok(questions.every(q=>q.setup.group===scope.group),at);
   if(body.mode!=='quiz')continue;
   const photos=questions.filter(q=>q.type==='image');
   assert.ok(questions.every(q=>q.type==='image'?!!q.image&&!q.asked:q.type==='name'&&!!q.asked.text&&!q.image),at);
   if(body.ask==='photo')assert.equal(photos.length,questions.length,at);
   if(body.ask==='name')assert.equal(photos.length,0,at);
   if(body.ask==='mix'){assert.equal(photos.length>0,scope.quiz.mixPhotos>0,at);assert.ok(photos.length<=questions.length/2,at);}
   for(const q of questions.filter(q=>q.answerLang!=='vi'))assert.ok(!viNames.some(n=>JSON.stringify(q).includes(n)),`${at}: a photo question names its species`);
  }
 }
 return {scopes:practice.length,opened,refused};
}
const names=pack.names.filter(n=>n.kind==='vi').map(n=>n.label);
pass('every count of the overview opens a round, every 0 is a 400, no key in the view',await checkPractice(learner,names));
assert.equal((await learner.req('/learning/sessions',{mode:'quiz',group:'fish',revisionId:all.items[0].revisionId})).status,400);
await admin.login(true);const overview=await admin.ok('/admin/overview'),original=overview.releases.find(r=>r.id===all.releaseId);assert.ok(original,'overview must list the release learners are served');assert.equal(original.current,true,'overview flags it as current');
const template=(await admin.ok('/admin/csv-template')).csv;const id='qa-'+Date.now();const quote=s=>'"'+s.replaceAll('"','""')+'"';const line=[id,'QA','Cá','SKU kiểm thử nội bộ','Internal QA SKU','','','Synthetic QA data, not customer material','','','Pipeline test only','Not a species claim','','',''].map(quote).join(',');const csv=template+line+'\n';
const bad=await admin.ok('/admin/import/preview',{csv:csv+line+'\n'});assert.equal(bad.errors.length,1);assert.equal((await admin.req('/admin/import',{csv:csv+line+'\n'})).status,400);
const imported=await admin.ok('/admin/import',{csv}),again=await admin.ok('/admin/import',{csv});assert.deepEqual(imported.revisionIds,again.revisionIds);const revisionId=imported.revisionIds[0];assert.equal((await learner.req('/catalog/items/'+revisionId)).status,404);
const upload=async(bytes,name,role='profile',to=revisionId)=>{const form=new FormData();form.append('file',new Blob([bytes],{type:'image/jpeg'}),name);for(const [k,v]of Object.entries({source:'Existing licensed fixture, internal pipeline QA only',credit:'QA test; see original fixture NOTICE',rights:'Internal test only; no publication approval',role,aiGenerated:'false',...(role==='pronunciation'?{nameKind:'en'}:{})}))form.append(k,v);return admin.req(`/admin/revisions/${to}/media`,form);};
assert.equal((await upload(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),'pretend.jpg')).status,400);assert.equal((await upload(Buffer.from('ID3 broken MP3'),'pretend.mp3','pronunciation')).status,400);
const photo=await upload(readFileSync('test-fixtures/pilot-media/r101-v1.jpg'),'fixture.jpg');assert.equal(photo.status,201);assert.equal((await learner.req(`/media/${photo.data.id}/url`)).status,403);assert.equal((await fetch((await admin.ok(`/media/${photo.data.id}/url`)).url)).status,200);
let audioId=null;try{const audio=await upload(readFileSync('/tmp/seafoodeck-audio-check.mp3'),'internal-tts-test.mp3','pronunciation');assert.equal(audio.status,201);audioId=audio.data.id;assert.equal((await fetch((await admin.ok(`/media/${audioId}/url`)).url)).status,200);}catch(e){if(e.code!=='ENOENT')throw e;}
assert.equal((await admin.req('/admin/releases',{revisionIds:all.items.map(i=>i.revisionId),internal:false})).status,400);
const firstGame=await learner.ok('/learning/sessions/'+flash.id);
const published=await admin.ok('/admin/releases',{revisionIds:[...original.items.map(i=>i.revisionId),revisionId],internal:true});
assert.equal((await learner.ok('/catalog/items?q='+id)).items.length,0); // ID is stable metadata, not an implicit searchable name.
assert.equal((await learner.ok('/catalog/items?q='+encodeURIComponent('SKU kiểm thử nội bộ'))).items.length,1);
assert.equal((await learner.ok('/learning/sessions/'+flash.id)).releaseId,firstGame.releaseId);
await admin.ok(`/admin/releases/${original.id}/rollback`,{});assert.equal((await learner.ok('/catalog/items?limit=1')).releaseId,original.id);
pass('CSV atomicity/idempotence, draft ACL, media validation, internal publish without rebuild and rollback',{audioPipelineDraft:audioId?1:0,approvedCustomerAudio:0});
const groupDeck=await publishGroupDeck({get:p=>admin.ok(p),post:(p,b)=>admin.ok(p,b),upload:(p,f)=>admin.ok(p,f)},studio,argv);
try{
 const {practice}=await learner.ok('/catalog/overview');
 assert.deepEqual(practice.map(p=>[p.group,p.species]),[[null,10],['fish',5],['crustacean',2],['mollusc',2]]);
 assert.deepEqual(practice[2],{group:'crustacean',species:2,flashcard:6,match:0,quiz:{mix:0,photo:0,name:0,mixPhotos:0},lookalike:0,hs:0,codes:0,listening:practice[2].listening});
 assert.deepEqual(practice[1].quiz,{mix:5,photo:3,name:5,mixPhotos:2});assert.equal(practice[1].lookalike,3);assert.equal(practice[1].hs,3);
 assert.deepEqual(practice.map(p=>p.codes),[7,4,0,0]);
 pass('practice by group: the same check over four scopes',await checkPractice(learner,SPECIES.map(x=>x.vi)));
// "Đoán mã HS": a right and a wrong answer. `timed` is ignored, and nothing tells the code before the answer.
 const coded=await learner.ok('/learning/sessions',{mode:'hsform',timed:true});assert.equal(coded.questions.length,7);
 assert.ok(!HIDDEN.test(JSON.stringify(coded.questions)),'the code stays on the server');
 for(const [i,q] of coded.questions.entries()){
  assert.equal(q.type,'code');assert.equal(q.quick.limitMs,null);assert.equal(q.goods.reviewed,false);
  const labels=q.options.map(o=>o.label);assert.ok(labels.length>=3&&labels.length<=4);assert.equal(new Set(labels).size,labels.length);
  const {hs6,source}=SPECIES.find(x=>x.vi===q.goods.vi).hsForms.find(f=>f.form===q.goods.form);
  const right=q.options.find(o=>o.label===hs6),pick=i?right:q.options.find(o=>o.label!==hs6);
  const r=await learner.ok(`/learning/sessions/${coded.id}/questions/${q.id}/attempts`,{key:randomUUID(),answer:{optionId:pick.id}});
  assert.equal(r.correct,i>0);assert.equal(r.correctOption,right.id);assert.equal(r.source,source);assert.deepEqual(r.points,{base:i?10:0,speed:0});
  assert.deepEqual(Object.keys(r.optionUses).sort(),q.options.map(o=>o.id).sort());assert.ok(r.explanation);
 }
 pass('HS codes by form: untimed round, no code before the answer, every option explained after it',{questions:coded.questions.length});
}finally{await groupDeck.restore();}
assert.equal((await learner.ok('/catalog/items?limit=1')).releaseId,original.id);
const clone=await admin.ok(`/admin/revisions/${revisionId}/clone`,{});assert.notEqual(clone.id,revisionId);
await admin.ok(`/admin/media/${photo.data.id}/revoke`,{});assert.equal((await admin.req(`/media/${photo.data.id}/url`)).status,404);
pass('media revision clone and revocation stop new signed URLs');
// Two saves of one revision at the same moment, on the real database: one new revision, one refusal.
const raceId='qa-save-race-'+Date.now();
const raceItem=note=>({externalId:raceId,sku:'QA',group:'QA',vi:'SKU lưu đồng thời',en:'Concurrent save SKU',ja:'',scientific:'',source:'Synthetic QA data, not customer material',identification:'',note,aliases:[],forms:[],pronunciation:{}});
let [raceBase]=await admin.ok('/admin/items',{item:raceItem('gốc')});
const RACES=5;
for(let i=1;i<=RACES;i++){
 const saves=await Promise.all(['a','b'].map(x=>admin.req('/admin/items',{item:raceItem(`lần ${i}${x}`),fromRevisionId:raceBase})));
 const at=JSON.stringify(saves.map(r=>[r.status,r.data.message]));
 assert.deepEqual(saves.map(r=>r.status).sort(),[201,409],at);
 assert.equal(saves.find(r=>r.status===409).data.message,'Loài này đã có bản mới hơn. Mở bản mới nhất rồi sửa tiếp.',at);
 const {id,unchanged}=saves.find(r=>r.status===201).data;assert.equal(unchanged,false);
 const {revisions}=await admin.ok('/admin/overview?q='+raceId);
 assert.deepEqual(revisions.map(r=>r.version).sort((x,y)=>x-y),Array.from({length:i+1},(_,n)=>n+1));
 assert.equal(revisions.find(r=>r.version===i+1).id,id);
 raceBase=id;
}
pass('two saves of one revision at the same moment: one new revision, one 409',{races:RACES});
// A photo uploaded while someone saves: on the newest revision, or refused; never left on the old one.
const racePhoto=readFileSync('test-fixtures/pilot-media/r101-v1.jpg');
const sentAt=performance.now();assert.equal((await upload(racePhoto,'race.jpg','product',raceBase)).status,201);const took=performance.now()-sentAt;
const photos={201:0,409:0};
for(let i=1;i<=10;i++){
 const [photo,save]=await Promise.all([upload(racePhoto,'race.jpg','product',raceBase),
  new Promise(r=>setTimeout(r,took*(.5+i*.06))).then(()=>admin.req('/admin/items',{item:raceItem(`ảnh ${i}`),fromRevisionId:raceBase}))]);
 const at=JSON.stringify([photo.status,photo.data.message,save.status,save.data.message]);
 assert.equal(save.status,201,at);assert.ok(photo.status===201||(photo.status===409&&photo.data.message.startsWith('Loài này đã có bản mới hơn.')),at);photos[photo.status]++;
 const {revisions}=await admin.ok('/admin/overview?q='+raceId),newest=revisions.find(r=>r.id===save.data.id);
 const products=newest.media.filter(m=>m.asset.role==='product');assert.equal(products.length,1,at);
 if(photo.status===201)assert.equal(products[0].asset.id,photo.data.id,at);
 raceBase=save.data.id;
}
pass('an upload and a save at the same moment: the photo is on the newest revision or refused',photos);
// Regression: a due HS case beyond the normal three must be rebuilt by its own ID.
const tunaSearch=await admin.ok('/admin/overview?q=yellowfin-tuna');
assert.ok(tunaSearch.revisionTotal>0);
const tuna=tunaSearch.revisions.sort((a,b)=>b.version-a.version)[0];
const hsDraft=await admin.ok(`/admin/revisions/${tuna.id}/clone`,{});
const sampleCase=overview.scenarios.find(s=>s.data.kind==='code');
const laterCase=await admin.ok('/admin/scenarios',{revisionId:hsDraft.id,tariffId:sampleCase.tariffId,data:{...sampleCase.data,prompt:'QA HS late case — internal regression only'}});
try {
 await admin.ok('/admin/releases',{revisionIds:original.items.map(i=>i.revisionId===all.items.find(r=>r.externalId==='yellowfin-tuna').revisionId?hsDraft.id:i.revisionId),internal:true});
 const directed=await learner.ok('/learning/sessions',{mode:'review',reviewTargets:[{targetId:laterCase.id,skill:'hs'}]});
 assert.equal(directed.questions.length,1);assert.equal(directed.questions[0].prompt,'QA HS late case — internal regression only');
 const round=await learner.ok('/learning/sessions',{mode:'hs'});assert.ok(round.questions.some(q=>q.prompt===overview.scenarios.find(s=>s.data.kind==='insufficient').data.prompt));
 pass('HS retains missing-fact coverage and due review resolves the requested case among four or more');
} finally {await admin.ok(`/admin/releases/${original.id}/rollback`,{});}
writeFileSync('.local/smoke-evidence.json',JSON.stringify({at:new Date().toISOString(),origin,studio,evidence,qa:{revisionId,photoId:photo.data.id,audioId,releaseId:published.id}},null,2)+'\n',{mode:0o600});
console.log('All internal smoke checks passed. No real content was approved.');
