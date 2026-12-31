import {tr,$,act,el,span,request,bytes} from './core.js'
import {panel} from './dialogs.js'

const titles={all:tr('全平台','All platforms'),web:tr('网页','Web'),windows:'Windows x64',linux:'Linux x64',
    'linux-live':tr('Linux 轻量版','Linux lightweight'),'linux-arm64':'Linux ARM64'}
const supports=(row,key)=>row.target===key||(row.target==='all'&&['web','windows','linux'].includes(key))

function menu(body,label){
    const line=el('label','stack')
    const select=el('select')
    select.setAttribute('aria-label',label)
    line.append(span(label,'small muted'),select)
    body.append(line)
    return select
}
function buildLabel(row){
    return row.created+' · '+titles[row.target]+' · '+row.id.slice(-8)
}

/** Build an update from archived clients without saving or packaging the open draft. */
export async function patchMenu(){
    const {releases}=await request('/state')
    const groups=Object.keys(titles).map(key=>[key,releases.filter(row=>supports(row,key))])
        .filter(([,rows])=>rows.length>=2)
    const body=el('div','stack scroller patch-form')
    if(!groups.length){
        body.append(el('p','dialog-text',tr('最近 20 条记录里还没有同一平台的两个客户端。请先导出两个版本。','The last 20 releases need two builds for the same platform. Export two versions first.')))
        const answer=await panel(tr('创建差分更新','Create patch'),body,[['',tr('取消','Cancel')],['export',tr('导出游戏','Export game'),'primary','Package']])
        if(answer==='export')$('export').click()
        return
    }
    const platform=menu(body,tr('目标平台','Platform')),base=menu(body,tr('玩家已有版本','Installed version')),revision=menu(body,tr('更新到','Update to'))
    for(const [key] of groups)platform.append(new Option(titles[key],key))
    const note=el('p','dialog-text')
    function chooseRevision(){
        const rows=groups.find(([key])=>key===platform.value)[1]
        const last=revision.value
        revision.replaceChildren(...rows.filter(row=>row.id!==base.value)
            .map(row=>new Option(buildLabel(row),row.id)))
        if(rows.some(row=>row.id===last&&row.id!==base.value))revision.value=last
        explain()
    }
    function explain(){
        const rollback=releases.findIndex(r=>r.id===revision.value)>releases.findIndex(r=>r.id===base.value)
        note.textContent=(rollback?tr('所选目标比玩家版本更早。','The target predates the installed version.'):'')+
            tr('只比较已归档的客户端。校验原包后将在临时目录重建目标版本，原有文件和当前草稿保持不变。','Only archived builds are compared. Verification rebuilds the target in a temporary directory and preserves your files and draft.')
        note.classList.toggle('error',rollback)
    }
    platform.onchange=()=>{
        const rows=groups.find(([key])=>key===platform.value)[1]
        base.replaceChildren(...rows.map(row=>new Option(buildLabel(row),row.id)))
        base.selectedIndex=1
        revision.replaceChildren()
        chooseRevision()
    }
    base.onchange=chooseRevision
    revision.onchange=explain
    platform.onchange()
    body.append(note)
    const buttons=[['',tr('取消','Cancel')],['make',tr('生成并验证','Build and verify'),'primary','Package']]
    if(await panel(tr('创建差分更新','Create patch'),body,buttons,'patch-dialog')==='make')
        return act.run('patch',{base:base.value,revision:revision.value,platform:platform.value})
}

export function patchDetails(body,row){
    const data=row.patch
    if(!data?.verified)return
    const {platform,base,revision}=row.settings
    const heading=el('strong','',titles[platform]+tr(' · 重建验证通过',' · Rebuild verified'))
    const source=span(base+' → '+revision,'small muted')
    const size=el('div','patch-size')
    const parts=[[tr('目标内容','Target'),data.bytes],[tr('复用数据','Reused data'),data.reused_bytes],[tr('补丁文件','Patch file'),data.patch_bytes]]
    for(const [name,n] of parts){
        const field=el('div','stack')
        field.append(span(name,'small muted'),el('strong','',bytes(n)))
        size.append(field)
    }
    const digest=el('code','patch-hash',data.sha256)
    body.append(heading,source,size,span(tr('补丁 SHA-256','Patch SHA-256'),'small muted'),digest,
        el('p','dialog-text',tr('请向玩家提供匹配的基础版本与校验值。先验证更新，再恢复到新目录。','Give players the matching base version and checksum. Verify the patch and restore into a new folder.')))
}
