import {tr,$,state as S,act,el,span,icon,btn,blank,guard,base,dir,join,within,file,fileIcon,ext,typeOf,names,
    bytes,emit,on,setting,debounce,toast} from './core.js'
import {drop,draggable} from './operations.js'
import {filterBar} from './explorer.js'
import {menu} from './dialogs.js'
import {thumbnail} from './thumbnails.js'
export {thumbnail}
import {viewAsset,hideAsset} from './asset-view.js'
export {viewAsset}
let filter='',category='',flat=setting('flat')??true
const groups={lantern:tr('港灯路线','Beacon route'),abilities:tr('技能系统','Abilities'),effect:tr('粒子系统','Particle system'),match:tr('动作匹配','Motion matching'),rig:tr('骨骼控制','Rig'),behavior:tr('行为树',
    'Behavior tree'),logic:tr('游戏逻辑','Game logic'),graphics:tr('画质设置','Graphics'),hud:tr('游戏界面','Game UI'),controls:tr('操作设置','Controls'),
    scene:tr('场景','Scene'),material:tr('材质','Material'),model:tr('模型','Model'),motion:tr('动画图','Animation graph'),nav:tr('导航','Navigation'),
    timeline:tr('时间轴','Timeline'),prefab:tr('预制体','Prefab'),image:tr('图片','Image'),texture:tr('纹理','Texture'),script:'Bid',audio:tr('音频','Audio'),video:tr('视频','Video'),font:tr('字体','Font')}
