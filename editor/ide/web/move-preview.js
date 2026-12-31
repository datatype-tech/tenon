import {tr,act,state as S,el,span,btn,icon,modified,within,setting,toast} from './core.js'
import {panel} from './dialogs.js'
import {scanLevels,relocationIndex} from './levels.js'
import {index} from './symbols.js'
import {applyMove,items,get,text} from './store.js'
import {plan,checkRevision} from './move-plan.js'
import {valid} from './archive.js'
import {phrases} from './phrases.js'
import {MergeView,EditorState,EditorView,lineNumbers} from './vendor.js'
import {bid,theme,tml} from './bid.js'

function review(change){
    const {from,to,moves,patches,warnings}=change
    const body=el('div','stack fill')
    const names=el('div','row move-summary')
    const old=span(from,'truncate'),target=span(to,'bright truncate')
    old.title=from;target.title=to
    names.append(old,icon('ArrowRight'),target)
    const detail=el('div','move-detail fill')
    const list=el('div','move-files scroller')
    const box=el('div','stack fill')
    const title=el('div','row'),compare=el('div','scroller fill')
    title.append(span(tr('移动前','Before'),'fill'),span(tr('移动后','After'),'fill'))
    box.append(title,compare)
    detail.append(list,box)
    body.append(names,span(moves.size+tr(' 项移动，',' moves, ')+patches.size+tr(' 个文件需要修改。动态拼接的路径需手动核对。',' files to edit. Check dynamically built paths manually.'),'sub'),detail)
    if(warnings.size)body.append(span([...warnings].join('\n'),'move-manual scroller'))
    let merge
    function select(row,path){
        for(const item of list.children)item.classList.toggle('active',row===item)
        const source=get(path)
        const patch=patches.get(path)
        merge?.destroy();merge=null
        compare.replaceChildren()
        if(!patch?.text||patch.text.length>262144){
            const group=el('div','move-label stack')
            group.append(span(path),icon('ArrowRight'),span(moves.get(path)||path,'bright'))
            if(patch?.data)group.append(span(tr('GLB 外部资源路径将更新，保留二进制数据块。','Updates GLB references and keeps binary data intact.'),'sub'))
            else if(patch)group.append(span(tr('文件较大，省略文本对比。','File too large to preview text.'),'sub'))
            compare.append(group)
            return
        }
        const extensions=[EditorState.phrases.of(phrases),EditorState.readOnly.of(true),EditorView.editable.of(false),lineNumbers(),theme,
            source.kind==='script'?bid:source.kind==='scene'?tml:[],EditorView.lineWrapping]
        merge=new MergeView({a:{doc:text(source),extensions},b:{doc:patch.text,extensions},parent:compare,
            highlightChanges:true,gutter:true,collapseUnchanged:{margin:2,minSize:10}})
    }
    let first
    for(const path of new Set([...patches.keys(),...moves.keys()])){
        const patch=patches.get(path)
        const row=btn(null,path,()=>select(row,path),'','move-file')
        row.dataset.from=path
        row.append(icon(patch?'Pencil':'ArrowRight',14),span(path,'truncate'))
        if(patch)row.append(span(patch.label,'muted small'))
        list.append(row)
        first??={path,row}
    }
    const done=panel(tr('预览引用更新','Preview reference updates'),body,[['',tr('取消','Cancel')],['move',tr('移动并更新','Move and update'),'primary','FolderOpen']],'diff move-review')
    select(first.row,first.path)
    return done.finally(()=>merge?.destroy())
}
function clean(){
    if(modified().length||S.tabs.some(t=>t.conflict))throw Error(tr('草稿已更改，请先保存或解决冲突','Draft changed. Save or resolve conflicts first'))
}
export async function relocate(from,to){
    clean()
    if(from.startsWith('assets/')||from.startsWith('sources/'))await scanLevels()
    clean()
    const change=plan(items(),from,to,{valid,text,imports:(path,source)=>index(path,source).imports,outline:relocationIndex})
    checkRevision([...S.files.values()],change.revisions)
    if(change.patches.size||change.moves.size>1||change.warnings.size){
        if(await review(change)!=='move')return false
        clean()
    }
    try{await applyMove(change)}
    catch(error){await act.refresh();throw error}
    if(within(S.layout.folder,from)){
        S.layout.folder=to+S.layout.folder.slice(from.length)
        setting('folder',S.layout.folder)
    }
    toast(tr('已移动 ','Moved ')+change.moves.size+tr(' 项，更新 ',' items, updated ')+change.patches.size+tr(' 个文件',' files'))
    return true
}
