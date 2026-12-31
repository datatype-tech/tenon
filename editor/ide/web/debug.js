import {tr,$,act,state as S,el,btn,span,input,setting,base,on,emit,toast,debounce} from './core.js'
import {sourcePane,startStatements} from './source-panel.js'
import {group,heading,pair} from './properties.js'
import {projectPoints,selectedMode,toggleAtCursor} from './checkpoints.js'
import {watchSession,sampleInfo} from './snapshots.js'
import {redrawProbes} from './editor.js'

import {liveWorld} from './live-world.js'

let options
export const debugOptions=()=>options
export function playerInspector(root) {
    heading(root,'Gamepad2',tr('游戏试玩','Play game'),tr('运行时检查器','Runtime inspector'))
    liveWorld(root,group)
    const box=group(root,'Activity',tr('运行状态','Runtime'))
    box.id='live-values'
    const buttons=el('div','row wrapping')
    buttons.append(btn('Bug','F3',()=>act.send('stats'),tr('游戏面板','Game panel'),'solid',14),
        btn('Download',tr('导出运行轨迹','Export trace'),()=>act.send('trace'),tr('轨迹','Trace'),'solid',14))
    const body=group(root,'Bug',tr('脚本检查点','Script checkpoints'))
    const sample=el('div','sample stack')
    sample.id='live-sample'
    body.append(sample,btn('Settings2',tr('调试选项','Debug options'),()=>act.side('debug'),tr('调试选项','Debug options'),'solid',14),buttons)
    sampleInfo(sample)
    stats()
}
function stats(){
    const root=$('live-values')
    if(!root)return
    root.replaceChildren()
    const s=S.stats
    if(!s){root.append(span(tr('等待首帧…','Waiting for first frame…'),'muted'));return}
    pair(root,tr('渲染器','Renderer'),s.renderer||tr('准备中','Preparing'))
    pair(root,tr('分辨率','Resolution'),s.width+' × '+s.height)
    if(s.rays)pair(root,tr('采样宽度','Sample width'),s.rays+' px'+(s.aa?' · '+s.aa.toUpperCase():''))
    if(s.triangles)pair(root,tr('三角形','Triangles'),Number(s.triangles).toLocaleString())
    if(s.retainedTriangles!==undefined)pair(root,tr('复用三角形','Triangles reused'),Number(s.retainedTriangles).toLocaleString())
    pair(root,tr('游戏帧','Game frames'),s.frames||0)
    pair(root,tr('运行','Play'),s.paused?tr('暂停','Pause'):tr('进行中','In progress'))
    if(s.paused&&+s.submitted>+(s.completed||0))pair(root,tr('光追任务','Ray tracing jobs'),tr('等待当前画面完成','Waiting for image'))
    if(s.workers)pair(root,tr('工作线程','Workers'),s.workers)
    if(s.status)root.append(span(s.status,'small muted'))
}
/** Same small grammar as engine/debug/rule.bid. Conditions compare one
 * scalar, never evaluate an expression in the page. */
