import {tr,el,span,btn} from './core.js'
import {dlssModes} from './graphics-data.js'
import {matchEvidence} from './device-evidence.js'

const result={
    unsupported:tr('不支持','Unavailable'),failed:tr('检查失败','Failed'),conflict:tr('配置冲突','Conflict'),
    timeout:tr('已超时','Timed out'),missing:tr('适配器缺失','Missing adapter'),
    window:tr('窗口未通过','Window failed'),reflex:tr('低延迟未通过','Reflex failed')
}
const size=value=>value.replace('x',' × ')
const frames={auto:tr('自动','Auto'),off:tr('关','Off')}

export function planName(p){
    const method=p.rays?'RR':p.mode==='dlaa'?'AA':'SR'
    const factor=frames[p.frames]||p.frames.replace('x','×')
    return [dlssModes[p.mode],method+(p.model!=='default'?' '+p.model:''),'FG '+factor].join(' · ')
}

export function planNote(p){
    const rates=[p.target&&p.target+' FPS',p.refresh&&p.refresh+' Hz'].filter(Boolean)
    return [p.width+' × '+p.height,...rates,'Reflex '+p.reflex].join(' · ')
}

function status(entry){
    if(!entry)return tr('无对应项','No match')
    const label=entry.phase==='window'?tr('窗口通过','Window OK'):entry.phase==='initialization'?
        tr('初始化通过','Init OK'):result[entry.report.status]
    return entry.recorder?tr('测试 · ','Test · ')+label:label
}

function badge(entry){
    const tone=!entry?'missing':entry.report.status!=='ready'?'failed':entry.recorder?'test':'ready'
    return span(status(entry),'evidence-badge '+tone)
}

function details(entry,side){
    const block=el('div','evidence-facts')
    block.append(el('strong','',side),badge(entry))
    if(!entry)return block
    const r=entry.report,w=r.window
    function pair(name,value){
        if(value!==undefined)block.append(span(name,'muted'),span(value,'evidence-value'))
    }
    pair(tr('显卡','Adapter'),r.adapter)
    pair(tr('驱动标识','Driver ID'),r.driver)
    pair(tr('输入','Input'),r.input&&size(r.input))
    if(r.minimum&&r.maximum)pair(tr('支持范围','Range'),size(r.minimum)+' – '+size(r.maximum))
    if(w){
        pair(tr('实渲 / 插帧','Real / generated'),w.rendered+' / '+w.generated)
        pair(tr('历史重置','History resets'),w.resets)
    }
    if(r.limit)pair(tr('倍率上限','FG limit'),r.limit+'×')
    pair('Reflex',r.reflex)
    if(r.allocated)pair(tr('重建显存','Reconstruction'),(Number(r.allocated)/1048576).toFixed(1)+' MiB')
    if(r.estimate)pair(tr('插帧估算','FG estimate'),(Number(r.estimate)/1048576).toFixed(1)+' MiB')
    pair(tr('返回码','Result code'),r.reason)
    return block
}

/** Represent a batch with multiple adapters without silently crediting the first one. */
function card(file,side){
    const d=file.data
    const node=el('section','evidence-card')
    const devices=new Set([...d.rows.values()].map(x=>x.report).filter(x=>x.adapter)
        .map(x=>[x.adapter,x.driver].filter(Boolean).join(' / ')))
    const header=el('div','row')
    header.append(span(side,'evidence-id'),span(file.name,'truncate'),el('i','fill'),
        el('strong','',d.passed+' / '+d.completed))
    const adapters=[...devices].join(' · ')||tr('无设备信息','No device reported')
    const note=span(adapters,'truncate small muted')
    note.title=adapters
    const footer=el('div','row small')
    footer.append(span(d.game),span(d.windowed?tr('窗口检查','Window'):tr('初始化','Initialization')))
    if(d.interrupted)footer.append(span(tr('已停止 ','Stopped ')+d.completed+'/'+d.requested,'warn'))
    if([...d.rows.values()].some(x=>x.recorder))footer.append(span(tr('含记录器','Recorder'),'test'))
    node.append(header,note,footer)
    return node
}

function renderRow(row,pair){
    const item=el('details','evidence-item')
    const head=el('summary','evidence-plan')
    const title=el('div','evidence-label')
    title.append(el('strong','',planName(row.plan)),span(planNote(row.plan),'muted'))
    head.append(title,badge(row.left))
    if(pair){
        head.append(badge(row.right))
        if(row.changed)item.dataset.changed='true'
        if(!row.comparable)item.dataset.unmatched='true'
    }
    const body=el('div','evidence-pair')
    body.append(details(row.left,'A'))
    if(pair)body.append(details(row.right,'B'))
    item.append(head,body)
    if(pair&&!row.comparable&&row.left&&row.right)
        item.append(el('p','evidence-note',tr('记录器与普通适配器分开统计。','Recorder and regular runs are counted separately.')))
    return item
}

/** Align by configuration, preserving unsupported, unmatched and interrupted results. */
export function deviceSheet(files){
    const [a,b]=files
    const rows=matchEvidence(a.data,b?.data)
    const root=el('section','evidence-view')
    const top=el('div','evidence-pair'),tools=el('div','evidence-filters row')
    const list=el('div','evidence-rows')
    top.append(card(a,'A'))
    if(b)top.append(card(b,'B'))
    const items=rows.map(r=>renderRow(r,!!b))
    list.append(...items)
    const filters=[[tr('全部','All'),()=>true]]
    if(b)filters.push([tr('状态变化','Status changed'),r=>r.changed],[tr('无法对照','Unmatched'),r=>!r.comparable])
    filters.push([tr('未通过','Failed'),r=>[r.left,r.right].some(x=>x&&x.report.status!=='ready')])
    for(const [name,test] of filters){
        const matches=rows.map(test)
        const count=matches.filter(Boolean).length
        const control=btn(null,name,()=>{
            for(const node of tools.children)node.setAttribute('aria-pressed',String(node===control))
            items.forEach((item,i)=>item.hidden=!matches[i])
        },name+'  '+count,'evidence-filter',12)
        control.setAttribute('aria-pressed',String(tools.childElementCount===0))
        control.disabled=count===0
        tools.append(control)
    }
    root.append(top,tools,list)
    if(rows.some(r=>r.left?.recorder||r.right?.recorder))
        root.append(el('p','evidence-note',tr('测试记录器只验证接口，未执行 NVIDIA 推理。',
            'Test recorders check the interface only. They do not run NVIDIA inference.')))
    return root
}
