const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')
const { DatabaseSync } = require('node:sqlite')
const schema = require('./contracts/pds-schema-v2.json')
const today = () => new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date())

const crypto=require('node:crypto')
const derive=require('node:util').promisify(crypto.scrypt)
const nonce=()=>crypto.randomBytes(32).toString('hex')
const digest=x=>crypto.createHash('sha256').update(x).digest('hex')
const lifetime=8*3600000
async function hash(password,salt=crypto.randomBytes(16).toString('hex')){
  const key=await derive(password,salt,64,{N:131072,r:8,p:1,maxmem:192*1024*1024})
  return ['scrypt',131072,8,1,salt,key.toString('hex')].join('$')
}
function deny(code=400){throw Object.assign(new Error(),{status:code})}
function createApp(file=process.env.DIARY_DB_PATH||path.join(__dirname,'stage7.sqlite')) {
  const db = new DatabaseSync(file)
  db.exec('PRAGMA foreign_keys=ON')
  if(db.prepare('PRAGMA table_info(plans)').all().length && !db.prepare('PRAGMA table_info(plans)').all().some(c=>c.name==='owner')) {
    db.close()
    throw Error('Use a separate stage7.sqlite, never the Stage 6 DB')
  }
  db.exec(`CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY AUTOINCREMENT,login TEXT UNIQUE,pass TEXT NOT NULL,obs TEXT NOT NULL DEFAULT '{}', imported INTEGER DEFAULT 0);
  CREATE TABLE IF NOT EXISTS sessions(key TEXT PRIMARY KEY,uid INTEGER REFERENCES users ON DELETE CASCADE,until INTEGER NOT NULL);`)
  for (const [name,columns] of Object.entries(schema.tables))
    db.exec('CREATE TABLE IF NOT EXISTS '+name+' ('+columns.concat(name==='plans'?['owner INTEGER NOT NULL REFERENCES users(id)']:[]).join(',')+')')
  const run = (sql,...args) => db.prepare(sql).run(...args)
  const one=(sql,...a)=>db.prepare(sql).get(...a)
  const scope={plans:'owner=?',tasks:'plan IN (SELECT id FROM plans WHERE owner=?)'}
  scope.history=scope.reviews=scope.tasks
  scope.runs=scope.completions='task IN (SELECT id FROM tasks WHERE '+scope.tasks+')'
  function owned(table,id,uid){
    if(!Number.isSafeInteger(id)) deny()
    const r=one('SELECT * FROM '+table+' WHERE id=? AND '+scope[table],id,uid)
    if(!r||r.deleted) deny(404)
    return r
  }
  function state(uid) {
    return Object.fromEntries(Object.keys(schema.tables).map(name =>
      [name, db.prepare('SELECT * FROM '+name+' WHERE '+scope[name]+' ORDER BY 1').all(uid)]))
  }
  function mutate(b,uid) {
    const check = ok => { if (!ok) throw Error('invalid') }
    const str = (v,optional=false) => {
      check(typeof v==='string' && v.length<=500 && (optional || v.trim()))
      return v.trim()
    }
    function date(v,time=false) {
      check(typeof v==='string' && (time ? /^\d{4}-\d\d-\d\dT\d\d:\d\d$/ : /^\d{4}-\d\d-\d\d$/).test(v))
      check(new Date(v+(time?'Z':'T00:00Z')).toISOString().startsWith(v))
      return v
    }
    const row=(table,id)=>owned(table,id,uid)
    if (['plan','task'].includes(b.action)) {
      check(['높음','보통','낮음'].includes(b.priority) && Number.isInteger(b.minutes) && b.minutes>0 && b.minutes<=999999)
      const common=[str(b.title),b.priority,b.minutes]
      if (b.action==='plan') {
        const values=[...common,date(b.start),date(b.end),str(b.goal)]
        check(b.start<=b.end)
        if (b.id!=null) {
          const old=row('plans',b.id)
          run('INSERT INTO history(plan,snapshot) VALUES(?,?)',b.id,JSON.stringify(old))
          run('UPDATE plans SET title=?,priority=?,minutes=?,start=?,end=?,goal=? WHERE id=?',...values,b.id)
          return b.id
        }
        let improvement=''
        if (b.source!=null) {
          row('plans',b.source)
          improvement=db.prepare('SELECT improvement FROM reviews WHERE plan=?').get(b.source)?.improvement
          check(improvement)
        }
        return run('INSERT INTO plans(title,priority,minutes,start,end,goal,source,improvement,owner) VALUES(?,?,?,?,?,?,?,?,?)',...values,b.source??null,improvement,uid).lastInsertRowid
      }
      const values=[...common,date(b.due),str(b.tag,true)]
      if (b.id!=null) {
        row('tasks',b.id)
        run('UPDATE tasks SET title=?,priority=?,minutes=?,due=?,tag=? WHERE id=?',...values,b.id)
      } else run('INSERT INTO tasks(title,priority,minutes,due,tag,plan) VALUES(?,?,?,?,?,?)',...values,row('plans',b.plan).id)
      return
    }
    if (b.action==='review') {
      run('INSERT OR REPLACE INTO reviews(plan,improvement) VALUES(?,?)',row('plans',b.plan).id,str(b.improvement))
      return
    }
    const id=row('tasks',b.task).id
    switch(b.action) {
      case 'done': return void run('INSERT OR IGNORE INTO completions(task) VALUES(?)',id)
      case 'undo': return void run('DELETE FROM completions WHERE task=?',id)
      case 'delete': return void run('UPDATE tasks SET deleted=1 WHERE id=?',id)
      case 'run': {
        const start=date(b.start,true), end=date(b.end,true)
        const minutes=(Date.parse(end+'+09:00')-Date.parse(start+'+09:00'))/60000
        check(minutes>0)
        return void run('INSERT INTO runs(task,start,end,minutes,reason) VALUES(?,?,?,?,?)',id,start,end,minutes,str(b.reason,true))
      }
      default: check(false)
    }
  }
  function migrate(d,uid){
    if(one('SELECT imported FROM users WHERE id=?',uid).imported||one('SELECT id FROM plans WHERE owner=?',uid)) deny(409)
    const p=new Map(),t=new Map()
    for(const k of Object.keys(schema.tables)) if(!Array.isArray(d[k]))deny()
    if(!d.plans.length)deny()
    for(const a of d.plans){
      if(p.has(a.id)||!Number.isSafeInteger(a.id))deny()
      const id=mutate({...a,id:null,action:'plan',source:null},uid)
      p.set(a.id,id)
    }
    for(const a of d.plans){
      if(a.source!=null && !p.has(a.source))deny()
      run('UPDATE plans SET source=?, improvement=? WHERE id=?',p.get(a.source)??null,String(a.improvement??''),p.get(a.id))
    }
    for(const a of d.tasks){
      if(t.has(a.id)||!Number.isSafeInteger(a.id))deny()
      mutate({...a,action:'task',id:null,plan:p.get(a.plan)},uid)
      t.set(a.id,one('SELECT last_insert_rowid() AS id').id)
    }
    for(const a of d.runs)mutate({...a,action:'run',task:t.get(a.task)},uid)
    for(const a of d.completions)run('INSERT INTO completions VALUES(?,?)',t.get(a.task),a.finished)
    for(const a of d.history){
      const h=JSON.parse(a.snapshot)
      h.id=p.get(a.plan)
      h.source=p.get(h.source)??null
      run('INSERT INTO history(plan,snapshot,changed) VALUES(?,?,?)',p.get(a.plan),JSON.stringify(h),a.changed)
    }
    for(const a of d.reviews)mutate({...a,action:'review',plan:p.get(a.plan)},uid)
    for(const a of d.tasks)if(a.deleted)mutate({action:'delete',task:t.get(a.id)},uid)
    run('UPDATE users SET imported=1 WHERE id=?',uid)
  }
  function observe(b,uid){
    const o=JSON.parse(one('SELECT obs FROM users WHERE id=?',uid).obs)
    const now=new Date().toISOString(),date=today()
    const line=x=>{if(typeof x!=='string'||!x.trim()||x.length>500)deny();return x.trim()}
    if(b.action==='start'&&!o.days){
      Object.assign(o,{question:line(b.question),rule:line(b.rule),metric:'하루 실제 집중 시간',unit:'분',started:now,days:[]})
    }else if(b.action==='change'&&o.days?.length===2&&!o.change){
      const rule=line(b.rule)
      if(rule===o.rule)deny()
      o.change={rule,reason:line(b.reason),at:now,refs:o.days.map(d=>d.date)}
    }else if(b.action==='day'&&o.days&&o.days.length<5&&(!o.days.length||date>o.days.at(-1).date)&&
      (o.days.length!==2||o.change)&&Number.isInteger(b.minutes)&&b.minutes>=0&&b.minutes<=1440){
      o.days.push({date,at:now,minutes:b.minutes,note:line(b.note)})
    }else deny(409)
    run('UPDATE users SET obs=? WHERE id=?',JSON.stringify(o),uid)
  }
  let busy=0
  async function verify(password,user){
    if(typeof password!=='string'||password.length<10||password.length>128)deny(401)
    if(busy>=2)deny(429)
    busy++
    try{
      const result=await hash(password,user?.pass.split('$')[4])
      if(user!==undefined&&(!user||!crypto.timingSafeEqual(Buffer.from(result),Buffer.from(user.pass))))deny(401)
      return result
    }finally{busy--}
  }
  const files={'/style.css':'text/css','/app.js':'text/javascript','/account.js':'text/javascript','/icon.svg':'image/svg+xml'}
  const server=http.createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
    res.setHeader('Content-Type','application/json; charset=utf-8')
    const send=(obj={},code=200)=>{res.statusCode=code;res.end(JSON.stringify(obj))}
    try{
      const url=new URL(req.url,'http://localhost').pathname,m=req.method
      const key=digest((req.headers.cookie||'').match(/(?:^|; *)pds=([a-f0-9]{64})(?:;|$)/)?.[1]||'')
      const session=()=>one('SELECT uid,until FROM sessions WHERE key=? AND until>?',key,Date.now())
      const cookie=value=>res.setHeader('Set-Cookie','pds='+value+'; HttpOnly; SameSite=Strict; Path=/; Max-Age='+(value?28800:0)+(process.env.DIARY_HOST==='0.0.0.0'||process.env.NODE_ENV==='production'||req.headers['x-forwarded-proto']==='https'?'; Secure':''))
      if(m==='GET'&&(['/', '/diary'].includes(url)||Object.hasOwn(files,url))){
        const file=files[url]?url.slice(1):session()?'index.html':'login.html'
        res.setHeader('Content-Type',(files[url]||'text/html')+'; charset=utf-8')
        return res.end(fs.readFileSync(path.join(__dirname,file)))
      }
      let b={}
      if(m!=='GET'){
        if(req.headers['sec-fetch-site']==='cross-site'||(req.headers.origin&&new URL(req.headers.origin).host!==req.headers.host))deny(403)
        if(req.headers['content-type']?.split(';')[0]!=='application/json')deny()
        let raw=''
        req.setEncoding('utf8')
        for await(const chunk of req){raw+=chunk;if(raw.length>(url==='/import'?2000000:30000))deny()}
        b=JSON.parse(raw)
      }
      if(m==='POST'&&['/signup','/login'].includes(url)){
        const login=String(b.login||'').trim().toLowerCase()
        if(!/^[a-z0-9_.-]{3,40}$/.test(login))deny()
        const user=one('SELECT * FROM users WHERE login=?',login)
        if(url==='/signup'){
          const pass=await verify(b.password)
          if(!run('INSERT OR IGNORE INTO users(login,pass) VALUES(?,?)',login,pass).changes)deny(409)
          return send({created:true},201)
        }
        await verify(b.password,user||null)
        if(one('SELECT pass FROM users WHERE id=?',user.id)?.pass!==user.pass)deny(401)
        const token=nonce()
        run('DELETE FROM sessions WHERE key=? OR until<=?',key,Date.now())
        run('INSERT INTO sessions VALUES(?,?,?)',digest(token),user.id,Date.now()+lifetime)
        cookie(token)
        return send({ok:true})
      }
      const sess=session()
      if(!sess)deny(401)
      const uid=sess.uid
      const user=one('SELECT * FROM users WHERE id=?',uid)
      if(m==='POST'&&url==='/logout'){
        run('DELETE FROM sessions WHERE key=?',key);cookie('');return send({ok:true})
      }
      if(m==='POST'&&['/password','/erase'].includes(url)){
        await verify(b.password,user)
        const pass=url==='/password'?await verify(b.next):null
        if(!session())deny(401)
        db.exec('BEGIN IMMEDIATE')
        try{
          run('DELETE FROM sessions WHERE uid=?',uid)
          if(pass)run('UPDATE users SET pass=? WHERE id=?',pass,uid)
          else{
            for(const k of ['runs','completions','reviews','history','tasks','plans'])run('DELETE FROM '+k+' WHERE '+scope[k],uid)
            run('DELETE FROM users WHERE id=?',uid)
          }
          db.exec('COMMIT')
        }catch(e){db.exec('ROLLBACK');throw e}
        cookie('');return send({ok:true})
      }
      const item=url.match(/^\/tasks\/(\d+)$/)
      let selected
      if(item&&m==='GET')return send(owned('tasks',Number(item[1]),uid))
      if(item&&['PATCH','DELETE'].includes(m)){
        const task=owned('tasks',Number(item[1]),uid)
        b=m==='DELETE'?{action:'delete',task:task.id}:{...task,action:'task',title:b.title}
      }else if(!(url==='/api'&&['GET','POST'].includes(m))&&!(m==='POST'&&['/import','/observe','/list'].includes(url)))deny(404)
      if(m!=='GET'&&url!=='/list'){
        db.exec('BEGIN IMMEDIATE')
        try{
          if(url==='/import')migrate(b,uid)
          else if(url==='/observe')observe(b,uid)
          else selected=mutate(b,uid)
          db.exec('COMMIT')
        }catch(e){db.exec('ROLLBACK');throw e}
      }
      send({data:{...state(uid),observation:JSON.parse(one('SELECT obs FROM users WHERE id=?',uid).obs),account:user.login},today:today(),until:sess.until,selected})
    }catch(e){
      const status=e.status||400
      send({error:({401:'아이디 또는 비밀번호를 확인하거나 다시 로그인하세요.',403:'요청 거부',404:'자료 없음',409:'중복 또는 순서 오류',429:'잠시 후 다시 시도하세요.'})[status]||'입력과 파일 형식을 확인하세요.'},status)
    }
  })
  server.once('close',()=>db.close())
  return server
}
module.exports=createApp
if(require.main===module)createApp().listen(Number(process.env.PORT||3007),process.env.DIARY_HOST||'127.0.0.1')
