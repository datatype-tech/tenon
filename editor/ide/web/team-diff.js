import {tr,btn,el,span,bytes} from './core.js'
import {changes,lines} from './merge-lines.js'

const sources={base:tr('共同版本','Base'),local:tr('本地','Local'),incoming:tr('传入','Incoming'),result:tr('合并预览','Merge preview')}

/** Show context around edits only. Keep previews bounded for generated code and long arrays. */
export function compareLines(before,after){
    const a=lines(before),b=lines(after),diff=changes(a,b,0)
    const entries=[]
    let next=0,number=0
    function insert(mode,line,no){
        if(entries.length<600)entries.push({mode,line:line.replace(/\n$/,''),no})
    }
    function context(end,tail=false){
        for(let i=next;i<end;i++){
            if(i>=next+3&&(tail||i<end-3)){
                const stop=tail?end:end-3
                insert('gap',tr('省略 ','Omitted ')+(stop-i)+tr(' 行',' lines'),'…')
                number+=stop-i;i=stop-1
            }else insert('equal',a[i],++number)
        }
    }
    if(!diff.length)return []
    for(const edit of diff){
        context(edit.from)
        for(let i=edit.from;i<edit.to;i++)insert('minus',a[i],i+1)
        for(const line of lines(edit.text))insert('plus',line,++number)
        next=edit.to
    }
    context(a.length,true)
    if(entries.length===600)entries.push({mode:'gap',line:tr('仅显示前 600 行差异预览','Showing the first 600 lines of the diff'),no:'…'})
    return entries
}

function inspector(node,from,to,detail,item){
    const {texts,sizes,previews}=detail
    const pair=[from,to]
    if(pair.some(k=>sizes[k]!==null&&texts[k]===undefined)){
        const media=el('div','tm-media')
        for(const side of pair){
            const column=el('div'),digest={local:item.current,incoming:item.new,base:item.old}[side]
            column.append(el('h4','',sources[side]))
            if(previews?.[side]){
                const img=el('img')
                img.alt=sources[side];img.src=previews[side];column.append(img)
            }
            column.append(el('p','',sizes[side]===null?tr('无文件','File missing'):bytes(sizes[side])))
            if(digest)column.append(el('code','',digest))
            media.append(column)
        }
        node.append(media)
        return
    }
    const data=compareLines(texts[from]||'',texts[to]||'')
    if(!data.length){
        node.append(el('p','tm-neutral',sizes[from]!==sizes[to]?tr('仅文件状态或编码有变化','Only file status or encoding changed'):tr('两份文本相同','Identical text')))
        return
    }
    const rows=el('div','tm-patch')
    for(const {mode,line,no} of data){
        const row=el('div','tm-line tm-'+mode)
        row.append(span(no),span(mode==='minus'?'−':mode==='plus'?'+':''),el('code','',line))
        rows.append(row)
    }
    node.append(rows)
}

/** Keep the proposed result and each contributor's changes available before committing. */
export function differences(item,detail){
    const area=el('section','tm-diff'),bar=el('div','tm-options row'),box=el('div')
    const keys=[['local','incoming',tr('本地与传入','Local and incoming')]]
    if(detail.texts.result!==undefined||detail.texts.local!==undefined)
        keys.push(['local','result',tr('合并预览','Merge preview')])
    if(detail.texts.base!==undefined)keys.push(['base','incoming',tr('共同版本与传入','Base and incoming')])
    const select=i=>{
        for(const button of bar.children)button.setAttribute('aria-pressed',button===bar.children[i])
        box.replaceChildren()
        inspector(box,keys[i][0],keys[i][1],detail,item)
    }
    keys.forEach(([, ,label],i)=>bar.append(btn(null,label,()=>select(i),label,'')))
    area.append(bar,box)
    select(item.action==='merge'&&keys.length>1?1:0)
    return area
}
