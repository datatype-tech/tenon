import assert from 'node:assert/strict'
import {writeFile} from 'node:fs/promises'
import {join} from 'node:path'

/** Run a real series on the local SDK, then verify exported PNG digests and warm-up exclusion. */
export async function benchmark({click,set,until,script,evaluate,call},shot){
    const checks=await evaluate('return await ('+checkControlFlow.toString()+')()')
    assert.deepEqual(checks,['unavailable','failed','complete changed','complete changed',
        'complete unavailable unavailable',''])
    const baseline=await script('core.textOf(app.tab)')
    const pick=key=>'.bench-choice input[value="'+key+'"]'
    await click('.native-bench summary')
    await set('#native-width','320')
    await set('#native-frames',1)
    assert.equal(await script('document.getElementById("native-warmup").value'),'0')
    await set('#native-frames',3)
    assert.equal(await script('document.getElementById("native-warmup").value'),'1')
    if(await script('document.querySelector(".native-log pre").textContent.includes("provider unavailable")')){
        assert(await script('document.querySelectorAll(".native-bench>.bench-choice input:disabled:not(:checked)").length===5'))
        assert.match(await script('document.querySelector(".bench-note").textContent'),/NVIDIA|NGX/)
    }
    for(const mode of await script('Array.from(document.querySelectorAll(".native-bench>.bench-choice input:checked"),e=>e.value)'))
        await click(pick(mode))
    await set('#native-baseline','compute')
    assert(await script('document.querySelector(".bench-choice input[value=compute]").disabled'))
    await click(pick('cpu'))
    await click(pick('vulkan'))
    assert(await script('document.querySelector(".bench-start").disabled'))
    await click(pick('cpu'))
    await click(pick('vulkan'))
    await set('#native-baseline','cpu')
    await set('#native-frames',120)
    await click('.bench-start')
    await until('document.querySelector(".bench-start").disabled&&!document.querySelector(".native-stop").hidden')
    await click('.native-stop')
    await until('document.querySelector(".native-status").textContent==="已停止"',500)
    assert(await script('!document.querySelector(".bench-result")&&document.querySelector(".bench-export").hidden'))
    await set('#native-frames',3)
    await click('.bench-start')
    await until('document.querySelector(".native-status").textContent.includes("实测完成")',2400)
    const results=await script('Array.from(document.querySelectorAll(".bench-result"),e=>[e.dataset.test,e.dataset.state])')
    assert.deepEqual(results.map(r=>r[0]),['cpu','compute','vulkan'])
    assert.equal(results[0][1],'complete')
    if(process.env.TENON_TEST_RENDERER==='gpu')assert(results.every(r=>r[1]==='complete'),JSON.stringify(results))
    const finished=results.filter(r=>r[1]==='complete')
    if(finished.length>1){
        await click('.bench-result[data-test='+finished.at(-1)[0]+'] button')
        await until('!!document.querySelector(".native-picture.compare")')
        assert.match(await script('document.querySelector(".native-picture .gfx-original").textContent'),/CPU/)
        assert.match(await script('document.querySelector(".native-metrics").textContent'),/已排除预热1/)
    }
    await evaluate('document.querySelector(".native-bench").scrollIntoView({block:"start"})')
    await shot('bench')
    await evaluate('window.benchExport=null;const original=URL.createObjectURL;URL.createObjectURL=function(file){'+
        'window.benchExport=file;URL.createObjectURL=original;return original.call(URL,file)}')
    await click('.bench-export')
    await until('!!window.benchExport')
    const result=await evaluate('return await ('+checkReport.toString()+')()')
    assert.equal(result.schema,'tenon.render-comparison/1')
    assert.equal(result.reference,'cpu')
    for(const device of result.deviceCandidates){
        assert.equal(typeof device.software,'boolean')
        assert.deepEqual(Object.keys(device).sort(),['id','name','software','vendor'])
    }
    if(result.deviceCandidates.length&&result.deviceCandidates.every(d=>d.software))
        assert.match(await script('document.querySelector(".bench-hardware").textContent'),/软件 Vulkan/)
    assert.equal(result.frameGeneration,false)
    assert.equal(result.tests.length,3)
    assert.match(result.draftSha256,/^[a-f0-9]{64}$/)
    assert.match(result.revision,/^[a-f0-9]{64}$/)
    for(const row of result.tests){
        assert(!row.path&&!row.log&&!row.text&&!row.graphics)
        if(row.status!=='complete')continue
        assert(row.digestOk)
        assert.equal(row.backend,row.actual)
        const {skip,count,mean,p95,times}=row.stageMs
        assert.equal(skip,1)
        assert.equal(count,2)
        for(const [i,t] of times.entries()){
            const total=Object.values(row.perStageMs).reduce((sum,column)=>sum+(column[i]??0),0)
            assert(Math.abs(total-t)<1e-8)
        }
        assert.equal(mean,(times[1]+times[2])/2)
        assert.equal(p95,Math.max(...times.slice(1)))
        assert(times.every(t=>t>0))
        if(row.id==='cpu')assert.equal(row.delta,null)
        else assert(row.delta.pairs===1&&row.delta.ssim<=1&&row.delta.mae>=0)
    }
    if(process.env.TENON_EDITOR_SHOTS){
        const base64=await evaluate('const r=new FileReader();r.readAsDataURL(window.benchExport);'+
            'return await new Promise(ok=>r.onload=()=>ok(r.result.split(",")[1]))')
        await writeFile(join(process.env.TENON_EDITOR_SHOTS,'native-comparison.zip'),Buffer.from(base64,'base64'))
    }
    await call('Emulation.setDeviceMetricsOverride',{width:390,height:785,deviceScaleFactor:1,mobile:true})
    await until('document.documentElement.clientWidth===390')
    await evaluate('document.querySelector(".native-bench").scrollIntoView({block:"start"})')
    assert(await script('((d)=>d.scrollWidth<=d.clientWidth+1)(document.querySelector(".native-preview"))'))
    await shot('bench-mobile')
    await call('Emulation.setDeviceMetricsOverride',{width:1340,height:900,deviceScaleFactor:1,mobile:false})
    await set('#native-warmup',0)
    assert(await script('document.querySelector(".bench-export").hidden&&!document.querySelector(".bench-result")'))
    assert.equal(await script('core.textOf(app.tab)'),baseline)
    await click('.native-bench summary')
}

