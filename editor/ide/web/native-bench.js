import {tr,api,blob,btn,el,span} from './core.js'
import {field} from './native-reference.js'
import {rounded} from './frame-quality.js'
import {dlssModes} from './graphics-data.js'
import {featureNotes} from './ngx-inspector.js'
import {measure,reportZip} from './native-bench-data.js'

const native={cpu:'CPU · Embree',compute:tr('Vulkan 计算','Vulkan compute'),vulkan:tr('Vulkan 光追','Vulkan RT')}
const notes={rendering:tr('测量中','Measuring'),unavailable:tr('不可用','Unavailable'),
    changed:tr('资源已变更','Scene changed'),failed:tr('失败','Failed')}
const fields=[tr('均值','Mean'),'P95','MAE','SSIM',tr('最大块误差','Worst tile')]

/** Offscreen, real render timings and the last PNG for each selected renderer. */
export function benchmark(graph,diagnostic,run,display){
    const root=el('details','native-bench'),head=el('summary','',tr('多档实测','Compare renders'))
    const header=el('div','row bench-header'),settings=el('div','bench-settings')
    const base=field(tr('基准','Reference'),'baseline',Object.entries(native))
    const warm=field(tr('预热帧','Warm-up'),'warmup',[])
    const choice=el('div','bench-choice'),modes=el('div','bench-choice')
    const advice=span('','bench-note'),hint=span('','bench-note')
    const renderer=span('','bench-note bench-hardware')
    const list=el('div','bench-list'),total=span('','muted small')
    const save=btn('Download',tr('导出实测数据和末帧','Export timings and last frames'),download,
        tr('报告 ZIP','Report ZIP'),'solid bench-export',14)
    const start=btn('Play',tr('依次离屏绘制所选配置','Render selected configurations offscreen'),
        ()=>run('bench'),tr('开始实测','Run comparison'),'solid bench-start',14)
    header.append(total,el('div','fill'),save,start)
    settings.append(base.label,warm.label,choice)
    root.append(head,settings,modes,advice,renderer,hint,header,list)
    let busy=false,reason='',signature='',frames=0,device=-1,rows=[],writing=false,current=null,devices=[]
    const options=Object.entries(native).map(([id,label])=>check(id,label,id,'',choice))
    for(const [mode,label] of Object.entries(dlssModes))
        options.push(check('dlss-'+mode,label,'dlss',mode,modes))
    function check(id,label,backend,mode,group){
        const input=el('input'),box=el('label','row')
        input.type='checkbox';input.checked=true;input.value=id
        box.append(input,span(label))
        group.append(box)
        const option={id,input,label,backend,mode,enabled:true}
        input.onchange=()=>{option.enabled=input.checked;reset()}
        return option
    }
    const active=()=>options.filter(item=>item.input.checked&&(!item.mode||!reason))
    function reset(){
        if(rows.length)display.previous()
        rows=[];current=null
        refresh()
        paint()
    }
    base.select.onchange=warm.select.onchange=reset
    function refresh(){
        const selected=base.select.value
        base.select.disabled=warm.select.disabled=busy
        for(const {input,id,mode,enabled} of options){
            input.checked=selected===id||(enabled&&!(mode&&reason))
            input.disabled=busy||selected===id||!!(mode&&reason)
            input.closest('label').title=mode?reason:''
            input.closest('label').classList.toggle('unsupported',!!(mode&&reason))
        }
        const count=active().length
        start.disabled=busy||count<2
        save.hidden=!rows.some(r=>r.status==='complete')||rows.some(r=>r.status==='changed')||busy
        save.disabled=writing
        total.textContent=count+tr(' 项 × ',' tests × ')+frames+tr(' 帧',' frames')
        hint.textContent=tr('离屏绘制当前草稿，关闭插帧和 Reflex。每项计入 ','Offscreen draft, generation and Reflex off. ')+
            (frames-Number(warm.select.value))+tr(' 帧的渲染阶段耗时。误差只比较末帧。',' timed frames per test. Last frame only for image differences.')
    }
    function update(listing,index,count,waiting,key){
        busy=waiting;device=index
        const found=listing?.devices.filter(d=>d.id===device||device===-1)
        devices=found??[]
        renderer.hidden=!devices.length
        const software=devices.every(d=>d.software)
        renderer.textContent=(software?tr('软件 Vulkan · ','Software Vulkan · '):tr('候选设备 · ','Devices · '))+
            devices.map(d=>d.name).join(' / ')
        renderer.classList.toggle('software',software)
        reason=graph.dlss==='disabled'?tr('项目已禁用 DLSS','DLSS disabled in project'):
            !listing?tr('尚未读取设备','Device list unavailable'):
            !found.some(d=>d.nvidia)?tr('需要 NVIDIA 硬件','NVIDIA hardware required'):
            !listing.ngx?tr('未找到 NGX 模块','No NGX module found'):''
        advice.textContent=(graph.ray_reconstruction?'DLSS + RR':'DLSS')+' · '+(reason||
            tr('已发现硬件与模块，各档以实际运行结果为准。','Device and module found. Modes are verified during the run.'))
        if(count!==frames){
            frames=count
            warm.select.replaceChildren()
            for(let i=0;i<frames;i++)warm.select.append(new Option(String(i),i))
            warm.select.value=frames>1?1:0
        }
        const next=JSON.stringify([key,count])
        if(signature!==next){signature=next;reset()}
        else{refresh();paint()}
    }
    function show(row){
        display.pair(row,rows[0])
        current=row
        paint()
    }
    function paint(){
        list.replaceChildren()
        for(const row of rows){
            const line=el('div','bench-result')
            line.dataset.test=row.id;line.dataset.state=row.status
            const label=span(row.label,'bench-name')
            line.append(label)
            if(row.status==='complete'){
                const t=row.timing,d=row.difference
                const values=[t.mean.toFixed(2)+' ms',t.p95.toFixed(2)+' ms',rounded(d?.mae),
                    rounded(d?.ssim,4,1),rounded(d?.worstBlock.mae,2)]
                for(const [i,title] of fields.entries()){
                    const metric=el('div','stack')
                    metric.append(span(title,'muted'),span(values[i],'mono'))
                    line.append(metric)
                }
                if(d){
                    const view=btn('Columns2',tr('查看对比 · ','Compare · ')+row.label,
                        ()=>show(row),tr('查看','View'),'solid bench-view',13)
                    view.setAttribute('aria-label',view.title)
                    view.disabled=busy
                    view.setAttribute('aria-pressed',row===current)
                    line.append(view)
                }else line.append(span(tr('基准','Reference'),'muted'))
            }else{
                const notesList=featureNotes(row.capabilities)
                line.append(span(notesList.length?notesList.join(' / '):notes[row.status]))
            }
            list.append(line)
        }
    }
    async function download(){
        writing=save.disabled=true
        try{blob(await reportZip(rows,devices),'Tenon-Render-Comparison.zip','application/zip')}
        catch(e){total.textContent=tr('导出失败 · ','Export failed · ')+e.message}
        finally{writing=save.disabled=false}
    }
    async function begin(data,job,status,log){
        const first=base.select.value,items=active()
        const plan=[items.find(v=>v.id===first),...items.filter(v=>v.id!==first)].map(({id,label,mode,backend})=>({
            id,mode,label:mode?'DLSS · '+label:label,request:{...data,backend,device:backend==='cpu'?-1:device,
                graphics:mode?diagnostic.draft(data.graphics,mode):data.graphics}
        }))
        current=null
        job.abort=new AbortController()
        rows=await measure(plan,Number(warm.select.value),job,q=>api('native',q),(partial,i)=>{
            rows=partial
            status.textContent=tr('实测 ','Measuring ')+(i+1)+' / '+plan.length+' · '+partial[i].label
            paint()
        })
        if(job.stop){current=null;rows=[];return}
        log.textContent=rows.map(r=>'['+r.label+']\n'+(r.log||notes[r.status]||'')).join('\n\n')
        const done=rows.filter(r=>r.status==='complete')
        const changed=rows.some(r=>r.status==='changed')
        status.classList.toggle('failed',changed||done.length<2)
        status.textContent=changed?tr('资源已变更，请重新实测','Scene changed. Run again.'):
            tr('实测完成 ','Measured ')+done.length+' / '+plan.length+
            (done.length<plan.length?tr(' · 详见日志',' · See log'):'')
        if(changed)rows=[]
        else if(done.length>1)show(done[1])
    }
    return {root,update,begin}
}
