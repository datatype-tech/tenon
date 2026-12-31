/** A preview can edit text immediately. Loading binary data must be repeatable and isolated by project. */
import assert from 'node:assert/strict'
import {createHash,webcrypto} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'
import {initialEntries,materialize,pageURL,tileURL} from '../../editor/ide/web/sample-bytes.js'

if(!globalThis.crypto)globalThis.crypto=webcrypto
const input=Buffer.from('Tenon')
const files=new Map()
const rows=[{kind:'dir',path:'assets'},{kind:'text',path:'main.bid',size:5,editable:true}]
for(let i=0;i<21;i++){
    const data=Uint8Array.of(i,2,4,6)
    const stamp=createHash('sha256').update(data).digest('hex')
    const row={kind:'image',path:'assets/Image'+i+'.jpg',size:data.length,stamp,tile:'AQI=',page:'resources/'+stamp+'.jpg'}
    rows.push(row)
    files.set(row.page,data)
}
const start={'main.bid':input.toString('base64')}
const items=initialEntries(rows,start)
assert.deepEqual(Buffer.from(items[1].data),input)
assert(!('page' in items[2]))
assert.equal(tileURL(items[2]),'data:image/jpeg;base64,AQI=')
assert.equal(pageURL(items[2]),rows[2].page)
assert.equal(pageURL({...items[2]}),undefined)
for(const wrong of [{page:'demo/face.jpg'},{path:'other.jpg'},{stamp:'bad'},{editable:true}]){
    assert.throws(()=>initialEntries([{...rows[2],...wrong}],start))
}
assert.throws(()=>initialEntries(rows,{}))
assert.throws(()=>initialEntries(rows,{'main.bid':'AQI='}))

const original=globalThis.fetch
const calls=new Map()
let active=0,peak=0
globalThis.fetch=async(url,options)=>{
    peak=Math.max(peak,++active)
    await wait(1)
    active--
    const count=calls.get(url)||0
    assert.equal(options.cache,count?'reload':'default')
    calls.set(url,count+1)
    const response=files.get(url).slice()
    if(!count){
        if(url===rows[2].page)response[1]^=16
        if(url===rows[3].page)return new Response(response.subarray(1))
        if(url===rows[4].page)return new Response('',{status:503})
    }
    return new Response(response)
}
try{
    await assert.rejects(materialize(items))
    assert.equal(active,0)
    assert.equal(calls.size,files.size)
    assert(peak<=5)
    for(const entry of items.slice(2,5))assert(!entry.data)
    await Promise.all([materialize(items),materialize(items),materialize(items)])
    await materialize(items)
    for(const [index,item] of items.slice(2).entries()){
        assert.deepEqual(item.data,files.get(pageURL(item)))
        assert.equal(calls.get(pageURL(item)),index<3?2:1)
    }
    console.log('Verified 21 pages, rejected three failures and reloaded only missing assets')
}finally{globalThis.fetch=original}
