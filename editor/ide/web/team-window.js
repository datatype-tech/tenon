import {tr,act,state as S,el,icon,span,btn,bytes,input,modified,api,toast,dirty,demo} from './core.js'
import {confirm} from './dialogs.js'
import {sendChanges} from './team-send.js'
import {reviewChanges} from './team-review.js'

const groups={inbox:tr('收到的改动','Incoming'),base:tr('我的基线','Baselines'),undo:tr('合并记录','Merge history')}
const badges={inbox:'GitFork',base:'Layers',undo:'History'}

async function synchronize(result){
    for(const t of [...S.tabs]){
        if(!result.changed.includes(t.path)||dirty(t))continue
        if(!t.editable)await act.close(t)
    }
    await act.refresh()
    for(const t of [...S.tabs])
        if(t.removed&&!dirty(t)&&result.changed.includes(t.path))await act.close(t)
    toast(tr('已更新 ','Updated ')+result.changed.length+tr(' 个文件，可在合并记录中撤销',' files. Undo in Merge history'))
}

/** Project changes are reviewed on disk. Flush drafts explicitly before taking a baseline. */
async function ready(){
    if(S.playing)throw Error(tr('请先停止试玩，再合并工程','Stop play before merging'))
    if(modified().length&&!await confirm(tr('协作前保存改动','Save before sharing'),tr('基线和协作包使用磁盘文件。','Baselines and changes use saved files.'),tr('保存全部','Save all')))return false
    return await act.save(true)&&!modified().length
}

