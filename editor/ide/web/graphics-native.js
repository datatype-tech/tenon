import {tr,api,timeout,base,blank,btn,el,query,span,state as S,textOf,tabFor} from './core.js'
import {panel} from './dialogs.js'
import {benchmark} from './native-bench.js'
import {viewer} from './native-picture.js'
import {archive} from './native-archive.js'
import {inspector} from './ngx-inspector.js'
import {dlssModes} from './graphics-data.js'

import {field,referencePanel} from './native-reference.js'

/** Render an explicit configuration without committing any edits to the project. */
export async function nativePanel(v){
    const paths=[...S.files.keys()].filter(path=>path.endsWith('.tnm')).sort()
    if(!paths.length)return panel(tr('本机渲染','Local render'),blank('Box',tr('没有 TML 关卡','No TML level'),tr('先在项目中创建关卡。','Create a level in this project first.')))
    const body=el('div','native-preview stack scroller')
    const levels=field(tr('关卡','Level'),'level',paths.map(p=>[p,p]))
    const backend=field(tr('后端','Backend'),'backend',[['cpu','CPU · Embree'],['compute',tr('Vulkan 计算','Vulkan compute')],
        ['vulkan',tr('Vulkan 光追','Vulkan RT')],['dlss','NVIDIA DLSS']])
    const device=field(tr('设备','Device'),'device',[[-1,tr('自动选择','Automatic')]])
    const widths=[320,640,960,1280,1600,1920]
    const width=field(tr('输出宽度','Width'),'width',widths.map(n=>[n,n+' px']))
    const frames=field(tr('真实帧','Rendered frames'),'frames',[1,2,3,4,5,6,8,14,30,60,120].map(n=>[n,n+tr(' 帧',' frames')]))
    const format=field(tr('呈现','Display'),'format',[['image',tr('离屏截图','Offscreen')],['window',tr('本机窗口','Local window')]])
    const quality=field(tr('采样方案','Sampling'),'quality',[['clean',tr('实时降噪','Real-time denoising')],['live',tr('原始采样','Raw samples')],['photo',tr('摄影 4 spp','Photo · 4 spp')]])
    const camera=field(tr('相机移动','Camera motion'),'camera',[['still',tr('静止','Still')],['orbit',tr('逐帧环绕','Orbit per frame')]])
    const graph=v.data
    if(paths.includes(S.scene?.path))levels.select.value=S.scene.path
    width.select.value=widths.includes(graph.width)?graph.width:640
    frames.select.value=3
    const controls=el('div','native-options')
    const fields=[levels,backend,device,width,frames,format,quality,camera]
    controls.append(...fields.map(item=>item.label))
    const info=span('','native-info small'),status=span(tr('正在读取设备…','Reading devices…'),'native-status small')
    status.setAttribute('role','status')
    const logs=el('details','native-log'),log=el('pre','mono scroller')
    logs.append(el('summary','',tr('设备与运行日志','Devices and log')),log)
    const actions=el('div','row native-actions')
    const display=viewer(v.tab,null,archive)
    let pending=null,listing=null,devices='',closed=false
    const diagnostic=inspector(graph,run,()=>{
        status.classList.remove('failed')
        display.previous()
        status.textContent=tr('临时试用 ','Trying ')+dlssModes[diagnostic.mode()]+tr(' · 不修改项目',' · Project unchanged')
        refresh()
    })
    const probe=btn('Cpu',tr('检查 NGX 启动','Check NGX startup'),()=>run('probe'),tr('检查 NGX','Test NGX'),'solid native-probe',14)
    const draw=btn('Play',tr('开始本机渲染','Start local render'),()=>run('render'),tr('渲染','Render'),'primary native-run',14)
    const stop=btn('Square',tr('停止本机渲染','Stop local render'),cancel,tr('停止','Stop'),'solid native-stop',14)
    let reviewing=false,interpolation=false
    const review=btn('Film',tr('回看实渲帧，最多 16 张','Review up to 16 rendered frames'),()=>{
        reviewing=!reviewing
        change()
    },tr('逐帧检查','Frame review'),'solid native-review',14)
    const capture=btn('Film',tr('保存插帧会增加 GPU 回读耗时','Capture adds GPU readback time'),()=>{
        interpolation=!interpolation
        change()
    },tr('采集插帧','Capture generated frames'),'solid native-generated',14)
    actions.append(status,el('div','fill'),stop,review,capture,probe,draw)
    const comparison=referencePanel(change)
    const bench=benchmark(graph,diagnostic,run,display)
    body.append(controls,info,diagnostic.root,comparison.root,bench.root,actions,display.area,display.review,display.metrics,display.tools,logs)
    function refresh(){
        const cpu=backend.select.value==='cpu',ngx=backend.select.value==='dlss'
        const windowed=!cpu&&format.select.value==='window'
        for(const item of fields)item.select.disabled=!!pending
        if(cpu)format.select.value='image'
        device.select.disabled=format.select.disabled=cpu||!!pending
        const fg=graph.frame_generation
        const signature=JSON.stringify([levels,device,width,format,quality,camera].map(f=>f.select.value))
        diagnostic.update(ngx,listing,Number(device.select.value),!!pending,signature)
        bench.update(listing,Number(device.select.value),Number(frames.select.value),!!pending,signature)
        const mode=diagnostic.mode()
        const parts=ngx?[dlssModes[mode],graph.ray_reconstruction?'RR':tr('超分 / DLAA','SR / DLAA')]:[graph.aa?.toUpperCase()||tr('默认抗锯齿','Default AA')]
        if(ngx&&graph.dlss_target&&mode!=='dlaa')parts.push(tr('动态 ','Dynamic ')+graph.dlss_target+tr(' 帧/秒',' fps'))
        if(ngx&&windowed&&fg)parts.push(fg==='auto'?tr('Tenon 自适应帧生成','Tenon adaptive generation'):fg+tr('× 帧生成','× frame generation'))
        if(ngx&&windowed)parts.push('Reflex '+(graph.reflex||'auto'))
        parts.push(quality.select.value==='photo'?tr('三次反弹','3 bounces'):tr('一次反弹','1 bounce'),
            camera.select.value==='orbit'?tr('每帧旋转 1.5°','Orbit 1.5° per frame'):tr('静止相机','Still camera'),windowed?tr('将打开本机 Vulkan 窗口',
                'Opens a local Vulkan window'):tr('离屏只绘制真实帧','Offscreen mode uses rendered frames only'))
        info.textContent=parts.join('   /   ')
        review.disabled=!!pending||frames.select.value==='1'
        review.setAttribute('aria-pressed',reviewing&&frames.select.value!=='1')
        capture.hidden=!(reviewing&&windowed&&ngx&&fg&&frames.select.value!=='1')
        capture.disabled=!!pending
        capture.setAttribute('aria-pressed',interpolation)
        probe.hidden=!ngx||!!pending
        draw.hidden=!!pending
        stop.hidden=!pending
        draw.disabled=probe.disabled=ngx&&graph.dlss==='disabled'
        if(draw.disabled)info.textContent=tr('项目画质设置已禁用 DLSS','This project disables DLSS')
        const invalid=comparison.update(reviewing&&frames.select.value!=='1',!!pending,Number(width.select.value),
            Number(frames.select.value),camera.select.value==='orbit')
        if(invalid)draw.disabled=true
    }
    async function cancel(){
        if(!pending)return
        const request=pending
        request.stop=true
        request.abort?.abort()
        status.textContent=tr('正在停止…','Stopping…')
        while(request===pending){
            if((await api('native',{action:'cancel',token:request.token})).cancelled)return
            await timeout(100)
        }
    }
    async function run(action){
        if(pending)return
        const token=crypto.randomUUID(),path=levels.select.value
        const backendId=backend.select.value,label=backend.select.selectedOptions[0].text
        const request=pending={token,stop:false}
        display.previous()
        status.textContent=action!=='render'?tr('正在检查驱动和启动条件…','Checking driver and startup requirements…'):tr('正在绘制 ','Rendering ')+base(path)+'…'
        status.classList.remove('failed');logs.open=false
        refresh()
        try{
            const text=textOf(tabFor(path))??(await api(query('document',path))).text
            if(request.stop)return
            const data={action,token,path,text,graphics:v.source,backend:backendId,
                quality:quality.select.value,orbit:camera.select.value==='orbit',
                device:backendId==='cpu'?-1:Number(device.select.value),width:Number(width.select.value),
                frames:Number(frames.select.value),window:format.select.value==='window'}
            if(action==='render'&&reviewing&&data.frames>1)data.review=true
            if(data.review&&interpolation&&!capture.hidden)data.reviewGenerated=true
            if(S.scene?.path===path&&S.scene.camera)data.camera=structuredClone(S.scene.camera)
            if(action==='bench'){
                await bench.begin(data,request,status,log)
                return
            }
            if(action==='scan'){
                const summary=await diagnostic.compare(data,request,text=>status.textContent=text)
                if(request.stop||closed||!summary)return
                log.textContent=devices+'\n\n'+summary.log
                status.textContent=tr('检查结束 · 启动测试未绘制画面','Check complete · No frames rendered')
                status.classList.toggle('failed',!summary.count)
                return
            }
            if(backendId==='dlss')data.graphics=diagnostic.draft(v.source)
            const result=await api('native',data)
            if(request.stop||closed)return
            log.textContent=devices+'\n\n'+(result.log||'')
            if(backendId==='dlss')diagnostic.record(result)
            if(result.status==='complete'){
                const mode=backendId==='dlss'?'NVIDIA '+dlssModes[diagnostic.mode()]:label
                display.show(result,data,mode+' · '+quality.select.selectedOptions[0].text)
                status.textContent=base(path)+' · '+result.backend+tr(' · 已完成',' · Complete')
                await comparison.pair(data,request,display,status,log)
            }else{
                const ready=result.status==='ready'
                status.textContent=ready?tr('NGX 启动成功 · 尚未绘制','NGX ready · No render yet'):tr('此构建或设备不支持指定配置','This build or device cannot run these settings')
                status.classList.toggle('failed',!ready)
                logs.open=true
            }
        }catch(e){
            if(action!=='bench'&&backendId==='dlss'&&!request.stop)diagnostic.record({status:'failed'})
            status.textContent=action==='render'?tr('渲染失败','Render failed'):tr('检查失败','Check failed')
            log.textContent=devices+'\n\n'+e.message
            logs.open=true;status.classList.add('failed')
        }finally{
            if(request.stop)status.textContent=tr('已停止','Stopped')
            pending=null
            refresh()
        }
    }
    function change(){
        display.previous()
        status.textContent=tr('使用当前草稿 · 不保存文件','Uses the current draft without saving')
        status.classList.remove('failed');logs.open=false
        refresh()
    }
    for(const item of fields)item.select.onchange=change
    backend.select.onchange=()=>{
        if(backend.select.value==='dlss'&&graph.dlss_target&&graph.dlss_mode!=='dlaa'&&Number(frames.select.value)<14)
            frames.select.value=14
        change()
    }
    refresh()
    api('native',{action:'devices'}).then(data=>{
        listing=data
        for(const d of data.devices)device.select.append(new Option(d.name+(d.software?tr(' · 软件',' · Software'):''),d.id))
        devices=data.log
        if(!pending&&!log.textContent){
            log.textContent=devices
            status.textContent=tr('使用当前草稿 · 不保存文件','Uses the current draft without saving')
        }
        refresh()
    },e=>{if(!pending)status.textContent=e.message})
    try{
        while(await panel(tr('本机渲染与对比','Local render and compare'),body,[],'native-dialog')==='pixels'){
            await display.inspect()
        }
    }finally{
        display.close()
        closed=true
        if(pending)await cancel()
    }
}
