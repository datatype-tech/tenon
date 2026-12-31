/** Choose the closest clear horizontal lane across intervening cards. Include enough
 * clearance for the border, input ports and the corner radius of a nearby turn.
 */
function clearLane(boxes,preferred){
    boxes.sort((a,b)=>a[0]-b[0])
    let previous=-Infinity
    for(const [low,high] of boxes){
        if(low<=previous){previous=Math.max(previous,high);continue}
        if(previous>=preferred)return previous
        if(low>=preferred)return preferred
        previous=high
    }
    return Math.max(previous,preferred)
}

function lane(cards,from,to,x,u,y,w,back){
    const low=Math.min(x+22,u-22),high=Math.max(x+22,u-22)
    const bounds=[]
    let overlap=back
    for(const card of cards){
        if(!back&&(card===from||card===to))continue
        if(card.x+184+8<low||card.x-8>high)continue
        const top=card.y-16,bottom=card.y+card.height+16
        bounds.push([top,bottom])
        if(Math.min(y,w)<bottom&&Math.max(y,w)>top)overlap=true
    }
    if(!overlap)return
    const aim=(y+w)*.5
    const below=clearLane(bounds,aim)
    const above=-clearLane(bounds.map(([a,b])=>[-b,-a]),-aim)
    if(back)return below
    return aim-above<below-aim?above:below
}

/** A pair of rounded turns keeps an execution edge from disappearing behind a pure
 * node. Adjacent ports keep the shorter cubic curve when the path is clear.
 */
export function route(cards,a,b,dy,end){
    const x=a.x+184,y=a.y+dy,u=b.x,w=b.y+end
    const back=u<x+48
    const mid=lane(cards,a,b,x,u,y,w,back)
    const first='M'+x+' '+y
    if(mid===undefined){
        const k=Math.min((u-x)*.5,Math.max(36,(u-x)*.42))
        return {d:first+' C'+(x+k)+' '+y+' '+(u-k)+' '+w+' '+u+' '+w}
    }
    const left=x+24,right=u-24
    const k=Math.min(10,Math.abs(left-right)*.25)
    const h1=Math.min(k,Math.abs(y-mid)*.5),h2=Math.min(k,Math.abs(w-mid)*.5)
    const dy1=Math.sign(mid-y)*h1,dy2=Math.sign(w-mid)*h2
    const s=back?-1:1
    const d=first+' H'+(left-h1)+' Q'+left+' '+y+' '+left+' '+(y+dy1)+
        ' V'+(mid-dy1)+' Q'+left+' '+mid+' '+(left+s*h1)+' '+mid+
        ' H'+(right-s*h2)+' Q'+right+' '+mid+' '+right+' '+(mid+dy2)+
        ' V'+(w-dy2)+' Q'+right+' '+w+' '+(right+h2)+' '+w+' H'+u
    return {d,mid}
}
