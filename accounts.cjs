const fs = require('node:fs')
const { DatabaseSync } = require('node:sqlite')
const { randomBytes, createHash, scrypt, timingSafeEqual } = require('node:crypto')
const derive = require('node:util').promisify(scrypt)
const digest = value => createHash('sha256').update(value).digest('hex')
const lifetime = 86400

function backup(db,file) {
  const dest = file+'.backup-'+Date.now()+'.sqlite'
  fs.writeFileSync(dest,'',{flag:'wx',mode:0o600})
  db.prepare('VACUUM INTO ?').run(dest)
  const copy = new DatabaseSync(dest,{readOnly:true})
  try {
    if(copy.prepare('PRAGMA integrity_check').get().integrity_check!=='ok') throw Error('백업 검사 실패')
  } finally { copy.close() }
  console.log('백업 완료',dest)
}

function initialize(db,file,schema) {
  db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000')
  const exists = name => db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name)
  if(exists('users') && (!exists('owners') || !db.prepare('PRAGMA table_info(users)').all().some(c=>c.name==='username')))
    throw Error('호환되지 않는 계정 DB입니다. 6단계 DB 또는 새 파일을 지정하세요.')
  if(exists('plans') && !exists('owners')) backup(db,file)
  db.exec('BEGIN IMMEDIATE')
  try {
    for(const [name,columns] of Object.entries(schema.tables))
      db.exec('CREATE TABLE IF NOT EXISTS '+name+' ('+columns.join(',')+')')
    db.exec(`
      CREATE TABLE IF NOT EXISTS users(
        id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL,
        salt TEXT NOT NULL, hash BLOB NOT NULL);
      CREATE TABLE IF NOT EXISTS owners(
        plan INTEGER PRIMARY KEY REFERENCES plans(id),
        user_id INTEGER NOT NULL REFERENCES users(id));
      CREATE INDEX IF NOT EXISTS owner_lookup ON owners(user_id);
      CREATE TABLE IF NOT EXISTS sessions(
        token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id),
        expires INTEGER NOT NULL);
      COMMIT`)
  } catch(e) { db.exec('ROLLBACK'); throw e }
}

// Only the local database operator can assign legacy records.
function linkLegacy(file,username) {
  if(!fs.existsSync(file)) throw Error('DB 파일 없음')
  const db = new DatabaseSync(file)
  try {
    db.exec('PRAGMA foreign_keys=ON')
    const user=db.prepare('SELECT id FROM users WHERE username=?').get(username)
    if(!user) throw Error('계정 없음')
    const pending='SELECT id FROM plans WHERE id NOT IN (SELECT plan FROM owners)'
    if(!db.prepare(pending).get()) throw Error('미연결 계획 없음')
    backup(db,file)
    db.exec('BEGIN IMMEDIATE')
    if(db.prepare('PRAGMA foreign_key_check').get()) throw Error('기존 데이터 관계 오류')
    const result=db.prepare('INSERT INTO owners(plan,user_id) SELECT id,? FROM ('+pending+')').run(user.id)
    db.exec('COMMIT')
    console.log(username,'연결 계획 수',result.changes)
  } finally { db.close() }
}

function accounts(db) {
  const run=(sql,...args)=>db.prepare(sql).run(...args)
  const secure=process.env.COOKIE_SECURE==='1'?'; Secure':''
  function session(req) {
    const token=req.headers.cookie?.match(/(?:^|;\s*)pds=([a-f0-9]{64})(?:;|$)/)?.[1]
    if(!token) return
    return db.prepare(`SELECT users.id, username, token_hash FROM sessions
      JOIN users ON users.id=sessions.user_id WHERE token_hash=? AND expires>?`).get(digest(token),Date.now())
  }
  function revoke(req,res) {
    const current=session(req)
    if(current) run('DELETE FROM sessions WHERE token_hash=?',current.token_hash)
    res.setHeader('Set-Cookie','pds=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0'+secure)
  }
  async function auth(req,res,body,send) {
    if(req.url==='/logout') {
      revoke(req,res)
      return send(200,{})
    }
    const {username,password}=body
    if(typeof username!=='string'|| !/^[a-zA-Z0-9_가-힣]{3,24}$/.test(username))
      return send(400,{error:'아이디는 한글, 영문, 숫자, 밑줄 3~24자로 입력하세요.'})
    const name=username.toLowerCase()
    const user=db.prepare('SELECT * FROM users WHERE username=?').get(name)
    if(req.url==='/check') return send(200,{available:!user})
    if(typeof password!=='string'||password.length<8||password.length>128)
      return send(400,{error:'비밀번호를 8~128자로 입력하세요.'})
    const signup=req.url==='/signup'
    const salt=(!signup&&user?.salt)||randomBytes(16).toString('hex')
    const hash=await derive(password,salt,64,{N:32768,r:8,p:3,maxmem:64*1024*1024})
    if(signup) {
      const result=run('INSERT INTO users(username,salt,hash) VALUES(?,?,?) ON CONFLICT(username) DO NOTHING',name,salt,hash)
      if(!result.changes) return send(409,{error:'이미 사용 중인 아이디입니다.'})
      return send(201,{})
    }
    if(!user||!timingSafeEqual(user.hash,hash)) return send(401,{error:'아이디와 비밀번호를 확인하세요.'})
    revoke(req,res)
    const token=randomBytes(32).toString('hex')
    run('DELETE FROM sessions WHERE expires<=?',Date.now())
    run('INSERT INTO sessions VALUES(?,?,?)',digest(token),user.id,Date.now()+lifetime*1000)
    res.setHeader('Set-Cookie','pds='+token+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+lifetime+secure)
    send(200,{})
  }
  return {session,auth}
}
module.exports={initialize,accounts,linkLegacy}
if(require.main===module) {
  if(process.argv[2]!=='--link-all-unowned'||!process.argv[3]) throw Error('대상 계정 확인 필요')
  linkLegacy(process.env.DIARY_DB_PATH||require('node:path').join(__dirname,'diary.sqlite'),process.argv[3])
}
