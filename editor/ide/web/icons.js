import {tr} from './project-language.js'
import * as library from './vendor.js'
const svg='http://www.w3.org/2000/svg'
const shapes=new Map()
export function icon(name,size=16) {
    if(!shapes.has(name)){
        const shape=document.createElementNS(svg,'svg')
        shape.setAttribute('aria-hidden','true')
        shape.setAttribute('viewBox','0 0 24 24')
        shape.setAttribute('class','icon'+(name==='LoaderCircle'?' spin':''))
        const paths=library[name]
        if(!Array.isArray(paths)) throw new Error(tr('未知图标 ','Unknown icon ')+name)
        for(const [tag,attrs] of paths) {
            const node=document.createElementNS(svg,tag)
            for(const [k,v] of Object.entries(attrs)) if(k!=='key') node.setAttribute(k,v)
            shape.append(node)
        }
        shapes.set(name,shape)
    }
    const node=shapes.get(name).cloneNode(true)
    if(size!==16)node.style.width=node.style.height=size+'px'
    return node
}
export function hydrate(root=document) {
    for(const el of root.querySelectorAll('[data-icon]')){
        if(el.querySelector(':scope > svg.icon'))continue
        el.prepend(icon(el.dataset.icon,Number(el.dataset.size)||16))
        if(el.title&&!el.textContent.trim()&&!el.hasAttribute('aria-label'))el.setAttribute('aria-label',el.title.split(' · ')[0])
    }
}
