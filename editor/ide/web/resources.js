import {$,state as S,act,el,span,icon,btn,blank,guard,base,dir,join,within,file,fileIcon,ext,typeOf,names,
    bytes,url,emit,on,setting,debounce,demo,toast} from './core.js'
import {drop,draggable} from './operations.js'
import {filterBar} from './explorer.js'
import {menu} from './dialogs.js'
import {miniature} from './thumbnails.js'
import {openGraphics,showGraphics} from './graphics-editor.js'
import {openHUD,showHUD} from './hud-editor.js'
import {showControls,openControls} from './input-editor.js'
import {showTimeline} from './timeline.js'
import {showMotion} from './motion.js'
import {showModel} from './model.js'
import {attachImage} from './image-view.js'
let dispose,filter='',category='',flat=setting('flat')??true,sequence=0
Object.assign(act,{openGraphics,openHUD,openControls})
const groups={graphics:'画质设置',hud:'游戏界面',controls:'操作设置',scene:'场景',model:'模型',motion:'动画图',timeline:'时间轴',prefab:'预制体',image:'图片',texture:'纹理',script:'Bid',audio:'音频',video:'视频',font:'字体'}
const order=['dir',...Object.keys(groups),'nav','code','json','data','text']
const picture=f=>['scene','model'].includes(typeOf(f))&&ext(f.path)!=='obj'
export function thumbnail(f,parent) {
    const type=typeOf(f)
    if(type==='image'||picture(f)){
        const image=el('img')
        image.alt='';image.loading='lazy';image.draggable=false
        image.onerror=()=>image.replaceWith(fileIcon(f,32))
        const src=f.path===S.scene?.path?S.scene.photo:url(type==='image'?'media':'thumbnail',f.path)
        if(demo&&src==='mark.svg')return miniature(f,parent,image)
        image.src=src
        parent.append(image)
    }else if(type==='font')parent.append(span('Aa','specimen'))
    else parent.append(fileIcon(f,type==='dir'?40:32))
}
export async function viewAsset(t) {
    const target=$('viewer')
    const href=url('media',t.path),kind=typeOf(t),id=++sequence
    dispose?.();dispose=null
    target.replaceChildren()
    if(kind==='graphics'){dispose=showGraphics(t,target);return}
    if(kind==='hud'){dispose=showHUD(t,target);return}
    if(kind==='controls'){dispose=showControls(t,target);return}
    if(kind==='timeline'){dispose=showTimeline(t,target);return}
    if(kind==='motion'){dispose=showMotion(t,target);return}
    if(act.model(t)){dispose=showModel(t,target);return}
    if(kind==='image'||picture(t)) {
        const img=el('img')
        img.alt=base(t.path);img.draggable=false
        const info=blank('LoaderCircle',kind==='image'?'正在读取图像':'正在渲染模型')
        target.append(info)
        img.onload=()=>{
            if(id!==sequence)return
            t.dimensions=img.naturalWidth+' × '+img.naturalHeight
            target.replaceChildren(img);attachImage(target,img,kind==='image'?t.path:t.path+'.png');act.drawInspector()
        }
        img.onerror=()=>{if(id===sequence)target.replaceChildren(blank('Image','无法预览此资源',t.path))}
        img.src=kind==='image'?href:url('thumbnail',t.path,{large:1})
        return
    }
    if(kind==='audio'||kind==='video'){
        const media=el(kind)
        media.src=href;media.controls=true;media.preload='metadata'
        media.onloadedmetadata=()=>{
            t.duration=media.duration.toFixed(2)+' s'
            if(kind==='video')t.dimensions=media.videoWidth+' × '+media.videoHeight
            act.drawInspector()
        }
        target.append(media)
        return
    }
    if(kind==='font'){
        const font=new FontFace('TenonFont'+id,'url("'+href+'")')
        await font.load()
        if(id!==sequence)return
        document.fonts.add(font)
        const text=el('div','font-test','Tenon 引擎\nAa Bb Cc Dd Ee\n0123456789')
        text.style.fontFamily=font.family;text.contentEditable='plaintext-only'
        target.append(text);return
    }
    target.append(blank('FileBox',base(t.path),bytes(t.size)+' · '+(names[kind]||'二进制资源')))
}
function assetCard(f) {
    const item=el('button','tile'+(f.path===S.asset?' selected':''))
    item.dataset.path=f.path
    item.title=f.path+'  ·  '+(f.kind==='dir'?'文件夹':bytes(f.size))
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
    $('asset-count').textContent=rows.length+' 项'
    const scroll=list.scrollTop
    list.replaceChildren()
    let shown=0
    function more() {
        const batch=rows.slice(shown,shown+150)
        shown+=batch.length
        list.append(...batch.map(assetCard))
        if(shown<rows.length){
            const load=btn('Plus','加载更多',()=>{load.remove();more()},'加载更多','solid')
            list.append(load)
        }
    }
    more()
    if(!shown){
        const empty=blank('FolderOpen',filter||category?'没有匹配的资源':'将资源拖到这里，或点击导入')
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
    const up=btn('ArrowUp','上一级',()=>folder(dir(path)),'','tiny',15)
    up.disabled=!path
    top.append(up,btn('HardDrive','工程根目录',()=>folder(''),'','tiny',15))
    const crumb=el('div','row fill asset-crumb')
    let prefix=''
    for(const part of path?path.split('/'):[]){
        prefix=join(prefix,part)
        const root=prefix
        crumb.append(icon('ChevronRight',12),btn(null,root,()=>folder(root),part,''))
    }
    const count=span('','small muted');count.id='asset-count'
    const recursive=btn('ListTree','包含子文件夹',()=>{
        flat=!flat;setting('flat',flat);recursive.setAttribute('aria-pressed',flat);show()
    },'','tiny')
    recursive.setAttribute('aria-pressed',flat)
    const filterButton=btn('Filter','筛选类型',()=>menu(filterButton,[...Object.entries({'':'全部',...groups}).map(
        ([key,label])=>[key===category?'Check':'Circle',label,()=>{category=key;filterButton.setAttribute('aria-pressed',!!key);show()}])]),'','tiny',15)
    filterButton.setAttribute('aria-pressed',!!category)
    const search=filterBar('搜索资源',filter,v=>{filter=v;show()})
    const add=btn('Plus','新建',()=>act.newMenu(add,path),'','tiny')
    const links=btn('Network','资源依赖图',()=>act.openLinks(),'','tiny',15)
    top.append(crumb,count,links,recursive,filterButton,search,btn('Import','导入文件或文件夹',e=>act.importMenu(path,e.target.closest('button')),'导入','solid',14),add)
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
        if($('viewer').hidden){dispose?.();dispose=null;sequence++;$('viewer').replaceChildren()}
        for(const b of $('asset-list')?.children||[])b.classList.toggle('selected',b.dataset.path===t?.path)
    })
}