const order=['dir',...Object.keys(groups),'code','json','data','text']
function assetCard(f) {
    const item=el('button','tile'+(f.path===S.asset?' selected':''))
    item.dataset.path=f.path
    item.title=f.path+'  ·  '+(f.kind==='dir'?tr('文件夹','Folder'):bytes(f.size))
    const box=el('span','thumbnail')
    thumbnail(f,box)
    const type=typeOf(f),tag=span(ext(f.path).toUpperCase(),'filetag')
    if(type!=='dir')box.append(tag)
    const label=el('span','row tile-label')
    label.append(fileIcon(f,13),span(base(f.path),'truncate'))
    item.append(box,label)
    item.onclick=guard(async()=>{
        if(type==='dir')return folder(f.path)
        if(S.asset===f.path||matchMedia('(pointer:coarse)').matches)return act.open(f.path)
        S.asset=f.path;act.inspect('asset')
        for(const b of $('asset-list').children)b.classList.toggle('selected',item===b)
    })
    item.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();guard(act.open)(f.path)}}
    item.oncontextmenu=e=>{e.preventDefault();act.fileMenu(f,e)}
    draggable(item,f)
    if(type==='dir')drop(item,f.path)
    return item
}
function folder(path){
    S.layout.folder=path;setting('folder',path)
    S.asset=null;category='';filter=''
    act.dock('assets')
    act.inspect()
}
function show(){
    const list=$('asset-list')
    if(!list)return
    const path=S.layout.folder,key=filter.toLowerCase()
    const rows=[...S.files.values()].filter(f=>{
        if(f.path===path||path&&!within(f.path,path))return false
        if(category&&typeOf(f)!==category)return false
        if(key&&!f.path.toLowerCase().includes(key))return false
        if(flat||key||category)return f.kind!=='dir'
        return dir(f.path)===path
    })
    const rank=f=>{const i=order.indexOf(typeOf(f));return i<0?50:i}
    rows.sort((a,b)=>rank(a)-rank(b)||a.path.localeCompare(b.path))
    $('asset-count').textContent=rows.length+tr(' 项',' items')
    const scroll=list.scrollTop
    list.replaceChildren()
    let shown=0
    function more() {
        const batch=rows.slice(shown,shown+150)
        shown+=batch.length
        list.append(...batch.map(assetCard))
        if(shown<rows.length){
            const load=btn('Plus',tr('加载更多','Load more'),()=>{load.remove();more()},tr('加载更多','Load more'),'solid')
            list.append(load)
        }
    }
    more()
    if(!shown){
        const empty=blank('FolderOpen',filter||category?tr('没有匹配的资源','No matching assets'):tr('将资源拖到这里，或点击导入','Drop assets here or click Import'))
        list.append(empty)
    }
    list.scrollTop=scroll
}
function tree(body) {
    const tree=el('div','asset-tree scroller')
    const roots=[{path:'',kind:'dir'},...[...S.files.values()].filter(f=>f.kind==='dir')]
    const path=S.layout.folder
    for(const f of roots){
        if(dir(f.path)&&!within(path,dir(f.path)))continue
        const name=f.path?base(f.path):S.project.title
        const row=btn(!f.path?'HardDrive':f.path===path?'FolderOpen':'Folder',f.path||name,
            ()=>folder(f.path),name,'asset-folder',15)
        row.style.paddingLeft=(9+(f.path?f.path.split('/').length*13:0))+'px'
        row.classList.toggle('here',path===f.path)
        drop(row,f.path);tree.append(row)
    }
    body.append(tree)
}
export function assets(host) {
    const area=el('div','asset-body row')
    tree(area)
    const content=el('div','stack fill asset-area'),top=el('div','row asset-tools')
    const path=S.layout.folder
    const up=btn('ArrowUp',tr('上一级','Parent folder'),()=>folder(dir(path)),'','tiny',15)
    up.disabled=!path
    top.append(up,btn('HardDrive',tr('工程根目录','Project root'),()=>folder(''),'','tiny',15))
    const crumb=el('div','row fill asset-crumb')
    let prefix=''
    for(const part of path?path.split('/'):[]){
        prefix=join(prefix,part)
        const root=prefix
        crumb.append(icon('ChevronRight',12),btn(null,root,()=>folder(root),part,''))
    }
    const count=span('','small muted');count.id='asset-count'
    const recursive=btn('ListTree',tr('包含子文件夹','Include subfolders'),()=>{
        flat=!flat;setting('flat',flat);recursive.setAttribute('aria-pressed',flat);show()
    },'','tiny')
    recursive.setAttribute('aria-pressed',flat)
    const filterButton=btn('Filter',tr('筛选类型','Filter by type'),()=>menu(filterButton,[...Object.entries({'':tr('全部','All'),...groups}).map(
        ([key,label])=>[key===category?'Check':'Circle',label,()=>{category=key;filterButton.setAttribute('aria-pressed',!!key);show()}])]),'','tiny',15)
    filterButton.setAttribute('aria-pressed',!!category)
    const search=filterBar(tr('搜索资源','Search assets'),filter,v=>{filter=v;show()})
    const add=btn('Plus',tr('新建','New'),()=>act.newMenu(add,path),'','tiny')
    const links=btn('Network',tr('资源依赖图','Asset dependencies'),()=>act.openLinks(),'','tiny',15)
    top.append(crumb,count,links,recursive,filterButton,search,btn('Import',tr('导入文件或文件夹','Import files or folders'),e=>act.importMenu(path,e.target.closest('button')),tr('导入','Import'),'solid',14),add)
    const list=el('div','scroller fill');list.id='asset-list'
    list.oncontextmenu=e=>{if(e.target===list){e.preventDefault();act.newMenu(e,path)}}
    content.append(top,list);area.append(content);host.append(area)
    drop(content,path);show()
}
export function resources(){
    Object.assign(act,{folder,viewAsset})
    on('scene',view=>{
        const item=[...($('asset-list')?.children||[])].find(el=>el.dataset.path===view.path)
        const image=item?.querySelector('img')
        if(image&&image.src!==view.photo)image.src=view.photo
    })
    on('saved',show)
    on('active',t=>{
        if($('viewer').hidden)hideAsset()
        for(const b of $('asset-list')?.children||[])b.classList.toggle('selected',b.dataset.path===t?.path)
    })
}
