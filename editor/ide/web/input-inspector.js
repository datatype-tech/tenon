import {tr,el,span,input,btn,guard} from './core.js'
import {modes,caption,fallback,override,names,actions,sides,touchActions} from './controls-data.js'

function row(root,name,control){
    const box=el('label','row imap-field')
    box.append(span(name),control)
    root.append(box)
    return control
}
function options(name,choices,value){
    const select=el('select','fill')
    select.setAttribute('aria-label',name)
    for(const [id,title] of Object.entries(choices))select.append(new Option(title,id))
    select.value=value
    return select
}
function physical(root,v,group){
    const src=v.selected
    const box=group(root,'SlidersHorizontal',tr('动作映射','Action mapping'))
    const field=options(tr('绑定动作','Bind action'),{'':tr('默认 · ','Default · ')+names[fallback(src)],...actions},override(v.data,src)||'')
    field.id='input-action'
    row(box,tr('动作','Action'),field)
    field.onchange=guard(()=>v.bind(src,field.value))
    const reset=btn('RotateCcw',tr('还原当前按键','Reset key'),()=>v.bind(src,''),tr('恢复默认','Reset to default'),'solid',14)
    reset.disabled=override(v.data,src)===undefined
    box.append(reset)
    if(src==='W'&&fallback(src)==='auto')box.append(span(tr('默认在环绕镜头中抬高视角，其他模式触发跳跃。','Raises the view in orbit mode and jumps in other modes by default.'),'imap-note'))
    if(src==='PadCircle')box.append(span(tr('在子菜单中保留返回功能。','Keeps Back in submenus.'),'imap-note'))
    const fixed=group(root,'Info',tr('固定操作','Fixed controls'))
    const help=v.mode==='keys'?[[tr('方向键','Arrow keys'),tr('移动与菜单','Movement and menus')],[tr('回车','Enter'),tr('开始 / 确认','Start / Confirm')],[tr('左键','Left click'),tr('主动作 / 相机拖动','Primary / Drag camera')],
        ['Esc',tr('返回 / 退出','Back / Exit')],['F2',tr('设置 / 搜索','Settings / Search')]]:[[tr('方向键','Arrow keys'),tr('移动与菜单',
            'Movement and menus')],[tr('左摇杆','Left stick'),tr('水平移动','Move horizontally')],[tr('右摇杆','Right stick'),tr('俯仰','Pitch')],
        ['Options',tr('开始 / 确认','Start / Confirm')],['Create',tr('设置 / 搜索','Settings / Search')]]
    for(const [k,value] of help){
        const line=el('div','row imap-help')
        line.append(span(k,'fill muted'),span(value))
        fixed.append(line)
    }
    root.append(el('div','imap-info imap-note',tr('游戏脚本决定各动作的用途。替换键位后，可以在「提示」中同步修改网页说明。','The game script defines the actions. After rebinding, edit Hints to update the web instructions.')))
}
function item(root,v,group){
    const touch=v.mode==='touch',n=v.selected
    const box=group(root,touch?'Pointer':'Keyboard',touch?tr('触屏按钮','Touch buttons'):tr('按键提示','Key hints'),(n+1)+' / '+v.rows.length)
    const fields=[]
    function add(label,field){
        field.name='input-item-'+fields.length
        fields.push(field)
        row(box,label,field)
    }
    const r=v.rows[n]
    if(touch){
        add(tr('位置','Position'),options(tr('位置','Position'),sides,r[0]))
        add(tr('动作','Action'),options(tr('动作','Action'),touchActions,r[1]))
    }
    add(touch?tr('标记','Label'):tr('按键','Keys'),input(touch?tr('简短文字或符号','Short text or symbol'):tr('用空格分隔','Space-separated'),r.at(-2)))
    add(tr('说明','Description'),input(tr('操作说明','Control hints'),r.at(-1)))
    const save=btn('Check',tr('应用修改','Apply changes'),()=>v.edit(items=>{items[n]=fields.map(f=>f.value.trim())}),tr('应用修改','Apply changes'),'primary',14)
    save.id='input-apply'
    save.disabled=true
    for(const f of fields){
        f.oninput=()=>{save.disabled=!fields.some((x,i)=>x.value!==r[i])}
        f.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();save.click()}}
    }
    const line=el('div','row')
    const shift=delta=>v.edit(items=>{
        items.splice(n+delta,0,items.splice(n,1)[0])
    },n+delta)
    const up=btn('ArrowUp',tr('前移','Move up'),()=>shift(-1),'','solid',14)
    const down=btn('ArrowDown',tr('后移','Move down'),()=>shift(1),'','solid',14)
    up.disabled=n===0;down.disabled=n===v.rows.length-1
    const remove=btn('Trash2',tr('删除当前项','Delete selected item'),()=>v.edit(items=>items.splice(n,1),Math.max(0,n-1)),tr('删除','Delete'),'solid',14)
    remove.disabled=v.rows.length===1
    line.append(up,down,el('i','fill'),remove)
    box.append(save,line,span(touch?tr('左侧最多 2 个，右侧含主按钮最多 4 个。标记上限 12 字节。','Up to 2 on the left and 4 on the right including the primary button. Labels use at most 12 bytes.'):
        tr('最多 8 条说明。按键上限 48 字节。此处仅更改网页文字。','Up to 8 hints. Keys use at most 48 bytes. Only the web text changes.'),'imap-note'))
    const reset=btn('RotateCcw',tr('使用脚本布局','Use scripted layout'),v.reset,tr('恢复脚本布局','Restore scripted layout'),'solid',14)
    reset.disabled=!v.custom
    box.append(reset)
}
export function controlFields(root,v,group,heading){
    const title=v.physical?caption(v.selected):v.rows[v.selected].at(-1)
    heading(root,modes[v.mode][0],title,tr('操作设置  ·  ','Controls  ·  ')+modes[v.mode][1])
    if(v.physical)physical(root,v,group)
    else item(root,v,group)
}
