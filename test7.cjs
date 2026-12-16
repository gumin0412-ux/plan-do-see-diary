const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const {DatabaseSync}=require('node:sqlite')
const {once}=require('node:events')
const {randomUUID}=require('node:crypto')
const {chromium}=require('playwright')
const createApp=require('./server.cjs')
const {linkLegacy}=require('./accounts.cjs')
const dir='evidence/7'
fs.mkdirSync(dir,{recursive:true})
const results=[]
function pass(note) { results.push(note);console.log('PASS',note) }

async function test(){
  const tmp=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'diary7-'))
  const file=path.join(tmp,'test.sqlite')
  const legacy=new DatabaseSync(file)
  for(const [name,cols] of Object.entries(require('./contracts/pds-schema-v2.json').tables))
    legacy.exec('CREATE TABLE '+name+' ('+cols.join(',')+')')
  legacy.exec(`INSERT INTO plans VALUES(1,'이전 기록','2026-01-01','2026-01-01','보통','복원',30,NULL,'');
    INSERT INTO tasks VALUES(1,1,'이전 할 일','2026-01-01','보통','',30,0);
    INSERT INTO runs VALUES(1,1,'2026-01-01T10:00','2026-01-01T10:30',30,'');
    INSERT INTO completions(task) VALUES(1);
    INSERT INTO history(plan,snapshot) VALUES(1,'{"title":"이전 계획"}');
    INSERT INTO reviews VALUES(1,'이전 회고');`)
  legacy.close()
  const backups=()=>fs.readdirSync(tmp).filter(x=>x.includes('backup'))
  let server,browser,url
  async function start(){
    server=createApp(file).listen(0,'127.0.0.1')
    await once(server,'listening')
    url='http://127.0.0.1:'+server.address().port
  }
  const close=()=>new Promise(resolve=>server.close(resolve))
  try {
    await start()
    assert.equal(backups().length,1)
    const copy=new DatabaseSync(path.join(tmp,backups()[0]),{readOnly:true})
    assert.equal(copy.prepare('SELECT title FROM plans').get().title,'이전 기록')
    assert.equal(copy.prepare("SELECT count(*) n FROM sqlite_master WHERE name='owners'").get().n,0)
    copy.close()
    pass('6단계 원본 백업에서 이전 계획과 변경 전 스키마 확인')
    browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH})
    const errors=[]
    const shot=async(p,name)=>p.screenshot({path:dir+'/'+name+'.png',fullPage:true})
    const state=async p=>(await (await p.request.get(url+'/api')).json()).data
    const password=randomUUID()
    const users=[]
    for(const [i,name] of ['test_a','test_b'].entries()){
      const p=await browser.newPage({viewport:{width:1280,height:900}})
      p.on('pageerror',e=>errors.push(e.message))
      p.setDefaultTimeout(6000)
      await p.goto(url)
      assert.equal(p.url(),url+'/login')
      for(const method of ['get','post'])
        assert.equal((await p.request[method](url+'/api',{data:method==='post'?{}:undefined})).status(),401)
      if(!i) {
        await shot(p,'01-login')
        pass('비로그인 화면 이동 및 조회·저장 401')
      }
      await p.click('#signup')
      if(i) {
        await p.fill('#username','TEST_A')
        await p.click('#check')
        await p.getByText('이미 사용 중인 아이디입니다.').waitFor()
        await shot(p,'03-duplicate')
        assert.equal((await p.request.post(url+'/signup',{data:{username:'TEST_A',password}})).status(),409)
        pass('영문 대소문자 중복 확인 및 가입 409')
      }
      await p.fill('#username',name)
      await p.click('#check')
      await p.getByText('사용 가능한 아이디입니다.').waitFor()
      if(!i) await shot(p,'02-signup')
      await p.fill('#password',password)
      await p.fill('#confirm',password)
      await p.click('#submit')
      await p.getByText(/가입이 완료/).waitFor()
      assert.equal((await p.request.post(url+'/login',{data:{username:name,password:randomUUID()}})).status(),401)
      await p.fill('#password',password)
      await p.click('#submit')
      await p.waitForSelector('#account:not(:empty)')
      assert.ok(Object.values(await state(p)).every(rows=>!rows.length))
      const cookie=(await p.context().cookies())[0]
      assert.ok(cookie.httpOnly&&cookie.sameSite==='Strict')
      pass(name+' 가입, 오입력 차단, 로그인, 빈 계정과 쿠키 확인')
      const post=async(data,status=200)=>{
        const res=await p.request.post(url+'/api',{headers:{'X-Diary-User':name},data})
        assert.equal(res.status(),status,data.action)
        return (await res.json()).selected
      }
      const day=(await (await p.request.get(url+'/api')).json()).today
      const common={priority:'보통',minutes:i?40:30}
      const planData={...common,action:'plan',start:day,end:day,title:i?'B의 영어 공부':'A의 독서 시간',goal:i?'단어 20개 외우기':'한 장 읽고 요약하기'}
      const plan=await post(planData)
      await post({...planData,id:plan,priority:'높음'})
      const taskData={...common,action:'task',plan,due:day,title:i?'단어 카드 만들기':'책 읽고 메모하기',tag:i?'영어':'독서'}
      await post(taskData)
      const task=(await state(p)).tasks[0].id
      const run={action:'run',task,start:day+'T09:00',end:day+(i?'T09:15':'T09:35'),reason:i?'복습 자료 부족':''}
      await post(run)
      if(!i) await post({action:'done',task})
      await post({action:'review',plan,improvement:i?'전날 단어 목록 준비하기':'읽은 뒤 핵심 문장 한 줄 남기기'})
      await p.reload()
      await p.waitForSelector('.item')
      await p.click('summary')
      await shot(p,i?'06-B-do':'04-A-do')
      await p.click('#see')
      const metrics=(await p.locator('#metrics b').allTextContents()).map(Number)
      assert.deepEqual(metrics,i?[1,0,0,1,40,15,-25]:[1,1,0,0,30,35,5])
      await shot(p,i?'07-B-see':'05-A-see')
      const before=await state(p)
      assert.deepEqual(Object.values(before).map(a=>a.length),[1,1,1,1,i?0:1,1])
      const download=p.waitForEvent('download')
      await p.click('#export')
      const exported=JSON.parse(fs.readFileSync(await (await download).path(),'utf8'))
      for(const key of Object.keys(before)) assert.deepEqual(exported[key],before[key])
      pass(name+' 새로고침, 6개 테이블 내보내기, 회고 '+metrics.join('/'))
      users.push({p,post,plan,task,planData,taskData,run,before})
    }
    const [a,b]=users
    for(const [self,other] of [[a,b],[b,a]]){
      const {plan,task,taskData,planData,run}=other
      for(const payload of [{...planData,id:plan},{...planData,source:plan},taskData,{...taskData,id:task},
        run,{action:'review',plan,improvement:'변경'},...['done','undo','delete'].map(action=>({action,task}))])
        await self.post(payload,400)
      assert.deepEqual(await state(self.p),self.before)
      assert.deepEqual(await state(other.p),other.before)
    }
    pass('양방향 타 계정 참조·수정·삭제 등 18건 거부 및 전체 데이터 불변')
    const db=new DatabaseSync(file)
    const hashes=db.prepare('SELECT salt,hash FROM users').all()
    assert.notEqual(hashes[0].salt,hashes[1].salt)
    assert.notDeepEqual(hashes[0].hash,hashes[1].hash)
    assert.ok(hashes.every(h=>h.hash.length===64))
    pass('같은 비밀번호의 서로 다른 salt와 64바이트 해시 확인')
    await close()
    await start()
    assert.deepEqual(await state(a.p),a.before)
    pass('서버 재시작 후 세션과 기록 유지')
    assert.throws(()=>linkLegacy(file,'unknown'))
    linkLegacy(file,'test_a')
    assert.throws(()=>linkLegacy(file,'test_b'))
    assert.equal(backups().length,2)
    assert.deepEqual(await state(b.p),b.before)
    assert.ok(Object.values(await state(a.p)).every(rows=>rows.length===2))
    pass('연결 전 추가 백업, A만 이전 6개 테이블 복원, 중복 연결 차단')
    await a.p.goto(url)
    const old=(await a.p.context().cookies())[0]
    await a.p.click('#logout')
    await a.p.waitForURL(url+'/login')
    assert.equal((await a.p.request.get(url+'/api',{headers:{Cookie:'pds='+old.value}})).status(),401)
    await shot(a.p,'08-logout')
    db.exec('UPDATE sessions SET expires=0')
    assert.equal((await b.p.request.get(url+'/api')).status(),401)
    db.close()
    pass('로그아웃 후 이전 세션과 만료 세션 401')
    assert.deepEqual(errors,[])
    fs.writeFileSync(dir+'/results.json',JSON.stringify({node:process.version,chromium:browser.version(),results},null,2))
  } finally {
    await browser?.close()
    if(server?.listening) await close()
    fs.rmSync(tmp,{recursive:true,force:true})
  }
}
test().catch(e=>{console.error(e);process.exitCode=1})
