import {$,act,state as S,icon,el,btn,span,input,setting,base,file,guard,emit,on,log,toast} from './core.js'
import {group,heading,pair} from './properties.js'
let options
export const debugOptions=()=>options
function sampleInfo(box) {
    const record=S.samples?.at(-1)
    box.replaceChildren()
    if(!record){box.append(span('等待命中检查点…','small muted'));return}
    const pos=record.file||''
    const link=btn('CircleDot',pos||record.point,()=>{
        const path=file(pos)?.path||[...S.files.values()].find(f=>base(f.path)===pos)?.path
        if(path)act.goto(path,record.line)
    },(record.point||'step')+' · #'+record.tick+(pos?'  '+pos+':'+record.line:''),'',14)
    box.append(link)
    for(const [k,v] of Object.entries(record.values||{}))pair(box,k,JSON.stringify(v))
}
export function playerInspector(root) {
    heading(root,'Gamepad2','游戏试玩','运行时检查器')
    const box=group(root,'Activity','运行状态')
    box.id='live-values'
    const buttons=el('div','row wrapping')
    buttons.append(btn('Bug','F3',()=>act.send('stats'),'游戏面板','solid',14),
        btn('Download','导出运行轨迹',()=>act.send('trace'),'轨迹','solid',14))
    const body=group(root,'Bug','脚本检查点')
    const sample=el('div','sample stack')
    sample.id='live-sample'
    body.append(sample,btn('Settings2','调试选项',()=>act.side('debug'),'调试选项','solid',14),buttons)
    sampleInfo(sample)
    stats()
}
function stats(){
    const root=$('live-values')
    if(!root)return
    root.replaceChildren()
    const s=S.stats
    if(!s){root.append(span('等待首帧…','muted'));return}
    pair(root,'渲染器',s.renderer||'准备中')
    pair(root,'分辨率',s.width+' × '+s.height)
    if(s.triangles)pair(root,'三角形',Number(s.triangles).toLocaleString())
    pair(root,'游戏帧',s.frames||0)
    pair(root,'运行',s.paused?'暂停':'进行中')
    if(s.workers)pair(root,'工作线程',s.workers)
    if(s.status)root.append(span(s.status,'small muted'))
}
function debugPane(body,actions) {
    const pane=el('div','stack scroller')
    pane.id='debug-pane'
    const save=()=>setting('debug',options)
    const select=el('select')
    const rule=input('step:tick==60',options.rule)
    for(const [key,name] of [['off','关闭脚本检查点'],['watch','观察'],['break','命中时暂停']])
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
    pane.append(el('h3','','试玩选项'),check('demo','使用演示输入'),check('stats','启动时显示帧调试'),
        el('h3','','脚本检查点'),select,rule,el('small','','每次运行激活一条规则。示例  step:tick==60  或  step:jump==true'),
        btn('Play','运行 · F5',()=>act.run(),'应用并运行','primary action'),
        btn('BookOpen','阅读检查点指南',()=>act.open('$sdk/guides/script-debug.md'),'脚本调试指南','solid action'),
        el('h3','','最新快照'))
    const sample=el('div','sample stack')
    sample.id='debug-sample'
    sampleInfo(sample);pane.append(sample);body.append(pane)
}
export function debugSetup() {
    options={mode:'off',rule:'step:tick==60',demo:false,stats:false,...setting('debug')}
    Object.assign(act,{debugPane,playerInspector})
    on('sample',record=>{
        for(const id of ['debug-sample','live-sample'])if($(id))sampleInfo($(id))
        if(record.break)log('命中检查点 · '+record.point+'  #'+record.tick,'info','Debug')
    })
    on('stats',stats)
}
