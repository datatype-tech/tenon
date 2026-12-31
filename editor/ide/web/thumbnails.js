/** Static workspaces have no thumbnail server. Share the viewport worker,
 * limit background work to one visible tile and keep only compressed images. */
import {api,query,on,source,fileIcon,state as S,ext,typeOf,el,url,demo,span} from './core.js'
import {assetPath,readAsset} from './surface-asset.js'
import {studio} from './surface-studio.js'

export const picture=f=>['scene','model'].includes(typeOf(f))&&ext(f.path)!=='obj'
export function thumbnail(f,parent) {
    const type=typeOf(f)
    if(type==='image'||picture(f)||type==='material'){
        const image=el('img')
        image.alt='';image.loading='lazy';image.draggable=false
        image.onerror=()=>image.replaceWith(fileIcon(f,32))
        if(type==='material')return miniature(f,parent,image)
        const src=f.path===S.scene?.path?S.scene.photo:url(type==='image'?'media':'thumbnail',f.path,{tile:1})
        if(demo&&src==='mark.svg'){
            if(type==='image'){parent.append(fileIcon(f,32));return}
            return miniature(f,parent,image)
        }
        image.src=src
        parent.append(image)
    }else if(type==='font')parent.append(span('Aa','specimen'))
    else parent.append(fileIcon(f,type==='dir'?40:32))
}

const cache=new Map(),targets=new Map(),visible=new Set()
let revision=0,busy=false,observer,timer
function refresh(){
    revision++
    cache.clear()
}
on('files',refresh)
on('saved',tabs=>{if(tabs.some(t=>t.path.startsWith('assets/')))refresh()})
function schedule(){
    if(!busy&&!timer&&visible.size)timer=setTimeout(next,120)
}
function forget(target){
    observer.unobserve(target)
    targets.delete(target);visible.delete(target)
}
function prune(){
    for(const elem of targets.keys())if(!elem.isConnected)forget(elem)
}
function uri(blob){
    return new Promise((resolve,reject)=>{
        const reader=new FileReader()
        reader.onload=()=>resolve(reader.result)
        reader.onerror=()=>reject(reader.error)
        reader.readAsDataURL(blob)
    })
}
async function preview({kind,path}){
    const options={path,thumbnail:true,width:224}
    if(assetPath(path)){
        const props=readAsset((await api(query('document',path))).text,path,source)
        const text=studio('TenonFinish.tnm',props)
        const result=await api('scene',{...options,swatch:true,text,force:true})
        return result.blob?uri(result.blob):'data:image/png;base64,'+result.image
    }
    if(kind==='scene'){
        const {text}=await api(query('document',path))
        const result=await api('scene',{...options,text,force:true})
        return uri(result.blob)
    }
    return uri((await api('model',options)).blob)
}
async function next(){
    timer=null
    prune()
    if(!visible.size||document.hidden||S.playing){schedule();return}
    const elem=visible.values().next().value
    const {f,picture}=targets.get(elem)
    const saved=revision
    busy=true
    try {
        if(f.path!==S.scene?.path&&!cache.has(f.path)){
            const src=await preview(f)
            if(saved!==revision)return
            if(cache.size>=64)cache.delete(cache.keys().next().value)
            cache.set(f.path,src)
        }
        const src=f.path===S.scene?.path?S.scene.photo:cache.get(f.path)
        if(src&&elem.isConnected){
            picture.src=src
            elem.replaceWith(picture)
        }
        forget(elem)
    }catch(e){
        if(e.name!=='AbortError')forget(elem)
    }finally{busy=false;schedule()}
}

export function miniature(f,parent,picture){
    if(cache.has(f.path)){
        picture.src=cache.get(f.path)
        parent.append(picture)
        return
    }
    const glyph=fileIcon(f,32)
    parent.append(glyph)
    if(!globalThis.IntersectionObserver||!f.path.startsWith('assets/'))return
    observer??=new IntersectionObserver(entries=>{
        for(const {target,isIntersecting} of entries){
            if(!targets.has(target))continue
            if(!target.isConnected)forget(target)
            else if(isIntersecting)visible.add(target)
            else visible.delete(target)
        }
        schedule()
    })
    targets.set(glyph,{f,picture})
    observer.observe(glyph)
    queueMicrotask(prune)
}
