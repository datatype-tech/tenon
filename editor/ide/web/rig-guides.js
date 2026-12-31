import {chain} from './rig-geometry.js'

/** Index the shared branches once per frame for colouring and target picking. */
export function overlay(v){
    const {nodes,hints}=v.pose
    const root=v.data?.body?.root
    const head=root?nodes.findIndex(n=>n.name===root):-1
    const ids=new Set(),marks=[]
    if(head>=0)for(const [i,c] of v.data.controls.entries()){
        const h=hints[i]
        if(c.type!=='pin'||!h||nodes[h.bone]?.name!==c.bone)continue
        const path=chain(nodes,head,h.bone)
        for(const id of path)ids.add(id)
        if(i!==v.selected)marks.push({i,c,h})
    }
    return {head,ids,marks}
}

/** Keep every pin visible so a drag can begin on a different effector. */
export function labels(ctx,group,screen,pos,draw,picks,w,h){
    ctx.save()
    ctx.font='11px system-ui'
    ctx.textBaseline='middle'
    for(const {i,c,h:hint} of group.marks){
        const p=screen(hint.target)
        if(!p||p.x<0||p.y<0||p.x>w||p.y>h)continue
        const ink=hint.weight?'#85f4d7':'#9aa6b5'
        draw(pos[hint.bone],p,ink,1.5)
        const size=c.lock?7:8
        ctx.strokeStyle=ink;ctx.fillStyle='#0c2025cb';ctx.lineWidth=1.8
        ctx.beginPath()
        if(c.lock)ctx.rect(p.x-size,p.y-size,2*size,2*size)
        else ctx.arc(p.x,p.y,size,0,2*Math.PI)
        ctx.fill();ctx.stroke()
        ctx.fillStyle=ink
        ctx.beginPath();ctx.arc(p.x,p.y,2.6,0,2*Math.PI);ctx.fill()
        picks.push({...p,world:hint.target,pole:false,control:i})
        if(w<480||h<290||group.marks.length>5)continue
        const text=c.name.length>18?c.name.slice(0,17)+'…':c.name
        const width=Math.ceil(ctx.measureText(text).width)+14
        const left=p.x<w/2?p.x-width-13:p.x+13
        if(left<0||left+width>w)continue
        ctx.fillStyle='#10181ddd'
        ctx.beginPath()
        ctx.roundRect(left,p.y-10,width,20,5)
        ctx.fill()
        ctx.fillStyle=ink
        ctx.fillText(text,left+7,p.y)
    }
    ctx.restore()
}
