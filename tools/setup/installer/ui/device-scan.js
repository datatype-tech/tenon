import {$,api,lang} from './text.js'
import {tr} from './device-report.js'
import {samePlan,plansFor,evidence,exportChecks} from './device-matrix.js'

const scan=$('deviceScan'),grid=$('deviceChoices'),scope=$('deviceScope')
const download=$('deviceExport'),stop=$('deviceStop'),progress=$('deviceProgress')
let stopping=false

export function clearChoices(){
    grid.replaceChildren()
    grid.scrollTop=0
    progress.textContent=''
    download.hidden=true
    download.onclick=null
}

export function scanState(disabled){
    const options=[
        ['pair',tr('重建与帧生成','Reconstruction + FG'),tr('检查四种组合','Check four combinations')],
        ['modes',tr('图像模式','Image modes'),tr('检查五种画质','Check 5 modes')],
        ['frames',tr('帧生成倍率','FG multipliers'),tr('检查七种设置','Check 7 settings')],
        ['matrix',tr('全部画质与组合','Modes × combinations'),tr('检查二十项','Check 20 settings')]
    ]
    const current=scope.value||'pair'
    scope.replaceChildren(...options.map(([value,name])=>new Option(name,value)))
    scope.value=current
    scan.disabled=scope.disabled=disabled
    scope.setAttribute('aria-label',tr('批量检查范围','Batch check scope'))
    scan.textContent=options[scope.selectedIndex][2]
    scan.title=scan.textContent
    stop.textContent=tr('停止','Stop')
    download.title=tr('导出检查结果 JSON','Export checks as JSON')
    download.setAttribute('aria-label',download.title)
}

scope.onchange=()=>{clearChoices();scanState(false)}
stop.onclick=()=>{
    stopping=true
    stop.disabled=true
    api('stop-check').catch(()=>{})
}

function label(plan,kind){
    const modes={quality:tr('质量','Quality'),balanced:tr('均衡','Balanced'),
        performance:tr('性能','Performance'),'ultra-performance':tr('超级性能','Ultra perf.'),dlaa:'DLAA'}
    const name=modes[plan.mode]
    if(kind==='modes')return name
    const mode=(kind==='matrix'?name+' · ':'')+(plan.rays?'RR':plan.mode==='dlaa'?'AA':'SR')
    if(plan.frames==='off')return mode
    return mode+' + FG '+(plan.frames==='auto'?tr('自动','Auto'):plan.frames.replace('x','×'))
}

/** A failed result remains inspectable, but only a ready result may be applied. */
function show(results,selected,pick){
    const nodes=results.map((item,i)=>{
        const el=document.createElement('button'),value=document.createElement('span')
        el.type='button'
        el.disabled=!pick
        el.setAttribute('aria-pressed',String(i===selected))
        const status=item.report?.status
        el.dataset.status=status||'pending'
        const text=status==='ready'?(item.report.test?tr('测试通过','Test OK'):tr('通过','Passed')):
            status==='unsupported'?tr('不支持','Unavailable'):tr('未通过','Failed')
        value.textContent=status?text:'…'
        el.append(label(item.plan,scope.value),value)
        el.onclick=()=>{
            pick(item)
            show(results,i,pick)
            grid.children[i].focus()
        }
        return el
    })
    grid.replaceChildren(...nodes)
}

/** Check one process at a time, preserving completed results on an explicit stop. */
export async function inspectPlans(game,plan,render,compare,closed,record,pick){
    clearChoices()
    const kind=compare?scope.value:'single'
    const results=plansFor(plan,kind).map(value=>({plan:value}))
    const action=render?'render-check':'probe'
    const done=[]
    stop.hidden=!compare
    stop.disabled=stopping=false
    try{
        for(const [i,item] of results.entries()){
            if(closed()||stopping)break
            if(compare){
                progress.textContent=String(i+1)+' / '+results.length+' · '+label(item.plan,kind)
                show(results,-1)
            }
            try{item.report=await api(action,{game:game.project,language:lang(),device:item.plan})}
            catch{item.report={status:'failed'}}
            if(closed()||(stopping&&item.report.status!=='ready'))break
            record(item)
            done.push(item)
        }
    }finally{stop.hidden=true}
    if(closed())return
    const report=evidence(game.project,kind,render,results.length,done)
    if(done.length){
        download.hidden=false
        download.onclick=()=>exportChecks(report)
    }
    const current=Math.max(0,done.findIndex(item=>samePlan(item.plan,plan)))
    const first=done.findIndex(item=>item.report.status==='ready')
    const selected=first<0||done[current].report.status==='ready'?current:first
    if(compare){
        const total=report.passed
        const prefix=report.interrupted?tr('已停止 · ','Stopped · '):''
        progress.textContent=prefix+tr(total+' 项通过',total+' passed')
        show(done,selected,pick)
    }
    return done[selected]||{plan,report:{status:'stopped'}}
}
