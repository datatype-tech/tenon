import {tr,$,state as S,act,btn,el,input,span,base,dir,within,guard,blob,blank} from './core.js'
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
    const field=input(tr('查找文件或路径','Find file or path'),folder?folder+'/':'','search')
    const filter=choice(tr('按引用关系筛选','Filter by reference'),{all:tr('全部文件','All files'),issue:tr('缺失或有问题','Missing or invalid'),free:tr('未查到引用','No references found'),sdk:tr('SDK 文件','SDK files')},update)
    const bar=el('div','stack'),list=el('div','scroller fill link-list')
    const count=span('','muted small')
    bar.append(field,filter,count);host.append(bar,list)
    let matches=[]
    const button=btn('ChevronDown',tr('显示更多','Show more'),more,tr('显示更多','Show more'),'small')
    function more(){
        button.remove()
        const page=matches.slice(list.childElementCount,list.childElementCount+100)
        for(const n of page){
            const row=btn(null,n.id,()=>v.center(n.id),'','link-file')
            const title=el('div','stack fill')
            title.append(span(base(n.id),'truncate'),span(dir(n.id)||tr('工程根目录','Project root'),'small muted truncate'))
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
        count.textContent=matches.length+tr(' 个文件 · 右侧数字为直接引用数',' files · Numbers show direct references')
        list.scrollTop=0
        if(matches.length)more()
        else list.append(blank('FileSearch',tr('未找到相关文件','No matching files')))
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
    const back=btn('ArrowLeft',tr('上一个中心','Previous focus'),()=>move(-1)),forward=btn('ArrowRight',tr('下一个中心','Next focus'),()=>move(1))
    const picker=btn('Search',tr('查找资源','Find assets'),()=>{
        if(root.classList.toggle('show-library'))catalog.field.focus()
    })
    picker.classList.add('link-picker')
    const title=span('','fill truncate bright')
    const direction=choice(tr('显示方向','Direction'),{both:tr('双向','Both ways'),outgoing:tr('仅依赖','Dependencies only'),incoming:tr('仅被引用','Referencers only')},x=>{v.direction=x;draw()})
    const layers=choice(tr('依赖深度','Depth'),{1:tr('一层','1 hop'),2:tr('两层','2 hops'),3:tr('三层','3 hops'),4:tr('四层','4 hops')},x=>{v.depth=+x;draw()})
    const refresh=btn('RefreshCw',tr('重新分析','Rescan'),reload)
    const save=btn('Download',tr('导出所选文件的依赖与引用报告','Export dependencies and references for the selected file'),()=>{
        blob(JSON.stringify(impact(v.all,v.selected),null,2),base(v.selected)+'.links.json','application/json')
    })
    const info=btn('Info',tr('查看引用详情','Reference details'),()=>root.classList.toggle('hide-data'))
    info.classList.add('link-picker')
    top.append(picker,back,forward,title,direction,layers,refresh,save,info)
    const foot=el('div','row link-legend')
    foot.append(notice,span(tr('双击聚焦 · 拖动画布','Double-click to focus · Drag to pan'),'small muted'),btn('ZoomOut',tr('缩小','Zoom out'),()=>net.zoom(.8)),
        scale,btn('ZoomIn',tr('放大','Zoom in'),()=>net.zoom(1.25)),btn('Scan',tr('适配全部','Fit all'),net.fit))
    graph.append(view,foot)
    main.append(left,graph,right);root.append(top,main)
    const done=panel(tr('资源依赖图','Asset dependencies'),root,[],'link-editor')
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
        notice.textContent=tr('正在分析静态引用…','Analyzing static references…')
        try{
            await scanLevels((i,total)=>{
                notice.textContent=tr('正在解析关卡和预制体 ','Parsing levels and prefabs ')+i+' / '+total
                return alive()
            })
            if(!alive())return
            const data=await act.scanGraph()
            if(!alive())return
            if(!data&&!S.graph)throw Error(tr('无法获取工程索引','Project index unavailable'))
            v.all=indexLinks(data||S.graph,S.files)
            const inside=folder&&[...v.all.keys()].find(id=>within(id,folder))
            const key=[v.root,inside,path,S.asset,S.tab?.path,S.scene?.path].find(id=>v.all.has(id))||
                v.all.keys().next().value
            catalog.update()
            if(!key)throw Error(tr('工程没有可分析的文件','No project files to analyze'))
            if(history.some(x=>!v.all.has(x))){history.length=0;index=-1}
            center(key)
            if(!data)notice.textContent=tr('刷新失败 · 当前显示上次索引','Refresh failed · Showing the previous index')
            save.disabled=false
        }catch(error){notice.textContent=error.message}
        finally{refresh.disabled=false}
    }
    guard(reload)()
    await done
    net.dispose()
    if(root.isConnected)root.remove()
}
