import {el,span,btn,guard,state as S} from './core.js'
import {bringInside,outside} from './hud-geometry.js'
import {widgets,anchors,actions,reanchor} from './hud-data.js'

function files(font){
    const out={'':font?'引擎内置字体':'选择图片'}
    for(const f of S.files.values()){
        if(!f.path.startsWith('assets/')||f.kind==='dir')continue
        if(!(font?/\.(otf|ttf)$/i:/\.(png|jpe?g)$/i).test(f.path))continue
        const key=f.path.slice(7)
        out[key]=key
    }
    return out
}
function field(root,label,name,value,change,options,disabled=false){
    const row=el('label','hud-field row')
    const node=el(options?'select':'input','fill')
    node.setAttribute('aria-label',label);node.name='hud-'+name
    if(options){
        if(value&&!Object.hasOwn(options,value))options={...options,[value]:'缺失 · '+value}
        for(const [key,title] of Object.entries(options))node.append(new Option(title,key))
    }else if(typeof value==='number'){
        node.type='number';node.step='any'
        if(name==='value'||name==='opacity'){node.min=0;node.max=1;node.step=.01}
        if(name==='size'){node.min=2;node.max=64}
        if(['w','h'].includes(name))node.min=1
    }else node.type='text'
    node.value=value;node.disabled=disabled;node.spellcheck=false
    node.onkeydown=e=>{
        if(e.isComposing)return
        if(e.key==='Enter'&&!options){e.preventDefault();node.blur()}
        if(e.key==='Escape'){e.stopPropagation();node.value=value;node.blur()}
    }
    node.onchange=guard(()=>{
        const next=node.type==='number'?node.valueAsNumber:node.value
        try{if(next!==value)change(next)}
        catch(e){node.value=value;throw e}
    })
    row.append(span(label,'truncate'),node)
    if(name==='track'||name==='color'){
        const color=el('input')
        color.type='color';color.value=value;color.disabled=disabled
        color.setAttribute('aria-label',label+'取色')
        color.oninput=()=>{node.value=color.value}
        color.onchange=guard(()=>change(color.value))
        row.append(color)
    }
    root.append(row)
    return node
}
function fonts(root,v,group){
    const box=group(root,'Type','工程字体')
    const choices=files(true)
    for(const [key,title] of [['latin','西文'],['han','中文']]){
        field(box,title,key,v.data[key]||'',value=>v.apply(doc=>{
            if(value)doc[key]=value
            else delete doc[key]
        }),choices)
    }
    box.append(span('从 assets 选择字体。浏览器与游戏的字形度量有差异，按 F5 检查成品。','small muted'))
}
function anchor(box,v,w){
    const row=el('div','hud-anchors row'),grid=el('div')
    for(const [key,title] of Object.entries(anchors)){
        const active=(w.anchor||'tl')===key
        const set=btn(active?'CircleDot':'Circle','锚定'+title,()=>v.edit(w.id,
            item=>reanchor(item,v.screen,key)),'','tiny',12)
        set.dataset.anchor=key;set.setAttribute('aria-pressed',active);set.disabled=w.locked
        grid.append(set)
    }
    const desc=el('div','stack fill')
    desc.append(span(anchors[w.anchor||'tl']+' · 锚点','bright'),span('切换锚点时保留当前位置','small muted'))
    row.append(grid,desc);box.append(row)
}
function example(w){
    switch(w.type){
        case 'meter':return 'ui.value("'+w.id+'",0.5);'
        case 'button':
        case 'text':return 'ui.caption("'+w.id+'","玩家","Player");'
        case 'box':return 'ui.tint("'+w.id+'",0xffa663);'
        default:return 'ui.show("'+w.id+'",true);'
    }
}
export function hudFields(root,v,group,heading){
    const w=v.item()
    if(!w){
        heading(root,'LayoutTemplate','游戏界面',v.data.widgets.length+' / 64 个控件')
        const tip=group(root,'MousePointer2','操作')
        tip.append(span('点工具栏添加控件或从资源区拖入图片。拖动方块调整大小，方向键微调，Alt 临时关闭吸附。','sub'))
        fonts(root,v,group)
        return
    }
    const [glyph,name]=widgets[w.type],disabled=!!w.locked
    heading(root,glyph,w.id,name+(disabled?' · 已锁定':'')+(w.hidden?' · 已隐藏':''))
    const info=group(root,'Move','布局')
    function set(key,value){
        v.edit(w.id,item=>{item[key]=value},['locked','hidden'].includes(key))
    }
    const entry=(box,label,key,initial,opts)=>field(box,label,key,w[key]??initial,val=>set(key,val),opts,disabled)
    const tools=el('div','row')
    const locked=btn(disabled?'Lock':'LockOpen',disabled?'解除锁定':'锁定控件',()=>set('locked',!w.locked),
        disabled?'解锁':'锁定','solid fill',14)
    const toggle=btn(w.hidden?'EyeOff':'Eye','切换可见性',()=>set('hidden',!w.hidden),w.hidden?'显示':'隐藏','solid fill',14)
    tools.append(locked,toggle);info.append(tools)
    if(outside(w,v.screen)){
        const oversize=w.w>v.screen[0]||w.h>v.screen[1]
        const label=oversize?'裁小并移回画布':'移回画布'
        const back=btn('CircleAlert',label,()=>v.edit(w.id,item=>bringInside(item,v.screen)),label,'hud-warning',14)
        back.disabled=disabled
        info.append(back)
    }
    entry(info,'ID','id',w.id)
    anchor(info,v,w)
    for(const row of [[['X','x'],['Y','y']],[['宽','w'],['高','h']]]){
        const pair=el('div','hud-pair row')
        for(const [label,key] of row)entry(pair,label,key,0)
        info.append(pair)
    }
    const style=group(root,'Palette','外观')
    if(w.type==='button')entry(style,'点击动作','action','jump',actions)
    if(w.type==='image'){
        entry(style,'图片','src','',files(false))
        entry(style,'缩放','fit','contain',{contain:'等比适配',stretch:'拉伸填满'})
    }
    if(w.type==='button'||w.type==='text'){
        entry(style,'文字','text','')
        entry(style,'英文','en','').placeholder='沿用主文字'
        entry(style,'字号','size',10)
        entry(style,'对齐','align',w.type==='text'?'left':'center',{left:'靠左',center:'居中',right:'靠右'})
    }
    if(w.type==='meter')entry(style,'进度','value',1)
    entry(style,'颜色','color','#ffffff')
    if(w.type==='meter'||w.type==='button')entry(style,'底色','track','#20262c')
    entry(style,'不透明度','opacity',1)
    if(['box','meter','button'].includes(w.type))entry(style,'圆角','radius',0)
    if(['text','button'].includes(w.type))fonts(root,v,group)
    const code=group(root,'Braces','Bid 控制')
    const snippet='var ui=options.game.overlay;\n'+example(w)
    code.append(span('在 begin(options) 中获取界面','small sub'),el('pre','hud-code',snippet),
        btn('Copy','复制 Bid 代码',()=>navigator.clipboard.writeText(snippet),'复制示例','solid',14))
}
