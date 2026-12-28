// A field edit belongs to its document, even when another tab owns the inspector.
import {$,act,state as S,toast,emit,base,textOf} from './core.js'
import {confirm} from './dialogs.js'

const valid=n=>typeof n==='string'||(Array.isArray(n)?n:[n]).every(Number.isFinite)
export function validFields(t) {
    return !t?.fields||[...t.fields.values()].every(obj=>Object.values(obj).every(valid))
}
export function clearFields(t) {
    delete t.fields;delete t.fieldSource
    emit('fields',t)
}
export function changeField(t,name,key,original,value) {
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
let active
async function apply(t,changes,selected,auto) {
    if(!validFields(t)){
        toast('请先补全 '+base(t.path)+' 中的属性数值','error')
        return false
    }
    const input=textOf(t)
    if(t.fields?.size&&input!==t.fieldSource){
        if(auto||!await confirm('同一场景的源码已修改',
            base(t.path)+' 将把检查器里尚未应用的属性写入新源码。重名属性使用检查器中的值。','合并属性'))return false
        if(!S.tabs.includes(t)||textOf(t)!==input)return false
    }
    const sets=Array.from(t.fields||[],([entity,fields])=>({op:'set',entity,fields}))
    const ok=await act.ensureScene(t,{changes:[...sets,...changes],camera:null},selected)
    if(ok&&sets.length){
        clearFields(t)
        if(S.tab===t)act.drawInspector()
    }
    return !!ok
}
async function patch(changes=[],selected,t=S.tab,auto=false) {
    if(!t||t.kind!=='scene'||!t.editable||!S.tabs.includes(t))return false
    if(active){toast('正在应用前一次修改');return false}
    if(!changes.length&&!t.fields?.size)return true
    if(changes.length&&(t.path!==S.scene?.path||textOf(t)!==S.scene.input))
        throw Error('场景源码已改变，请等待预览更新')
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
// Structural edits use the engine's parsed offsets; validate the new world before
// accepting the source as one undoable transaction.
export async function propose(make,selected) {
    const t=S.tab
    if(!t?.editable||t.kind!=='scene'||t.mode==='source')throw Error('请先打开可编辑的场景')
    if(active||!await flushScene([t]))return false
    if(S.tab!==t||t.path!==S.scene?.path||textOf(t)!==S.scene.input)throw Error('请等待场景预览更新')
    const candidate=make(S.scene)
    if(candidate===S.scene.input){act.select(selected);return true}
    $('inspector').inert=true
    active=act.ensureScene(t,{candidate},selected)
    try{return await active}
    finally{active=null;$('inspector').inert=false}
}
export function sceneActions(){
    Object.assign(act,{patch,flushScene,applyFields:()=>patch([],S.selected)})
}
