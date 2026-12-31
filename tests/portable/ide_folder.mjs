import assert from 'node:assert/strict'

/** Exercise both folder-picker representations with a real origin-private
 * directory. The code under test never receives a path on the test machine. */
export async function folders({evaluate,script,click,until,library,name}){
    await evaluate("window.disk=await navigator.storage.getDirectory();"+
        "window.folders=await import('./project-directory.js');window.docs=(await import('./store.js')).items;"+
        "window.showDirectoryPicker=opts=>opts.mode==='read'?disk.getDirectoryHandle('Rehearsal'):disk")
    await click('#export')
    await click('#popup [title="另存工程文件夹"]')
    await until('!!document.querySelector("dialog[open] input")')
    await click('[data-answer=yes]')
    await until('document.getElementById("toast").innerText.includes("已另存")')
    const result=await evaluate(
        "const handle=await disk.getDirectoryHandle('Rehearsal');"+
        "const entries=await folders.readDirectory(handle);"+
        "const match=entries.length===docs().length&&entries.every(e=>{const original=docs().find(f=>f.path===e.path);"+
        "return original&&(!e.data||e.data.length===original.data.length&&e.data.every((v,i)=>v===original.data[i]))});"+
        "const assets=await handle.getDirectoryHandle('assets');await assets.getDirectoryHandle('灯具',{create:true});"+
        "async function add(dir,name,text){const file=await dir.getFileHandle(name,{create:true});"+
        "const out=await file.createWritable();await out.write(text);await out.close()}"+
        "await add(assets,'说明.txt','陶釉台\\r\\n');"+
        "await add(await handle.getDirectoryHandle('build',{create:true}),'ignored.exe','skip');"+
        "await add(await handle.getDirectoryHandle('.tenon',{create:true}),'ignored.bid','skip');"+
        "let message='';try{await folders.writeDirectory(disk,'Rehearsal',docs())}catch(e){message=e.message}"+
        "const files=entries.filter(e=>e.kind!=='dir').map(e=>({webkitRelativePath:'Project/'+e.path,"+
        "size:e.size,arrayBuffer:()=>e.data.slice().buffer}));"+
        "const filtered=await folders.readDirectory({name:'Project',files});"+
        "return [match,message,filtered.find(f=>f.path==='assets/Courier.glb').size]")
    assert(result[0]);assert.match(result[1],/同名/);assert(result[2]>400000)
    await library()
    await click('[data-new=folder]')
    await name('回读的工程')
    assert(await script('app.files.has("assets/灯具")&&app.files.has("assets/说明.txt")&&'+
        '!app.files.has("build")&&!app.files.has(".tenon")&&app.project.motion'))
    await evaluate('await api.open("assets/说明.txt","source")')
    assert.deepEqual(await script('[app.tab.cm.doc.toString(),app.tab.eol]'),['陶釉台\n','CRLF'])
    await evaluate('await api.open("assets/Courier.tnam","source")')
    assert.equal(await script("JSON.parse(app.tab.cm.doc.toString()).entry"),'Jump')
}