/** Browser-side import exercises the file format without relying on host download permissions. */
async function checkReport(){
    const {unzipSync}=await import('./vendor.js')
    const files=unzipSync(new Uint8Array(await window.benchExport.arrayBuffer()))
    const report=JSON.parse(new TextDecoder().decode(files['report.json']))
    for(const row of report.tests){
        if(row.status!=='complete')continue
        const digest=await crypto.subtle.digest('SHA-256',files[row.file])
        row.digestOk=row.sha256===Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('')
    }
    return report
}

/** Pending, changed, failed and unsupported renders must stay distinct in the UI. */
async function checkControlFlow(){
    const {measure,timings}=await import('./native-bench-data.js')
    const {featureNotes}=await import('./ngx-inspector.js')
    const features=featureNotes({sr:{available:true},rr:{available:false,minimumDriver:'580.07',
        initialization:'0xbad0000c',needsDriverUpdate:true},fg:{available:null,queryError:'0xbad00005'}})
    if(features.length!==3||!features[1].includes('580.07')||!features[1].includes('0xbad0000c')||
        !features[2].includes('0xbad00005')||!features[2].includes('未知')||featureNotes(null).length)
        throw Error('Capability notes')
    const bytes=featureNotes({sr:{available:true,memory:{kind:'allocated',bytes:8589934592}},
        rr:{available:true,memory:{kind:'allocated',bytes:null,queryError:'0xbad0000c'}},
        fg:{available:true,memory:{kind:'estimated',bytes:131072000}}})
    if(!bytes[0].includes('8192.00 MiB')||!bytes[0].includes('含缓存')||!bytes[1].includes('未知')||
        !bytes[2].includes('估算显存 125.00 MiB'))throw Error('NGX memory units')
    const {rounded}=await import('./frame-quality.js')
    if(rounded(0)!=='0.000'||rounded(.0001)!=='<0.001'||rounded(.9999999,4,1)!=='>0.9999'||
        rounded(1,4,1)!=='1.0000'||rounded(99.999,1,100)!=='>99.9')throw Error('Misleading display')
    const times=timings([900,...Array.from({length:20},(_,i)=>i+1)],1)
    if(times.mean!==10.5||times.p95!==19||times.count!==20)throw Error('Bad quantile')
    for(const [data,skip] of [[[1],1],[[1],-.5],[[0,NaN],1],[[1,-1],0],[[],0]]){
        let ok=false
        try{timings(data,skip)}catch{ok=true}
        if(!ok)throw Error('Expected invalid timing rejection')
    }
    const plan=['cpu','compute','vulkan'].map(backend=>({id:backend,request:{backend,width:320,frames:1}}))
    const result={status:'complete',width:320,height:180,inputs:['320x180'],log:'',image:'unused',
        backend:'cpu',snapshot:{id:'a'.repeat(64),draft:'d'.repeat(64)},
        trace:{traceEvents:[{ph:'X',cat:'tenon',name:'trace',args:{frame:0},dur:310}]}}
    const simulate=async(first,second,stop=false)=>{
        const job={abort:new AbortController()},queries=[]
        const rows=await measure(plan,0,job,async request=>{
            queries.push(request)
            if(stop)job.stop=true
            return queries.length===1?first:second
        },()=>{})
        if(queries[0].series!=='new'||queries.some(q=>q.window||q.action!=='render')||
            new Set(queries.map(q=>q.token)).size!==queries.length||
            queries.slice(1).some(q=>q.series!==result.snapshot.id))throw Error('Series tokens invalid')
        return rows.map(row=>row.status).join(' ')
    }
    const missing={status:'unavailable'},invalid={...result,trace:{traceEvents:[]}}
    return [await simulate(missing),await simulate(invalid),await simulate(result,{status:'changed'}),
        await simulate(result,{...result,snapshot:{id:'b'.repeat(64)}}),await simulate(result,missing),
        await simulate(result,result,true)]
}

