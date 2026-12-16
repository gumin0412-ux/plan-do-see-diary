const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const {once}=require('node:events')
const {isDeepStrictEqual:eq}=require('node:util')
const {DatabaseSync}=require('node:sqlite')
const createApp=require('./server.cjs')
const ids=["T06-C04","T06-C05","T06-C06","T06-C07","T06-C08","T06-C09","T06-C10","T06-C11","T06-C12","T06-C13","T06-C14","T06-C15","T06-C16","T06-C17","T06-C18","T06-C19","T06-C20","T06-C23","T06-C24","T06-C25","T06-C26","T06-C27","T06-C21","T06-C22","T06-C28","T06-C29","T06-C30","T06-C31","T06-C32","T06-C83","T06-C33","T06-C34","T06-C35","T06-C78","T06-C79","T06-C80","T06-C81","T06-C36","T06-C82","T06-C58","T06-C57","T06-C59","T06-C60","T06-C01"]
const labels=["계획 기간","계획 우선순위","성공 기준","계획 예상 분","수정 전 버전","할 일 추가","내용 변경","완료","완료 취소","삭제","마감일","할 일 우선순위","태그","예상 분","검색","조건 조합","정렬과 동점","시작 시각","종료 시각","실제 분","막힘 사유","계획 불변","완료 중복","완료 증가량","유효 할 일","현재 완료","서울 기준 지연","막힌 할 일","시간 합계와 차이","근거 이동","개선점 이전","서버 DB","새로고침","본인 계획","본인 할 일 5개","본인 실행 3건","본인 회고","전체 JSON","계정 안내","비밀값","문자열 안전 표시","확인 안내","AI 사용 설명","공개 URL"]
const manual={
  78:'본인 계획인지 작성자가 확인',79:'본인 계획의 실제 할 일 5개 확인',80:'본인 실행 3건 확인',81:'본인 기록의 회고 수치 대조',
  58:'전체 이력과 배포 환경은 별도 점검 필요',60:'제출자의 직접 판단과 거절 사유 작성 필요',1:'공개 주소가 없어 시크릿 창 검증 보류'
}
const results=ids.map((id,i)=>{
  const reason=manual[Number(id.slice(-2))]
  return {id,requirement:labels[i],method:reason||'Chromium 시나리오',actual:reason||'실행하지 못함',status:reason?'MANUAL':'FAIL',evidence:[]}
})
const errors=[]
const dir='evidence'
fs.mkdirSync(dir,{recursive:true})
function check(n,method,value,ok,...files) {
  const r=results.find(r=>r.id.endsWith('C'+String(n).padStart(2,'0')))
  Object.assign(r,{method,actual:JSON.stringify(value),status:ok?'PASS':'FAIL',evidence:files.map(f=>dir+'/'+f)})
}
function report() {
  const expected=fs.existsSync('REQUIREMENTS.local.txt')?fs.readFileSync('REQUIREMENTS.local.txt','utf8').match(/^T06-C\d+/gm):ids
  if(!expected||!eq([...expected].sort(),[...ids].sort())||new Set(ids).size!==ids.length) errors.push('T06 ID mismatch')
  for(const r of results) for(const file of r.evidence) if(!fs.existsSync(file)) errors.push('Missing '+file)
  fs.writeFileSync(dir+'/index.json',JSON.stringify({errors,items:results.map(({id,status,evidence})=>({id,status,evidence}))},null,2))
  const summary=Object.fromEntries(['PASS','FAIL','MANUAL'].map(s=>[s,results.filter(r=>r.status===s).length]))
  fs.writeFileSync('test-results.json',JSON.stringify({summary,errors,results},null,2))
  const rows=results.map(r=>[r.id,r.requirement,r.status,r.method,r.actual,r.evidence.map(f=>'[보기]('+f+')').join(' ')].map(x=>x.replaceAll('<','&lt;').replaceAll('|','&#124;').replaceAll('\n',' ')).join('|'))
  fs.writeFileSync('STAGE6-REPORT.md',['# 6단계 브라우저 검증','',
    'node test-stage6.cjs · 독립 임시 SQLite · Chromium · 검증 전용 가상 기록',
    '',Object.entries(summary).map(([key,value])=>key+' '+value).join(' / '),
    '', '브라우저 오류 및 실행 예외 '+errors.length+'건. 상세는 test-results.json 참조. MANUAL은 제출 전 별도 확인이 필요하다.',
    '', 'ID|대상|결과|검사 방법|관찰값|증거','---|---|---|---|---|---',...rows,''].join('\n'))
  console.log(summary,errors,results.filter(r=>r.status==='FAIL').map(r=>r.id))
  if(summary.FAIL||errors.length) process.exitCode=1
}
async function test() {
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'stage6-'))
  const file=path.join(tmp,'test.sqlite')
  const server=createApp(file)
  let browser
  try {
    server.listen(0,'127.0.0.1')
    await once(server,'listening')
    const url='http://127.0.0.1:'+server.address().port
    browser=await require(process.env.STAGE6_PLAYWRIGHT||'playwright').chromium.launch({executablePath:process.env.CHROMIUM_PATH,headless:true})
    const page=await browser.newPage({viewport:{width:1360,height:930},timezoneId:'America/Los_Angeles'})
    const responses=[],logs=[]
    page.on('response',r=>responses.push(r.text().catch(()=>'')))
    page.on('console',m=>logs.push(m.text()))
    page.setDefaultTimeout(5000)
    page.on('pageerror',e=>errors.push(e.message))
    page.on('console',msg=>{if(msg.type()==='error') errors.push(msg.text())})
    page.on('dialog',d=>{if(d.type()!=='confirm') errors.push(d.message());return d.accept()})
    const loc=s=>page.locator(s)
    const click=s=>loc(s).click()
    const txt=s=>loc(s).innerText()
    const shot=name=>page.screenshot({path:dir+'/'+name,fullPage:true})
    const state=async()=> (await (await page.request.get(url+'/api')).json()).data
    const post=async action=>{
      const waiting=page.waitForResponse(r=>r.request().method()==='POST'&&r.url()===url+'/api')
      await action()
      const response=await waiting
      if(!response.ok()) throw Error(await response.text())
      await page.waitForFunction(()=>!document.querySelector('dialog').open)
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
      return (await response.json()).data
    }
    async function edit(selector,values) {
      await click(selector)
      for(const [name,value] of Object.entries(values)) {
        const input=loc('dialog [name='+name+']')
        if(name==='priority') await input.selectOption({label:value})
        else await input.fill(String(value))
      }
      return post(()=>click('dialog form button'))
    }
    const metrics=async()=> (await loc('#metrics b').allTextContents()).map(Number)
    const titles=()=>loc('.item b').allTextContents()
    const row='.item:first-child '
    const act=name=>post(()=>click(row+'button:text-is("'+name+'")'))
    const credentials={data:{username:'test_a',password:require('node:crypto').randomUUID()}}
    await page.request.post(url+'/signup',credentials)
    await page.request.post(url+'/login',credentials)
    await page.goto(url)
    await loc('#today').getByText(/서울/).waitFor()
    const warning=await txt('aside')
    await shot('welcome.png')
    check(82,'첫 화면 문구 대조',warning,await loc('aside').isVisible()&&warning.includes('내 계정의 기록만 표시됩니다.'),'welcome.png')
    const day=offset=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(Date.now()+offset*86400000)
    const original={title:'[검증용] 독서 주간',start:day(-3),end:day(3),priority:'높음',minutes:180,goal:'다섯 장 읽기'}
    const p=(await edit('#new',original)).plans[0]
    await shot('plan.png')
    for(const [n,keys] of [[4,['start','end']],[5,['priority']],[6,['goal']],[7,['minutes']]]) {
      const screen=await txt('.hero')
      check(n,'등록 후 응답과 화면 대조',keys.map(k=>p[k]),keys.every(k=>p[k]===original[k]&&screen.includes(String(p[k]))),'plan.png')
    }
    await edit('#edit',{goal:'읽고 요약하기',minutes:200})
    const changed=await edit('#edit',{minutes:210})
    await click('#history')
    await shot('history.png')
    const snapshots=changed.history.map(h=>JSON.parse(h.snapshot))
    check(8,'두 번 수정 후 최초 값과 직전 값 대조',snapshots.map(s=>[s.id,s.goal,s.minutes]),eq(snapshots,[p,{...p,minutes:200,goal:'읽고 요약하기'}])&&changed.plans[0].id===p.id&&changed.plans[0].minutes===210&&(await txt('#body')).includes(p.goal),'history.png')
    await click('#close')
    const zero=await metrics()
    const sample={title:'초안',due:day(-2),priority:'보통',tag:'정리',minutes:10}
    const t=(await edit('#add',sample)).tasks[0]
    await shot('create.png')
    for(const [n,key] of [[9,'title'],[14,'due'],[15,'priority'],[16,'tag'],[17,'minutes']])
      check(n,'추가 후 연결 ID, 응답, 목록 확인',t[key],t.plan===p.id&&t[key]===sample[key]&&(await txt('.item')).includes(String(t[key])),'create.png')
    const updated=(await edit(row+'button:text-is("수정")',{title:'첫 장 요약'})).tasks[0]
    await shot('edit.png')
    check(10,'수정 후 같은 ID의 제목 확인',updated.title,updated.id===t.id&&eq(await titles(),['첫 장 요약']),'edit.png')
    await act('완료')
    await shot('done.png')
    const count=async()=> (await state()).completions.length
    check(11,'완료 클릭 후 완료 행과 버튼 확인',await count(),await count()===1&&await txt(row+'button:first-of-type')==='완료 취소','done.png')
    await act('완료 취소')
    await shot('undo.png')
    check(12,'취소 후 완료 행과 버튼 확인',await count(),await count()===0&&await txt(row+'button:first-of-type')==='완료','undo.png')
    const before=(await metrics())[1]
    await post(()=>loc(row+'button:first-of-type').dblclick())
    await page.waitForTimeout(350)
    const clicks=await count(), after=(await metrics())[1]
    const requests=await Promise.all([1,2].map(()=>page.request.post(url+'/api',{headers:{'X-Diary-User':'test_a'},data:{action:'done',task:t.id}})))
    const completed=(await state()).completions
    await click('#see')
    await shot('double.png')
    check(21,'더블클릭 후 동일 요청 2개 병렬 재전송',[clicks,completed],clicks===1&&requests.every(r=>r.ok())&&completed.length===1&&completed[0].task===t.id,'double.png','export.json')
    check(22,'더블클릭 전후 완료 수 비교',[before,after],before===0&&after-before===1,'double.png')
    await click('#do')
    const xss='<img src=x onerror="window.injected=1"><script>window.injected=1</script>'
    const names=['첫 장 요약','둘째 장','셋째 장','넷째 장',xss,'삭제 대상']
    for(const [i,offset,priority,minutes] of [[1,-1,'높음',40],[2,0,'낮음',30],[3,0,'높음',20],[4,2,'보통',10],[5,3,'높음',99]])
      await edit('#add',{title:names[i],due:day(offset),priority,minutes,tag:i<3?'읽기':'메모'})
    await shot('before-delete.png')
    await post(()=>click('.item:last-child button:text-is("삭제")'))
    await shot('tasks.png')
    check(13,'삭제 후 목록과 삭제 표시 확인',(await titles()).length,eq(await titles(),names.slice(0,5))&&(await state()).tasks[5].deleted===1,'before-delete.png','tasks.png')
    await loc('#search').fill('읽기')
    const found=await titles()
    await shot('search.png')
    await loc('#search').fill('둘째')
    check(18,'태그 및 제목 검색',found,eq(found,names.slice(1,3))&&eq(await titles(),[names[1]]),'search.png')
    await loc('#search').fill('')
    await loc('#status').selectOption({label:'진행 중'})
    await loc('#priority').selectOption({label:'높음'})
    const filtered=await titles()
    await shot('filter.png')
    await loc('#status').selectOption({label:'지연'})
    check(19,'진행 중과 높음 조합 및 지연 필터',filtered,eq(filtered,[names[1],names[3]])&&eq(await titles(),[names[1]]),'filter.png')
    for(const s of ['#priority','#status']) await loc(s).selectOption({index:0})
    const orders=[]
    for(const index of [0,1,2]) {
      await loc('#sort').selectOption({index})
      orders.push((await titles()).map(title=>names.indexOf(title)))
      await shot('sort'+index+'.png')
    }
    check(20,'마감·우선순위·분 정렬과 동점 등록 순서 (0부터)',orders,eq(orders,[[0,1,2,3,4],[1,3,0,4,2],[0,4,3,2,1]]),'sort0.png','sort1.png','sort2.png')
    await loc('#sort').selectOption({index:0})
    const initial=await state()
    const first={start:day(-2)+'T09:00',end:day(-2)+'T09:35',reason:'자료 부족'}
    for(const [index,values] of [[1,first],[1,{...first,start:day(-2)+'T10:00',end:day(-2)+'T10:15'}],[2,{start:day(-1)+'T12:00',end:day(-1)+'T12:10'}]])
      await edit('.item:nth-child('+index+') button:has-text("실행")',values)
    const stored=await state()
    await click(row+'summary')
    await shot('runs.png')
    const run=stored.runs[0]
    for(const [n,key] of [[23,'start'],[24,'end'],[25,'minutes'],[26,'reason']])
      check(n,'실행 행과 할 일 연결 및 펼친 내용 확인',run[key],run.task===t.id&&run[key]===({...first,minutes:35})[key]&&(await txt(row+'details')).includes(String(run[key]).replace('T',' ')),'runs.png')
    check(27,'실행 전후 계획과 할 일 전체 열 비교',stored.runs.length,stored.runs.length===3&&eq(initial.plans,stored.plans)&&eq(initial.tasks,stored.tasks),'runs.png','export.json')
    await click('#see')
    const totals=await metrics()
    await shot('review.png')
    for(const [i,expected] of [5,1,1,1].entries()) check(28+i,['삭제 1건 제외','완료 상태 1건','서울 어제 미완료만 포함, 오늘 및 과거 완료 제외','같은 할 일의 막힘 두 번을 한 번으로 계산'][i],totals[i],totals[i]===expected,'review.png')
    check(32,'빈 계획과 예상 110, 실제 60, 차이 -50 비교',[zero,totals.slice(4)],eq(zero,[0,0,0,0,0,0,0])&&eq(totals.slice(4),[110,60,-50]),'review.png')
    const sources=[]
    for(let i=0;i<7;i++) {
      await loc('#metrics button').nth(i).click()
      sources.push((await loc('article b').allTextContents()).map(x=>names.indexOf(x)))
      if(i===5) await shot('sources.png')
      await click('#close')
    }
    const all=[0,1,2,3,4]
    check(83,'7개 수치 각각 선택 후 근거 제목 대조',sources,eq(sources,[all,[0],[1],[0],all,[0,1],all]),'sources.png')
    const improve='시작 전에 자료 준비하기'
    await loc('[name=improvement]').fill(improve)
    await post(()=>click('#reflection .primary'))
    const saved=await state()
    const snapshot=await txt('.hero')
    await page.reload()
    await loc('.item').first().waitFor()
    const restored=await state()
    await shot('reload.png')
    check(35,'새로고침 뒤 전체 행과 계획 화면, 실행 단위 비교',await txt('#meta'),eq(saved,restored)&&snapshot===await txt('.hero')&&(await txt(row+'.info')).includes('실제 50분')&&eq(await metrics(),totals),'reload.png')
    check(57,'저장 및 새로고침 후 원문과 DOM, 실행 플래그 확인',(await titles()).at(-1),(await titles()).at(-1)===xss&&await loc('#list img,#list script').count()===0&&!await page.evaluate(()=>window.injected),'reload.png')
    await click('#see')
    await edit('#next',{...original,title:'[검증용] 다음 계획'})
    const final=await state()
    await shot('next.png')
    check(33,'저장한 개선점과 새 계획 출처 비교',await txt('#carry'),final.plans[1].source===p.id&&final.plans[1].improvement===improve&&(await txt('#carry')).includes(improve),'next.png')
    const db=new DatabaseSync(file,{readOnly:true})
    const disk=Object.fromEntries(Object.keys(final).map(k=>[k,db.prepare('SELECT * FROM '+k+' ORDER BY 1').all()]))
    db.close()
    check(34,'별도 SQLite 연결에서 6개 테이블 전체 대조',Object.values(disk).map(rows=>rows.length),JSON.stringify(final)===JSON.stringify(disk)&&Object.values(disk).every(rows=>rows.length),'export.json')
    const downloading=page.waitForEvent('download')
    await click('#export')
    await (await downloading).saveAs(dir+'/export.json')
    const exported=JSON.parse(fs.readFileSync(dir+'/export.json','utf8'))
    check(36,'실제 다운로드 JSON 전체 테이블과 단위 대조',Object.keys(exported),exported.unit==='minutes'&&exported.timezone==='Asia/Seoul'&&Object.keys(final).every(k=>eq(final[k],exported[k])),'export.json')
    const readme=fs.readFileSync('README.md','utf8')
    const headings=['어디로 가나요','무엇을 하나요','무엇이 보이면 통과인가요','안 될 때는 무엇이 보이나요']
    check(59,'README 네 항목 및 3단계 확인',headings.filter(x=>readme.includes(x)),headings.every(x=>readme.includes(x))&&readme.match(/^\d\. /gm)?.length===3)
    const pattern=/-----BEGIN (?:RSA |EC )?PRIVATE KEY-----|AKIA[A-Z0-9]{16}|ghp_[A-Za-z0-9]{36}|sk-[A-Za-z0-9_-]{32,}/
    const files=['accounts.cjs','login.js','login.html','index.html','style.css','app.js','server.cjs','icon.svg','contracts/pds-schema-v2.json','evidence/export.json']
    const scan={files:files.length,responses:responses.length,console:logs.length,
      matches:[...files.map(f=>fs.readFileSync(f,'utf8')),...await Promise.all(responses),...logs].filter(s=>pattern.test(s)).length}
    const secret=results.find(r=>r.id==='T06-C58')
    secret.actual='일부 키 형식 검사 '+JSON.stringify(scan)+' · 배포 및 이력 미확인'
    if(scan.matches) secret.status='FAIL'
    await page.setViewportSize({width:390,height:844})
    await loc('#plans').selectOption({index:0})
    await shot('mobile.png')
    if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)) errors.push('모바일 가로 넘침')
  } finally {
    await browser?.close()
    await new Promise(resolve=>server.close(resolve))
    fs.rmSync(tmp,{recursive:true,force:true})
  }
}
test().catch(e=>errors.push(e.stack)).finally(report)
