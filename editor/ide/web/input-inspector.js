import {el,span,input,btn,guard} from './core.js'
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
    const box=group(root,'SlidersHorizontal','动作映射')
    const field=options('绑定动作',{'':'默认 · '+names[fallback(src)],...actions},override(v.data,src)||'')
    field.id='input-action'
    row(box,'动作',field)
    field.onchange=guard(()=>v.bind(src,field.value))
    const reset=btn('RotateCcw','还原当前按键',()=>v.bind(src,''),'恢复默认','solid',14)
    reset.disabled=override(v.data,src)===undefined
    box.append(reset)
    if(src==='W'&&fallback(src)==='auto')box.append(span('默认在环绕镜头中抬高视角，其他模式触发跳跃。','imap-note'))
    if(src==='PadCircle')box.append(span('在子菜单中保留返回功能。','imap-note'))
    const fixed=group(root,'Info','固定操作')
    const help=v.mode==='keys'?[['方向键','移动与菜单'],['回车','开始 / 确认'],['左键','主动作 / 相机拖动'],
        ['Esc','返回 / 退出'],['F2','设置 / 搜索']]:[['方向键','移动与菜单'],['左摇杆','水平移动'],['右摇杆','俯仰'],
        ['Options','开始 / 确认'],['Create','设置 / 搜索']]
    for(const [k,value] of help){
        const line=el('div','row imap-help')
        line.append(span(k,'fill muted'),span(value))
        fixed.append(line)
    }
    root.append(el('div','imap-info imap-note','游戏脚本决定各动作的用途。替换键位后，可以在「提示」中同步修改网页说明。'))
}
function item(root,v,group){
    const touch=v.mode==='touch',n=v.selected
    const box=group(root,touch?'Pointer':'Keyboard',touch?'触屏按钮':'按键提示',(n+1)+' / '+v.rows.length)
    const fields=[]
    function add(label,field){
        field.name='input-item-'+fields.length
        fields.push(field)
        row(box,label,field)
    }
    const r=v.rows[n]
    if(touch){
        add('位置',options('位置',sides,r[0]))
        add('动作',options('动作',touchActions,r[1]))
    }
    add(touch?'标记':'按键',input(touch?'简短文字或符号':'用空格分隔',r.at(-2)))
    add('说明',input('操作说明',r.at(-1)))
    const save=btn('Check','应用修改',()=>v.edit(items=>{items[n]=fields.map(f=>f.value.trim())}),'应用修改','primary',14)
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
    const up=btn('ArrowUp','前移',()=>shift(-1),'','solid',14)
    const down=btn('ArrowDown','后移',()=>shift(1),'','solid',14)
    up.disabled=n===0;down.disabled=n===v.rows.length-1
    const remove=btn('Trash2','删除当前项',()=>v.edit(items=>items.splice(n,1),Math.max(0,n-1)),'删除','solid',14)
    remove.disabled=v.rows.length===1
    line.append(up,down,el('i','fill'),remove)
    box.append(save,line,span(touch?'左侧最多 2 个，右侧含主按钮最多 4 个。标记上限 12 字节。':
        '最多 8 条说明。按键上限 48 字节。此处仅更改网页文字。','imap-note'))
    const reset=btn('RotateCcw','使用脚本布局',v.reset,'恢复脚本布局','solid',14)
    reset.disabled=!v.custom
    box.append(reset)
}
export function controlFields(root,v,group,heading){
    const title=v.physical?caption(v.selected):v.rows[v.selected].at(-1)
    heading(root,modes[v.mode][0],title,'操作设置  ·  '+modes[v.mode][1])
    if(v.physical)physical(root,v,group)
    else item(root,v,group)
}
