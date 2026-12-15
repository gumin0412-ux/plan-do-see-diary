const path=require('node:path')
process.env.DIARY_HOST='127.0.0.1'
process.env.NODE_ENV='development'
require('./server.cjs')(path.join(__dirname,'stage7.sqlite')).listen(3007,'127.0.0.1',()=>console.log('http://127.0.0.1:3007/diary'))
