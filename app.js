const $ = id => document.getElementById(id)
const dialog = document.querySelector('dialog')
const priorities = ['높음','보통','낮음']
let username, data, today, plan, tasks, selected, showingReview=false
function el(tag,text,cls) {
  const node=document.createElement(tag)
  if(text!=null) node.textContent=text
  if(cls) node.className=cls
  return node
}
function button(text,handler,cls) {
  const b=el('button',text,cls)
  b.onclick=handler
  return b
}
function modal(title) {
  $('heading').textContent=title
  $('body').replaceChildren()
  dialog.showModal()
  dialog.scrollTop=0
  return $('body')
}
$('close').onclick=()=>dialog.close()
async function sync(payload) {
  try {
    const res=await fetch('/api',payload?{method:'POST',headers:{'Content-Type':'application/json','X-Diary-User':encodeURIComponent(username)},body:JSON.stringify(payload)}:{})
    const result=await res.json()
    if(res.status===401||res.status===403||(username&&username!==result.username)) return location.replace('/')
    if(!res.ok) return alert(result.error)
    username=result.username
    $('account').textContent=username+' 님'
    data=result.data
    today=result.today
    selected=result.selected??selected??data.plans.at(-1)?.id
    if(result.selected) { showingReview=false; resetFilters() }
    dialog.close()
    render()
  } catch { alert('처리하지 못했습니다. 서버 연결을 확인하고 새로고침하세요.') }
}
function editor(title,params,fields,note='') {
  const body=modal(title)
  const form=el('form')
  if(note) form.append(el('p',note))
  for(const [name,label,value,type='text',optional=false] of fields) {
    const wrap=el('label',label)
    const input=el(type==='select'?'select':'input')
    if(type==='select') priorities.forEach(p=>input.add(new Option(p,p)))
    else input.type=type
    if(type==='number') { input.min=1; input.max=999999 }
    if(type==='text') input.maxLength=500
    input.required=!optional
    input.name=name
    input.value=value??''
    wrap.append(input)
    form.append(wrap)
  }
  const save=el('button','저장','primary')
  form.append(save)
  form.onsubmit=async e=>{
    e.preventDefault()
    const values=Object.fromEntries(new FormData(form))
    if(values.minutes) values.minutes=Number(values.minutes)
    save.disabled=true
    await sync({...params,...values})
    save.disabled=false
  }
  body.append(form)
  form.elements[0].focus()
}
const common = obj=>[['priority','우선순위',obj.priority??'보통','select'],['minutes','예상 시간 (분)',obj.minutes,'number']]
function planEditor(p={},source) {
  editor(p.id?'계획 수정':'새 계획',{action:'plan',id:p.id,source},[
    ['title','계획 이름',p.title],['start','시작일',p.start??today,'date'],['end','종료일',p.end??today,'date'],
    ['goal','성공 기준',p.goal],...common(p)
  ],source?'반영할 개선점 · '+improvement():'')
}
function taskEditor(t={}) {
  editor(t.id?'할 일 수정':'할 일 추가',{action:'task',id:t.id,plan:plan.id},[
    ['title','할 일',t.title],['due','마감일',t.due??plan.end,'date'],['tag','태그 (선택)',t.tag,'text',true],...common(t)
  ])
}
function runEditor(t) {
  editor('실행 기록 추가',{action:'run',task:t.id},[
    ['start','시작 시각',null,'datetime-local'],['end','종료 시각',null,'datetime-local'],
    ['reason','막힘 사유 (선택)',null,'text',true]
  ],t.title+' · 서울 시간으로 입력하면 소요 시간을 계산합니다.')
}
const done=t=>data.completions.some(c=>c.task===t.id)
const late=t=>!done(t)&&t.due<today
const runs=t=>data.runs.filter(r=>r.task===t.id)
const improvement=()=>data.reviews.find(r=>r.plan===plan.id)?.improvement??''
const sum=rows=>rows.reduce((s,r)=>s+r.minutes,0)
const meta=p=>[p.start+' ~ '+p.end,'우선순위 '+p.priority,'예상 '+p.minutes+'분'].join('　·　')
function info(t) {
  const div=el('div',null,'info')
  const state=done(t)?'완료':late(t)?'지연':'진행 중'
  div.append(el('b',t.title),el('small',[state,t.due,t.priority,t.tag?'#'+t.tag:'','예상 '+t.minutes+'분','실제 '+sum(runs(t))+'분'].filter(Boolean).join(' · '),done(t)?'done':late(t)?'late':''))
  return div
}
function records(t,open=false) {
  const list=el('details')
  const rows=runs(t)
  list.open=open
  list.append(el('summary','실행 기록 '+rows.length+'건'))
  for(const r of rows) list.append(el('p',r.start.replace('T',' ')+' ~ '+r.end.replace('T',' ')+' · '+r.minutes+'분 · '+(r.reason||'막힘 없음')))
  return list
}
function resetFilters() {
  $('search').value=''
  for(const id of ['priority','status','sort']) $(id).selectedIndex=0
}
function renderList() {
  const q=$('search').value.trim().toLowerCase()
  const filtered=tasks.filter(t=>
    (t.title+' '+t.tag).toLowerCase().includes(q) &&
    [true,!done(t),done(t),late(t)][$('status').selectedIndex] &&
    (!$('priority').selectedIndex||$('priority').value===t.priority))
  const key=t=>[t.due,priorities.indexOf(t.priority),t.minutes][$('sort').selectedIndex]
  filtered.sort((a,b)=>key(a)===key(b)?a.id-b.id:key(a)<key(b)?-1:1)
  $('count').textContent=filtered.length+' / '+tasks.length
  const list=$('list')
  list.replaceChildren()
  if(!filtered.length) list.append(el('p',tasks.length?'조건에 맞는 할 일이 없습니다.':'첫 할 일을 추가해 보세요.','empty'))
  for(const t of filtered) {
    const row=el('div',null,'row item')
    const completed=done(t)
    const finish=button(completed?'완료 취소':'완료',async()=>{
      finish.disabled=true
      await sync({action:completed?'undo':'done',task:t.id})
      finish.disabled=false
    },completed?'done':'primary')
    // A second click at the same position after repaint must not undo completion.
    finish.addEventListener('click',e=>{if(e.detail>1) e.stopImmediatePropagation()},true)
    row.append(info(t),finish,button('＋ 실행',()=>runEditor(t)),button('수정',()=>taskEditor(t)),
      button('삭제',()=>{if(confirm('이 할 일을 삭제하고 회고에서 제외할까요?')) sync({action:'delete',task:t.id})}))
    if(runs(t).length) row.append(records(t))
    list.append(row)
  }
}
function renderReview() {
  $('period').textContent=plan.start+' ~ '+plan.end+' · 계획 전체 · 시간 단위는 분'
  const blocked=tasks.filter(t=>runs(t).some(r=>r.reason))
  const finished=tasks.filter(done), delayed=tasks.filter(late)
  const actual=sum(tasks.flatMap(runs)), expected=sum(tasks)
  $('metrics').replaceChildren()
  for(const [label,value,rows] of [
    ['계획',tasks.length,tasks],['완료',finished.length,finished],['지연',delayed.length,delayed],['막힘',blocked.length,blocked],
    ['예상',expected,tasks],['실제',actual,tasks.filter(t=>runs(t).length)],['차이',actual-expected,tasks]
  ]) {
    const b=button(label,()=>{
      const body=modal(label+' · 근거 기록')
      if(label==='차이') body.append(el('p','실제 '+actual+'분 − 예상 '+expected+'분 = '+value+'분'))
      if(!rows.length) body.append(el('p','해당 기록이 없습니다.'))
      for(const t of rows) {
        const article=el('article')
        article.append(info(t),records(t,true))
        body.append(article)
      }
    })
    b.append(el('b',value))
    $('metrics').append(b)
  }
  $('reflection').elements.improvement.value=improvement()
  updateNext()
}
function updateNext() {
  $('next').disabled=!improvement()||$('reflection').elements.improvement.value!==improvement()
}
function tabs(review) {
  showingReview=review
  $('do').setAttribute('aria-selected',!review)
  $('see').setAttribute('aria-selected',review)
  $('work').hidden=review
  $('review').hidden=!review
}
function render() {
  $('today').textContent=today+' · 서울'
  plan=data.plans.find(p=>p.id===selected)
  $('plans').replaceChildren(...data.plans.map(p=>new Option('#'+p.id+' '+p.title,p.id)))
  $('plans').hidden=!plan
  $('controls').hidden=!plan
  $('workspace').hidden=!plan
  if(!plan) return
  $('plans').value=plan.id
  $('title').textContent=plan.title
  $('goal').textContent='성공 기준 · '+plan.goal
  $('meta').textContent=meta(plan)
  $('carry').textContent=plan.source?'계획 #'+plan.source+'에서 반영 · '+plan.improvement:''
  tasks=data.tasks.filter(t=>t.plan===plan.id&&!t.deleted)
  renderList()
  renderReview()
  tabs(showingReview)
}
$('plans').onchange=()=>{selected=Number($('plans').value);resetFilters();render()}
$('new').onclick=()=>planEditor()
$('edit').onclick=()=>planEditor(plan)
$('add').onclick=()=>taskEditor()
$('history').onclick=()=>{
  const body=modal('수정 이력 · 계획 #'+plan.id)
  const rows=data.history.filter(r=>r.plan===plan.id)
  if(!rows.length) body.append(el('p','아직 수정한 적이 없습니다.'))
  rows.forEach((r,i)=>{
    const old=JSON.parse(r.snapshot)
    const a=el('article')
    a.append(el('small',(i?'버전 '+(i+1):'최초 계획')+' · '+r.changed+' UTC 변경 전'),el('h2',old.title),el('p',old.goal),el('p',meta(old)),el('p',old.improvement))
    body.append(a)
  })
}
$('do').onclick=()=>tabs(false)
$('see').onclick=()=>tabs(true)
for(const id of ['search','status','priority','sort']) $(id).oninput=renderList
$('reflection').oninput=updateNext
$('reflection').onsubmit=e=>{
  e.preventDefault()
  sync({action:'review',plan:plan.id,improvement:e.target.elements.improvement.value})
}
$('next').onclick=()=>planEditor({},plan.id)
$('export').onclick=()=>{
  if(!data) return
  const link=el('a')
  link.download='plan-do-see-'+today+'.json'
  link.href=URL.createObjectURL(new Blob([JSON.stringify({version:2,unit:'minutes',timezone:'Asia/Seoul',...data},null,2)],{type:'application/json'}))
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),1000)
}
$('logout').onclick=async()=>{
  try {
    const res=await fetch('/logout',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})
    if(!res.ok) throw Error()
    try { localStorage.setItem('pds-signout',String(Date.now())) } catch { // Storage may be disabled.
    }
    location.replace('/login')
  } catch { alert('로그아웃하지 못했습니다. 연결을 확인하세요.') }
}
window.addEventListener('storage',e=>{if(e.key==='pds-signout') location.replace('/')})
window.addEventListener('pageshow',e=>{if(e.persisted) location.reload()})
sync()
