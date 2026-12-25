// Local tests. No account on the hosted site is contacted.
import { Database,Bucket } from './adapter.mjs'
import { readFileSync } from 'node:fs'
import { createHash,randomBytes } from 'node:crypto'
import { deflateRawSync,crc32 } from 'node:zlib'
import assert from 'node:assert/strict'

// A small XML tree double for the fixed spreadsheet fixture. Real browsers supply DOMParser.
class FixtureDOMParser{
 parseFromString(xml){
   const element=(localName,attrs={})=>({
     localName,children:[],textContent:'',
     attributes:Object.entries(attrs).map(([key,value])=>({localName:key.split(':').at(-1),value})),
     getAttribute:key=>attrs[key]??null,hasAttribute:key=>Object.hasOwn(attrs,key),
     getElementsByTagNameNS(ns,tag){
       return this.children.flatMap(child=>[...(child.localName===tag?[child]:[]),...child.getElementsByTagNameNS(ns,tag)])
     }
   })
   const root=element('document')
   let node=root
   for(const token of xml.match(/<[^>]*>|[^<]+/g)){
     if(token.startsWith('<?'))continue
     if(token.startsWith('</'))node=node.parentNode
     else if(token.startsWith('<')){
       const attrs=Object.fromEntries([...token.matchAll(/([\w:.-]+)="([^"]*)"/g)].map(m=>[m[1],m[2]]))
       const child=element(token.match(/^<([\w:.-]+)/)[1].split(':').at(-1),attrs)
       child.parentNode=node;node.children.push(child)
       if(!token.endsWith('/>'))node=child
     }else node.textContent+=token
   }
   return root
 }
}
function zipXml(entries){
 const data=[],toc=[]
 let start=0
 for(const [path,text] of Object.entries(entries)){
   const name=Buffer.from(path),source=Buffer.from(text),bytes=deflateRawSync(source)
   const local=Buffer.alloc(30),meta=Buffer.alloc(46)
   local.writeUInt32LE(0x04034b50);meta.writeUInt32LE(0x02014b50)
   local.writeUInt16LE(20,4);local.writeUInt16LE(8,8)
   local.writeUInt32LE(crc32(source),14)
   local.writeUInt32LE(bytes.length,18);local.writeUInt32LE(source.length,22)
   local.writeUInt16LE(name.length,26)
   local.copy(meta,6,4,30);meta.writeUInt32LE(start,42)
   data.push(local,name,bytes);toc.push(meta,name)
   start+=local.length+name.length+bytes.length
 }
 const end=Buffer.alloc(22),directory=Buffer.concat(toc)
 end.writeUInt32LE(0x06054b50);end.writeUInt16LE(toc.length/2,8);end.writeUInt16LE(toc.length/2,10)
 end.writeUInt32LE(directory.length,12);end.writeUInt32LE(start,16)
 return Buffer.concat([...data,directory,end])
}
async function localFileChecks(){
 const code=readFileSync('src/import.js','utf8')
 const roster=Function('DOMParser',code+'\nreturn TeamRoster')(FixtureDOMParser)
 const parse=s=>roster.roster(roster.delimited(s))
 assert.deepEqual(parse('\ufeff部署,備考,氏名\r\n総務,ignored,"鈴木,太郎"\r\n\r\n'),[{number:2,name:'鈴木,太郎',dept:'総務'}])
 assert.equal(parse('佐藤 和美\t東京\n石川\t大阪')[1].dept,'大阪')
 assert.equal(parse('氏名\n"田""中"')[0].name,'田"中')
 assert.throws(()=>parse('ID,部署\n123,一般'))
 assert.throws(()=>parse('氏名,部署\n"引用符'))
 assert.throws(()=>parse('山田\n'.repeat(2001)))
 const sjis=Buffer.from('8e8196bc2c95948f900d0a8e5293632c90a78dec','hex')
 assert.equal((await roster.file(new File([sjis],'employees.csv')))[0].dept,'制作')
 const sheet={
   'xl/workbook.xml':'<workbook><sheets><sheet state="hidden" r:id="hidden"/><sheet r:id="s1"/></sheets></workbook>',
   'xl/_rels/workbook.xml.rels':'<Relationships><Relationship Id="s1" Type="xl/worksheet" Target="/xl/worksheets/sheet1.xml"/><Relationship Id="str" Type="xl/sharedStrings" Target="sharedStrings.xml"/></Relationships>',
   'xl/sharedStrings.xml':'<sst><si><t>氏名</t></si><si><r><t>山</t></r><r><t>田</t></r><rPh><t>やまだ</t></rPh></si></sst>',
   'xl/worksheets/sheet1.xml':`<worksheet><sheetData>
    <row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="inlineStr"><is><t>部署</t></is></c></row>
    <row r="2" hidden="1"><c r="A2" t="inlineStr"><is><t>非表示</t></is></c></row>
    <row r="3"><c r="A3" t="s"><v>1</v></c><c r="C3" t="inlineStr"><is><t>経理</t></is></c></row>
    <row r="4"><c r="A4"><f>1+1</f><v>2</v></c></row>
   </sheetData></worksheet>`
 }
 const rows=await roster.file(new File([zipXml(sheet)],'staff.xlsx'))
 assert.equal(rows.length,2)
 assert.deepEqual(rows[0],{number:3,name:'山田',dept:'経理'})
 assert.match(roster.review(rows,{users:[]})[1].reason,/数式/)
 await assert.rejects(roster.file(new File([zipXml({...sheet,'xl/workbook.xml':'<!DOCTYPE x>'})],'invalid.xlsx')))
 const bad=zipXml(sheet)
 bad.writeUInt32LE(9000000,bad.indexOf(Buffer.from([80,75,1,2]))+24)
 await assert.rejects(roster.file(new File([bad],'too-large.xlsx')))
 const reviewed=roster.review(parse('氏名,部署\n魚,経理\n田 中,総務\n田中,総務\n犬,経理\n+dog,営業\n,営業'),{users:[{name:'魚',dept:'経理'}],invites:[{name:'犬',dept:'経理'}]})
 assert.deepEqual(reviewed.map(r=>r.reason),['登録済み','','重複','招待中','数式・制御文字','氏名なし'])
 assert.equal(roster.csv([['=1','＋2','@a','"a"','x,y']]),`"'=1","'＋2","'@a","""a""","x,y"\r\n`)
 console.log('Import checks OK. UTF-8, Shift_JIS, paste, XLSX, formulas, size bounds, duplicate preview and safe CSV')
}
async function workerChecks(){
 const source=readFileSync('dist/server/index.js','utf8')
 const site=(await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'))).default
 const setup=randomBytes(16).toString('hex'),password=randomBytes(16).toString('hex')
 const env={DB:new Database(),BUCKET:new Bucket(),KANRI_FIRST_HASH:createHash('sha256').update(setup).digest('hex'),KANRI_PASSWORD_PEPPER:randomBytes(24).toString('hex')}
 const owner={},member={}
 async function api(user,op,data,status=200){
   const headers={'x-kanri':'1','content-type':'application/json',cookie:user.cookie||''}
   const req=new Request('https://unit.invalid/api/'+op,{method:data?'POST':'GET',headers,body:data?JSON.stringify(data):null})
   const res=await site.fetch(req,env,{waitUntil(){}})
   const body=await res.json()
   assert.equal(res.status,status,body.error||op)
   if(res.headers.has('set-cookie'))user.cookie=res.headers.get('set-cookie').split(';')[0]
   return body
 }
 await api(owner,'join',{code:setup,login:'team.admin',password,name:'管理者'})
 const batch=(rows,status=200)=>api(owner,'team',{op:'batchInvite',rows},status)
 const rows=Array.from({length:100},(_,i)=>({name:'社員'+i,dept:'開発'}))
 await batch([...rows,{name:'追加'}],400)
 await batch([{name:'社員1'},{name:'社員2',login:'preset'}],400)
 await batch([{name:'社員1',role:'admin'}],400)
 await batch([{name:'社員1',password}],400)
 await batch([{name:'=式'}],400)
 await batch([{name:' '}],400)
 assert.equal((await api(owner,'view')).invites.length,0)
 const bulk=await batch(rows)
 assert.equal(bulk.issued.length,100)
 assert.equal(new Set(bulk.issued.map(row=>row.invite)).size,100)
 assert(bulk.issued.every(row=>Math.abs(row.expiry-Date.now()-48*3600000)<10000))
 assert.equal(bulk.view.users.length,1)
 assert(!JSON.stringify(bulk.view).includes(bulk.issued[0].invite))
 assert(bulk.view.invites.every(row=>!row.legacy&&row.role==='member'&&!('login' in row)))
 assert.equal((await batch(rows)).issued.length,0)
 assert.deepEqual((await batch([{name:'管理者'},{name:' 社 員０ ',dept:'開発'},{name:'社員0',dept:'営業'},{name:'社員0',dept:'営業'}])).issued.map(r=>r.index),[2])
 const raced=await Promise.all([1,2].map(()=>batch([{name:'同時招待'}])))
 assert.equal(raced.reduce((count,r)=>count+r.issued.length,0),1)
 const [first,second]=bulk.issued
 const replace={op:'reinvite',ref:first.ref}
 const newer=await api(owner,'team',replace)
 assert(newer.invite!==first.invite&&newer.ref!==first.ref&&newer.named)
 await api(owner,'team',replace,409)
 await api({},'join',{login:'chosen',password,code:first.invite},403)
 const joined=await api(member,'join',{login:'chosen',password,code:newer.invite,role:'admin',name:'変更'})
 assert.equal(joined.login,'chosen')
 assert.equal(joined.users.at(-1).name,'社員0')
 assert.equal(joined.users.at(-1).role,'member')
 assert(!joined.invites)
 await api(owner,'team',{op:'reinvite',ref:newer.ref},409)
 await api(member,'team',{op:'batchInvite',rows},403)
 await api(member,'team',{op:'reinvite',ref:second.ref},403)
 await api(owner,'team',{op:'cancelInvite',ref:second.ref})
 await api({},'join',{login:'chosen2',password,code:second.invite},403)
 const elevated=await api(owner,'team',{op:'addUser',name:'別の管理者',role:'admin',current:password})
 const ref=elevated.view.invites.find(r=>r.name==='別の管理者').ref
 await api(owner,'team',{op:'reinvite',ref},403)
 const authorized=await api(owner,'team',{op:'reinvite',ref,current:password})
 assert(authorized.view.invites.some(r=>r.ref===authorized.ref&&r.role==='admin'))
 const storage=JSON.stringify(env.DB.db.prepare('SELECT * FROM kr_invitations').all())
 assert(!bulk.issued.some(r=>storage.includes(r.invite)))
 console.log('Invitation checks OK. 100 unique one-time links, race, access, cancel, reissue, roles, identity and privacy')
}
try{
 await localFileChecks()
 await workerChecks()
}catch(e){
 console.error(String(e.stack).split('\n').filter(line=>!line.includes('data:text/javascript')).join('\n').slice(0,1300))
 process.exitCode=1
}
