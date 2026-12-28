import {state as S,act,el,btn,span,icon,base,guard} from './core.js'
import {menu,panel,chooser} from './dialogs.js'
import {outside} from './hud-geometry.js'
import {widgets,preset,screens} from './hud-data.js'

export async function chooseHUD(){
    const body=el('div','hud-presets stack')
    body.append(span('创建 assets/tenon.hud.json。关卡、脚本和其他界面保持原样。','sub'))
    const done=panel('创建游戏界面',body,[],'hud-dialog')
    const items=[['station','Gauge','探索状态','区域名、进度、跳跃按钮'],['title','Type','标题画面','遮罩、标题、开始按钮'],
        ['empty','Square','空白界面','从头布置你的控件']]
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
    if(!files.length)throw Error('请先在资源管理器的 assets 下导入 PNG 或 JPEG 图片')
    chooser('选择界面图片',query=>files.filter(f=>f.path.toLowerCase().includes(query.toLowerCase()))
        .map(f=>({icon:'Image',label:base(f.path),detail:f.path,run:()=>v.add('image',f.path)})),'搜索图片')
}
function layers(v,root,side){
    const heading=el('div','row')
    const count=span('','fill small')
    const buttons=[btn('ArrowUp','向前一层',()=>v.reorder(1),'','tiny',14),btn('ArrowDown','向后一层',()=>v.reorder(-1),'','tiny',14)]
    heading.append(count,...buttons)
    const list=el('div','scroller fill')
    const footer=btn('Type','设置字体',()=>v.pick('',true),'工程字体','small')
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
        list.replaceChildren();count.textContent='图层 · '+v.data.widgets.length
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
            row.append(label,button(w.locked?'Lock':'LockOpen',w.locked?'解锁 ':'锁定 ','locked'),
                button(w.hidden?'EyeOff':'Eye',w.hidden?'显示 ':'隐藏 ','hidden'))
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
    const menuLayers=btn('Layers','显示图层',()=>{
        const floating=getComputedStyle(side).position==='absolute'
        if(floating)root.classList.toggle('float-layers')
        else root.classList.toggle('fold-layers')
    })
    const types=btn('Plus','添加控件',()=>menu(types,Object.entries(widgets).map(
        ([k,[glyph,label]])=>[glyph,label,()=>v.add(k)])),'控件','solid')
    bar.append(menuLayers,types)
    for(const [type,[glyph,label]] of Object.entries(widgets)){
        const add=btn(glyph,'添加'+label,()=>v.add(type),label,'hud-insert',14)
        add.dataset.add=type;bar.append(add)
    }
    const ratio=el('select')
    ratio.setAttribute('aria-label','预览比例')
    for(const key of Object.keys(screens))ratio.append(new Option(key,key))
    ratio.value=v.tab.hudOptions.ratio
    ratio.onchange=guard(()=>{
        v.tab.hudOptions.ratio=ratio.value;v.screen=screens[ratio.value]
        v.canvas.magnify(0);v.canvas.draw();v.status();act.drawInspector()
    })
    const preview=btn('Eye','预览成品',()=>preview.setAttribute('aria-pressed',v.canvas.toggle()))
    bar.append(el('i','fill'),ratio,toggle(v,'english','Languages','预览英文'),
        toggle(v,'background','Image','显示关卡背景'),toggle(v,'grid','Grid3x3','显示网格'),
        toggle(v,'snap','Crosshair','布局吸附'),preview)
    const text=span('','small muted truncate fill')
    const copy=btn('CopyPlus','复制控件 · Ctrl D',v.duplicate)
    const remove=btn('Trash2','删除控件 · Del',v.remove)
    let clipped=[]
    const warn=btn('CircleAlert','定位越界控件',()=>{
        if(clipped.length===1)return v.pick(clipped[0].id,true)
        menu(warn,clipped.map(w=>[widgets[w.type][0],w.id,()=>v.pick(w.id,true)]))
    },'越界','hud-warning small',14)
    foot.append(btn('SlidersHorizontal','控件属性',()=>v.pick(v.selected,true)),text,warn,copy,remove,
        el('i','sep'),btn('ZoomOut','缩小画布',()=>v.canvas.magnify(.8)),v.zoomLabel,
        btn('ZoomIn','放大画布',()=>v.canvas.magnify(1.25)))
    function status(item=v.item()){
        text.textContent=item?[item.id,'X '+(item.x||0),'Y '+(item.y||0),item.w+' × '+item.h].join('   '):
            '拖动控件或从资源区拖入图片'
        clipped=v.data.widgets.map(w=>item?.id===w.id?item:w).filter(w=>outside(w,v.screen))
        warn.hidden=!clipped.length
        warn.lastChild.textContent=clipped.length+' 越界'
        warn.title=warn.hidden?'定位越界控件':'定位越界控件 · '+clipped.map(w=>w.id).join('、')
        copy.disabled=!item;remove.disabled=!item||item.locked
    }
    return {status,...layers(v,root,side)}
}
