import {tr,el,span,btn,blob} from './core.js'
import {compareFrames} from './frame-score.js'
import {regionPicker} from './frame-region.js'

import {rounded as fixed} from './frame-quality.js'

const decibels=n=>n==null?'∞':n.toFixed(2)

/** Compare only matched samples. A new take or a different alignment cancels any outstanding work. */
export function frameReport(jump,pause){
    const root=el('details','frame-batch')
    const title=el('summary'),bar=el('div','native-actions row')
    const selector=el('select','frame-alignment')
    const help=span('','small muted'),status=span('','small muted frame-progress')
    const table=el('div','frame-scores')
    title.textContent=tr('整段对比','Sequence comparison')
    selector.setAttribute('aria-label',tr('基准时间对齐','Reference alignment'))
    selector.append(new Option(tr('相同帧号与插帧位置','Matching frames and slots'),'0'))
    for(let k=2;k<=6;k++)selector.append(new Option(tr('实渲基准 ','Rendered reference ')+k+'×',String(k)))
    status.setAttribute('role','status')
    let current,base,report,task,preferred=0
    const factor=()=>Number(selector.value)
    const exportData=btn('Download',tr('下载逐帧指标','Save per-frame metrics'),()=>{
        if(report)blob(JSON.stringify(report,null,2),'Tenon-frame-comparison.json','application/json')
    },'JSON','solid frame-save-scores',14)
    const start=btn('Activity',tr('比较整段采样画面','Compare the whole sample set'),()=>measure(),
        tr('计算差异','Analyze'),'solid frame-measure',14)
    bar.append(selector,start,exportData)
    const picker=regionPicker(clear,jump,pause)
    root.append(title,picker.root,bar,help,status,table)
    function clear(){
        task?.abort()
        task=null
        report=null
        table.replaceChildren()
        picker.heat.clear()
        start.disabled=false
        exportData.disabled=true
        status.textContent=''
        if(base?.grid){
            const channel=base.grid.channel==='game'?tr('游戏时钟','Game clock'):base.grid.channel
            help.textContent=channel+' · '+base.samplingHz+' Hz · '+base.grid.spp+' spp · '+
                tr('已核对原始 ZIP 与所有采样时刻','Original ZIP and sample times verified')
            return
        }
        help.textContent=factor()?
            tr('两段须同步起拍。以当前实渲间隔为一格，只匹配基准中恰好同时刻的实渲画面。',
                'Use synchronized starts. Match only exact times on the denser rendered reference.'):
            tr('保持相同的场景、机位和时间步。时序误差只统计连续配对，不跨采样空缺。',
                'Match scene, camera and time step. Temporal error excludes gaps.')
    }
    function render(result){
        status.textContent=tr('配对 ','Matched ')+result.rows.length+tr(' 张，跳过 ',' · Skipped ')+result.skipped.length
        if(!result.summary)return
        const labels=[tr('样本','Samples'),'MAE','PSNR dB','SSIM',tr('变化','Changed'),tr('时序','Temporal'),tr('最大误差帧','Worst frame')]
        table.append(...labels.map(text=>span(text,'muted small')))
        for(const [key,name] of [['summary',tr('全部','All')],['rendered',tr('实渲','Rendered')],['generated',tr('插帧','Generated')]]){
            const group=result[key]
            if(!group)continue
            const item=current.samples[group.worst]
            const id='#'+(item.index+1)+(item.slot?' G'+item.slot:'')
            const worst=btn('',tr('定位最大 MAE 帧 ','Show highest MAE frame ')+id,()=>jump(group.worst),id,'solid frame-worst')
            table.append(span(name+' · '+group.pairs),span(fixed(group.mae)),span(decibels(group.psnr)),span(fixed(group.ssim,4,1)),
                span(fixed(group.changed*100,1,100)+'%'),span(fixed(group.temporal)),worst)
        }
    }
    async function measure(){
        clear()
        pause()
        const control=task=new AbortController()
        start.disabled=true
        try{
            const progress=(n,total)=>{status.textContent=tr('分析中 ','Analyzing ')+n+' / '+total}
            const result=await compareFrames(current,base,factor(),control.signal,progress,picker.area(),picker.heat.show)
            if(control.signal.aborted)return
            report=result
            render(result)
            exportData.disabled=false
        }catch(error){
            if(!control.signal.aborted)status.textContent=tr('读取帧失败，请重新加载序列。','Cannot read frames. Reload the sequence.')
        }finally{
            if(task===control){task=null;start.disabled=false}
        }
    }
    selector.onchange=()=>{clear();jump()}
    root.ontoggle=()=>{
        if(!root.open&&task)clear()
        if(!root.open&&factor()!==preferred){selector.value=String(preferred);clear();jump()}
    }
    return {root,factor,picture:picker.picture,close:()=>task?.abort(),load(take,reference){
        current=take
        base=reference
        const ratio=current?.demoStep||base?.demoStep?0:base?.samplingHz/current?.samplingHz
        const scale=base?.grid?.scale??ratio
        selector.disabled=!!base?.grid
        preferred=Number.isInteger(scale)&&scale>=2&&scale<=6&&current.orbit===base.orbit?scale:0
        selector.value=String(preferred)
        root.hidden=!current?.review||!base?.review
        root.open=false
        picker.load(root.hidden?null:current)
        clear()
    }}
}
