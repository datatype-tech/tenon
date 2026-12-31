import {checkProcessors} from './processor-types.js'

const db=x=>10**(x/20)
const clip=(x,lo,hi)=>Math.max(lo,Math.min(hi,x))

/** Match the native normalized biquad section with independent left and right history. */
function filter(op,hz,q,gain){
    const omega=6.283185307179586*hz/48000,c=Math.cos(omega),alpha=Math.sin(omega)/(2*q)
    const peak=op==='peak',a=peak?10**(gain/40):1,scale=1/(1+alpha/a)
    const sign=op==='highpass'?-1:1,tap=(1-sign*c)/2
    const b0=(peak?1+alpha*a:tap)*scale,b1=(peak?-2*c:2*sign*tap)*scale
    const b2=(peak?1-alpha*a:tap)*scale,a1=-2*c*scale,a2=(1-alpha/a)*scale
    const u=new Float64Array(2),v=new Float64Array(2)
    return (x,k)=>{
        const out=x*b0+u[k]
        u[k]=b1*x-a1*out+v[k]
        v[k]=b2*x-a2*out
        return out
    }
}

function stage(row,out){
    const [op,input,x,y,z,w]=row
    const src=input*2
    let sample
    switch(op){
        case 'highpass':case 'lowpass':case 'peak':sample=filter(op,x,y,z);break
        case 'delay':{
            const taps=new Float64Array(Math.round(x*48)*2)
            let pos=0
            sample=a=>{
                const delayed=taps[pos]
                taps[pos]=a+y*delayed
                if(++pos===taps.length)pos=0
                return a+(delayed-a)*z
            }
            break
        }
        case 'compressor':case 'duck':{
            const key=op==='duck'?x:null
            const [levelDb,ratio,rise,fall]=row.slice(key?3:2)
            const threshold=db(levelDb),exponent=1/ratio-1
            const attack=1-Math.exp(-1/(48*rise)),release=1-Math.exp(-1/(48*fall))
            let level=0
            return (buf,keys,frame)=>{
                const lane=key?keys?.[key]:null
                const peak=key?Math.max(Math.abs(lane?.[0]?.[frame]??0),Math.abs(lane?.[1]?.[frame]??0)):
                    Math.max(Math.abs(buf[src]),Math.abs(buf[src+1]))
                level+=(peak-level)*(peak>level?attack:release)
                const gain=level<=threshold?1:(level/threshold)**exponent
                buf[out]=clip(buf[src]*gain,-64,64)
                buf[out+1]=clip(buf[src+1]*gain,-64,64)
            }
        }
        case 'width':sample=(a,k,buf)=>a+(buf[src+(k^1)]-a)*(1-x)*.5;break
        case 'pan':sample=(a,k)=>a*(k?1+Math.min(0,x):1-Math.max(0,x));break
        case 'blend':sample=(a,k,buf)=>a+(buf[x*2+k]-a)*y;break
        case 'ceiling':{
            const ceiling=db(x)
            sample=a=>clip(a,-ceiling,ceiling)
            break
        }
        case 'gain':case 'drive':{
            const gain=db(x)
            sample=op==='drive'?a=>a*gain/(1+Math.abs(a*gain)):a=>a*gain
            break
        }
    }
    return buf=>{
        buf[out]=clip(sample(buf[src],0,buf),-64,64)
        buf[out+1]=clip(sample(buf[src+1],1,buf),-64,64)
    }
}

/** Compile once. Worklet callbacks and offline encoders share the same stateful stereo processor.
 * @param rows Ordered insert rows from the film.
 * @param master Apply the final output ceiling only to the master, preserving bus headroom.
 * @return Block operation. Null inputs advance delay lines in silence.
 */
export function compileProcessors(rows,master=true,bus=master?'master':''){
    checkProcessors(rows,bus)
    const stages=rows.map((row,i)=>stage(row,2*i+2))
    const end=rows.length*2,buf=new Float64Array(end+2)
    return (left,right,a,b,keys)=>{
        for(let i=0;i<a.length;i++){
            buf[0]=left?.[i]??0
            buf[1]=right?.[i]??buf[0]
            for(let k=0;k<stages.length;k++)stages[k](buf,keys,i)
            a[i]=master?clip(buf[end],-1,1):buf[end]
            b[i]=master?clip(buf[end+1],-1,1):buf[end+1]
        }
    }
}
