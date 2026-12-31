import {tr,api,blob,btn,el,span} from './core.js'
import {dlssModes} from './graphics-data.js'

const features={sr:tr('超分 / DLAA','SR / DLAA'),rr:tr('光线重建','Ray reconstruction'),fg:tr('帧生成','Frame generation')}

/** State what the provider reported without turning a capability bit into a successful render. */
export function featureNotes(capabilities){
    const notes=[]
    for(const [key,label] of Object.entries(features)){
        const record=capabilities?.[key]
        if(!record)continue
        const state=record.available==null?tr('未知','Unknown'):
            record.available?tr('可用','Available'):tr('不可用','Unavailable')
        const text=[label,state]
        if(record.needsDriverUpdate===true)text.push(tr('请更新 NVIDIA 驱动','Update NVIDIA driver'))
        if(record.minimumDriver)text.push(tr('最低驱动 ','Min. driver ')+record.minimumDriver)
        if(record.queryError)text.push(tr('查询 ','Query ')+record.queryError)
        else if(record.available===false&&record.initialization)
            text.push(tr('初始化 ','Initialization ')+record.initialization)
        const memory=record.memory
        if(memory){
            const label=memory.kind==='estimated'?tr('估算显存','Estimated VRAM'):tr('已分配显存（含缓存）','Allocated VRAM incl. cache')
            if(Number.isSafeInteger(memory.bytes)&&memory.bytes>=0)
                text.push(label+' '+(memory.bytes/1048576).toFixed(2)+' MiB')
            else text.push(label+' '+tr('未知','Unknown')+(memory.queryError?' · '+memory.queryError:''))
        }
        notes.push(text.join(' · '))
    }
    return notes
}

const entry=result=>({status:result.status,session:result.session||null,capabilities:result.capabilities||{}})

const modes=Object.keys(dlssModes)
const statuses={ready:tr('启动通过','Ready'),unavailable:tr('不可用','Unavailable'),complete:tr('已绘制','Rendered'),checking:tr('检查中','Checking'),failed:tr('失败','Failed')}
const shape=s=>s.replace('x',' × ')
const modeOf=graph=>graph.dlss_mode||'quality'

