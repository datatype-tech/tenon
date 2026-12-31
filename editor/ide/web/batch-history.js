import * as cm from './vendor.js'
import {tr as uiText,act,el,guard,tabFor} from './core.js'
import {panel} from './dialogs.js'

/** An isolated CodeMirror history event in each participating tab carries
 * the same identity, including its inverse. Do not retain closed documents. */
const batch=cm.StateEffect.define()
const retain=cm.invertedEffects.of(tr=>tr.effects.filter(e=>e.is(batch)))

function peek(tab,again){
    if(!tab?.editable||!tab.cm)return
    let tr
    const run=again?cm.redo:cm.undo
    run({state:tab.cm,dispatch(value){tr=value}})
    return tr
}
const token=tr=>tr?.effects.find(e=>e.is(batch))?.value

async function separate(tab,tr,group,path,dispatch,again){
    const action=again?uiText('重做','Redo'):uiText('撤销','Undo')
    const body=el('p','',path+uiText(' 已关闭或有后续修改。可先回到该文件整理修改，或解除这组重命名的关联，分别处理。',' is closed or has newer edits. Review it first, or unlink the rename to edit files individually.'))
    const answer=await panel(uiText('无法同时','Cannot ')+action+uiText('多个文件',' across files'),body,
        [['',uiText('取消','Cancel')],['single',uiText('仅','Only ')+action+uiText('当前文件',' in this file'),'solid']])
    if(answer!=='single')return
    const fresh=peek(tab,again)
    if(token(fresh)!==group||tab.cm.doc!==tr.startState.doc)throw Error(uiText('草稿已变化，请重新操作','Draft changed. Try again.'))
    group.separate=true
    dispatch(tab,fresh)
    act.sync()
}

export function applyHistory(tab,again,dispatch){
    const tr=peek(tab,again)
    if(!tr)return false
    const group=token(tr)
    if(!group||group.separate)dispatch(tab,tr)
    else{
        const pending=[]
        for(const path of group.paths){
            const other=tabFor(path)
            const next=other===tab?tr:peek(other,again)
            if(token(next)!==group){
                guard(separate)(tab,tr,group,path,dispatch,again)
                return true
            }
            pending.push([other,next])
        }
        if(!pending.some(([t])=>t===tab)){
            guard(separate)(tab,tr,group,tab.path,dispatch,again)
            return true
        }
        for(const [t,change] of pending)dispatch(t,change)
    }
    act.sync()
    return true
}

export function scriptHistory(tab,dispatch){
    const undo=()=>applyHistory(tab,false,dispatch),redo=()=>applyHistory(tab,true,dispatch)
    return [retain,cm.Prec.highest([
        cm.keymap.of([{key:'Mod-z',run:undo,shift:redo},{key:'Mod-y',run:redo}]),
        cm.EditorView.domEventHandlers({beforeinput(e){
            if(e.inputType!=='historyUndo'&&e.inputType!=='historyRedo')return false
            e.preventDefault()
            applyHistory(tab,e.inputType==='historyRedo',dispatch)
            return true
        }})
    ])]
}

export function applyRename(group,dispatch){
    const identity={paths:group.map(([t])=>t.path)}
    const edits=group.map(([t,changes])=>[t,t.cm.update({changes,userEvent:'refactor.rename',
        effects:group.length>1?[batch.of(identity)]:[],annotations:cm.isolateHistory.of('full')})])
    for(const [tab,tr] of edits)dispatch(tab,tr)
    act.renderTabs()
    act.sync()
}
