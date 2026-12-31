import {tr,$,api,act,btn,bytes,el,span} from './core.js'
import {panel} from './dialogs.js'

const titles={linux:tr('Linux x64 · 完整客户端','Linux x64 · Full client'),'linux-live':tr('Linux x64 · 轻量版','Linux x64 · Lightweight client'),windows:'Windows x64',
    all:tr('全平台 · Linux、Windows 与网页','All platforms · Linux, Windows and web')}
const files={linux:['desktop'],'linux-live':['linux'],windows:['windows'],all:['linux','windows']}
const labels={desktop:'Linux x64',linux:tr('Linux 轻量版','Linux lightweight'),windows:'Windows x64',notice:tr('随附说明','Notice')}
const status={ready:tr('入口已核对','Entry verified'),invalid:tr('无法打包','Cannot package'),missing:tr('未设置','Not configured')}
function row(key,item,label,checked){
    const notice=key==='notice',ready=item.state==='ready'
    const box=el('label','adapter-row')
    const field=el('input')
    field.type='checkbox'
    field.disabled=notice||!ready
    field.checked=checked
    field.dataset.adapter=key
    field.setAttribute('aria-label',label)
    const title=el('div','row')
    const mark=notice&&ready?'UTF-8':status[item.state]
    title.append(span(label,'fill bright'),span(mark,'adapter-mark '+item.state))
    const details=el('div','adapter-meta')
    const base=ready?item.name+' · '+bytes(item.bytes):item.variable
    details.append(title,span(base,'mono sub'))
    if(ready){
        const line=el('code','adapter-hash','SHA-256  '+item.sha256)
        line.title=item.variable
        details.append(line)
    }
    box.append(field,details)
    return {box,field}
}

/** Review exact adapter fingerprints. The editor never sends executable paths to the builder. */
export async function adapterExport(){
    const body=el('div','stack adapter-body')
    const target=el('select')
    target.setAttribute('aria-label',tr('导出平台','Export platform'))
    for(const [value,label] of Object.entries(titles))target.append(new Option(label,value))
    const head=el('div','row')
    const refresh=btn('RefreshCw',tr('重新检查适配器','Check adapters again'),()=>scan(),tr('刷新','Refresh'),'solid',14)
    const list=el('div','adapter-list')
    const summary=span('','adapter-summary')
    const note=el('p','adapter-note')
    const guidance=el('p','adapter-note',tr('使用已配置的本机文件。导出前请确认你有再分发许可。此检查不加载驱动，也不能证明设备支持 DLSS。',
        'Uses files configured on this computer. Confirm your redistribution rights before export. This check does not load a driver or verify DLSS hardware support.'))
    head.append(target,refresh)
    body.append(head,list,summary,note,guidance)
    let catalog=await api('adapters'),chosen=new Set(),approved={}
    const result=panel(tr('桌面导出 · DLSS','Desktop export · DLSS'),body,[['',tr('取消','Cancel')],['build',tr('导出游戏','Export game'),'primary','Package']],'adapter-export')
    const submit=$('modal').querySelector('[data-answer=build]')
    function draw(){
        list.replaceChildren()
        const keys=files[target.value]
        approved={}
        let size=0
        for(const key of keys){
            const item=catalog[key],include=chosen.has(key)&&item.state==='ready'
            const label=target.value==='all'&&key==='linux'?tr('Linux x64 · 两种客户端共用','Linux x64 · Both clients'):labels[key]
            const {box,field}=row(key,item,label,include)
            if(include){approved[key]=item.sha256;size+=item.bytes}
            field.onchange=()=>{
                if(field.checked)chosen.add(key)
                else chosen.delete(key)
                draw()
                list.querySelector('[data-adapter="'+key+'"]')?.focus()
            }
            list.append(box)
        }
        const count=Object.keys(approved).length
        const notice=catalog.notice
        const attach=count>0&&notice.state==='ready'
        const blocked=count>0&&notice.state==='invalid'
        if(attach){approved.notice=notice.sha256;size+=count*notice.bytes}
        list.append(row('notice',notice,labels.notice,attach).box)
        submit.disabled=blocked
        summary.textContent=count?tr('将附带 ','Including ')+count+tr(' 个适配器 · ',' adapters · ')+bytes(size):tr('本次导出不附带 DLSS 适配器','No DLSS adapter will be included')
        note.classList.toggle('danger',blocked)
        const missing=keys.some(key=>catalog[key].state!=='ready')
        note.textContent=blocked?tr('说明文件无法读取或超过 1 MiB。请修正配置后刷新。','Notice unavailable or larger than 1 MiB. Correct the configuration and refresh.'):
            missing?tr('请在启动本地编辑器前配置相应的环境变量。需要匹配平台的 x64 共享库。','Set the environment variables before starting the local editor. Use an x64 library built for the target platform.'):
            tr('选中要随游戏发布的模块。网页版本使用 WebGPU 或 Wasm。','Select the modules to ship with the game. Web uses WebGPU or Wasm.')
    }
    async function scan(){
        submit.disabled=refresh.disabled=true
        try{
            const now=await api('adapters')
            for(const key of chosen)if(now[key].sha256!==catalog[key].sha256)chosen.delete(key)
            catalog=now
            draw()
        }finally{refresh.disabled=false}
    }
    target.onchange=draw
    draw()
    if(await result==='build')await act.run(target.value,{adapters:approved})
}

/** Show the verified adapter set separately from the downloadable archive hashes. */
export function adapterDetails(body,row){
    const settings=row.settings?.adapters
    if(!settings)return
    const items=Object.keys(settings).filter(key=>key!=='notice'&&Object.hasOwn(labels,key))
    const text=items.length?'DLSS · '+items.map(key=>labels[key]).join('、'):tr('未附带 DLSS 适配器','No DLSS adapter included')
    const mark=span(text,'small sub')
    mark.title=items.map(key=>labels[key]+'  '+settings[key]).join('\n')
    body.append(mark)
}
