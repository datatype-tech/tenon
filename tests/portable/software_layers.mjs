/**
 * Snapshot each software layer synchronously before awaiting any digest. Low ray
 * resolutions render the world under a potentially empty transparent HUD.
 * @param {string[]} ids Explicit layers for tools such as the exposure viewer.
 * @returns {Promise<Array>} Color count, SHA-256, dimensions and id in draw order.
 */
async function sample(ids) {
    if(!ids)ids=document.getElementById('world')?.hidden===false?['world','tenon-game']:['tenon-game']
    const frames=ids.map(id=>{
        const canvas=document.getElementById(id)
        const {width,height}=canvas
        const data=canvas.getContext('2d').getImageData(0,0,width,height).data
        return {id,width,height,data}
    })
    const out=[]
    for(const {id,width,height,data} of frames){
        const sum=new Uint8Array(await crypto.subtle.digest('SHA-256',data))
        const hex=Array.from(sum,n=>n.toString(16).padStart(2,'0')).join('')
        out.push([new Set(new Uint32Array(data.buffer)).size,hex,width,height,id])
    }
    return out
}

/** @return The pixels of the current frame, independent of PNG encoding. */
export const softwareLayers=(script,ids)=>script('('+sample.toString()+')('+JSON.stringify(ids)+')')
