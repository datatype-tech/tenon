import {state as S,act,guard,clamp,textOf} from './core.js'
import {Decoration,EditorView,StateEffect,StateField,Prec,keymap,Transaction} from './vendor.js'
import {change} from './editor.js'

const setUsers=StateEffect.define()
const cursors=StateField.define({
    create:()=>Decoration.none,
    update(value,tr){
        for(const effect of tr.effects)if(effect.is(setUsers))return effect.value
        return value===Decoration.none?value:value.map(tr.changes)
    },
    provide:field=>EditorView.decorations.from(field)
})

/** Keep document undo from replaying an old full-scene replacement over another author. */
export function sharedHistory(tab){
    function run(again){
        if(!tab.coedit)return false
        guard(act.sharedUndo)(tab,again)
        return true
    }
    return [cursors,Prec.highest([
        keymap.of([{key:'Mod-z',run:()=>run(false),shift:()=>run(true)},{key:'Mod-y',run:()=>run(true)}]),
        EditorView.domEventHandlers({beforeinput(e){
            if(!tab.coedit||!['historyUndo','historyRedo'].includes(e.inputType))return false
            e.preventDefault()
            return run(e.inputType==='historyRedo')
        }})
    ])]
}

export function location(tab){
    const doc=tab.cm.doc,head=tab.cm.selection.main.head,line=doc.lineAt(head)
    const visible=S.tab===tab&&S.scene?.path===tab.path&&tab.mode!=='source'
    const entity=visible?[...S.scene.selection||[]].at(-1):''
    return {line:line.number,column:head-line.from+1,entity:entity||''}
}

export const peerColor=id=>'shared-color-'+(id%6)

/** A one-character decoration survives normal typing and maps across local transactions. */
export function presence(tab,session){
    if(!tab.cm)return
    const peers=session?.users.filter(u=>u.id!==session.mine)||[]
    const stamp=JSON.stringify(peers)
    if(session&&stamp===session.positions&&tab.cm.doc===session.mapped)return
    const doc=tab.cm.doc,marks=[]
    for(const u of peers){
        const row=doc.line(clamp(u.line,1,doc.lines))
        const position=clamp(row.from+u.column-1,row.from,row.to)
        const attributes={title:u.name+' · '+u.line+' / '+u.column,'data-peer':u.name}
        const style='shared-caret '+peerColor(u.id)
        if(!row.length){
            marks.push(Decoration.line({attributes:{...attributes,class:style}}).range(row.from))
        }else{
            const end=position===row.to,from=position-Number(end)
            marks.push(Decoration.mark({class:style+(end?' at-end':''),attributes}).range(from,from+1))
        }
    }
    change(tab,{effects:setUsers.of(Decoration.set(marks,true))})
    if(session)Object.assign(session,{positions:stamp,mapped:doc})
}

/** Apply a minimal contiguous splice without adding a peer's edits to local undo. */
export function receive(tab,next){
    const old=textOf(tab)
    if(next===old)return
    let from=0,right=old.length,end=next.length
    while(from<right&&from<end&&old[from]===next[from])from++
    while(right>from&&end>from&&old[right-1]===next[end-1]){right--;end--}
    if(from&&/[\uDC00-\uDFFF]/.test(old[from]))from--
    if(right<old.length&&/[\uDC00-\uDFFF]/.test(old[right])){right++;end++}
    change(tab,{changes:{from,to:right,insert:next.slice(from,end)},
        annotations:Transaction.addToHistory.of(false),userEvent:'shared.sync'})
}
