import {act,el,btn,span,icon,base,bytes,$} from './core.js'
import {glyph,kind,weight} from './link-canvas.js'
import {closure} from './link-index.js'
import {thumbnail} from './resources.js'

const labels={literal:'Bid 路径',import:'导入',speech:'音轨',sdk:'SDK 资源',prefab:'预制体'}
function summary(c){
    let value=bytes(c.size)
    if(c.unknown)value+=' + '+c.unknown+' 个大小未知'
    if(c.missing)value+=' · 缺失 '+c.missing
    return value
}
function group(host,label,count,total=''){
    const head=el('div','row link-group small')
    head.append(span(label+' · '+count,'fill'),span(total,'muted'))
    host.append(head)
}
function more(host,rows,make){
    let i=0
    const button=btn('ChevronDown','加载更多',page,'更多','small')
    function page(){
        button.remove()
        const limit=Math.min(rows.length,i+50)
        for(;i<limit;i++)host.append(make(rows[i]))
        if(i<rows.length)host.append(button)
    }
    page()
}
function jump(n,line){
    return async()=>{
        $('modal').close('')
        if(line&&n.file?.editable)await act.goto(n.id,line)
        else await act.open(n.id)
    }
}
function location(v,entry){
    const origin=v.all.get(entry.from)
    const prefix=entry.entity?entry.entity+' · ':''
    const title=prefix+(labels[entry.field]||entry.field)+(entry.target?' → '+entry.target:'')
    const row=btn('CodeXml',entry.from+(entry.line?' · '+entry.line:'')+' · '+title,
        jump(origin,entry.line),title,'link-location small',13)
    row.disabled=!origin.file
    row.append(span(entry.line?'行 '+entry.line:'来源','muted'))
    return row
}
function items(v,host,label,edges){
    if(!edges.size)return
    group(host,label,edges.size)
    more(host,[...edges],([key,entries])=>{
        const block=el('div','link-edge')
        const other=v.all.get(key)
        const go=btn(null,'聚焦 '+key,()=>v.center(key),'','link-target')
        go.append(glyph(other),span(base(key),'fill truncate'+(other.missing?' error':'')),icon('ChevronRight',14))
        block.append(go)
        more(block,entries,e=>location(v,e))
        return block
    })
}
function stat(label,total,subtitle){
    const node=el('div','stack link-stat fill')
    const head=el('div','row')
    head.append(span(label,'small sub'),el('strong','bright',total))
    node.append(head,span(subtitle,'small muted'))
    return node
}
export function details(v,host){
    const n=v.all.get(v.selected)
    const header=el('div','link-info stack'),row=el('div','row')
    const thumb=el('div','thumbnail')
    if(n.file)thumbnail(n.file,thumb)
    else thumb.append(glyph(n))
    const name=el('div','stack fill')
    name.append(el('strong','truncate bright',base(n.id)),span([kind(n),weight(n)].filter(Boolean).join(' · '),
        'small '+(n.missing?'error':'sub')))
    row.append(thumb,name)
    const actions=el('div','row')
    const open=btn('FolderOpen','打开所选文件',jump(n),'打开','solid fill',14)
    open.disabled=!n.file
    const center=btn('Focus','以此文件为中心',()=>v.center(n.id),'聚焦','solid fill',14)
    center.disabled=n.id===v.root
    actions.append(open,center)
    header.append(row,span(n.id,'small muted link-path'),actions)
    const incoming=closure(v.all,n.id,'incoming'),outgoing=closure(v.all,n.id,'outgoing')
    const stats=el('div','row link-stats')
    stats.append(stat('影响',incoming.count,'直接引用 '+n.incoming.size),stat('依赖',outgoing.count,summary(outgoing)))
    stats.title='统计所有层级的独立文件，不含自身。依赖大小按磁盘字节计算，共享文件只计一次。'
    host.replaceChildren(header,stats)
    if(n.issues.length){
        group(host,'检查结果',n.issues.length)
        more(host,n.issues,e=>{
            const go=btn('CircleAlert',e.detail,jump(n,e.line),e.detail,'link-issue small',14)
            go.disabled=!n.file
            return go
        })
    }
    items(v,host,'被引用',n.incoming)
    items(v,host,'直接依赖',n.outgoing)
    if(n.local.length){
        group(host,'场景内关系',n.local.length)
        more(host,n.local,e=>location(v,e))
    }
    host.append(el('p','small muted','点文件名切换中心，点字段跳转到来源。动态拼接的路径可能未收录。'))
    host.scrollTop=0
}
