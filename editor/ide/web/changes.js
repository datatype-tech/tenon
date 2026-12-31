/** A field edit belongs to its document, even when another tab owns the inspector. */
import {tr,$,act,state as S,toast,emit,base,textOf} from './core.js'
import {splice} from './structure.js'
import {confirm} from './dialogs.js'

const valid=n=>typeof n==='string'||(Array.isArray(n)?n:[n]).every(Number.isFinite)
export function validFields(t) {
    return !t?.fields||[...t.fields.values()].every(obj=>Object.entries(obj).every(([k,v])=>
        valid(v)&&(k!=='collider_size'||Array.isArray(v)&&v.every(n=>n>0))))
}
export function clearFields(t) {
    t.fieldVersion=(t.fieldVersion||0)+1
    delete t.fields;delete t.fieldSource
    emit('fields',t)
}
export function changeField(t,name,key,original,value) {
    t.fieldVersion=(t.fieldVersion||0)+1
    const fields=t.fields??=new Map()
    const changes=fields.get(name)||{}
    if(!fields.size)t.fieldSource=S.scene?.input??textOf(t)
    if(JSON.stringify(original)===JSON.stringify(value))delete changes[key]
    else changes[key]=value
    if(Object.keys(changes).length)fields.set(name,changes)
    else fields.delete(name)
    if(!fields.size)return clearFields(t)
    emit('fields',t)
}
/** Multiple inspector fields in an unchanged visual document share one set of
 * parsed ranges. Avoid running the TML parser once per property and per object. */
function batchSource(view,edits){
    const chars=Array.from(view.input),patch=[]
    for(const {entity,fields} of edits){
        const n=view.entries.get(entity),add=[]
        if(!n||entity==='Game'||chars[n.body-1]!=='{')throw Error(tr('实体结构已更改，请刷新关卡','Entity tree changed. Refresh the level'))
        for(const [key,value] of Object.entries(fields)){
            if(!/^[a-z_]+$/.test(key)||typeof value==='string'&&!['collider','material'].includes(key))throw Error(tr('不支持的检查器字段','Unsupported inspector field'))
            const span=n.spans[key],text=JSON.stringify(value)
            if(span)patch.push([...span,text])
            else add.push(' '+key+'='+text+';')
        }
        if(add.length)patch.push([n.body,n.body,add.join('')])
    }
    return splice(chars,patch)
}
let active
async function apply(t,changes,selected,auto) {
    if(!validFields(t)){
        toast(tr('请先补全 ','Complete the values in ')+base(t.path)+tr(' 中的属性数值',' first'),'error')
        return false
    }
    const input=textOf(t),version=t.fieldVersion
    if(t.fields?.size&&input!==t.fieldSource){
        if(auto||!await confirm(tr('同一场景的源码已修改','Scene source changed'),
            base(t.path)+tr(' 将把检查器里尚未应用的属性写入新源码。重名属性使用检查器中的值。',
                ' will apply pending inspector edits to the updated source. Inspector values take priority for matching properties.'),tr('合并属性','Merge fields')))return false
        if(!S.tabs.includes(t)||textOf(t)!==input||t.fieldVersion!==version)return false
    }
    const sets=Array.from(t.fields||[],([entity,fields])=>({op:'set',entity,fields}))
    const edits=[...sets,...changes]
    const batch=!changes.length&&sets.length>1&&S.tab===t&&t.mode!=='source'&&S.scene?.path===t.path&&
        input===S.scene.input&&input===t.fieldSource&&!S.scene.stale
    const request=batch?{candidate:batchSource(S.scene,sets)}:{changes:edits}
    if(edits.some(c=>S.scene?.entries.get(c.entity)?.values.type==='camera'))request.camera=null
    const ok=await act.ensureScene(t,request,selected)
    if(t.fieldVersion!==version)return false
    if(ok&&sets.length){
        clearFields(t)
        if(S.tab===t)act.drawInspector()
    }
    return !!ok
}
async function patch(changes=[],selected,t=S.tab,auto=false) {
    if(!t||t.kind!=='scene'||!t.editable||!S.tabs.includes(t))return false
    if(active){toast(tr('正在应用前一次修改','Applying previous changes'));return false}
    if(!changes.length&&!t.fields?.size)return true
    if(changes.length&&(t.path!==S.scene?.path||textOf(t)!==S.scene.input))
        throw Error(tr('场景源码已改变，请等待预览更新','Source changed. Wait for the preview'))
    $('inspector').inert=true
    active=apply(t,changes,selected,auto)
    try{return await active}
    finally{active=null;$('inspector').inert=false}
}
async function flushScene(tabs,auto=false) {
    if(active&&!await active)return false
    for(const t of tabs){
        if(t?.fields?.size&&!await patch([],undefined,t,auto))return false
    }
    return true
}
/** Structural edits use the engine's parsed offsets; validate the new world before
 * accepting the source as one undoable transaction. */
export async function propose(make,selected) {
    const t=S.tab
    if(!t?.editable||t.kind!=='scene'||t.mode==='source')throw Error(tr('请先打开可编辑的场景','Open an editable scene first'))
    if(active||!await flushScene([t]))return false
    if(S.tab!==t||t.path!==S.scene?.path||textOf(t)!==S.scene.input)throw Error(tr('请等待场景预览更新','Wait for the scene preview'))
    const candidate=make(S.scene)
    if(candidate===S.scene.input){act.select(selected);return true}
    $('inspector').inert=true
    active=act.ensureScene(t,{candidate},selected)
    try{return await active}
    finally{active=null;$('inspector').inert=false}
}
export function sceneActions(){
    Object.assign(act,{patch,flushScene,applyFields:()=>patch()})
}
