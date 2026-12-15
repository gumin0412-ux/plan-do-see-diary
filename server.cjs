const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')
const { DatabaseSync } = require('node:sqlite')
const schema = require('./contracts/pds-schema-v2.json')
const today = () => new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul'}).format(new Date())

function createApp(file = process.env.DIARY_DB_PATH || path.join(__dirname,'diary.sqlite')) {
  const db = new DatabaseSync(file)
  db.exec('PRAGMA foreign_keys=ON')
  for (const [name,columns] of Object.entries(schema.tables))
    db.exec('CREATE TABLE IF NOT EXISTS '+name+' ('+columns.join(',')+')')
  const run = (sql,...args) => db.prepare(sql).run(...args)
  function state() {
    return Object.fromEntries(Object.keys(schema.tables).map(name =>
      [name, db.prepare('SELECT * FROM '+name+' ORDER BY 1').all()]))
  }
  function mutate(b) {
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
    const row = (table,id) => {
      check(Number.isSafeInteger(id))
      const r=db.prepare('SELECT * FROM '+table+' WHERE id=?').get(id)
      check(r && !r.deleted)
      return r
    }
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
        return run('INSERT INTO plans(title,priority,minutes,start,end,goal,source,improvement) VALUES(?,?,?,?,?,?,?,?)',...values,b.source??null,improvement).lastInsertRowid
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
  const files=new Map([['/',['index.html','text/html']],['/style.css',['style.css','text/css']],['/app.js',['app.js','text/javascript']]])
  files.set('/icon.svg',['icon.svg','image/svg+xml'])
  const server=http.createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store')
    res.setHeader('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; base-uri 'none'")
    try {
      if (files.has(req.url) && req.method==='GET') {
        const [file,type]=files.get(req.url)
        res.setHeader('Content-Type',type+'; charset=utf-8')
        return res.end(fs.readFileSync(path.join(__dirname,file)))
      }
      res.setHeader('Content-Type','application/json')
      if (req.url!=='/api' || !['POST','GET'].includes(req.method)) {
        res.statusCode=404
        return res.end('{}')
      }
      let selected
      if(req.method==='POST') {
        if(req.headers['content-type']!=='application/json') throw Error()
        let raw=''
        req.setEncoding('utf8')
        for await (const chunk of req) {
          raw+=chunk
          if(raw.length>30000) throw Error()
        }
        db.exec('BEGIN IMMEDIATE')
        try { selected=mutate(JSON.parse(raw)); db.exec('COMMIT') }
        catch(e) { db.exec('ROLLBACK'); throw e }
      }
      res.end(JSON.stringify({data:state(),today:today(),selected}))
    } catch {
      res.statusCode=400
      res.end(JSON.stringify({error:'저장 실패. 날짜 순서와 입력값을 확인하세요.'}))
    }
  })
  server.once('close',()=>db.close())
  return server
}
module.exports=createApp
if(require.main===module) {
  const port=Number(process.env.PORT||3000)
  createApp().listen(port,process.env.DIARY_HOST||'127.0.0.1',()=>console.log('http://127.0.0.1:'+port))
}
