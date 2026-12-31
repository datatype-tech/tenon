/** Run two real editor contexts on the same origin, including an older single-record project. */
import assert from 'node:assert/strict'
import {browser,navigate} from './chrome.mjs'

async function openProject(existing){
    const api=await import('./store.js'),vault=await import('./vault.js')
    const db=await vault.database(),encode=text=>new TextEncoder().encode(text)
    const seed=['main.bid','notes.txt','assets'].map(path=>({
        path,editable:path!=='assets',kind:path==='assets'?'dir':path==='main.bid'?'script':'text',
        data:encode('original'),size:8,stamp:'initial'
    }))
    const id=existing||(await vault.create('Storage',seed,'flux')).id
    const overlay=vault.overlay(id)
    const records=(fn,mode='readonly')=>new Promise((resolve,reject)=>{
        const tx=db.transaction('projects',mode)
        const result=fn(tx.objectStore('projects'))
        tx.oncomplete=()=>resolve(result?.result)
        tx.onabort=()=>reject(tx.error)
    })
    const buffers=()=>records(store=>store.getAllKeys(IDBKeyRange.bound(overlay+'.data.',overlay+'.data.\uffff')))
    const open=async()=>api.setup((await vault.project(id)).entries,undefined,id)
    const change=(path,text)=>({path,text,revision:api.get(path).stamp})
    const save=(...files)=>api.write('save',{files})
    const rejected=async promise=>{
        try{await promise;return false}catch(error){return error.status||error.name}
    }
    const calls=[]
    for(const name of ['add','put','delete']){
        const operation=IDBObjectStore.prototype[name]
        IDBObjectStore.prototype[name]=function(...args){
            if(this.name==='projects')calls.push(name)
            return operation.apply(this,args)
        }
    }
    await open()
    Object.assign(window,{api,vault,id,seed,records,buffers,open,change,save,rejected,calls})
    return [id,calls]
}

async function rollback(){
    const original=IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put=function(){
        throw new DOMException('Test failure after staging the binary','QuotaExceededError')
    }
    try{
        const status=await rejected(api.write('upload',{path:'assets/lost.png',data:new Uint8Array(32768)}))
        return [status,!!api.get('assets/lost.png'),(await buffers()).length]
    }finally{IDBObjectStore.prototype.put=original}
}

/** One live file and 32 previous versions should survive after the oldest entries expire. */
async function checkHistory(){
    const large='a'.repeat(32768)
    for(let i=0;i<36;i++)await save(change('main.bid',large+i))
    await open()
    const history=api.history('main.bid')
    const texts=[api.text(api.get('main.bid')),api.text(history[0]),api.text(history.at(-1))]
    return [history.length,...texts.map(text=>text.slice(large.length)),(await buffers()).length]
}

async function legacy(){
    const id=crypto.randomUUID()
    await records(store=>{
        store.add({id,title:'First'},'meta.'+id)
        store.add(seed,'original.'+id)
        store.add({history:new Map(),changes:new Map(),trash:new Map()},vault.overlay(id))
    },'readwrite')
    await vault.retitle(id,'Legacy')
    const project=await vault.project(id)
    await api.setup(project.entries,undefined,id)
    await save(change('main.bid','Compatible'))
    const saved=await records(store=>store.get(vault.overlay(id)))
    const title=(await vault.catalogue()).find(row=>row.id===id).title
    await vault.remove(id)
    return [title,saved.format||1,api.text(saved.changes.get('main.bid'))]
}

/** The production store is a re-export of the startup bundle, which requires the editor DOM. */
const url=new URL(process.argv[2]).href
await browser(false,async({call,script,newPage,errors})=>{
    const start=async(send,evaluate)=>{
        await send('Page.enable')
        await send('Runtime.enable')
        await navigate(send,()=>send('Page.navigate',{url}))
        await evaluate(`(async()=>{
            for(let i=0;i<500;i++){
                if(document.body?.dataset.ready==='true')return
                await new Promise(done=>setTimeout(done,60))
            }
            throw Error('Editor did not initialize before opening the storage test')
        })()`)
        assert.deepEqual(errors,[])
    }
    const run=body=>script('(async()=>{'+body+'})()')
    await start(call,script)
    const [id,opens]=await script('('+openProject+')()')
    assert.deepEqual(opens,[])
    assert.deepEqual(await script('('+rollback+')()'),['QuotaExceededError',false,0])
    const large='assets/Étude.png'
    const other=await newPage('about:blank')
    try{
        await start(other.call,other.script)
        assert.deepEqual(await other.script('('+openProject+')('+JSON.stringify(id)+')'),[id,[]])
        assert.deepEqual(await run(
            "const data=new Uint8Array(1024*1024);data[1024]=82;await api.write('upload',{path:'"+large+"',data});"+
            "const collision=await rejected(api.write('upload',{path:'assets/e\\u0301TUDE.png',data}));"+
            "window.first=(await buffers())[0];calls.length=0;await save(change('main.bid','A'));"+
            "await api.write('duplicate',{path:'"+large+"',destination:'assets/copy.png'});"+
            "return [collision,calls,(await buffers()).length]"),['Error',['put','put'],1])
        assert.deepEqual(await other.script("(async()=>{"+
            "const status=await rejected(save(change('notes.txt','partial'),change('main.bid','B')));"+
            "return [status,api.text(api.get('main.bid')),api.text(api.get('notes.txt')),api.get('assets/copy.png').data[1024]]})()"),
            [409,'A','original',82])
        await other.script("save(change('notes.txt','B'))")
        assert.deepEqual(await run("await save(change('main.bid','C'));await open();"+
            "return [api.text(api.get('main.bid')),api.text(api.get('notes.txt')),api.history('main.bid').length,"+
            "first===(await buffers())[0]]"),['C','B',2,true])
        assert.deepEqual(await run(
            "await api.write('create',{path:'assets/models',folder:true});"+
            "await api.write('duplicate',{path:'assets/copy.png',destination:'assets/models/d.png'});"+
            "const path='assets/models',revision=api.previewTrash(path).revision;"+
            "const {id}=await api.write('trash',{path,revision,stamp:api.get(path).stamp});"+
            "await open();await api.write('restore',{id});await open();"+
            "return [api.get('assets/models/d.png').data[1024],(await buffers()).length]"),[82,1])
        assert.deepEqual(await script('('+checkHistory+')()'),[32,'35','34','3',34])
        await run("await vault.retitle(id,'Changed')")
        assert.equal(await run("return (await vault.project(id)).meta.title"),'Changed')
        assert.deepEqual(await run(
            "const failed=await rejected(vault.create('Bad',[{bad:()=>{}}],'flux'));"+
            "return [failed,(await vault.catalogue()).map(row=>row.title)]"),['DataCloneError',['Changed']])
        assert.equal(await run(
            "await records(store=>store.delete(first),'readwrite');return rejected(open())"),'Error')
        assert.deepEqual(await run(
            "await vault.remove(id);return [(await buffers()).length,await vault.project(id)]"),[0,null])
        assert.equal(await other.script("rejected(save(change('main.bid','orphan')))"),'Error')
    }finally{await other.close()}
    assert.deepEqual(await script('('+legacy+')()'),['Legacy',1,'Compatible'])
    assert.deepEqual(errors,[])
    console.log('Read-only opens, shared bytes, folder restoration, two tabs, legacy data and atomic rollback OK')
})
