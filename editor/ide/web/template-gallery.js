import {el,btn,span,input} from './core.js'
import {cards,labels} from './hub-text.js'
import {english,tr} from './project-language.js'
import {encode} from './archive.js'

export const hasTemplate=key=>Object.hasOwn(cards,key)
export const suggest=key=>key==='scene'?'My Gallery':cards[key]?.[2]||'Meridian'

/** Match exported projects by their full Bid source set. Never run an imported script as a player. */
export async function identify(entries,templates){
    if(!templates||!crypto.subtle)return
    const scripts=entries.filter(e=>e.path.endsWith('.bid')&&e.kind!=='dir')
    const possible=Object.entries(templates).filter(([key,files])=>hasTemplate(key)
        &&scripts.length===Object.keys(files).length&&scripts.every(s=>Object.hasOwn(files,s.path)))
    if(!possible.length)return
    const decoder=new TextDecoder('utf-8',{ignoreBOM:true})
    const encoder=new TextEncoder()
    const digests=new Map()
    for(const {path,data} of scripts){
        const text=decoder.decode(data).replace(/\r\n/g,'\n')
        const hash=await crypto.subtle.digest('SHA-256',encoder.encode(text))
        digests.set(path,Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join(''))
    }
    return possible.find(([,files])=>scripts.every(s=>digests.get(s.path)===files[s.path]))?.[0]
}

/** Fetch only the chosen project. Shared thumbnails are independent of the larger ZIP files. */
export async function templateBytes(key){
    if(!hasTemplate(key))throw Error(tr('没有这个模板','Unknown template'))
    const doc=key==='scene'||key==='motion'
    const path=doc?key+'.json':key==='meridian'?'Meridian.zip':'template-'+key+'.zip'
    const response=await fetch(path)
    if(!response.ok)throw Error(tr('未能读取模板 · ','Cannot read template · ')+cards[key][english()?2:1])
    if(!doc)return new Uint8Array(await response.arrayBuffer())
    const enc=new TextEncoder()
    return encode(Object.entries(await response.json()).map(([path,source])=>({path,
        data:typeof source==='string'?enc.encode(source):Uint8Array.from(atob(source.base64),c=>c.charCodeAt(0))})))
}

/** Reuse the SDK browser's titles, categories and original renders for offline and online projects. */
export function gallery(close){
    const area=el('section','preset-area')
    const grid=el('div','preset-grid scroller')
    const header=el('div','preset-heading row')
    header.append(el('h3','fill',tr('新建工程','New project')))
    const filters=el('div','preset-filters row')
    function choose(value){
        for(const entry of grid.children)entry.hidden=value!=='all'&&entry.dataset.type!==value
        for(const b of filters.children)b.setAttribute('aria-pressed',String(value===b.dataset.kind))
        grid.scrollTop=0
    }
    for(const key of ['all','game','scene','system']){
        const name=labels[key][english()?1:0]
        const b=btn('',name,()=>choose(key),name,'preset-filter')
        b.dataset.kind=key
        filters.append(b)
    }
    for(const [key,[category,title,englishName,caption,description]] of Object.entries(cards)){
        const name=tr(title,englishName),detail=tr(caption,description)
        const b=btn('',name+' · '+detail,()=>close(key),'','preset-card')
        b.dataset.type=category
        b.dataset.new=key
        const image=el('img')
        image.alt=''
        image.decoding='async'
        image.src='cover-'+key+'.png'
        const line=el('div','row')
        line.append(span(name,'bright truncate'),span(detail,'small muted truncate'))
        b.append(image,line)
        grid.append(b)
    }
    choose('all')
    header.append(filters)
    area.append(header,grid)
    return area
}

export function localProjects(list,options,total){
    const pane=el('section','local-projects')
    const heading=el('h3','row',tr('本机工程','Local projects'))
    const field=input(tr('搜索项目','Search projects'),'','search')
    heading.append(span(total,'small muted'))
    const empty=span(tr('没有匹配的工程','No matching projects'),'small muted')
    empty.hidden=true
    field.oninput=()=>{
        const q=field.value.trim().toLowerCase()
        let found=false
        for(const row of list.children){
            row.hidden=!row.firstElementChild.title.toLowerCase().includes(q)
            if(!row.hidden)found=true
        }
        empty.hidden=found
    }
    pane.append(heading,field,list,empty,options)
    return pane
}
