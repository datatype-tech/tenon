import {tr,el,span,icon,btn} from './core.js'
import {labels,targets,pins,groups} from './paint-schema.js'
import {outputId,cardHeight} from './paint-model.js'

export const sendY=69
export const outputHeight=271
const colors=['#7cd9c2','#81bdff','#eaba77','#c4adff','#f19eae','#f6977f']
const icons=['Variable','Axis3d','Grid3x3','SlidersHorizontal','Layers','Image']

function patch(parent,index,point,id,title,connected){
    const port=btn(null,title,()=>point.press(id,index),'','paint-port')
    port.dataset.port=index
    port.classList.toggle('wired',connected)
    parent.append(port)
    return port
}

/** Build accessible sockets and use the same anchor coordinates for their SVG wires. */
export function card(view,n,pixels,point){
    const output=n.id===outputId,index=output?-1:groups.findIndex(([, ...ops])=>ops.includes(n.op))
    const color=colors[index]||'var(--accent)'
    const node=el('article','paint-card'),title=btn(null,tr('编辑 ','Edit ')+(output?tr('材质输出','Material output'):n.id),()=>point.select(n.id),'','paint-title')
    node.dataset.id=n.id;node.style.setProperty('--tone',color)
    node.classList.toggle('detached',!output&&!view.used.has(n.id))
    const plugs=output?targets:pins(n.op)
    const links=output?n.outputs:n
    title.append(icon(icons[index]||'SwatchBook',14),span(output?tr('材质输出','Material output'):labels[n.op],'truncate'))
    title.append(span(output?'PBR':n.id,'mono truncate'))
    node.append(title)
    if(output)node.classList.add('sink')
    else{
        const port=patch(node,'out',point,n.id,tr('从 ','Connect from ')+n.id+tr(' 连线',' link'),view.edges.has(n.id))
        port.style.top=sendY+'px'
        const block=el('div','paint-mini')
        if(pixels){
            const canvas=el('canvas')
            canvas.width=canvas.height=Math.sqrt(pixels.length/4)
            canvas.getContext('2d').putImageData(new ImageData(pixels,canvas.width),0,0)
            block.append(canvas)
        }else block.append(icon('Image',21))
        node.append(block)
        if(typeof n.value==='number'){
            const tag=span(String(n.value),'paint-arg mono truncate')
            tag.title=String(n.value);node.append(tag)
        }
    }
    const entries=Object.entries(plugs),ys={}
    for(const [i,[k,label]] of entries.entries()){
        const y=output?52+i*33:71+(i-(entries.length-1)*.5)*23
        const port=patch(node,k,point,n.id,(output?tr('材质','Material'):n.id)+tr(' · 连接',' · Connect')+label,!!links[k])
        port.style.top=y+'px';ys[k]=y
        const tag=span(label,'paint-pin')
        tag.style.top=y+'px'
        node.append(tag)
        if(output){
            const src=span(links[k]||'—','paint-source truncate mono')
            src.style.top=y+'px';node.append(src)
        }
    }
    return {node,color,height:output?outputHeight:cardHeight,ys}
}
