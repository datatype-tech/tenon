import {blob} from './core.js'
import {zipSync} from './vendor.js'
import {frameName} from './frame-reader.js'

/** Export source bytes and portable timing data without local paths, logs or the project draft. */
export function archive(take){
    const files={},items=[]
    for(const {index,url,slot,slots} of take.samples){
        const file=frameName(index,slot)+'.png'
        const text=atob(url.slice(url.indexOf(',')+1)),data=new Uint8Array(text.length)
        for(let i=0;i<data.length;i++)data[i]=text.charCodeAt(i)
        files[file]=data
        const metadata=slot?{source:'generated',slot,slots,ms:null,input:null}:
            {source:'rendered',ms:take.stats.times[index],input:take.inputs[index]}
        items.push({file,index,...metadata})
    }
    const {width,height,backend,orbit,review,stats}=take
    const details={version:1,width,height,backend,orbit,rendered:stats.frames,generated:stats.generated,
        stride:review.stride,images:review.interpolation?'rendered-and-generated':'rendered',items}
    if(take.samplingHz)details.samplingHz=take.samplingHz
    files['review.json']=new TextEncoder().encode(JSON.stringify(details,null,2))
    blob(zipSync(files,{level:0}),take.name+'-frames.zip','application/zip')
}
