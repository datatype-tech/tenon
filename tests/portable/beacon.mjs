import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

/** One fixed-tick tour through the same colliders in software and WebGPU. */
export async function beacon({load,script,result,expected,ticks,gpu,output}){
    await load(960,640,'?demo=1&width=320&height=180&rays=320&aa=off&no-hud=1&ticks='+ticks+'&stride=120')
    const end=await result()
    console.log(end.renderer,end.result,end.frames,'frames')
    assert.equal(end.renderer,gpu?'webgpu':'wasm-rt')
    assert(end.result.includes(expected),JSON.stringify(end))
    assert.equal(+end.ticks,ticks)
    assert.equal(+end.frames,5)
    const xyz=end.result.split(' | foot ').pop().split(' ').map(Number)
    for(const [i,x] of [-1.82790,2.23577,-1.87883].entries())assert(Math.abs(xyz[i]-x)<.0001)
    const data=await script('document.querySelector("'+(gpu?'#world':'#tenon-game')+'").toDataURL()')
    const png=Buffer.from(data.split(',')[1],'base64')
    assert(png.length>1024)
    if(output)fs.writeFileSync(path.join(output,'beacon-'+end.renderer+'.png'),png)
}
