import {hydrate,icon} from './icons.js'
const ui=id=>document.getElementById(id)
const titles={
    motion:['Activity','排练场','角色动作图'],
    meridian:['Sun','子午庭','雕塑与机关'],scene:['Aperture','序厅','可编辑场景'],starter:['Box','灯笼','基础玩法'],cloister:['TreePine','林廊','分区流送'],
    optics:['Aperture','余晖','光学实验'],coop:['Network','协作','多人联机'],crossing:['Gamepad2','穿越','动作闯关'],
    showcase:['Boxes','展厅','资源与渲染'],voyage:['Compass','航行','航海探索']
}
let template='meridian'
function tile(parent,glyph,name,desc) {
    const row=document.createElement('button'), label=document.createElement('span')
    const title=document.createElement('strong'),note=document.createElement('small')
    title.textContent=name;note.textContent=desc;title.className='truncate';label.className='fill';note.className='muted'
    label.append(title,note);row.type='button';row.append(icon(glyph,22),label);parent.append(row)
    return row
}
async function request(path,data) {
    const res=await fetch(path,data&&{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
    const result=await res.json()
    if(!res.ok)throw Error(result.error||'无法访问工作区')
    return result
}
async function open(name,newProject=false) {
    ui('error').textContent=''
    for(const b of document.querySelectorAll('button')) b.disabled=true
    try {
        const {url}=await request(newProject?'create':'open',{name,template})
        location.assign(url)
    } catch(e) {
        ui('error').textContent=e.message
        for(const b of document.querySelectorAll('button')) b.disabled=false
    }
}
async function reload() {
    const {root,items,templates}=await request('projects')
    ui('root').textContent=root;hydrate()
    const list=ui('projects')
    list.replaceChildren()
    if(!items.length) {
        const empty=document.createElement('p')
        empty.className='blank';empty.textContent='工作区里暂时没有工程。新建一个项目开始创作。'
        list.append(empty)
    }
    for(const item of items) {
        const row=tile(list,'Folder',item.name,'main.bid  ·  '+new Date(item.time).toLocaleDateString())
        row.append(icon('ChevronRight'));row.onclick=()=>open(item.name)
    }
    const grid=ui('templates')
    grid.replaceChildren()
    for(const key of templates) {
        const row=tile(grid,...titles[key])
        row.setAttribute('aria-pressed',key===template)
        row.onclick=()=>{
            template=key
            for(const b of grid.children)b.setAttribute('aria-pressed',b===row)
        }
    }
}
hydrate()
ui('refresh').onclick=reload
ui('create').onsubmit=e=>{e.preventDefault();open(ui('name').value.trim(),true)}
reload().catch(e=>ui('error').textContent=e.message)
