/** Exercise file:// image imports including the reverse-order library pair, timing gaps and exports. */
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {readFile} from 'node:fs/promises'
import {setTimeout as wait} from 'node:timers/promises'

export async function inspectFrames({call,script,until,click,change,resize,shot,root},files,rendered=2){
    const total=rendered*2-1
    const select=async paths=>{
        const doc=await call('DOM.getDocument')
        const {nodeId}=await call('DOM.querySelector',{nodeId:doc.root.nodeId,selector:'.frame-zip'})
        await call('DOM.setFileInputFiles',{nodeId,files:paths})
        await until('!document.querySelector(".frame-open").disabled')
    }
    await resize(1450,1010)
    await click('.compare-frames')
    await until('!!document.querySelector("#modal[open] .frame-files")')
    await select(files)
    await until('document.querySelectorAll(".frame-thumb").length==='+total)
    await until('Array.from(document.querySelectorAll(".frame-thumb img")).every(el=>el.naturalWidth>0)')
    const label=()=>script('document.querySelector(".frame-files [role=status]").textContent')
    assert.match(await label(),/device-frames\.zip.*native-frames\.zip/)
    assert.equal(await script('document.querySelector(".frame-mode").value'),'reference')
    await shot('frames')
    await click('.frame-thumb.generated')
    assert(await script('!document.querySelector(".native-picture.compare")'))
    await click('.frame-thumb:last-child')
    await click('.frame-delta')
    await until('document.querySelector(".frame-import").textContent.includes("MAE")')
    await shot('delta')
    await click('.frame-delta')
    await click('.frame-batch summary')
    await click('.frame-measure')
    await until('!document.querySelector(".frame-save-scores").disabled')
    await script('document.querySelector(".frame-save-scores").scrollIntoView({block:"center"})')
    await shot('result')
    await click('.frame-save-scores')
    let doc
    for(let attempt=0;attempt<80&&!doc;attempt++){
        await wait(90)
        try{doc=JSON.parse(await readFile(join(root,'Tenon-frame-comparison.json'),'utf8'))}catch{}
    }
    assert.equal(doc?.summary.pairs,rendered)
    assert.equal(doc.skipped.length,rendered-1)
    assert(!doc.generated)
    assert(doc.summary.mae>0)
    assert.match(doc.sha256.current,/^[a-f0-9]{64}$/)
    assert.match(doc.sha256.reference,/^[a-f0-9]{64}$/)
    assert.notEqual(doc.sha256.current,doc.sha256.reference)
    await click('.frame-swap')
    assert.match(await label(),/native-frames\.zip.*device-frames\.zip/)
    assert.equal(await script('document.querySelectorAll(".frame-thumb").length'),rendered)
    await resize(320,760)
    await until('innerWidth===320')
    assert(await script('((e)=>e.scrollWidth<=e.clientWidth+1)(document.querySelector(".frame-import"))'))
    await shot('frames-320')
    await click('#modal .modal-header button')
    await change('#locale','en')
    await resize(1340,925)
    await click('.compare-frames')
    await until('!!document.querySelector("#modal[open] .frame-files")')
    await select(files.slice().reverse())
    assert.match(await label(),/device-frames\.zip.*native-frames\.zip/)
    await click('#modal [title="Open pixel inspector"]')
    await until('document.querySelectorAll(".pixel-rgba i").length===2')
    await shot('pixels')
    await click('#modal .modal-header button')
    await until('!!document.querySelector("#modal[open] .frame-files")')
    await click('#modal .modal-header button')
    console.log('Standalone comparison OK',JSON.stringify({rendered,skipped:doc.skipped.length,mae:doc.summary.mae}))
}

/** Device and reference must bind by digest, not by the role suggested by a name. */
export async function inspectPair({call,script,until,click,shot,root},files,rendered){
    await click('.compare-frames')
    await until('!!document.querySelector("#modal[open] .frame-files")')
    const doc=await call('DOM.getDocument')
    const {nodeId}=await call('DOM.querySelector',{nodeId:doc.root.nodeId,selector:'.frame-zip'})
    await call('DOM.setFileInputFiles',{nodeId,files})
    await until('!document.querySelector(".frame-open").disabled')
    await until('document.querySelector(".frame-alignment")?.disabled')
    assert.equal(await script('document.querySelector(".frame-alignment").value'),'6')
    assert(await script('document.querySelector(".frame-swap").hidden'))
    await click('.frame-thumb.generated')
    assert(await script('!!document.querySelector(".native-picture.compare")'))
    await click('.frame-thumb:last-child')
    await click('.frame-batch summary')
    await click('.frame-measure')
    await until('!document.querySelector(".frame-save-scores").disabled')
    assert.equal(await script('document.querySelector(".frame-progress").textContent'),
        'Matched '+(rendered*2-1)+' · Skipped 0')
    await script('document.querySelector(".frame-scores").scrollIntoView({block:"center"})')
    await shot('paired')
    const more=join(root,'paired')
    await call('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:more})
    await click('.frame-save-scores')
    let result
    for(let i=0;i<90&&!result;i++){
        await wait(100)
        try{result=JSON.parse(await readFile(join(more,'Tenon-frame-comparison.json'),'utf8'))}catch{}
    }
    assert.equal(result.generated.pairs,rendered-1)
    assert.equal(result.rendered.pairs,rendered)
    assert.deepEqual(result.skipped,[])
    await click('#modal .modal-header button')
    console.log('Reference capture matched',result.summary.pairs,'positions')
}
