import {tr,el,bytes,input,span,icon,blob} from './core.js'

export const actions={add:tr('新增','Added'),edit:tr('修改','Modified'),delete:tr('删除','Delete'),merge:tr('合并','Merge'),keep:tr('保留','Keep'),same:tr('一致','Same'),conflict:tr('待选择','Resolve')}

/** Pin the selected paths to the exact comparison. Recheck every entry before download. */
export async function sendChanges(ui,entry){
    const id=entry.id
    const {files,version}=await ui.request('status',{id})
    ui.page(tr('导出改动 · ','Export changes · ')+entry.label,()=>ui.home('base'))
    const label=input(tr('本次改动说明','Describe your changes')),all=input(tr('全选所有文件','Select all files'),'','checkbox')
    const summary=span('','tm-counter'),heading=el('label','tm-nav row')
    const send=ui.action('Download',tr('导出协作包','Export changes'),download,'primary')
    const list=el('div','tm-list scroller'),selected=new Set()
    label.maxLength=120;label.className='tm-label fill'
    const boxes=[]
    function refresh(){
        const total=files.reduce((n,f)=>n+(selected.has(f.path)?f.size:0),0)
        all.checked=files.length>0&&selected.size===files.length
        all.indeterminate=!!selected.size&&!all.checked
        summary.textContent=tr('已选 ','Selected ')+selected.size+' / '+files.length+'  ·  '+bytes(total)
        send.disabled=!label.value.trim()||!selected.size||selected.size>2048
    }
    all.onchange=()=>{
        selected.clear()
        for(const box of boxes){
            box.checked=all.checked
            if(box.checked)selected.add(box.value)
        }
        refresh()
    }
    label.oninput=refresh
    heading.append(all,span(tr('全部文件','All files'),'fill'),summary)
    all.disabled=!files.length
    for(const item of files){
        const row=el('label','tm-entry row'),box=input(item.path,item.path,'checkbox')
        boxes.push(box)
        box.onchange=()=>{
            if(box.checked)selected.add(item.path)
            else selected.delete(item.path)
            refresh()
        }
        row.append(box,span(actions[item.action],'tm-badge tm-'+item.action),span(item.path,'fill truncate'),
            span(item.action==='delete'?'—':bytes(item.size),'tm-faint'))
        list.append(row)
    }
    if(!files.length){
        const empty=el('div','tm-empty')
        empty.append(icon('CircleCheck',24),el('h3','',tr('与基线一致','Matches baseline')),el('p','',tr('保存改动后再来比较。','Save changes before comparing.')))
        list.append(empty)
    }
    async function download(){
        const result=await fetch('api/team',{method:'POST',headers:{'Content-Type':'application/json'},
            body:JSON.stringify({action:'export',id,version,label:label.value.trim(),files:[...selected]})})
        if(!result.ok)throw Error((await result.json()).error||tr('导出失败','Export failed'))
        const name=label.value.trim().replace(/[/\\:*?"<>|]/g,'-').slice(0,70)
        blob(await result.blob(),name+'.tnchange','application/octet-stream')
        await ui.home('base')
    }
    ui.body.append(heading,list,el('p','tm-export-note',tr('只分享选中的文件和合并需要的旧文本。请检查脚本与配置是否适合分享。','Only selected files and the previous text needed for merging are included. Check scripts and settings before sharing.')))
    ui.foot.append(label,send)
    refresh()
}
