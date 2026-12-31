import {tr} from './project-language.js'
/** Sample offsets are integral. The exclusive end also makes one-frame cuts exact. */
export const hz=48000,limit=300*hz
export const db=x=>x>0?20*Math.log10(x):-Infinity
export const gain=d=>10**(d/20)
export const clamp=(x,min,max)=>Math.max(min,Math.min(max,x))
export function selection(channels){
    const end=channels[0]?.length
    if(!end||end>limit||channels.length>2||channels.some(c=>c.length!==end))throw Error(tr('需要 5 分钟内的单声道或立体声音频','Choose mono or stereo audio up to 5 minutes'))
    return {start:0,end,db:0,rise:0,fall:0,mono:false}
}
export function bounds(cut,total) {
    const {start,end,db,rise,fall}=cut
    if(![start,end,rise,fall].every(Number.isSafeInteger)||start<0||end>total||end<=start||
        fall<0||rise<0||fall>end-start||rise>end-start||!Number.isFinite(db)||db<-60||db>48)
        throw Error(tr('请检查选段、增益和淡变长度','Check the selection, gain and fade length'))
    return end-start
}
export function trim(channels,{start,end},floor=-48){
    const quiet=gain(floor)
    while(start<end&&channels.every(data=>Math.abs(data[start])<quiet))start++
    while(end>start&&channels.every(data=>Math.abs(data[end-1])<quiet))end--
    if(start===end)throw Error(tr('选段低于 ','Selection below ')+floor+tr(' dBFS，未裁剪',' dBFS. No trim applied.'))
    return {start,end}
}
/** Reduce a whole clip only once. The zoomed viewer reads cached extrema for full
 * blocks and scans the two partial blocks without losing a one-sample transient. */
export function envelope(data,other){
    const read=i=>other?(data[i]+other[i])*.5:data[i]
    const n=128,count=Math.ceil(data.length/n)
    const a=new Float32Array(count),b=new Float32Array(count)
    for(let i=0;i<count;i++){
        const end=Math.min(data.length,(i+1)*n)
        let low=Infinity,high=-Infinity
        for(let j=i*n;j<end;j++){
            const value=read(j)
            if(!Number.isFinite(value))throw Error(tr('音频包含无效采样','Audio contains invalid samples'))
            low=Math.min(low,value);high=Math.max(high,value)
        }
        a[i]=low;b[i]=high
    }
    return (l,r)=>{
        let min=Infinity,max=-Infinity
        while(l<r&&l%n){min=Math.min(min,read(l));max=Math.max(max,read(l++))}
        while(l+n<=r){min=Math.min(min,a[l/n]);max=Math.max(max,b[l/n]);l+=n}
        while(l<r){min=Math.min(min,read(l));max=Math.max(max,read(l++))}
        return [min,max]
    }
}
export function fade(cut,i){
    const {rise,fall,start,end}=cut
    const inGain=rise?Math.min(1,(i-start)/rise):1
    const outGain=fall?Math.min(1,(end-1-i)/fall):1
    return inGain*outGain
}
/** A single conversion for audition, browser download, native and Wasm players. */
export function mix(channels,cut,peakOnly=false){
    const length=bounds(cut,channels[0].length),level=gain(cut.db)
    const result=[]
    let peak=0
    for(let c=0;c<(cut.mono?1:channels.length);c++){
        const src=channels[c],right=cut.mono?channels[1]:null
        const track=peakOnly?null:new Float32Array(length)
        for(let i=cut.start;i<cut.end;i++){
            const sample=right?(src[i]+right[i])*.5:src[i]
            const value=sample*level*fade(cut,i)
            peak=Math.max(peak,Math.abs(value))
            if(track)track[i-cut.start]=clamp(value,-1,1)
        }
        if(track)result.push(track)
    }
    return {channels:result,peak,length}
}
export function wave(channels){
    const {end}=selection(channels),align=channels.length*2,size=end*align
    const file=new ArrayBuffer(44+size),view=new DataView(file)
    const put=(i,n)=>view.setUint32(i,n,true)
    const short=(i,n)=>view.setUint16(i,n,true)
    const label=(i,s)=>{for(let n=0;n<4;n++)view.setUint8(i+n,s.charCodeAt(n))}
    label(0,'RIFF');put(4,size+36);label(8,'WAVE');label(12,'fmt ');put(16,16)
    short(20,1);short(22,channels.length);put(24,hz);put(28,hz*align);short(32,align);short(34,16)
    label(36,'data');put(40,size)
    for(let c=0;c<channels.length;c++){
        const src=channels[c]
        for(let i=0,p=44+2*c;i<end;i++,p+=align){
            if(!Number.isFinite(src[i]))throw Error(tr('音频包含无效采样','Audio contains invalid samples'))
            view.setInt16(p,clamp(Math.round(src[i]*32768),-32768,32767),true)
        }
    }
    return file
}
