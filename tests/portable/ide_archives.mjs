import assert from 'node:assert/strict'
import {scores} from './ide_frame_scores.mjs'
import {writeFile} from 'node:fs/promises'
import {join} from 'node:path'

/** Corrupt a synthetic copy of the real archive, never the object loaded in the viewer. */
async function badArchives(){
    const {zipSync,unzipSync}=await import('./vendor.js')
    const {readFrames}=await import('./frame-reader.js')
    const bytes=new Uint8Array(await window.slots.arrayBuffer())
    const entries=unzipSync(bytes)
    const manifest=JSON.parse(new TextDecoder().decode(entries['review.json']))
    const failures=[]
    async function reject(bytes,name){
        try{
            const item=await readFrames(new Blob([bytes]))
            item.dispose()
            failures.push(name)
        }catch{}
    }
    await reject(bytes.slice(0,-5),'truncated')
    await reject(zipSync(entries,{level:1}),'deflate')
    await reject(zipSync({...entries,'extra.txt':new Uint8Array([1])},{level:0}),'other file')
    const name=manifest.items[0].file
    const broken=entries[name].slice()
    broken[broken.length-1]^=8
    await reject(zipSync({...entries,[name]:broken},{level:0}),'png crc')
    bytes[110]^=16
    await reject(bytes,'zip crc')
    for(const mutate of [
        d=>d.items.reverse(),d=>d.items[1].slot=2,d=>d.items[1].slots=5,d=>d.items[1].index=0,
        d=>d.items[2].ms=1,d=>d.items[2].source='rendered',d=>d.items.pop(),d=>d.items[3].file=name,
        d=>d.generated=3,d=>d.width=1920,d=>d.stride=0,d=>d.rendered=121,d=>d.images='rendered',
        d=>d.items[0].input='0x0',d=>d.items[0].ms=-1,d=>d.backend='unknown',d=>d.version=2
    ]){
        const row=structuredClone(manifest)
        mutate(row)
        const data=new TextEncoder().encode(JSON.stringify(row))
        await reject(zipSync({...entries,'review.json':data},{level:0}),String(mutate))
    }
    return failures
}

/** Copy the four original renders into a sparse reference. No NVIDIA code is used. */
async function makeGrid(){
    const {zipSync,unzipSync}=await import('./vendor.js')
    const bytes=await window.slots.arrayBuffer()
    const digest=await crypto.subtle.digest('SHA-256',bytes)
    const source=Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('')
    const files=unzipSync(new Uint8Array(bytes))
    const doc=JSON.parse(new TextDecoder().decode(files['review.json']))
    const data={}
    const items=doc.items.map((row,index)=>{
        const file='frame_'+String(index).padStart(6,'0')+'.png'
        data[file]=files[row.file]
        return {index,source:'rendered',ms:null,input:doc.width+'x'+doc.height,file}
    })
    const grid={channel:'dlss-fg3',scale:3,spp:1,source}
    const report={...doc,version:2,grid,items,images:'rendered',backend:'cpu',rendered:4,generated:0,samplingHz:90}
    function pack(doc){
        const text=new TextEncoder().encode(JSON.stringify(doc))
        return new Blob([zipSync({...data,'review.json':text},{level:0})])
    }
    window.baseGrid=pack(report)
    window.wrongGrid=pack({...report,grid:{...grid,source:'d'.repeat(64)}})
    window.gapGrid=pack({...report,items:items.filter(row=>row.index!==2)})
}

async function referenceCheck({click,script,evaluate,until},load,shot){
    await evaluate('await ('+makeGrid.toString()+')()')
    for(const name of ['wrongGrid','gapGrid']){
        await load('window.'+name,'Wrong.zip')
        assert(await script('!!document.querySelector(".frame-files .frame-error")'))
    }
    assert.match(await load('window.baseGrid','Reference.zip'),/Reference.zip/)
    await until('document.querySelector(".frame-alignment").value==="3"&&document.querySelector(".frame-alignment").disabled')
    await click('.frame-batch summary')
    await click('.frame-measure')
    await until('!document.querySelector(".frame-save-scores").disabled')
    assert.match(await script('document.querySelector(".frame-scores").innerText'),/0\.000/)
    assert.match(await script('document.querySelector(".frame-batch").innerText'),/90 Hz/)
    await shot('bound-reference')
    await click('#modal .modal-header button')
    await click('.gfx-frames')
    await load('window.baseGrid','Reference.zip')
    await load('window.exported','Mismatch.zip')
    assert(await script('!!document.querySelector(".frame-files .frame-error")'))
    await load('window.slots','Original.zip')
    assert(await script('document.querySelector(".frame-alignment").disabled'))
    assert(await script('document.querySelector(".frame-zip").multiple'))
    assert(await script('document.querySelector(".native-pin").getAttribute("aria-pressed")==="true"'))
    await click('.native-pin')
    assert(await script('!document.querySelector(".frame-files [role=status]").textContent.includes("Reference.zip")'))
    assert.match(await load('window.exported','Unrelated.zip'),/Unrelated.zip/)
    for(const [first,second] of [['slots','baseGrid'],['baseGrid','slots']]){
        const text=await load('window.'+first,first+'.zip','window.'+second,second+'.zip')
        assert(text.includes('slots.zip')&&text.includes('baseGrid.zip'))
        assert(await script('document.querySelector(".frame-alignment").disabled'))
        const frame=await script('document.querySelector(".native-picture .gfx-output").src')
        for(const invalid of ['window.wrongGrid','window.exported','new Blob(["?"])']){
            await load('window.slots','Original.zip',invalid,'Bad.zip')
            assert(await script('!!document.querySelector(".frame-files .frame-error")'))
            assert.equal(await script('document.querySelector(".native-picture .gfx-output").src'),frame)
            assert(await evaluate('const img=new Image();img.src="'+frame+'";await img.decode();return img.naturalWidth>0'))
        }
    }
    assert(await script('document.querySelector(".frame-swap").hidden'))
    const both=await load('window.exported','A.zip','window.exported','B.zip')
    assert.match(both,/^B\.zip.*A\.zip/)
    assert(await script('!document.querySelector(".frame-swap").hidden'))
    await click('.frame-thumb:nth-child(4)')
    const images=()=>script('Array.from(document.querySelectorAll(".native-picture img"),img=>img.src)')
    const before=await images()
    await click('.frame-swap')
    assert.equal(await script('document.querySelector(".frame-seek").valueAsNumber'),3)
    assert.deepEqual(await images(),before.reverse())
    assert.match(await script('document.querySelector(".frame-files [role=status]").textContent'),/^A\.zip.*B\.zip/)
    await load('window.slots','Original.zip','window.exported','Mismatch.zip')
    assert(await script('!!document.querySelector(".frame-files .frame-error")'))
    assert.deepEqual(await images(),before)
    await click('.frame-swap')
    assert.deepEqual(await images(),before.reverse())
    await evaluate('delete window.baseGrid;delete window.wrongGrid;delete window.gapGrid')
}

