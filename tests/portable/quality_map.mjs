import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'

/** Compare the streaming implementation with independent, two-pass window statistics.
 * Load as ECMAScript even on Node versions that infer CommonJS for .js files.
 */
const src=await readFile(new URL('../../editor/ide/web/frame-quality.js',import.meta.url))
const {frameRegion,qualityMap}=await import('data:text/javascript;base64,'+src.toString('base64'))
const near=(a,b)=>assert(Math.abs(a-b)<1e-11,JSON.stringify([a,b]))
const avg=list=>list.reduce((a,b)=>a+b,0)/list.length
const cov=(a,b)=>{
    const x=avg(a),y=avg(b)
    return avg(a.map((n,i)=>(n-x)*(b[i]-y)))
}
function ssim(x,y){
    const u=avg(x),v=avg(y)
    return ((2*u*v+.0001)*(2*cov(x,y)+.0009))/((u*u+v*v+.0001)*(cov(x,x)+cov(y,y)+.0009))
}
function reference(a,b,w,h){
    const luma=(d,i)=>(.2126*d[i]+.7152*d[i+1]+.0722*d[i+2])/255
    let sum=0
    const blocks=[]
    for(let y=0;y<h;y+=8)for(let x=0;x<w;x+=8){
        const px=[],py=[]
        let diff=0
        for(let r=y;r<Math.min(y+8,h);r++)for(let c=x;c<Math.min(x+8,w);c++){
            const i=4*(r*w+c)
            px.push(luma(a,i))
            py.push(luma(b,i))
            for(let k=0;k<3;k++)diff+=Math.abs(a[i+k]-b[i+k])
        }
        sum+=ssim(px,py)*px.length
        blocks.push(diff/(px.length*3))
    }
    return {blocks,value:sum/(w*h)}
}
const sizes=[[1,1],[1,17],[9,1],[7,4],[8,8],[9,10],[63,65],[64,64],[77,127],[160,90]]
for(const [w,h] of sizes){
    const region={x:7,y:11,w,h}
    const q=qualityMap(frameRegion(200,160,region))
    const a=Uint8Array.from({length:w*h*4},(_,i)=>(i*503+127*i*i)%256)
    const max=Array(q.maximum.length).fill(-1),location=[]
    for(let k=0;k<5;k++){
        const b=a.map((v,i)=>[i%4===3?0:v,255-v,3,i%4?12:v,i%67===0?224:0][k])
        q.begin()
        const row=4*w
        for(let y=0;y<h;y+=64)q.add(a.slice(row*y,row*(y+64)),b.slice(row*y,row*(y+64)),y,k+3)
        const result=q.end(),ref=reference(a,b,w,h)
        near(result.ssim,ref.value)
        assert.equal(result.worstBlock.mae,Math.max(...ref.blocks))
        assert(result.worstBlock.x>=7&&result.worstBlock.y>=11)
        if(!k)assert.equal(result.ssim,1)
        for(const [i,error] of ref.blocks.entries())if(error>max[i]){
            max[i]=error
            location[i]=k+3
        }
        assert.deepEqual([...q.maximum],max)
        assert.deepEqual([...q.position],location)
        assert.equal(q.peak().mae,Math.max(...max))
    }
}
for(const key of ['w','h','x','y'])for(const bad of [-1,.2,1001,NaN]){
    assert.throws(()=>frameRegion(30,20,{x:1,y:1,w:1,h:1,[key]:bad}),RangeError)
}
const single=qualityMap(frameRegion(1,1))
single.begin()
assert.throws(()=>single.end(),/Incomplete/)
assert.throws(()=>single.add([0],[],0,1),/Invalid/)
single.add([0,0,0,0],[255,255,255,255],0,1)
near(single.end().ssim,.0001/1.0001)
console.log('Verified',sizes.length*5,'RGB, block position and luma comparisons')
