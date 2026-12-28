import {$,state as S,act,btn,el,input,span,base,dir,within,guard,blob,blank} from './core.js'
import {panel} from './dialogs.js'
import {scanLevels} from './levels.js'
import {glyph,network} from './link-canvas.js'
import {details} from './link-details.js'
import {indexLinks,impact} from './link-index.js'

function choice(title,options,change){
    const node=el('select')
    node.setAttribute('aria-label',title)
    for(const [value,label] of Object.entries(options))node.append(new Option(label,value))
    node.onchange=()=>change(node.value)
    return node
}
function library(v,host,folder){
    const field=input('查找文件或路径',folder?folder+'/':'','search')
    const filter=choice('按引用关系筛选',{all:'全部文件',issue:'缺失或有问题',free:'未查到引用',sdk:'SDK 文件'},update)
    const bar=el('div','stack'),list=el('div','scroller fill link-list')
    const count=span('','muted small')
    bar.append(field,filter,count);host.append(bar,list)
    let matches=[]
    const button=btn('ChevronDown','显示更多',more,'显示更多','small')
    function more(){
        button.remove()
        const page=matches.slice(list.childElementCount,list.childElementCount+100)
        for(const n of page){
            const row=btn(null,n.id,()=>v.center(n.id),'','link-file')
            const title=el('div','stack fill')
            title.append(span(base(n.id),'truncate'),span(dir(n.id)||'工程根目录','small muted truncate'))
            row.append(glyph(n),title,span(n.incoming.size,'small muted'))
            row.dataset.key=n.id
            if(n.missing||n.issues.length)row.classList.add('broken')
            list.append(row)
        }
        if(matches.length>list.childElementCount)list.append(button)
        mark()
    }
    function mark(){
        for(const row of list.querySelectorAll('.link-file')){
            row.setAttribute('aria-current',row.dataset.key===v.root)
            if(row.dataset.key===v.root)row.scrollIntoView({block:'nearest'})
        }
    }
    function update(){
        const query=field.value.toLowerCase().trim()
        matches=[...v.all.values()].filter(n=>{
            if(query&&!n.id.toLowerCase().includes(query))return false
            if(filter.value==='issue')return n.missing||n.issues.length
            if(filter.value==='free')return !n.external&&!n.missing&&!n.incoming.size
            if(filter.value==='sdk')return n.external
            return true
        })
        list.replaceChildren()
        count.textContent=matches.length+' 个文件 · 右侧数字为直接引用数'
        list.scrollTop=0
        if(matches.length)more()
        else list.append(blank('FileSearch','未找到相关文件'))
    }
    field.oninput=update
    field.onkeydown=e=>{
        if(e.key==='Enter'&&!e.isComposing&&matches.length)v.center(matches[0].id)
    }
    return {mark,update,field}
}
export async function openLinks(path){
    const root=el('div','link-layout fill stack'),main=el('div','link-main fill')
    const left=el('aside','link-library stack'),right=el('aside','link-data scroller')
    const graph=el('div','stack link-map fill'),view=el('div','link-viewport fill')
    const scale=span('','small sub'),notice=span('','fill truncate small sub')
    const folder=S.files.get(path)?.kind==='dir'?path:''
    const v={all:new Map(),root:null,selected:null,direction:'both',depth:1,select,center}
    const net=network(v,view,scale,notice),catalog=library(v,left,folder)
    const history=[]
    let index=-1
    const top=el('div','row link-tools')
    const back=btn('ArrowLeft','上一个中心',()=>move(-1)),forward=btn('ArrowRight','下一个中心',()=>move(1))
    const picker=btn('Search','查找资源',()=>{
        if(root.classList.toggle('show-library'))catalog.field.focus()
    })
    picker.classList.add('link-picker')
    const title=span('','fill truncate bright')
    const direction=choice('显示方向',{both:'双向',outgoing:'仅依赖',incoming:'仅被引用'},x=>{v.direction=x;draw()})
    const layers=choice('依赖深度',{1:'一层',2:'两层',3:'三层',4:'四层'},x=>{v.depth=+x;draw()})
    const refresh=btn('RefreshCw','重新分析',reload)
    const save=btn('Download','导出所选文件的依赖与引用报告',()=>{
        blob(JSON.stringify(impact(v.all,v.selected),null,2),base(v.selected)+'.links.json','application/json')
    })
    const info=btn('Info','查看引用详情',()=>root.classList.toggle('hide-data'))
    info.classList.add('link-picker')
    top.append(picker,back,forward,title,direction,layers,refresh,save,info)
    const foot=el('div','row link-legend')
    foot.append(notice,span('双击聚焦 · 拖动画布','small muted'),btn('ZoomOut','缩小',()=>net.zoom(.8)),
        scale,btn('ZoomIn','放大',()=>net.zoom(1.25)),btn('Scan','适配全部',net.fit))
    graph.append(view,foot)
    main.append(left,graph,right);root.append(top,main)
    const done=panel('资源依赖图',root,[],'link-editor')
    function select(key){
        v.selected=key;net.select()
        root.classList.remove('hide-data')
        details(v,right)
    }
    function draw(){
        if(!v.root)return
        title.textContent=title.title=v.root
        back.disabled=index<=0;forward.disabled=index>=history.length-1
        v.selected=v.root;catalog.mark()
        net.draw();details(v,right)
    }
    function center(key){
        if(!v.all.has(key))return
        root.classList.remove('show-library')
        if(history[index]!==key){
            history.splice(index+1,history.length,key)
            index++
        }
        v.root=key
        draw()
    }
    function move(by){
        const key=history[index+by]
        if(v.all.has(key)){index+=by;center(key)}
    }
    function alive(){return root.isConnected&&$('modal').open}
    async function reload(){
        refresh.disabled=true;save.disabled=true
        notice.textContent='正在分析静态引用…'
        try{
            await scanLevels((i,total)=>{
                notice.textContent='正在解析关卡和预制体 '+i+' / '+total
                return alive()
            })
            if(!alive())return
            const data=await act.scanGraph()
            if(!alive())return
            if(!data&&!S.graph)throw Error('无法获取工程索引')
            v.all=indexLinks(data||S.graph,S.files)
            const inside=folder&&[...v.all.keys()].find(id=>within(id,folder))
            const key=[v.root,inside,path,S.asset,S.tab?.path,S.scene?.path].find(id=>v.all.has(id))||
                v.all.keys().next().value
            catalog.update()
            if(!key)throw Error('工程没有可分析的文件')
            if(history.some(x=>!v.all.has(x))){history.length=0;index=-1}
            center(key)
            if(!data)notice.textContent='刷新失败 · 当前显示上次索引'
            save.disabled=false
        }catch(error){notice.textContent=error.message}
        finally{refresh.disabled=false}
    }
    guard(reload)()
    await done
    net.dispose()
    if(root.isConnected)root.remove()
}