/** Reopen exported browser bytes, pin a baseline and verify that rejected files preserve the review. */
export async function archives({call,script,evaluate,click,until},shot){
    await call('Emulation.setDeviceMetricsOverride',{width:1340,height:900,deviceScaleFactor:1,mobile:false})
    await click('.gfx-frames')
    await until('!!document.querySelector("#modal[open] .frame-import")')
    const load=async(source,filename,second,other)=>{
        await evaluate('const item=new File(['+source+'],"'+filename+'",{type:"application/zip"});'+
            'const dt=new DataTransfer();dt.items.add(item);'+
            (second?'dt.items.add(new File(['+second+'],"'+other+'"));':'')+
            'const body=document.querySelector(".frame-import");'+
            'body.dispatchEvent(new DragEvent("drop",{dataTransfer:dt,bubbles:true,cancelable:true}))')
        await until('!document.querySelector(".frame-open").disabled')
        return script('document.querySelector(".frame-files [role=status]").textContent')
    }
    assert.match(await load('window.exported','Studio-frames.zip'),/Studio-frames/)
    await until('document.querySelectorAll(".frame-thumb").length===8')
    assert(await script('document.querySelector(".frame-export").hidden'))
    const url=await script('document.querySelector(".native-picture .gfx-output").src')
    assert.match(url,/^blob:/)
    await click('.native-pin')
    assert.match(await load('window.exported','Reference-frames.zip'),/Reference-frames/)
    await until('document.querySelector(".frame-mode").value==="reference"')
    await click('.frame-thumb:nth-child(6)')
    await click('.frame-delta')
    await until('document.querySelector(".frame-import").textContent.includes("MAE 0.000")')
    await click('.frame-delta')
    const before=await script('document.querySelector(".native-picture .gfx-output").src')
    await load('new Blob(["?"])','Bad.zip')
    assert(await script('!!document.querySelector(".frame-files .frame-error")'))
    assert.equal(await script('document.querySelector(".native-picture .gfx-output").src'),before)
    assert.match(await load('window.slots','Test-slots.zip'),/Test-slots/)
    await click('.frame-thumb.generated')
    assert.doesNotMatch(await script('document.querySelector(".frame-position").textContent'),/ms/)
    assert(await script('!document.querySelector(".native-picture.compare")'))
    await scores({call,script,evaluate,click,until},shot)
    assert.deepEqual(await evaluate('return await ('+badArchives.toString()+')()'),[])
    await referenceCheck({click,script,evaluate,until},load,shot)
    await click('#modal .modal-header button')
    await click('.gfx-frames')
    assert.match(await load('window.exported','Gallery-frames.zip'),/Gallery-frames/)
    await click('.frame-thumb:nth-child(5)')
    await until('Array.from(document.querySelectorAll(".frame-thumb img")).every(img=>img.complete&&img.naturalWidth)')
    if(process.env.TENON_EDITOR_SHOTS){
        const url=await evaluate('return await new Promise(resolve=>{const input=new FileReader();'+
            'input.onload=()=>resolve(input.result);input.readAsDataURL(window.exported)})')
        await writeFile(join(process.env.TENON_EDITOR_SHOTS,'native-gallery-frames.zip'),Buffer.from(url.split(',')[1],'base64'))
    }
    await shot('archive')
    await call('Emulation.setDeviceMetricsOverride',{width:390,height:785,deviceScaleFactor:1,mobile:true})
    await until('document.documentElement.clientWidth===390')
    assert(await script('((d)=>d.scrollWidth<=d.clientWidth+1)(document.querySelector(".frame-import"))'))
    await shot('archive-mobile')
    await click('#modal .modal-header button')
    assert(await script('core.dirty(app.tab)'))
    await evaluate('delete window.exported;delete window.slots')
}
