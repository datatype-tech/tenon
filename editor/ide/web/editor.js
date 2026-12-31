import {sharedHistory} from './shared-presence.js'
import {scrolled,reposition} from './source-position.js'
import * as cm from './vendor.js'
import {bid,tml,theme,fold} from './bid.js'
import {completion,hints,definition,completeTab} from './assistance.js'
import {tr as uiText,$,act,log,emit,ext,textOf,state as S,modified,clamp,phone,guard,debounce} from './core.js'
import {signatureHints} from './signature.js'
import {gutterFor,refreshProbes} from './checkpoints.js'
import {phrases} from './phrases.js'
import {applyHistory,scriptHistory} from './batch-history.js'

/** Scene transactions share the code editor's history. Selection effects are
 * reversible even if undo happens in source mode or another tool changed focus. */
const picks=cm.StateEffect.define()
const historyPicks=cm.invertedEffects.of(tr=>tr.effects.filter(e=>e.is(picks))
    .map(({value})=>picks.of({before:value.after,after:value.before})))
function remember(tab,transaction){
    for(const effect of transaction.effects)if(effect.is(picks))tab.picks=effect.value.after
}
let view
const mounted=new Map()
const options=new cm.Compartment(),readonly=new cm.Compartment()
export const codeView=()=>view
function settings() {
    const config=S.settings
    return [cm.EditorState.tabSize.of(config.tabSize),cm.indentUnit.of(' '.repeat(config.tabSize)),
        config.wrap||innerWidth<625||$('stage').classList.contains('paired')||S.playing&&S.tab?.kind==='script'&&S.layout.liveSplit?cm.EditorView.lineWrapping:[],cm.EditorView.theme({'&':{fontSize:config.font+'px'}},{dark:true})]
}
function language(t) {
    const suffix=ext(t.path)
    if(suffix==='bid'||suffix==='tnm')return [suffix==='bid'?bid:tml,fold,completion,hints]
    if(['json','gltf','tnam','tnpf','tnav','tnfx'].includes(suffix))return [cm.json(),cm.autocompletion()]
    if(['js','mjs'].includes(suffix))return [cm.javascript(),cm.autocompletion()]
    if(suffix==='css')return [cm.css(),cm.autocompletion()]
    if(suffix==='html')return [cm.html(),cm.autocompletion()]
    if(suffix==='md')return [cm.markdown()]
    return []
}
function keys() {
    return cm.keymap.of([
        {key:'Tab',run:completeTab},cm.indentWithTab,
        {key:'F12',run:()=>definition()},{key:'Shift-F12',run:()=>{guard(act.symbolAction)();return true}},
        {key:'Mod-/',run:cm.toggleComment},{key:'F8',run:cm.nextDiagnostic},
        {key:'Alt-Shift-f',run:()=>{act.format();return true}},
        ...cm.closeBracketsKeymap,...cm.defaultKeymap,...cm.historyKeymap,...cm.searchKeymap,
        ...cm.foldKeymap,...cm.completionKeymap,...cm.lintKeymap])
}
const suffixHints=t=>ext(t.path)==='bid'?signatureHints(t.path):[]
function create(tab) {
    return cm.EditorState.create({doc:tab.text??'',extensions:[
        cm.EditorState.phrases.of(phrases),tab.editable&&tab.kind==='script'?gutterFor(tab):[],
        cm.lineNumbers(),cm.highlightActiveLineGutter(),cm.highlightSpecialChars(),
        tab.editable?sharedHistory(tab):[],
        tab.kind==='script'&&tab.editable?scriptHistory(tab,change):[],
        cm.history(),tab.kind==='scene'?historyPicks:[],cm.foldGutter(),cm.drawSelection(),cm.dropCursor(),cm.indentOnInput(),cm.bracketMatching(),
        cm.closeBrackets(),cm.rectangularSelection(),cm.crosshairCursor(),cm.highlightActiveLine(),cm.highlightSelectionMatches(),
        cm.EditorState.allowMultipleSelections.of(true),cm.search({top:true}),cm.lintGutter(),
        theme,language(tab),suffixHints(tab),keys(),options.of(settings()),readonly.of(cm.EditorState.readOnly.of(!tab.editable)),
        cm.EditorView.contentAttributes.of({'aria-label':uiText('源代码 · ','Source · ')+tab.path,autocapitalize:'off',spellcheck:'false'}),
        cm.EditorView.domEventHandlers({scroll(e,pane){
            if(mounted.get(tab)!==pane||e.target!==pane.scrollDOM)return false
            scrolled(tab,pane)
            return false
        },mousedown(e,v){
            if(!(e.ctrlKey||e.metaKey)||e.button!==0)return false
            const pos=v.posAtCoords(e)
            if(pos!==null&&definition(pos,e.altKey)){e.preventDefault();return true}
            return false
        }}),cm.EditorView.updateListener.of(update=>{
            if(mounted.get(tab)!==update.view)return
            tab.cm=update.state
            for(const tr of update.transactions)remember(tab,tr)
            if(update.docChanged)changed(tab,update.changes)
            if(S.tab===tab&&(update.docChanged||update.selectionSet))cursor()
        })
    ]})
}
export function prepare(tab) {
    if(!tab.cm&&tab.text!==undefined)tab.cm=create(tab)
    return tab
}
export function setView(tab,pair) {
    const docs=pair||[null,tab?.cm&&!$('code').hidden?tab:null]
    const targets=[$('other-code'),$('code')]
    for(const [t,pane] of mounted){
        if(pane.dom.parentElement===targets[docs.indexOf(t)])continue
        t.scroll=pane.scrollDOM.scrollTop
        mounted.delete(t)
        pane.destroy()
    }
    for(const [index,t] of docs.entries()){
        if(!t)continue
        let pane=mounted.get(t)
        const mode=pair?2:S.playing&&S.layout.liveSplit?1:0
        const update=!pane||pane.state!==t.cm||pane.tenonMode!==mode
        if(!pane){
            pane=new cm.EditorView({state:t.cm,parent:targets[index]})
            mounted.set(t,pane)
        }else if(pane.state!==t.cm)pane.setState(t.cm)
        if(update){
            pane.tenonMode=mode
            pane.dispatch({effects:options.reconfigure(settings())})
            reposition(t,pane)
        }
        pane.requestMeasure()
    }
    view=mounted.get(tab)||null
    act.focusCode=()=>view?.focus()
    cursor()
}
export function change(tab,spec) {
    prepare(tab)
    const pane=mounted.get(tab)
    if(pane&&pane.state===tab.cm)pane.dispatch(spec)
    else {
        const transaction=spec.startState===tab.cm?spec:tab.cm.update(spec)
        tab.cm=transaction.state
        remember(tab,transaction)
        if(transaction.docChanged)changed(tab,transaction.changes)
    }
}
function changed(tab,changes) {
    if(changes)emit('mapped',{tab,changes})
    tab.text=textOf(tab)
    tab.generation=(tab.generation||0)+1
    emit('change',tab)
}
export function replace(tab,text,reason='input.edit') {
    if(!tab.editable||textOf(tab)===text)return
    change(tab,{changes:{from:0,to:tab.cm.doc.length,insert:text},userEvent:reason})
}
export function replaceScene(tab,text,ids){
    if(!tab.editable||textOf(tab)===text)return
    const before=tab.picks||[],after=ids===undefined?before:[ids].flat()
    change(tab,{changes:{from:0,to:tab.cm.doc.length,insert:text},userEvent:'scene',
        effects:picks.of({before,after}),annotations:cm.isolateHistory.of('full')})
}
export function undo(again=false) {
    const t=S.tab
    if(!t?.editable||!t.cm)return
    if(t.coedit)return guard(act.sharedUndo)(t,again)
    if(t.kind==='script')return applyHistory(t,again,change)
    const undoer=again?cm.redo:cm.undo
    if(view)undoer(view)
    else undoer({state:t.cm,dispatch(tr){t.cm=tr.state;remember(t,tr);changed(t,tr.changes)}})
    act.sync()
}
export function position(tab,line=1,column=1,length=0) {
    const doc=tab.cm.doc,row=doc.line(clamp(Math.floor(+line||1),1,doc.lines))
    const start=clamp(row.from+Math.floor(+column||1)-1,row.from,row.to)
    change(tab,{selection:{anchor:start,head:Math.min(start+length,doc.length)},
        effects:cm.EditorView.scrollIntoView(start,{y:'center'})})
    if(view&&S.tab===tab&&!phone())view.focus()
}
export function cursor() {
    if(!view||$('code').hidden){$('cursor').hidden=true;return}
    const {doc,selection}=view.state,pos=selection.main.head,line=doc.lineAt(pos)
    $('cursor').hidden=false
    $('cursor').textContent=uiText('行 ','Line ')+line.number+uiText('，列 ',', Col ')+(pos-line.from+1)+(selection.main.empty?'':'  ·  '+(selection.main.to-selection.main.from)+uiText(' 已选',' selected'))
    emit('cursor',line.number)
}
export function refreshSettings() {
    for(const pane of mounted.values()){
        const head=pane.state.selection.main.head
        const visible=pane.visibleRanges.some(r=>r.from<=head&&head<=r.to)
        pane.dispatch({effects:options.reconfigure(settings())})
        if(visible&&pane.tenonMode===2)requestAnimationFrame(()=>{
            if(pane.dom.isConnected)pane.dispatch({effects:cm.EditorView.scrollIntoView(pane.state.selection.main.head,{y:'nearest',yMargin:25})})
        })
    }
}
export function format() {
    const t=S.tab
    if(!view||!t?.editable)return
    try {
        if(['json','gltf','tnam','tnpf','tnav','tnfx'].includes(ext(t.path))){
            replace(t,JSON.stringify(JSON.parse(textOf(t)),null,S.settings.tabSize)+'\n')
        }else{
            const sel=view.state.selection
            if(sel.main.empty) view.dispatch({selection:{anchor:0,head:view.state.doc.length}})
            cm.indentSelection(view)
            if(sel.main.empty)view.dispatch({selection:{anchor:Math.min(sel.main.head,view.state.doc.length)}})
        }
    }catch(e){log(e.message,'error')}
}
export function redrawProbes() {
    for(const t of S.tabs)if(t.cm&&t.kind==='script'&&t.editable)change(t,{effects:refreshProbes.of(null)})
}
export function markers(t,issues) {
    if(!t.cm)return
    const doc=t.cm.doc
    const diagnostics=issues.filter(i=>i.path===t.path).map(i=>{
        const line=doc.line(clamp(i.line||1,1,doc.lines))
        const from=clamp(line.from+(i.column||1)-1,line.from,line.to)
        const word=t.cm.wordAt(from)
        return {from,to:word?.to>from?word.to:Math.min(from+1,line.to),severity:i.severity==='note'?'info':i.severity,
            message:i.message,source:i.source||'Tenon'}
    })
    change(t,cm.setDiagnostics(t.cm,diagnostics))
}
