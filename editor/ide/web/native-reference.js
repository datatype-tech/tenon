import {tr,el,api,span} from './core.js'

export function field(title,id,values){
    const label=el('label','stack'),select=el('select')
    select.id='native-'+id
    for(const [value,name] of values)select.append(new Option(name,value))
    label.append(span(title,'small muted'),select)
    return {label,select}
}

/** Render the second sequence from the same draft, with a denser camera and time grid.
 * Never decimate the reference. A missing slot could hide precisely the error under review.
 */
export function referencePanel(change){
    const root=el('div','native-options native-reference')
    const rates=[[0,tr('不生成','Off')],[1,tr('同速 · 30 fps','Same · 30 fps')]]
    for(let k=2;k<=6;k++)rates.push([k,k+'× · '+30*k+' fps'])
    const rate=field(tr('同步实渲基准','Rendered reference'),'rate',rates)
    const renderer=field(tr('基准后端','Reference renderer'),'reference',[
        ['cpu','CPU · Embree'],['compute',tr('Vulkan 计算','Vulkan compute')],['vulkan',tr('Vulkan 光追','Vulkan RT')]])
    const hint=span('','small muted')
    root.append(rate.label,renderer.label,hint)
    rate.select.onchange=renderer.select.onchange=change
    const scale=()=>root.hidden?0:Number(rate.select.value)
    function update(visible,busy,width,count,orbit){
        root.hidden=!visible
        const k=scale()
        renderer.select.disabled=!k||busy
        rate.select.disabled=busy
        const frames=(count-1)*k+1
        const capacity=Math.min(16,Math.floor(8*1024**2/(width*Math.floor(width*9/16))))
        const limit=k?1+Math.floor((capacity-1)/k):0
        const error=!!k&&count>limit
        hint.classList.toggle('frame-error',error)
        if(!k)hint.textContent=tr('为相同镜头再绘制一段，供插帧或重建对比。',
            'Render the same shot again to compare generated or reconstructed images.')
        else if(error)hint.textContent=limit<2?
            tr('请降低倍率或缩小输出尺寸。','Reduce the rate or output size.'):
            tr('请将真实帧数降至 ','Reduce rendered frames to ')+limit+tr(' 帧以内，或减小尺寸和倍率。',' or fewer, or lower the size or rate.')
        else hint.textContent=tr('另绘制 ','Render ')+frames+tr(' 帧并替换基准',' extra frames and replace the reference')+
            (orbit?' · '+(1.5/k)+'°'+tr(' / 帧',' / frame'):'')
        return error
    }
    async function pair(data,job,display,status,log){
        const referenceScale=scale()
        if(!referenceScale||!data.review)return
        const backend=renderer.select.value
        const req={...data,referenceScale,backend,device:backend==='cpu'?-1:data.device,window:false,reviewGenerated:false}
        status.textContent=tr('正在绘制实渲基准…','Rendering reference…')
        try{
            const base=await api('native',req)
            if(job.stop)return
            log.textContent+='\n\n'+(base.log||'')
            if(base.status!=='complete')throw Error(tr('基准后端不可用','Reference renderer unavailable'))
            display.reference(base,req,renderer.select.selectedOptions[0].text)
            status.textContent=tr('已对齐 · ','Aligned · ')+base.samplingHz+' fps'
        }catch(error){
            if(job.stop)return
            status.textContent=tr('本次渲染已保留，基准生成失败','Current render kept. Reference failed.')
            status.classList.add('failed')
            log.textContent+='\n\n'+error.message
            log.parentElement.open=true
        }
    }
    return {root,update,pair}
}
