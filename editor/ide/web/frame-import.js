import {tr,el,span,btn,blank,stem} from './core.js'
import {panel} from './dialogs.js'
import {viewer} from './native-picture.js'
import {readFrames} from './frame-reader.js'

/** Order ordinary captures by selection. A player filename can suggest a role, never provenance. */
function arrange(pair){
    const [a,b]=pair
    if(a.grid||b.grid){
        if(a.grid&&b.grid)throw Error(tr('请同时选择原始序列与对应的实渲基准',
            'Choose an original archive and its rendered reference'))
        if(a.grid)pair.reverse()
        return
    }
    if(a.width!==b.width||a.height!==b.height||a.stats.frames!==b.stats.frames||
        a.orbit!==b.orbit||a.samplingHz!==b.samplingHz||a.demoStep!==b.demoStep)
        throw Error(tr('请匹配尺寸、相机模式、实渲帧数和采样频率。时间轴不同时可依次打开并手动固定基准。',
            'Match size, camera mode, rendered count and sample rate. For other timelines, pin the reference first.'))
    const name=/^(Tenon-[a-z0-9_-]+-\d+)-(device|native)-frames\.zip$/i
    const device=name.exec(a.file),native=name.exec(b.file)
    const deviceFirst=device&&native&&device[1]===native[1]&&device[2].toLowerCase()==='device'&&
        native[2].toLowerCase()==='native'&&a.backend==='dlss'&&b.backend!=='dlss'
    if(!deviceFirst)pair.reverse()
}

/** Stage both archives before altering the active comparison. A failed pair owns no URLs. */
async function loadFiles(files,signal,display){
    if(files.length>2||files.some(file=>!file.name.toLowerCase().endsWith('.zip')))
        throw Error(tr('请选择一份或两份 ZIP','Select one or two ZIP files'))
    const loaded=[]
    try{
        for(const file of files){
            const take=await readFrames(file,signal)
            loaded.push(take)
            signal.throwIfAborted()
            const name=stem(file.name).replace(/-frames$/,'')||'Tenon'
            Object.assign(take,{name,path:'',label:name,file:file.name,title:file.name+' · '+take.backend.toUpperCase()})
        }
        if(loaded.length===2)arrange(loaded)
        display.imported(...loaded)
    }catch(error){
        for(const take of loaded)take.dispose()
        throw error
    }
}

function describe(take,base){
    const inserted=take.samples.filter(item=>item.slot).length
    const stats=[take.file,take.backend.toUpperCase(),take.samples.length-inserted+tr(' 张实渲',' rendered'),
        inserted+tr(' 张插帧',' generated')]
    if(take.demoStep)stats.push(tr('游戏时钟每 ','Every ')+take.demoStep+tr(' 步实渲',' simulation ticks'))
    if(base)stats.push(tr('基准 ','Reference ')+base.file)
    if(base&&take!==base&&!base.grid)
        stats.push(tr('请核对关卡与起拍时刻','Verify scene and start time'))
    return stats.join(' · ')
}

/** Inspect local archives without copying them into the project or contacting a device. */
export async function frameImport(initial,notice=''){
    const body=el('div','native-preview frame-import stack scroller')
    const row=el('div','native-actions frame-files row'),input=el('input','frame-zip')
    const status=span(tr('支持本机渲染和设备验收导出的 ZIP','ZIP files from local rendering or device checks'),'muted small')
    status.setAttribute('role','status')
    let active,reference
    const swap=btn('RefreshCw',tr('互换当前和基准序列','Swap current and reference sequences'),()=>{
        display.imported(reference,active)
    },tr('互换','Swap'),'solid frame-swap',14)
    swap.hidden=true
    const display=viewer({},(take,base)=>{
        active=take
        reference=base
        swap.hidden=!base||base===take||!!base.grid||!!take.grid||take.width!==base.width||take.height!==base.height
        status.classList.remove('frame-error')
        status.textContent=describe(take,base)
    })
    input.type='file'
    input.multiple=true
    input.accept='.zip,application/zip'
    input.hidden=true
    const choose=btn('FolderOpen',tr('选择本地帧序列 ZIP','Choose a local frames ZIP'),()=>input.click(),
        tr('打开序列','Open frames'),'primary frame-open',14)
    row.append(input,choose,swap,status)
    display.area.replaceChildren(blank('Film',tr('拖入帧序列 ZIP','Drop a frames ZIP'),
        tr('每份最大 64 MiB，仅在本机读取。可同时打开两份同时间轴的记录，默认用第一份或游戏库的原生帧作基准。也支持配套实渲基准。',
            'Local ZIPs up to 64 MiB each. Drop two takes with matching timelines. The first or native take is the reference. Paired rendered references also work.')))
    if(notice)body.append(span(notice,'small frame-error'))
    body.append(row,display.area,display.review,display.metrics,display.tools)
    const control=new AbortController()
    const {signal}=control
    async function open(files){
        if(choose.disabled||signal.aborted||!files.length)return
        display.pause()
        choose.disabled=swap.disabled=true
        body.setAttribute('aria-busy','true')
        status.classList.remove('frame-error')
        status.textContent=tr('正在校验图像…','Checking images…')
        try{
            await loadFiles(files,signal,display)
        }catch(error){
            if(signal.aborted)return
            status.textContent=error instanceof SyntaxError||error instanceof TypeError||error instanceof DOMException?
                tr('无法读取帧序列，请检查文件','Cannot read frames. Check the archive.'):error.message
            status.classList.add('frame-error')
        }finally{
            choose.disabled=swap.disabled=false
            body.removeAttribute('aria-busy')
        }
    }
    input.onchange=()=>{open(Array.from(input.files));input.value=''}
    body.ondragover=event=>{
        event.preventDefault()
        event.stopPropagation()
        if(!choose.disabled)body.classList.add('drop-frames')
    }
    body.ondragleave=event=>{
        if(!body.contains(event.relatedTarget))body.classList.remove('drop-frames')
    }
    body.ondrop=event=>{
        event.preventDefault()
        event.stopPropagation()
        body.classList.remove('drop-frames')
        open(Array.from(event.dataTransfer.files))
    }
    try{
        if(Array.isArray(initial))void open(initial)
        while(await panel(tr('帧序列对比','Compare frame archives'),body,[],'native-dialog')==='pixels')
            await display.inspect()
    }finally{
        control.abort()
        display.close()
    }
}
