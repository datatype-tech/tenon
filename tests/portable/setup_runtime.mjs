import assert from 'node:assert/strict'

/** Simulate only the system dialog response. Initialization, status and reset use the real server. */
export async function runtimePanel({click,script,until,resize}){
    assert.equal(await script('el("runtimeHint").textContent'),'TENON_NGX_RUNTIME_DIR')
    assert(!(await script('el("adapterDialog").textContent')).includes('测试 运行库'))
    assert(await script('el("runtimeReset").hidden&&el("runtimeDetails").hidden'))
    await script(`(async()=>{
        const fetchSystem=window.fetch
        const status=await fetchSystem('api/adapter-status',{method:'POST',headers:{'Content-Type':'application/json'},
            body:JSON.stringify({language:'zh'})})
        const report=await status.json()
        window.fetch=(name,options)=>{
            if(name!=='api/runtime-pick')return fetchSystem(name,options)
            window.fetch=fetchSystem
            window.selectionRequest=JSON.parse(options.body)
            const files=['dlss','dlssd','dlssg'].map(feature=>({
                name:'libnvidia-ngx-'+feature+'.so.310.9.16',feature,hash:'ab'.repeat(32)
            }))
            return Promise.resolve(Response.json({...report,revision:report.revision+1,runtime:{source:'session',files}}))
        }
    })()`)
    await click('runtimePick')
    await until('!el("runtimeDetails").hidden&&!el("adapterPick").disabled')
    assert.deepEqual(await script('window.selectionRequest'),{language:'zh'})
    assert.match(await script('el("runtimeHint").textContent'),/超分辨率 · 光线重建 · 帧生成/)
    assert.equal(await script('el("runtimeFiles").querySelectorAll("code").length'),3)
    assert.equal(await script('el("runtimeFiles").querySelector("code").textContent'),'ab'.repeat(32))
    await resize(320,600)
    await script('el("runtimeDetails").open=true')
    assert(await script('el("adapterDialog").scrollWidth<=el("adapterDialog").clientWidth'))
    await click('runtimeReset')
    await until('el("runtimeReset").hidden&&!el("adapterPick").disabled')
    assert(await script('el("runtimeDetails").hidden&&!el("adapterNext").hidden'))
    assert.equal(await script('el("runtimeHint").textContent'),'TENON_NGX_RUNTIME_DIR')
}
