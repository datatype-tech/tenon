let modes=[]

/** Keep the launch selector and benchmark on the same host-supplied list of supported pairs. */
export function outputs(sizes){modes=sizes}

export function outputKey({width,height}){
    return width&&width*9!==height*16?width+'x'+height:String(height)
}

export function formatSize({width,height}){
    return (width||height*16/9)+' × '+height
}

export function outputLabel(size,separator='×'){
    const key=outputKey(size)
    return key.includes('x')?key.replace('x',separator):key+'p'
}

/** A short numeric key preserves the original 16:9 menu choices. Other aspect ratios use the pair. */
export function fillOutputs(select,current,native=false,record=false){
    select.replaceChildren()
    const groups=new Map()
    for(const size of modes){
        const {width,height}=size
        if(!native&&height<540||record&&(width>1920||height>1080))continue
        const label=width*9===height*16?'16:9':width*10===height*16?'16:10':
            width*9===height*32?'32:9':'≈ 21:9'
        if(!groups.has(label)){
            const group=document.createElement('optgroup')
            group.label=label
            groups.set(label,group)
            select.append(group)
        }
        groups.get(label).append(new Option(formatSize(size),outputKey(size)))
    }
    select.value=outputKey(current)
}

export function selectedOutput(select){
    return modes.find(size=>outputKey(size)===select.value)
}
