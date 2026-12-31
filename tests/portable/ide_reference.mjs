import assert from 'node:assert/strict'
import {writeFile} from 'node:fs/promises'
import {join} from 'node:path'

/** Compare a real sample grid, including a round trip through both uncompressed ZIPs. */
export async function compareLocal({call,script,evaluate,set,until,click},shot){
    const size=async(width,height,mobile)=>{
        await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile})
        await until('document.documentElement.clientWidth==='+width)
    }
    await size(1340,932,false)
    await set('#native-quality','clean')
    await set('#native-rate','3')
    assert(await script('document.querySelector(".native-run").disabled'))
    await set('#native-frames','3')
    await set('#native-width','1920')
    assert(await script('document.querySelector(".native-run").disabled'))
    await set('#native-width','640')
    assert(await script('!document.querySelector(".native-run").disabled'))
    await click('.native-run')
    await until('document.querySelector(".native-status").textContent.includes("90 fps")',1400)
    assert.equal(await script('document.querySelector(".frame-alignment").value'),'3')
    assert.match(await script('document.querySelector(".frame-caption").textContent'),/实渲基准 #7/)
    await evaluate('document.querySelector(".native-preview").scrollTop=0')
    await shot('reference')
    await click('.frame-batch summary')
    await click('.frame-measure')
    await until('!document.querySelector(".frame-save-scores").disabled',400)
    assert.match(await script('document.querySelector(".frame-progress").textContent'),/配对 3 张，跳过 0/)
    const input=await evaluate('return await ('+roundTrip.toString()+')()')
    assert.deepEqual(input,[[30,3],[90,7]])
    if(process.env.TENON_EDITOR_SHOTS){
        for(const [key,file] of [['gridCurrent','Current'],['gridReference','Reference']]){
            const bytes=await evaluate('const reader=new FileReader();reader.readAsDataURL(window.'+key+');'+
                'return await new Promise(resolve=>reader.onload=()=>resolve(reader.result.split(",")[1]))')
            await writeFile(join(process.env.TENON_EDITOR_SHOTS,'Tenon-'+file+'-Grid.zip'),Buffer.from(bytes,'base64'))
        }
    }
    await click('.frame-batch summary')
    await until('document.querySelector(".frame-caption").textContent.includes("实渲基准 #7")')
    await size(390,785,true)
    assert(await script('((d)=>d.scrollWidth<=d.clientWidth+1)(document.querySelector(".native-preview"))'))
    await evaluate('document.querySelector(".native-reference").scrollIntoView({block:"center"})')
    await shot('reference-mobile')
    console.log('Paired local review | 3 draws @30, 7 @90, automatic 3x, ZIP round trip and mobile OK')
}

async function roundTrip(){
    const {readFrames}=await import('./frame-reader.js')
    const create=URL.createObjectURL
    const entries=[]
    for(const [sel,key] of [['.frame-export','gridCurrent'],['.frame-export-base','gridReference']]){
        try{
            URL.createObjectURL=file=>{window[key]=file;return create.call(URL,file)}
            await document.querySelector(sel).onclick()
        }finally{
            URL.createObjectURL=create
        }
        const take=await readFrames(window[key])
        entries.push([take.samplingHz,take.samples.length])
        take.dispose()
    }
    return entries
}