function validRule(){
    if(options.mode==='off')return true
    if(new TextEncoder().encode(options.rule).length>256)return false
    const test=options.rule.match(/^([\w.-]{1,80})(?::([\w.-]{1,80})(==|!=|>=|<=|>|<)(.+))?$/)
    if(!test)return false
    if(!test[2])return true
    try{
        const value=JSON.parse(test[4])
        return Number.isFinite(value)||(['==','!='].includes(test[3])&&['boolean','string'].includes(typeof value))
    }catch{return false}
}
function redraw(){
    redrawProbes()
    const list=$('probe-list')
    if(!list)return
    const select=$('debug-pane').querySelector('select'),rule=$('debug-pane').querySelector('input[type=text]')
    select.value=options.mode
    rule.disabled=options.mode==='off'
    if(document.activeElement!==rule)rule.value=options.rule
    rule.setAttribute('aria-invalid',!validRule())
    $('invalid-rule').hidden=validRule()
    list.replaceChildren()
    for(const {point,path,line,column} of projectPoints()){
        const row=el('div','row')
        const state=selectedMode(point)
        const button=btn('CircleDot',tr('切换断点 · ','Toggle breakpoint · ')+point,e=>togglePoint(point,e.shiftKey),'','square '+state,14)
        button.setAttribute('aria-pressed',state!=='off')
        const open=btn(null,tr('转到 ','Go to ')+path+':'+line,()=>act.goto(path,line,column),point,'probe-open fill')
        open.append(span(base(path)+':'+line,'small muted truncate'))
        row.append(button,open)
        list.append(row)
    }
    if(!list.childElementCount)list.append(span(tr('在 Bid 中插入 watch 模板以添加检查点。','Insert the watch snippet in Bid to add a checkpoint.'),'small muted'))
}
function persist(){
    setting('debug',options)
    redraw()
    emit('checkpoint',options)
}
function renamePoint(from,to){
    if(options.rule.split(':')[0]!==from)return
    if(!to)options.mode='off'
    options.rule=to?to+options.rule.slice(from.length):'step'
    persist()
}
function togglePoint(point,watch=false){
    const mode=watch?'watch':'break'
    options.mode=selectedMode(point)===mode?'off':mode
    if(options.rule.split(':')[0]!==point)options.rule=point
    persist()
    const label={off:tr('已取消','Canceled'),watch:tr('观察','Watch'),break:tr('断点','Breakpoint')}[options.mode]
    toast(label+' · '+options.rule+(S.playing?tr(' · 下次运行生效',' · Applies next run'):''))
}
function debugPane(body) {
    const pane=el('div','stack scroller')
    pane.id='debug-pane'
    sourcePane(pane)
    const save=persist
    const select=el('select')
    const rule=input('step:tick==60',options.rule)
    for(const [key,name] of [['off',tr('关闭脚本检查点','Disable script checkpoints')],['watch',tr('观察','Watch')],['break',tr('命中时暂停','Pause on hit')]])
        select.append(new Option(name,key,false,options.mode===key))
    select.onchange=()=>{options.mode=select.value;rule.disabled=select.value==='off';save()}
    rule.disabled=options.mode==='off'
    rule.oninput=()=>{options.rule=rule.value.trim();save()}
    const check=(key,text)=>{
        const label=el('label','row check')
        const box=input(text,'','checkbox')
        box.checked=options[key];box.onchange=()=>{options[key]=box.checked;save()}
        label.append(box,span(text));return label
    }
    const help=el('small','',tr('请输入名称或条件，如 step:tick==60','Enter a name or condition, e.g. step:tick==60'))
    help.id='invalid-rule'
    const list=el('div','stack')
    list.id='probe-list'
    pane.append(el('h3','',tr('试玩选项','Play options')),check('demo',tr('使用演示输入','Use demo input')),check('stats',tr('启动时显示帧调试','Show frame debugger on start')),
        el('h3','',tr('脚本检查点','Script checkpoints')),select,rule,help,el('small','',tr('每次运行激活一条规则。示例  step:tick==60  或  step:jump==true','One rule per run. Try step:tick==60 or step:jump==true.')),
        btn('Play',tr('运行 · F5','Play · F5'),()=>act.run(),tr('应用并运行','Apply and play'),'primary action'),
        btn('BookOpen',tr('阅读检查点指南','Read the checkpoint guide'),()=>act.open('$sdk/guides/script-debug.md'),tr('脚本调试指南','Script debugging guide'),'solid action'),
        el('h3','',tr('检查点 · F9','Checkpoint · F9')),list,el('h3','',tr('运行快照','Runtime snapshot')))
    const sample=el('div','sample stack')
    sample.id='debug-sample'
    sampleInfo(sample);pane.append(sample);body.append(pane);redraw()
}
export function debugSetup() {
    options={mode:'off',rule:'step:tick==60',demo:false,stats:false,...setting('debug')}
    S.debug=options
    startStatements()
    Object.assign(act,{debugPane,playerInspector,togglePoint,renamePoint,pointAtCursor:toggleAtCursor,validRule})
    watchSession()
    const refresh=debounce(()=>{if($('probe-list'))redraw()},220)
    on('index',refresh);on('change',refresh)
    on('stats',stats)
}
