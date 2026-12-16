const $=id=>document.getElementById(id)
let signup=false, checked=''
function message(text,ok=false) {
  $('message').className=ok?'done':'late'
  $('message').textContent=text
}
function mode(join) {
  signup=join
  checked=''
  $('login').setAttribute('aria-selected',!join)
  $('signup').setAttribute('aria-selected',join)
  $('check').hidden=$('repeat').hidden=$('hint').hidden=!join
  $('confirm').required=join
  $('password').autocomplete=join?'new-password':'current-password'
  $('password').value=$('confirm').value=''
  $('submit').textContent=join?'가입하기':'로그인'
  message('')
}
$('signup').onclick=()=>mode(true)
$('login').onclick=()=>mode(false)
$('username').oninput=()=>{checked='';message('')}
async function request(url,body) {
  const res=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
  const result=await res.json()
  if(!res.ok) throw Error(result.error)
  return result
}
$('check').onclick=async()=>{
  const username=$('username').value
  try {
    const {available}=await request('/check',{username})
    if(!signup||username!==$('username').value) return
    checked=available?username:''
    message(available?'사용 가능한 아이디입니다.':'이미 사용 중인 아이디입니다.',available)
  } catch(e) { message(e.message) }
}
$('access').onsubmit=async e=>{
  e.preventDefault()
  const username=$('username').value,password=$('password').value
  if(signup&&checked!==username) return message('아이디 중복 확인을 해 주세요.')
  if(signup&&password!==$('confirm').value) return message('비밀번호가 일치하지 않습니다.')
  $('submit').disabled=true
  try {
    if(signup) {
      await request('/signup',{username,password})
      mode(false)
      message('가입이 완료되었습니다. 로그인해 주세요.',true)
      $('password').focus()
    } else {
      await request('/login',{username,password})
      location.replace('/')
    }
  } catch(e) { message(e.message) }
  finally { $('submit').disabled=false }
}