export async function teamWindow(){
    if(demo||document.querySelector('.team-window')||!await ready())return
    const modal=el('dialog','team-window'),head=el('div','tm-top row')
    const title=el('h2','truncate fill'),body=el('div','tm-body'),foot=el('div','tm-foot row')
    const notice=el('div','tm-notice')
    notice.setAttribute('role','status')
    modal.setAttribute('aria-label',tr('工程协作','Collaboration'))
    const ui={
        body,foot,synchronize,home,ask:confirm,
        request:(action,data={})=>api('team',{action,...data}),
        async run(fn){
            if(ui.busy)return
            ui.busy=true;notice.textContent='';modal.setAttribute('aria-busy','true')
            try{return await fn()}
            catch(error){notice.textContent=error.message||String(error)}
            finally{ui.busy=false;modal.removeAttribute('aria-busy')}
        },
        action(glyph,label,fn,cls='solid'){
            return btn(glyph,label,()=>ui.run(fn),cls==='square'?'':label,cls)
        },
        page(label,back){
            head.replaceChildren(back?ui.action('ArrowLeft',tr('返回','Back'),back,'square'):icon('GitFork',19),
                title,span(S.project.title,'tm-project truncate'),btn('X',tr('关闭协作','Close collaboration'),()=>{if(!ui.busy)modal.close()}))
            title.textContent=label
            body.replaceChildren();foot.replaceChildren();notice.textContent=''
        }
    }
    const picker=el('input')
    picker.type='file';picker.accept='.tnchange';picker.hidden=true
    picker.onchange=()=>{const file=picker.files[0];picker.value='';if(file)ui.run(()=>receive(file))}
    async function receive(file){
        if(!file.name.toLowerCase().endsWith('.tnchange'))throw Error(tr('请使用 .tnchange 协作包','Choose a .tnchange file'))
        const entry=await api('team-inbox',file)
        if(modal.open)await reviewChanges(ui,entry)
    }
    function controls(role){
        if(role==='inbox')return ui.action('Upload',tr('打开协作包','Open change set'),()=>picker.click(),'primary')
        if(role==='undo')return span(tr('仅恢复仍与记录一致的文件。','Restores files that still match this record.'),'tm-faint')
        const row=el('form','tm-new row'),name=input(tr('例如 · 第一章灯光调整前','e.g. Before chapter one lighting'))
        name.maxLength=120
        const create=async()=>{
            await ui.request('base',{label:name.value.trim()})
            await home('base')
        }
        row.onsubmit=e=>{e.preventDefault();ui.run(create)}
        row.append(name,ui.action('Plus',tr('建立基线','Create baseline'),create,'primary'))
        return row
    }
    async function home(role='inbox'){
        const records=await ui.request('list')
        ui.page(tr('工程协作','Collaboration'))
        const tabs=el('div','tm-nav row')
        for(const [key,text] of Object.entries(groups)){
            const tab=ui.action(badges[key],text+'  '+records[key].length,()=>home(key),'')
            tab.dataset.group=key;tab.setAttribute('aria-pressed',role===key)
            tabs.append(tab)
        }
        const list=el('div','tm-list scroller')
        const copy={
            inbox:[tr('在同一份工程上分工','Work on separate copies'),tr('收到 .tnchange 文件后，拖到这里先看差异。合并前可逐项选择。','Drop a .tnchange file here to review and choose changes before merging.')],
            base:[tr('先记录共同起点','Record a common starting point'),tr('从工程副本开始修改之前建立基线。完成后，选择要分享的文件。','Create a baseline before editing your copy. Choose the files to share when done.')],
            undo:[tr('还没有合并记录','No merges yet'),tr('应用改动前会自动保存恢复包。撤销会生成新的记录，可以再次还原。','A recovery copy is saved before each merge. Undo creates another record you can restore.')]
        }
        if(!records[role].length){
            const empty=el('div','tm-empty')
            empty.append(icon(badges[role],28),el('h3','',copy[role][0]),el('p','',copy[role][1]))
            if(role==='inbox')empty.append(ui.action('Layers',tr('去建立基线','Create baseline'),()=>home('base')))
            list.append(empty)
        }
        for(const item of records[role])list.append(entry(item,role))
        body.append(tabs,list)
        foot.append(span(role==='inbox'?tr('只打开可信来源的文件。','Only open files you trust.'):tr('记录仅保存在当前工程。','History is stored in this project.'),'tm-footnote fill'),
            controls(role))
    }
    function entry(item,role){
        const row=el('div','tm-entry row'),text=el('div','fill')
        text.append(el('h3','truncate',item.label),el('p','',new Date(item.time).toLocaleString('zh-CN')+
            '  ·  '+item.count+tr(' 个文件  ·  ',' files  ·  ')+bytes(item.size)))
        async function undo(){
            if(!await ui.ask(tr('撤销这次合并？','Undo this merge?'),item.label+tr(' · 将核对并恢复 ',' · Check and restore ')+item.count+tr(' 个文件。',' files.'),tr('撤销','Undo')))return
            await synchronize(await ui.request('undo',{id:item.id}))
            await home('undo')
        }
        const drop=async()=>{
            if(!await ui.ask(tr('移除本机记录？','Remove local record?'),tr('仅移除「','Remove “')+item.label+tr('」这条记录。工程文件保持原样。','” from history and keep the project files.'),tr('移除','Remove'),true))return
            await ui.request('forget',{id:item.id,role})
            await home(role)
        }
        const actions={base:['Send',tr('比较并导出','Compare and export'),()=>sendChanges(ui,item)],
            inbox:['Eye',tr('审阅','Review'),()=>reviewChanges(ui,item)],undo:['Undo2',tr('撤销','Undo'),undo]}
        row.append(icon(badges[role]),text,ui.action(...actions[role]),ui.action('Trash2',tr('移除记录','Remove record'),drop,'square'))
        return row
    }
    modal.append(head,notice,body,foot,picker)
    modal.addEventListener('cancel',e=>{if(ui.busy)e.preventDefault()})
    modal.addEventListener('close',()=>modal.remove(),{once:true})
    modal.ondragover=e=>e.preventDefault()
    modal.ondrop=e=>{
        e.preventDefault();e.stopPropagation()
        const file=e.dataTransfer.files[0]
        if(file&&body.querySelector('.tm-list'))ui.run(()=>receive(file))
    }
    document.body.append(modal);modal.showModal()
    await ui.run(()=>home())
}
