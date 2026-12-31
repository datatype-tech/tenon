import {tr,el,url,toast,file} from './core.js'
import {position,widgets} from './hud-data.js'

let seq=0
export function faces(v,host){
    const refs=new Map(),id=++seq
    function apply(){
        for(const key of ['latin','han']){
            const next=v.data?.[key]
            const loaded=refs.get(key)
            if(loaded?.next===next)continue
            if(loaded)document.fonts.delete(loaded.face)
            refs.delete(key)
            host.style.removeProperty('--hud-'+key)
            if(!next||!file('assets/'+next))continue
            const href=url('media','assets/'+next)
            const name='Hud'+id+key
            const face=new FontFace(name,'url('+JSON.stringify(href)+')')
            refs.set(key,{face,next})
            face.load().then(()=>{
                if(refs.get(key)?.face!==face)return
                document.fonts.add(face)
                host.style.setProperty('--hud-'+key,name)
                if(v.data)v.canvas.reflow()
            }).catch(()=>{if(refs.get(key)?.face===face)toast(tr('浏览器无法预览字体 · ','Cannot preview font · ')+next,'error')})
        }
    }
    return {apply,dispose(){
        for(const {face} of refs.values())document.fonts.delete(face)
        refs.clear()
    }}
}
const px=n=>n+'px'
export function place(node,w,screen,scale){
    const {x,y}=position(w,screen)
    Object.assign(node.style,{left:px(x*scale),top:px(y*scale),width:px(w.w*scale),height:px(w.h*scale)})
}
export function paint(node,w,v){
    const s=v.scale
    place(node,w,v.screen,s)
    const color=w.color||'#ffffff',track=w.track||'#20262c'
    node.style.opacity=w.opacity??1
    node.style.color=color
    node.style.borderRadius=px((w.radius||0)*s)
    node.style.background=w.type==='box'?color:['meter','button'].includes(w.type)?track:'transparent'
    if(w.type==='meter'){
        const mark=node.firstElementChild
        mark.style.width=(w.value??1)*100+'%'
        mark.style.background=color
        return
    }
    if(w.type==='image'){
        node.firstElementChild.style.objectFit=w.fit==='stretch'?'fill':'contain'
        return
    }
    if(w.type!=='button'&&w.type!=='text')return
    const align=w.align||(w.type==='text'?'left':'center'),label=node.firstElementChild
    node.style.justifyContent={left:'flex-start',center:'center',right:'flex-end'}[align]
    label.textContent=v.english&&w.en?w.en:w.text||''
    label.style.fontSize=px(Math.min(w.size||10,w.h)*s)
    label.style.transform=''
    const extent=label.offsetWidth
    if(extent>w.w*s)label.style.transform='scale('+(w.w*s/extent)+')'
    label.style.transformOrigin=align+' center'
}
export function element(w){
    const node=el('div','hud-widget')
    node.dataset.widget=w.id;node.dataset.kind=w.type
    node.title=w.id+' · '+widgets[w.type][1]
    node.classList.toggle('fixed',!!w.locked)
    if(w.type==='image'){
        const img=el('img')
        img.draggable=false;img.alt=w.src
        if(file('assets/'+w.src)){
            img.src=url('media','assets/'+w.src)
            if(w.color&&w.color.toLowerCase()!=='#ffffff'){
                /** Multiplicative tint with preserved alpha. Use an inline
                 * matrix so that an image's transparent border stays empty. */
                const name='hud-tint-'+w.id
                const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
                const filter=document.createElementNS(svg.namespaceURI,'filter')
                filter.id=name;filter.setAttribute('color-interpolation-filters','sRGB')
                const m=document.createElementNS(svg.namespaceURI,'feColorMatrix')
                const [r,g,b]=[1,3,5].map(i=>parseInt(w.color.slice(i,i+2),16)/255)
                m.setAttribute('values',`${r} 0 0 0 0 0 ${g} 0 0 0 0 0 ${b} 0 0 0 0 0 1 0`)
                filter.append(m);svg.append(filter);node.append(svg)
                img.style.filter='url(#'+name+')'
            }
        }else node.classList.add('missing')
        node.prepend(img)
    }else if(w.type!=='box')node.append(el('span'))
    return node
}
