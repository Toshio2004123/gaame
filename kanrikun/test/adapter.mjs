// In-memory data bindings for the development script and integration tests.
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'
import assert from 'node:assert/strict'
class Statement{
 constructor(db,sql,args=[]){this.db=db;this.sql=sql;this.args=args}
 bind(...args){return new Statement(this.db,this.sql,args)}
 async first(){return this.db.prepare(this.sql).get(...this.args)||null}
 async run(){this.db.prepare(this.sql).run(...this.args);return {success:true}}
 read(){return {results:this.db.prepare(this.sql).all(...this.args),success:true}}
 async all(){return this.read()}
}
export class Database{
 constructor(){
   this.db=new DatabaseSync(':memory:')
   const sql=readdirSync('drizzle').filter(n=>/^\d+.*\.sql$/.test(n)).sort().map(n=>readFileSync('drizzle/'+n,'utf8')).join('\n--> statement-breakpoint\n')
   for(const stmt of sql.split('--> statement-breakpoint')){
     const text=stmt.trim()
     assert.equal((text.match(/;/g)||[]).length,1)
     this.db.exec(text)
   }
 }
 prepare(sql){return new Statement(this.db,sql)}
 async batch(list){
   this.db.exec('BEGIN IMMEDIATE')
   try{const rows=list.map(q=>q.read());this.db.exec('COMMIT');return rows}
   catch(err){this.db.exec('ROLLBACK');throw err}
 }
}
export class Bucket{
 constructor(){this.items=new Map()}
 async put(k,body){const bytes=await new Response(body).arrayBuffer();this.items.set(k,bytes);return {size:bytes.byteLength}}
 async get(k){return this.items.has(k)?{body:new Response(this.items.get(k)).body}:null}
 async delete(k){this.items.delete(k)}
}
