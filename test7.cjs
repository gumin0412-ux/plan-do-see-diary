const assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto')
const {DatabaseSync}=require('node:sqlite')
const file=require('node:path').join(require('node:os').tmpdir(),crypto.randomUUID()+'.sqlite')
const s=require('./server.cjs')(file),db=new DatabaseSync(file)
const pw=crypto.randomBytes(24).toString('hex'),next=pw+'x'
const log=[]
s.listen(0,'127.0.0.1',async()=>{
try{
 const base='http://127.0.0.1:'+s.address().port
 async function req(path,method='GET',cookie='',body,status=200,extra={}){
   const r=await fetch(base+path,{method,headers:{cookie,'Content-Type':'application/json',...extra},body:JSON.stringify(body)})
   const text=await r.text()
   assert(!text.includes(pw))
   assert.equal(r.status,status,method+' '+path+' '+r.status)
   const token=r.headers.get('set-cookie')?.split(';')[0]
   if(token)assert(r.headers.get('set-cookie').includes('HttpOnly'))
   return {j:path==='/diary'?text:JSON.parse(text),token}
 }
 assert.match((await req('/diary')).j,/loginForm/)
 const auth=(login,password=pw)=>({login,password})
 const login=async l=>(await req('/login','POST','',auth(l))).token
 for(const l of ['aaa','bbb'])await req('/signup','POST','',auth(l),201)
 await req('/signup','POST','',auth('aaa'),409)
 assert.deepEqual((await req('/login','POST','',auth('aaa',next),401)).j,(await req('/login','POST','',auth('ccc'),401)).j)
 const hashes=db.prepare('SELECT pass FROM users').all().map(x=>x.pass)
 assert.notEqual(...hashes);assert(hashes.every(h=>h.startsWith('scrypt$')&&!h.includes(pw)))
 log.push('로컬 임시 시험 계정 A 저장값 (무작위 시험 비밀번호, 시험 후 DB 폐기)',hashes[0],'같은 비밀번호인 B의 저장값',hashes[1],'중복 가입 409 / 오입력·미가입 401 동일 문구. 응답에 시험 비밀번호 없음.')
 const A=await login('aaa'),B=await login('bbb')
 const plan={title:'study',start:'2026-12-15',end:'2026-12-30',minutes:60,goal:'read',priority:'보통'}
 const task={title:'read',due:plan.end,minutes:15,tag:'',priority:'높음'}
 const d={plans:[{...plan,id:1}],tasks:[1,2].map(id=>({...task,plan:1,id,title:'aaa'+id})),completions:[{task:1,finished:'2026-12-15'}],history:[],reviews:[{plan:1,improvement:'test'}],runs:[{task:1,start:'2026-12-15T08:00',end:'2026-12-15T08:30',reason:''}]}
 const post=(c,b,code=200)=>req('/api','POST',c,b,code)
 await req('/import','POST',A,d)
 await req('/import','POST',A,d,409)
 const get=async c=>(await req('/api','GET',c)).j.data
 assert.equal((await get(A)).runs[0].minutes,30)
 const pid=(await post(B,{...plan,action:'plan'})).j.selected
 for(let i=1;i<=2;i++)await post(B,{...task,action:'task',plan:pid,title:'bbb'+i})
 for(const [x,y,name,other] of [[A,B,'A','B'],[B,A,'B','A']]){
   const before=await get(y),own=await get(x)
   const id=before.tasks[0].id
   assert.equal(own.tasks.length,2)
   assert(own.tasks.every(t=>t.title.startsWith(own.account)))
   for(const m of ['GET','PATCH','DELETE']){
     const body=m==='GET'?undefined:{title:'new'}
     const bad=await req('/tasks/'+id,m,x,body,404)
     const good=await req('/tasks/'+own.tasks[1].id,m,x,body)
     log.push(name+' → 본인 '+m+' /tasks/'+own.tasks[1].id+' 200 | '+name+' → '+other+' '+m+' /tasks/'+id+' 404 '+JSON.stringify(bad.j))
   }
   await post(x,{action:'done',task:id},404)
   const fake=before.plans[0].owner
   const list=(await req('/list?owner='+fake,'POST',x,{owner:fake},200,{'X-Owner':String(fake)})).j.data
   assert.deepEqual(list,await get(x));assert.deepEqual(await get(y),before)
   log.push(name+' POST /list?owner='+fake+' X-Owner='+fake+' JSON {"owner":'+fake+'} → 200 본인 '+list.account+'만, 상대 자료 0. '+other+' 총 할 일 2→2 (삭제 표시 포함), 전체 내용 동일.')
 }
 await req('/api','GET','',undefined,401)
 log.push('GET /api 본인 200 | 미로그인 401')
 await req('/observe','POST',A,{action:'start',question:'test',rule:'40'})
 await req('/observe','POST',A,{action:'day',minutes:10,note:'test'})
 await req('/observe','POST',A,{action:'day',minutes:12,note:'test'},409)
 await req('/observe','POST',A,{action:'change',rule:'20',reason:'test'},409)
 await req('/api','GET',A)
 await req('/logout','POST',A,{})
 const denied=await req('/api','GET',A,undefined,401)
 log.push('동일 GET /api, 동일 Cookie pds=[가림] 로그인 중 200 | 로그아웃 후 재사용 401 '+JSON.stringify(denied.j))
 const C=await login('aaa'),D=await login('aaa')
 await get(C);await get(D)
 await req('/password','POST',C,{password:pw,next})
 for(const c of [C,D])await req('/api','GET',c,undefined,401)
 log.push('비밀번호 변경 전 두 세션 GET /api 각각 200, 변경 후 두 세션 모두 401')
 await req('/erase','POST',B,{password:pw})
 await req('/api','GET',B,undefined,401)
 assert.equal(db.prepare('SELECT count(*) n FROM plans').get().n,1)
 const E=(await req('/login','POST','',auth('aaa',next))).token
 await get(E)
 db.exec('UPDATE sessions SET until=0')
 await req('/api','GET',E,undefined,401)
 log.push('GET /api 만료 전 200 | 시험 DB 만료 후 401. 계정 B 삭제 후 B 세션 401 및 계획 삭제 확인.')
 fs.mkdirSync('stage7-private',{recursive:true})
 fs.writeFileSync('stage7-private/evidence.txt',log.join('\n'))
 console.log('STAGE7 LOCAL HTTP PASS')
}catch(e){console.error(e.message);process.exitCode=1}finally{await new Promise(resolve=>s.close(resolve));db.close();await fs.promises.rm(file,{force:true,recursive:true,maxRetries:6,retryDelay:150})}
})
