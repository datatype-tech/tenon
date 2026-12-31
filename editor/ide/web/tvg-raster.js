/** Software fallback for browsers without WebGL2. The preview budget bounds the
 * depth and picking buffers. The page selection and decoded geometry are shared.
 */
export function softwareTVG(canvas,depth){
    const ctx=canvas.getContext('2d')
    let vertices,owners,buffer,frame
    function draw(lens,mode,selected=-1){
        const {width:w,height:h}=canvas
        if(!frame||frame.width!==w||frame.height!==h){
            frame=ctx.createImageData(w,h)
            owners=new Int32Array(w*h)
            buffer=new Float32Array(w*h)
        }
        const pixels=frame.data
        pixels.fill(0)
        buffer.fill(0)
        owners.fill(-1)
        const screen=new Float64Array(9),color=new Float64Array(3)
        const dot=(axis,i)=>axis[0]*vertices[i]+axis[1]*vertices[i+1]+axis[2]*vertices[i+2]
        for(let offset=0;offset<vertices.length;offset+=24){
            let valid=true
            for(let j=0;j<3;j++){
                const i=offset+j*8,z=lens.distance-dot(lens.back,i)
                if(z<=lens.near||z>=lens.far){valid=false;break}
                screen[j*3]=(1+dot(lens.right,i)/z/lens.horizontal)*w*.5
                screen[j*3+1]=(1-dot(lens.up,i)/z/lens.vertical)*h*.5
                screen[j*3+2]=1/z
            }
            if(!valid)continue
            const [ax,ay,az,bx,by,bz,cx,cy,cz]=screen
            const area=(bx-ax)*(cy-ay)-(by-ay)*(cx-ax)
            if(Math.abs(area)<1e-8)continue
            const x0=Math.max(0,Math.floor(Math.min(ax,bx,cx))),x1=Math.min(w,Math.ceil(Math.max(ax,bx,cx)))
            const y0=Math.max(0,Math.floor(Math.min(ay,by,cy))),y1=Math.min(h,Math.ceil(Math.max(ay,by,cy)))
            if(x1<=x0||y1<=y0)continue
            const id=vertices[offset+6],level=vertices[offset+7]/Math.max(1,depth)
            shade(vertices,offset,id,level,mode,selected,color)
            const edge=.65*Math.max(Math.hypot(bx-ax,by-ay),Math.hypot(cx-bx,cy-by),
                Math.hypot(ax-cx,ay-cy))/Math.abs(area)
            for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
                const u=((x+.5-ax)*(cy-ay)-(y+.5-ay)*(cx-ax))/area
                const v=((bx-ax)*(y+.5-ay)-(by-ay)*(x+.5-ax))/area
                const t=1-u-v
                if(t<0||u<0||v<0)continue
                const i=y*w+x,z=t*az+u*bz+v*cz
                if(z<=buffer[i])continue
                buffer[i]=z
                owners[i]=id
                const line=mode===3&&Math.min(u,v,t)<edge
                for(let j=0;j<3;j++)pixels[i*4+j]=line?47:color[j]
                pixels[i*4+3]=255
            }
        }
        ctx.putImageData(frame,0,0)
    }
    return {gpu:false,draw,update(data){vertices=data},
        pick:(_,x,y)=>owners?.[y*canvas.width+x]??-1,
        close(){vertices=owners=frame=buffer=null}}
}

function shade(data,i,id,level,mode,selected,color){
    const ax=data[i+8]-data[i],ay=data[i+9]-data[i+1],az=data[i+10]-data[i+2]
    const bx=data[i+16]-data[i],by=data[i+17]-data[i+1],bz=data[i+18]-data[i+2]
    const x=ay*bz-az*by,y=az*bx-ax*bz,z=ax*by-ay*bx
    const normal=Math.max(1e-9,Math.hypot(x,y,z))
    const sun=Math.max(0,(-.55*x+.85*y+.6*z)/(1.18*normal))
    const light=.22+.12*y/normal+sun*.92
    for(let k=0;k<3;k++){
        let c=[.8,.78,.73][k]
        if(mode===1)c=.62+.32*Math.cos(2*Math.PI*([.07,.36,.58][k]+id*.61803399))
        if(mode===2){
            const t=level*level*2,mid=[.03,.76,.47][k]
            c=t<1?[.055,.15,.87][k]*(1-t)+mid*t:mid*(2-t)+[1,.19,.045][k]*(t-1)
        }
        if(selected===id)c=[1,.37,.11][k]
        else if(selected>=0)c*=.53
        color[k]=255*Math.sqrt(c*light)
    }
}
