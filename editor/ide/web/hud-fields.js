import {tr,el,span,btn,guard,state as S} from './core.js'
import {bringInside,outside} from './hud-geometry.js'
import {widgets,anchors,actions,reanchor} from './hud-data.js'

function files(font){
    const out={'':font?tr('引擎内置字体','Built-in font'):tr('选择图片','Choose image')}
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
        if(value&&!Object.hasOwn(options,value))options={...options,[value]:tr('缺失 · ','Missing · ')+value}
        for(const [key,title] of Object.entries(options))node.append(new Option(title,key))
    }else if(typeof value==='number'){
        node.type='number';node.step='any'
        if(name==='value'||name==='opacity'){node.min=0;node.max=1;node.step=.01}
        if(name==='size'){node.min=2;node.max=64}
        if(name==='tab'){node.min=-1;node.max=64;node.step=1}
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
        color.setAttribute('aria-label',label+tr('取色','Pick color'))
        color.oninput=()=>{node.value=color.value}
        color.onchange=guard(()=>change(color.value))
        row.append(color)
    }
    root.append(row)
    return node
}
function fonts(root,v,group){
    const box=group(root,'Type',tr('工程字体','Project font'))
    const choices=files(true)
    for(const [key,title] of [['latin',tr('西文','Latin')],['han',tr('中文','Chinese')]]){
        field(box,title,key,v.data[key]||'',value=>v.apply(doc=>{
            if(value)doc[key]=value
            else delete doc[key]
        }),choices)
    }
    box.append(span(tr('从 assets 选择字体。浏览器与游戏的字形度量有差异，按 F5 检查成品。','Choose a font in assets. Browser and game glyph metrics may differ. Press F5 to check the result.'),'small muted'))
}
function anchor(box,v,w){
    const row=el('div','hud-anchors row'),grid=el('div')
    for(const [key,title] of Object.entries(anchors)){
        const active=(w.anchor||'tl')===key
        const set=btn(active?'CircleDot':'Circle',tr('锚定','Anchor')+title,()=>v.edit(w.id,
            item=>reanchor(item,v.screen,key)),'','tiny',12)
        set.dataset.anchor=key;set.setAttribute('aria-pressed',active);set.disabled=w.locked
        grid.append(set)
    }
    const desc=el('div','stack fill')
    desc.append(span(anchors[w.anchor||'tl']+tr(' · 锚点',' · Anchor'),'bright'),span(tr('切换锚点时保留当前位置','Keep position when changing anchors'),'small muted'))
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
        heading(root,'LayoutTemplate',tr('游戏界面','Game UI'),v.data.widgets.length+tr(' / 64 个控件',' / 64 widgets'))
        const tip=group(root,'MousePointer2',tr('操作','Controls'))
        tip.append(span(tr('点工具栏添加控件或从资源区拖入图片。拖动方块调整大小，方向键微调，Alt 临时关闭吸附。','Add a widget or drop an image. Drag handles to resize. Use arrow keys to nudge and Alt to bypass snapping.'),'sub'))
        fonts(root,v,group)
        return
    }
    const [glyph,name]=widgets[w.type],disabled=!!w.locked
    heading(root,glyph,w.id,name+(disabled?tr(' · 已锁定',' · Locked'):'')+(w.hidden?tr(' · 已隐藏',' · Hidden'):''))
    const info=group(root,'Move',tr('布局','Layout'))
    function set(key,value){
        v.edit(w.id,item=>{item[key]=value},['locked','hidden'].includes(key))
    }
    const entry=(box,label,key,initial,opts)=>field(box,label,key,w[key]??initial,val=>set(key,val),opts,disabled)
    const tools=el('div','row')
    const locked=btn(disabled?'Lock':'LockOpen',disabled?tr('解除锁定','Unlock widget'):tr('锁定控件','Lock widget'),()=>set('locked',!w.locked),
        disabled?tr('解锁','Unlock'):tr('锁定','Lock'),'solid fill',14)
    const toggle=btn(w.hidden?'EyeOff':'Eye',tr('切换可见性','Toggle visibility'),()=>set('hidden',!w.hidden),w.hidden?tr('显示','Show'):tr('隐藏','Hide'),'solid fill',14)
    tools.append(locked,toggle);info.append(tools)
    if(outside(w,v.screen)){
        const oversize=w.w>v.screen[0]||w.h>v.screen[1]
        const label=oversize?tr('裁小并移回画布','Shrink and return to canvas'):tr('移回画布','Return to canvas')
        const back=btn('CircleAlert',label,()=>v.edit(w.id,item=>bringInside(item,v.screen)),label,'hud-warning',14)
        back.disabled=disabled
        info.append(back)
    }
    entry(info,'ID','id',w.id)
    anchor(info,v,w)
    for(const row of [[['X','x'],['Y','y']],[[tr('宽','W'),'w'],[tr('高','H'),'h']]]){
        const pair=el('div','hud-pair row')
        for(const [label,key] of row)entry(pair,label,key,0)
        info.append(pair)
    }
    const style=group(root,'Palette',tr('外观','Appearance'))
    if(w.type==='button'){
        entry(style,tr('点击动作','Click action'),'action','jump',actions)
        entry(style,tr('导航顺序','Navigation order'),'tab',0)
        style.append(span(tr('1–64 优先，0 跟随图层顺序，−1 仅点击。','1–64 first, 0 follows layer order, −1 is pointer-only.'),'muted small'))
    }
    if(w.type==='image'){
        entry(style,tr('图片','Image'),'src','',files(false))
        entry(style,tr('缩放','Scale'),'fit','contain',{contain:tr('等比适配','Fit'),stretch:tr('拉伸填满','Stretch')})
    }
    if(w.type==='button'||w.type==='text'){
        entry(style,tr('文字','Text'),'text','')
        entry(style,tr('英文','English'),'en','').placeholder=tr('沿用主文字','Use primary text')
        entry(style,tr('字号','Font size'),'size',10)
        entry(style,tr('对齐','Align'),'align',w.type==='text'?'left':'center',{left:tr('靠左','Left'),center:tr('居中','Center'),right:tr('靠右','Right')})
    }
    if(w.type==='meter')entry(style,tr('进度','Progress'),'value',1)
    entry(style,tr('颜色','Color'),'color','#ffffff')
    if(w.type==='meter'||w.type==='button')entry(style,tr('底色','Background'),'track','#20262c')
    entry(style,tr('不透明度','Opacity'),'opacity',1)
    if(['box','meter','button'].includes(w.type))entry(style,tr('圆角','Radius'),'radius',0)
    if(['text','button'].includes(w.type))fonts(root,v,group)
    const code=group(root,'Braces',tr('Bid 控制','Bid controls'))
    const snippet='var ui=options.game.overlay;\n'+example(w)
    code.append(span(tr('在 begin(options) 中获取界面','Get the UI in begin(options)'),'small sub'),el('pre','hud-code',snippet),
        btn('Copy',tr('复制 Bid 代码','Copy Bid code'),()=>navigator.clipboard.writeText(snippet),tr('复制示例','Copy example'),'solid',14))
}