/** Compare driver-negotiated presets on one device without changing the project or opening a window. */
export function inspector(graph,run,changed){
    const root=el('section','ngx-check stack')
    const header=el('div','ngx-header row')
    const state=span('','ngx-state'),detail=span('','ngx-detail')
    const capabilities=el('div','ngx-capabilities stack')
    const report=el('div','ngx-report')
    const grid=el('div','ngx-modes')
    const scan=btn('CheckCheck',tr('检查全部 DLSS 档位','Check all DLSS modes'),()=>run('scan'),tr('检查五档','Check all 5'),'solid ngx-scan',14)
    const save=btn('Download',tr('导出 NGX 检查记录','Export NGX report'),download,tr('记录','Report'),'solid ngx-save',14)
    header.append(el('b','','NGX'),state,el('div','fill'),save,scan)
    header.setAttribute('aria-live','polite')
    root.append(header,detail,capabilities,grid,report)
    let selection='',listing=null,device=-1,waiting=false,disabled=false,signature=''
    let records=new Map(),test=null
    const mode=()=>selection||modeOf(graph)
    function draft(source,preset=mode()){
        if(preset===modeOf(graph))return source
        return JSON.stringify({...graph,dlss_mode:preset})
    }
    function reset(){
        records.clear()
        selection=''
        test=null
    }
    function update(active,inventory,index,busy,key){
        root.hidden=!active
        if(!active)return
        if(signature!==key){reset();signature=key}
        listing=inventory;device=index;waiting=busy;disabled=graph.dlss==='disabled'
        paint()
    }
    function advice(){
        if(disabled)return tr('当前项目已禁用 DLSS。','DLSS is disabled in this project.')
        if(!listing)return tr('正在读取可用的设备和 NGX 支持。','Checking devices and NGX support.')
        const found=listing.devices.filter(d=>device===-1||d.id===device)
        const lines=[]
        if(!found.some(d=>d.nvidia))lines.push(device===-1?tr('没有枚举到 NVIDIA 硬件设备。','No NVIDIA hardware detected.'):tr('所选设备不是 NVIDIA 硬件。','The selected device is not NVIDIA hardware.'))
        if(!listing.ngx)lines.push(tr('未发现 NGX 模块。请在 SDK 环境配置 TENON_NGX_MODULE_PATH，再启动编辑器。','No NGX module found. Set TENON_NGX_MODULE_PATH in the SDK environment before starting the editor.'))
        if(lines.length)return lines.join(' ')
        if(test?.session?.evaluated)return tr('以下数字来自本次绘制的引擎追踪与设备日志。','Values come from the engine trace and device logs for this render.')
        if(test?.status==='unavailable')return tr('当前配置不可用。请展开运行日志核对驱动、运行库和所选功能。','Unavailable. Check the driver, runtime and selected features in the log.')
        return (listing.provider==='linked'?tr('内置 NGX 支持。','Built-in NGX support.'):tr('已找到外置模块。','External module detected.'))+
            tr('启动检查会创建设备和重建会话。选择通过的档位可临时试用，工程设置保持不变。','Startup checks create a device and reconstruction session. Try a supported mode without changing project settings.')
    }
    function paint(){
        scan.disabled=waiting||disabled
        save.hidden=waiting||!records.size
        const session=test?.session
        const count=[...records.values()].filter(r=>r.session).length
        state.textContent=waiting?tr('正在检查','Checking'):session?.evaluated?tr('已核对 ','Checked ')+session.evaluated+tr(' 帧',' frames'):
            records.size?count+' / '+records.size+tr(' 档启动通过',' modes started'):tr('未检查','Unchecked')
        detail.textContent=advice()
        const lines=featureNotes(test?.capabilities)
        capabilities.hidden=!lines.length
        capabilities.replaceChildren(...lines.map(text=>span(text,'ngx-detail')))
        report.hidden=!session
        if(session){
            const s=session
            const range=s.minimum===s.input?shape(s.input):shape(s.minimum)+' – '+shape(s.input)
            const parts=[dlssModes[s.mode],s.rr?tr('光线重建','Ray reconstruction'):'',range+' → '+shape(s.output)]
            if(s.evaluated)parts.push(tr('历史重置 ','History resets · ')+s.resets+tr(' 次',''))
            else parts.push(tr('未绘制','No render'))
            if(s.presented)parts.push(tr('生成 ','Generated ')+s.generated+tr(' 帧',' frames'),tr('呈现 ','Presented ')+s.presented+tr(' 帧',' frames'),tr('Reflex 标记 ','Reflex markers ')+s.markers)
            report.textContent=parts.filter(Boolean).join('   /   ')
        }
        grid.hidden=!records.size
        grid.replaceChildren()
        for(const [id,entry] of records){
            const active=mode()===id
            const choose=btn(null,tr('临时使用 ','Try ')+dlssModes[id],()=>{
                selection=id;test=entry;changed();paint()
            },'','ngx-mode stack')
            choose.dataset.state=entry.status
            choose.dataset.mode=id
            choose.disabled=!entry.session||waiting
            choose.setAttribute('aria-pressed',active)
            choose.append(span(dlssModes[id]),span(entry.session?shape(entry.session.input):statuses[entry.status],'mono'))
            if(entry.session)choose.append(span(active?tr('本次预览','This preview'):tr('试用此档','Try mode'),'small'))
            grid.append(choose)
        }
    }
    function record(result,preset=mode()){
        test=entry(result)
        records.set(preset,test)
        paint()
    }
    async function compare(data,request,progress){
        records.clear()
        test=null
        const logs=[]
        for(const [i,id] of modes.entries()){
            if(request.stop)return
            progress(tr('正在启动 ','Starting ')+dlssModes[id]+'  ·  '+(i+1)+' / '+modes.length)
            records.set(id,{status:'checking',session:null})
            request.token=crypto.randomUUID()
            paint()
            let result
            try{
                result=await api('native',{...data,token:request.token,action:'probe',graphics:draft(data.graphics,id)})
            }catch(e){result={status:'failed',log:e.message}}
            if(request.stop){records.delete(id);return}
            logs.push('['+id+']\n'+(result.log||''))
            record(result,id)
        }
        test=records.get(mode())
        const count=[...records.values()].filter(r=>r.session).length
        return {count,log:logs.join('\n\n')}
    }
    /** Export only structured measurements. Project drafts and raw path-bearing logs stay local. */
    function download(){
        const cards=Object.fromEntries(records)
        const devices=listing?.devices.filter(d=>device===-1||d.id===device)||[]
        const data={version:1,devices,selection:device,provider:listing?.provider||'',profiles:cards}
        blob(JSON.stringify(data,null,2)+'\n','Tenon-NGX.json','application/json')
    }
    return {root,update,compare,mode,record,draft}
}
