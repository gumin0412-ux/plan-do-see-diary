'use strict'
const byId=id=>document.getElementById(id)
async function post(path,body={}){
  const r=await fetch('/'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
  const j=await r.json()
  if(!r.ok)throw Error(j.error)
  return j
}
function put(id,fn,event='onclick'){
  if(byId(id))byId(id)[event]=async e=>{
    e.preventDefault()
    try{await fn(e)}catch(err){byId('message').textContent=err.message}
  }
}
put('loginForm',async e=>{
  const values=Object.fromEntries(new FormData(e.target))
  e.target.elements.password.value=''
  const action=e.submitter?.value||'login'
  await post(action,values)
  if(action==='signup')byId('message').textContent='가입 완료. 비밀번호를 다시 입력하고 로그인하세요.'
  else location.replace('/diary')
},'onsubmit')
let expiry
function setupAccount(result){
  clearTimeout(expiry)
  expiry=setTimeout(()=>location.replace('/'),Math.max(500,result.until-Date.now()))
  const o=result.data.observation, days=o.days||[]
  byId('userLabel').textContent=result.data.account+' 님 · '+result.today+' 서울'
  const stats=rows=>{
    const total=rows.reduce((a,d)=>a+d.minutes,0)
    return '합계 '+total+'분 · 평균 '+Math.round(total/rows.length)+'분'
  }
  byId('summary').textContent=[
    o.question||'질문과 계획 규칙을 정하고 관찰을 시작하세요.',
    o.rule, ...days.map((d,i)=>(i+1)+'일차　'+d.date+'　'+d.minutes+'분　'+d.note),
    o.change&&('변경 '+new Date(o.change.at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})+' 서울 · '+o.change.rule+' / '+o.change.reason+' · 근거 '+o.change.refs.join(', ')),
    days.length&&('전체 '+stats(days)+'\n변경 전 '+stats(days.slice(0,2))),
    days.length>2&&('변경 후 '+stats(days.slice(2)))
  ].filter(Boolean).join('\n')
  const action=!o.days?'start':days.length===2&&!o.change?'change':'day'
  const fields={start:['question','rule'],change:['rule','reason'],day:['minutes','note']}
  for(const name of ['question','rule','reason','minutes','note']){
    const label=byId(name)
    label.hidden=!fields[action].includes(name)
    label.querySelector('input').disabled=label.hidden
  }
  if(action==='change')byId('observe').elements.rule.value=''
  const locked=action==='day'&&(days.length>=5||days.at(-1)?.date===result.today)
  byId('saveObs').disabled=locked
  byId('saveObs').textContent=locked?(days.length===5?'5일 기록 완료':'오늘 기록 완료'):({start:'5일 관찰 시작',change:'규칙 1회 변경',day:(days.length+1)+'일차 저장'})[action]
  put('observe',async e=>{
    const v=Object.fromEntries(new FormData(e.target))
    if(action==='day')v.minutes=Number(v.minutes)
    if(!confirm('저장한 관찰 기록은 수정할 수 없습니다. 저장할까요?'))return
    await post('observe',{action,...v})
    location.reload()
  },'onsubmit')
}
put('logout',async()=>{await post('logout');location.replace('/')})
put('restore',async()=>{
  const f=byId('backup').files[0]
  if(!f||f.size>2000000)throw Error('2MB 이하의 백업 파일을 선택하세요.')
  if(!confirm('내 계정에 이 백업을 가져올까요?'))return
  const d=JSON.parse((await f.text()).replace(/^\uFEFF/,''))
  if(d.version&&d.version!==2)throw Error('6단계 백업을 선택하세요.')
  await post('import',d)
  location.reload()
})
put('manage',async e=>{
  const action=e.submitter?.value
  const v=Object.fromEntries(new FormData(e.target))
  e.target.reset()
  if(action==='erase'&&!confirm('모든 기록과 계정을 영구 삭제할까요?'))return
  if(action!=='erase'&&action!=='password')return
  await post(action,v)
  location.replace('/')
},'onsubmit')
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()})
