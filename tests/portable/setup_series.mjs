/** Exercise the actual game library and save the report produced by its browser UI. */
import assert from 'node:assert/strict'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {browser,navigate} from './chrome.mjs'
import {checkPacing} from './setup_pacing.mjs'
import {rankSeries} from '../../tools/setup/installer/ui/bench-rank.js'

checkPacing()

const [url,platform,output]=process.argv.slice(2)
const root=resolve(output),fixture=platform==='fixture',project=fixture?'meridian':process.env.TENON_TRIAL_GAME==='lantern'?'lantern':'flux'
await mkdir(root,{recursive:true})
await browser(false,async({call,script,newPage,errors})=>{
    const until=async(expression,ms=18000)=>{
        const deadline=Date.now()+ms
        while(Date.now()<deadline){
            assert.deepEqual(errors,[])
            if(await script(expression))return
            await wait(100)
        }
        throw Error(expression+' '+await script('document.body.innerText.slice(-1100)'))
    }
    const click=id=>script('el("'+id+'").click()')
    const toggle=index=>script('document.querySelectorAll("#benchPlans input")['+index+'].click()')
    const change=(id,value)=>script('el("'+id+'").value="'+value+'";el("'+id+'").dispatchEvent(new Event("change"))')
    const resize=(width,height)=>call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false})
    async function shot(name){
        await wait(180)
        const width=await script('[el("benchDialog").scrollWidth,el("benchDialog").clientWidth]')
        assert(width[0]<=width[1],width.join('/'))
        const {data}=await call('Page.captureScreenshot',{format:'png'})
        await writeFile(join(root,'batch-'+platform+'-'+name+'.png'),Buffer.from(data,'base64'))
    }
    async function open(){
        await click('benchmark')
        await until('el("benchDialog").open&&!el("benchClose").disabled')
    }
    async function download(id){
        await click('benchSave')
        const name='Tenon-'+project+'-'+(fixture?'2560x1080':'540p')+'-'+id+'.json'
        for(let i=0;i<100;i++){
            await wait(100)
            try{return JSON.parse(await readFile(join(root,name),'utf8'))}catch{}
        }
        throw Error('Missing export '+name)
    }
    for(const key of ['Page','Runtime','Log'])await call(key+'.enable')
    await resize(1180,1016)
    await call('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:root})
    await navigate(call,()=>call('Page.navigate',{url}))
    await until('document.querySelectorAll("#list button").length===13')
    await script('window.el=id=>document.getElementById(id)')
    await script('document.querySelector("[data-game='+project+']").click()')
    await click('device')
    await change('device-height',fixture?'2560x1080':'540')
    await change('device-rays','true')
    await change('device-frames','2x')
    await change('device-reflex',fixture?'off':'auto')
    const dynamic=!fixture&&process.env.TENON_CHECK_DYNAMIC==='1'
    if(dynamic)await change('device-target','60')
    await change('deviceScope','modes')
    await click('deviceScan')
    await until('!el("deviceScan").disabled&&!el("deviceExport").hidden',120000)
    const count=fixture?4:5
    assert.equal(await script('document.querySelectorAll("#deviceChoices [data-status=ready]").length'),count)
    await click('deviceClose')
    assert(!await script('el("device").hasAttribute("data-active")'))
    await open()
    await change('benchMode','series')
    assert.equal(await script('el("benchHeight").value'),fixture?'2560x1080':'540')
    assert(await script('el("benchHeight").disabled'))
    assert.equal(await script('document.querySelectorAll("#benchPlans input:checked").length'),count)
    for(let i=1;i<count;i++)await toggle(i)
    assert(await script('el("benchAction").disabled'))
    for(let i=1;i<count;i++)await toggle(i)
    await shot('start')
    if(fixture){
        await click('benchAction')
        await until('document.querySelectorAll("#benchPlans [data-state=done]").length===2')
        await click('benchAction')
        await until('el("benchPhase").dataset.phase==="stopped"')
        const stopped=await download(1)
        assert.equal(stopped.rows.length,2)
        assert.equal(stopped.settings.series.length,count)
        await click('benchEdit')
        assert.equal(await script('document.querySelectorAll("#benchPlans input:checked").length'),count)
    }
    await click('benchAction')
    console.log('Measuring native +',count,'checked profiles')
    await until('el("benchPhase").dataset.phase==="native"||el("benchPhase").dataset.phase==="device"')
    assert(await script('el("benchClose").disabled&&el("benchMode").disabled'))
    await until('el("benchPhase").dataset.phase==="device"',196000)
    await shot('progress')
    let completed=-1
    for(let i=0;i<(fixture?80:1200);i++){
        const [phase,done]=await script('[el("benchPhase").dataset.phase,el("benchCount").textContent]')
        if(completed!==done){console.log(phase,done);completed=done}
        if(phase!=='device')break
        await wait(900)
    }
    assert.equal(await script('el("benchPhase").dataset.phase'),fixture?'partial':'done')
    const data=await download(fixture?2:1)
    assert.equal(data.format,'tenon.benchmark-series.v1')
    assert.equal(data.platform,fixture?'linux':platform)
    assert.equal(data.native.frames,40)
    assert.equal(data.native.generated,0)
    assert.equal(data.rows.length,count)
    assert.equal(data.settings.series.length,count)
    for(const [i,row] of data.rows.entries()){
        if(fixture&&i===3){assert.deepEqual(row,{phase:'unsupported'});continue}
        assert.equal(row.phase,'done')
        const plan=data.settings.series[i]
        assert.equal(plan.target,dynamic&&plan.mode!=='dlaa'?60:0)
        assert(row.device.test)
        assert.equal(row.device.frames,40)
        assert.equal(row.device.generated,40)
        assert.deepEqual(row.device.adapter,data.native.adapter)
    }
    await script('el("benchPlans").children[1].click()')
    assert(await script('el("benchPlans").children[1].getAttribute("aria-pressed")==="true"'))
    assert.match(await script('el("benchHardware").innerText'),/无 DLSS 推理/)
    assert.equal(await script('document.querySelectorAll(".bench-pass").length'),2)
    await shot('zh')
    assert(!await script('el("benchBudget").hidden'))
    await change('benchGoal',120)
    const ranked=rankSeries(data,120)
    assert.equal(ranked.length,count-(fixture?1:0))
    const best=ranked[0]
    assert.match(await script('el("benchBest").innerText'),/模拟数据/)
    await click('benchBest')
    assert.equal(await script('[...el("benchPlans").children].findIndex(b=>b.getAttribute("aria-pressed")==="true")'),best.index)
    assert((await script('el("benchPace").textContent')).includes(best.misses+'/40'))
    await click('benchStage')
    await until('el("deviceDialog").open&&!el("benchDialog").open')
    assert.equal(await script('el("device-mode").value'),best.plan.mode)
    assert.equal(await script('el("device-frames").value'),'2x')
    assert(await script('el("deviceApply").disabled'))
    await click('deviceClose')
    assert(!await script('el("device").hasAttribute("data-active")'))
    await open()

    if(await script('!el("benchReview").hidden')){
        const review=await newPage(await script('el("benchReview").href'))
        try{
            await review.call('Emulation.setDeviceMetricsOverride',
                {width:1280,height:1040,deviceScaleFactor:1,mobile:false})
            for(let i=0;i<180;i++){
                if(await review.script('!!document.querySelector(".budget-batch")'))break
                await wait(100)
            }
            const total=data.rows.filter(row=>row.device).length+1
            assert.equal(await review.script('document.querySelectorAll(".budget-run").length'),total)
            assert.equal(await review.script('document.querySelectorAll(".budget-trace i").length'),total*40)
            const {data:image}=await review.call('Page.captureScreenshot',{format:'png'})
            await writeFile(join(root,platform+'-batch-analysis.png'),Buffer.from(image,'base64'))
        }finally{await review.close()}
    }
    await click('benchClose')
    await change('language','en')
    await open()
    assert.equal(await script('el("benchMode").value'),'series')
    await shot('en')
    for(const width of [390,320]){
        await resize(width,850)
        await shot('mobile-'+width)
    }
    await click('benchClose')
    await click('close')
    assert.deepEqual(errors,[])
    console.log(platform,'settings, selection, progress, reports, reopening and narrow layout OK')
})
