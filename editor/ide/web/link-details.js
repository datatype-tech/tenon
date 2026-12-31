import {tr,act,el,btn,span,icon,base,bytes,$} from './core.js'
import {glyph,kind,weight} from './link-canvas.js'
import {closure} from './link-index.js'
import {thumbnail} from './resources.js'

const labels={literal:tr('Bid 路径','Bid path'),import:tr('导入','Import'),speech:tr('语音','Speech'),music:tr('音乐','Music'),effects:tr('音效',
    'Effects'),ambience:tr('环境声','Ambience'),sdk:tr('SDK 资源','SDK asset'),prefab:tr('预制体','Prefab')}
function summary(c){
    let value=bytes(c.size)
    if(c.unknown)value+=' + '+c.unknown+tr(' 个大小未知',' unknown sizes')
    if(c.missing)value+=tr(' · 缺失 ',' · Missing ')+c.missing
    return value
}
function group(host,label,count,total=''){
    const head=el('div','row link-group small')
    head.append(span(label+' · '+count,'fill'),span(total,'muted'))
    host.append(head)
}
function more(host,rows,make){
    let i=0
    const button=btn('ChevronDown',tr('加载更多','Load more'),page,tr('更多','More'),'small')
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
    row.append(span(entry.line?tr('行 ','Line ')+entry.line:tr('来源','Source'),'muted'))
    return row
}
function items(v,host,label,edges){
    if(!edges.size)return
    group(host,label,edges.size)
    more(host,[...edges],([key,entries])=>{
        const block=el('div','link-edge')
        const other=v.all.get(key)
        const go=btn(null,tr('聚焦 ','Focus ')+key,()=>v.center(key),'','link-target')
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
    const open=btn('FolderOpen',tr('打开所选文件','Open selected file'),jump(n),tr('打开','Open'),'solid fill',14)
    open.disabled=!n.file
    const center=btn('Focus',tr('以此文件为中心','Center on this file'),()=>v.center(n.id),tr('聚焦','Focus'),'solid fill',14)
    center.disabled=n.id===v.root
    actions.append(open,center)
    header.append(row,span(n.id,'small muted link-path'),actions)
    const incoming=closure(v.all,n.id,'incoming'),outgoing=closure(v.all,n.id,'outgoing')
    const stats=el('div','row link-stats')
    stats.append(stat(tr('影响','Impact'),incoming.count,tr('直接引用 ','Direct references ')+n.incoming.size),stat(tr('依赖','Depends on'),outgoing.count,summary(outgoing)))
    stats.title=tr('统计所有层级的独立文件，不含自身。依赖大小按磁盘字节计算，共享文件只计一次。','Counts distinct files at every depth, excluding this file. Size uses bytes on disk and counts shared files once.')
    host.replaceChildren(header,stats)
    if(n.issues.length){
        group(host,tr('检查结果','Results'),n.issues.length)
        more(host,n.issues,e=>{
            const go=btn('CircleAlert',e.detail,jump(n,e.line),e.detail,'link-issue small',14)
            go.disabled=!n.file
            return go
        })
    }
    items(v,host,tr('被引用','Used by'),n.incoming)
    items(v,host,tr('直接依赖','Direct dependencies'),n.outgoing)
    if(n.local.length){
        group(host,tr('场景内关系','Scene links'),n.local.length)
        more(host,n.local,e=>location(v,e))
    }
    host.append(el('p','small muted',tr('点文件名切换中心，点字段跳转到来源。动态拼接的路径可能未收录。','Click a file to center, or a field to open its source. Dynamically built paths may be missing.')))
    host.scrollTop=0
}
