import {tr,state as S,act,el,btn,span,icon,base,guard} from './core.js'
import {menu,panel,chooser} from './dialogs.js'
import {outside} from './hud-geometry.js'
import {widgets,preset,screens} from './hud-data.js'

export async function chooseHUD(){
    const body=el('div','hud-presets stack')
    body.append(span(tr('创建 assets/tenon.hud.json。关卡、脚本和其他界面保持原样。','Create assets/tenon.hud.json. Levels, scripts and existing interfaces stay unchanged.'),'sub'))
    const done=panel(tr('创建游戏界面','Create game UI'),body,[],'hud-dialog')
    const items=[['station','Gauge',tr('探索状态','Exploration'),tr('区域名、进度、跳跃按钮','Zone, progress and jump button')],['title','Type',tr('标题画面','Title screen'),tr('遮罩、标题、开始按钮','Overlay, title and start button')],
        ['empty','Square',tr('空白界面','Blank'),tr('从头布置你的控件','Start with an empty canvas')]]
    for(const [id,glyph,name,info] of items){
        const node=btn(null,name,()=>body.closest('dialog').close(id),'','hud-template')
        const words=el('div','stack fill')
        words.append(span(name,'bright'),span(info,'muted small'))
        node.append(icon(glyph,20),words,icon('ChevronRight'))
        node.dataset.preset=id;body.append(node)
    }
    const choice=await done
    if(choice)return preset(choice)
}
export function chooseImage(v){
    const files=[...S.files.values()].filter(f=>f.kind!=='dir'&&f.path.startsWith('assets/')&&/\.(png|jpe?g)$/i.test(f.path))
    if(!files.length)throw Error(tr('请先在资源管理器的 assets 下导入 PNG 或 JPEG 图片','Import a PNG or JPEG under assets first'))
    chooser(tr('选择界面图片','Choose UI image'),query=>files.filter(f=>f.path.toLowerCase().includes(query.toLowerCase()))
        .map(f=>({icon:'Image',label:base(f.path),detail:f.path,run:()=>v.add('image',f.path)})),tr('搜索图片','Search images'))
}
function layers(v,root,side){
    const heading=el('div','row')
    const count=span('','fill small')
    const buttons=[btn('ArrowUp',tr('向前一层','Bring forward'),()=>v.reorder(1),'','tiny',14),btn('ArrowDown',tr('向后一层','Send backward'),()=>v.reorder(-1),'','tiny',14)]
    heading.append(count,...buttons)
    const list=el('div','scroller fill')
    const footer=btn('Type',tr('设置字体','Set font'),()=>v.pick('',true),tr('工程字体','Project font'),'small')
    side.append(heading,list,footer)
    function select(){
        const index=v.data.widgets.indexOf(v.item())
        buttons[0].disabled=index<0||index===v.data.widgets.length-1||v.item().locked
        buttons[1].disabled=index<=0||v.item().locked
        for(const row of list.children){
            row.classList.toggle('active',row.dataset.layer===v.selected)
            if(row.dataset.layer===v.selected)row.scrollIntoView({block:'nearest'})
        }
    }
    function draw(){
        list.replaceChildren();count.textContent=tr('图层 · ','Layers · ')+v.data.widgets.length
        for(const w of [...v.data.widgets].reverse()){
            const row=el('div','row hud-layer')
            row.dataset.layer=w.id
            const label=btn(widgets[w.type][0],w.id,()=>{
                v.pick(w.id)
                root.classList.remove('float-layers')
            },w.id,'fill',14)
            label.ondblclick=()=>v.pick(w.id,true)
            const button=(name,tag,key)=>{
                const node=btn(name,tag+w.id,()=>v.edit(w.id,t=>{t[key]=!t[key]},true),'','tiny',13)
                node.setAttribute('aria-pressed',!!w[key])
                return node
            }
            row.append(label,button(w.locked?'Lock':'LockOpen',w.locked?tr('解锁 ','Unlock '):tr('锁定 ','Lock '),'locked'),
                button(w.hidden?'EyeOff':'Eye',w.hidden?tr('显示 ','Show '):tr('隐藏 ','Hide '),'hidden'))
            list.append(row)
        }
        select()
    }
    return {draw,select}
}
function toggle(v,key,name,title){
    const node=btn(name,title,()=>{
        v[key]=v.tab.hudOptions[key]=!v[key]
        node.setAttribute('aria-pressed',v[key])
        v.canvas.draw()
    })
    node.setAttribute('aria-pressed',v[key])
    return node
}
export function tools(v,root,bar,side,foot){
    const menuLayers=btn('Layers',tr('显示图层','Show layers'),()=>{
        const floating=getComputedStyle(side).position==='absolute'
        if(floating)root.classList.toggle('float-layers')
        else root.classList.toggle('fold-layers')
    })
    const types=btn('Plus',tr('添加控件','Add widget'),()=>menu(types,Object.entries(widgets).map(
        ([k,[glyph,label]])=>[glyph,label,()=>v.add(k)])),tr('控件','Widget'),'solid')
    bar.append(menuLayers,types)
    for(const [type,[glyph,label]] of Object.entries(widgets)){
        const add=btn(glyph,tr('添加','Add ')+label,()=>v.add(type),label,'hud-insert',14)
        add.dataset.add=type;bar.append(add)
    }
    const ratio=el('select')
    ratio.setAttribute('aria-label',tr('预览比例','Preview ratio'))
    for(const key of Object.keys(screens))ratio.append(new Option(key,key))
    ratio.value=v.tab.hudOptions.ratio
    ratio.onchange=guard(()=>{
        v.tab.hudOptions.ratio=ratio.value;v.screen=screens[ratio.value]
        v.canvas.magnify(0);v.canvas.draw();v.status();act.drawInspector()
    })
    const preview=btn('Eye',tr('预览成品','Preview UI'),()=>preview.setAttribute('aria-pressed',v.canvas.toggle()))
    v.endPreview=()=>{if(v.canvas.preview)preview.click()}
    bar.append(el('i','fill'),ratio,toggle(v,'english','Languages',tr('预览英文','Preview English')),
        toggle(v,'background','Image',tr('显示关卡背景','Show level background')),toggle(v,'grid','Grid3x3',tr('显示网格','Show grid')),
        toggle(v,'snap','Crosshair',tr('布局吸附','Snap to grid')),preview)
    const text=span('','small muted truncate fill')
    text.setAttribute('aria-live','polite')
    const copy=btn('CopyPlus',tr('复制控件 · Ctrl D','Duplicate widget · Ctrl D'),v.duplicate)
    const remove=btn('Trash2',tr('删除控件 · Del','Delete widget · Del'),v.remove)
    let clipped=[]
    const warn=btn('CircleAlert',tr('定位越界控件','Find widgets outside canvas'),()=>{
        if(clipped.length===1)return v.pick(clipped[0].id,true)
        menu(warn,clipped.map(w=>[widgets[w.type][0],w.id,()=>v.pick(w.id,true)]))
    },tr('越界','Outside'),'hud-warning small',14)
    foot.append(btn('SlidersHorizontal',tr('控件属性','Widget properties'),()=>v.pick(v.selected,true)),text,warn,copy,remove,
        el('i','sep'),btn('ZoomOut',tr('缩小画布','Zoom out'),()=>v.canvas.magnify(.8)),v.zoomLabel,
        btn('ZoomIn',tr('放大画布','Zoom in'),()=>v.canvas.magnify(1.25)))
    function status(item=v.item()){
        text.textContent=item?[item.id,'X '+(item.x||0),'Y '+(item.y||0),item.w+' × '+item.h].join('   '):
            tr('拖动控件或从资源区拖入图片','Drag a widget or drop an image from Assets')
        clipped=v.data.widgets.map(w=>item?.id===w.id?item:w).filter(w=>outside(w,v.screen))
        warn.hidden=!clipped.length
        warn.lastChild.textContent=clipped.length+tr(' 越界',' outside')
        warn.title=warn.hidden?tr('定位越界控件','Find widgets outside canvas'):tr('定位越界控件 · ','Find widgets outside canvas · ')+clipped.map(w=>w.id).join('、')
        if(v.canvas.preview)text.textContent=v.canvas.practice.hint()
        copy.disabled=v.canvas.preview||!item;remove.disabled=v.canvas.preview||!item||item.locked
    }
    return {status,...layers(v,root,side)}
}
