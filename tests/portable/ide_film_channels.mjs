import {linkedMaterials} from './ide_film_collections.mjs'
import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'

/** Choose material and scalar channels in the real timeline and inspect the sampled scene. */
export async function testFilmChannels({call,script,evaluate,until,click,project,errors},mode='film_channels'){
    const stage=join(project,'assets/Stage.tnm')
    const original=await readFile(stage)
    const film=join(project,'assets/Stage.film.json')
    const first={version:1,duration:3,properties:[
        ['Light','emission.b',[[0,.2,'linear'],[1,4,'smooth'],[2,.25,'linear'],[3,5,'cubic']]],
        ['Tea','ior',[[0,1.2,'linear'],[1.5,1.8,'cubic'],[3,1.2,'cubic']]]
    ]}
    if(mode==='film_variants')first.properties=[['Light','emission.b',[[0,.33,'linear']]]]
    if(mode==='film_collections')first.properties=[]
    if(mode==='film_inputs')first.properties=[['Bronze','node.Gold.b',[[0,.85,'linear']]]]
    await writeFile(film,JSON.stringify(first))
    const ready=t=>until('document.querySelector(".cut-player")?.dataset.ready==="'+t+'"',750)
    const choose=async value=>{
        const item='Array.from(document.querySelectorAll("#modal .choice")).find(e=>e.querySelector(".small")?.textContent==='+JSON.stringify(value)+')'
        await until('!!'+item)
        await script(item+'.click()')
    }
    const add=async name=>{
        await click('[title="添加轨道"]')
        await click('#popup [title="属性"]')
        await choose(name)
    }
    const step=t=>evaluate('await app.tab.sequence.seek('+t+')')
    const rows=()=>script('app.tab.sequence.data.properties')
    const shot=async name=>{
        if(!process.env.TENON_EDITOR_SHOTS)return
        await evaluate('await new Promise(done=>setTimeout(done,200))')
        const {data}=await call('Page.captureScreenshot',{format:'png'})
        await writeFile(join(process.env.TENON_EDITOR_SHOTS,'timeline-'+name+'.png'),Buffer.from(data,'base64'))
    }
    await call('Emulation.setDeviceMetricsOverride',{width:1560,height:945,deviceScaleFactor:1,mobile:false})
    await evaluate('app.settings.preview=640;await api.refresh();await api.open("assets/Stage.film.json","visual")')
    await until('!!app.tab?.sequence?.meta',750)
    await step(0)
    await ready(0)
    if(mode==='film_variants')await switches({add,choose,ready,step,until,evaluate,script,shot,click})
    else if(mode==='film_collections')await linkedMaterials({add,choose,ready,step,rows,until,evaluate,script,shot,click,
        compare:comparator(step,ready,evaluate),call})
    else if(mode==='film_inputs')await animateNodes({add,choose,ready,step,rows,until,evaluate,script,shot,project,click})
    else await animateSurface({add,choose,ready,step,rows,until,evaluate,script,shot,click})
    const saved=await rows()
    assert(await evaluate('return await api.save()'))
    const written=JSON.parse(await readFile(film,'utf8'))
    assert.deepEqual(written.properties,saved)
    if(mode==='film_collections')assert.deepEqual(written.collections,[['Studio',['Bronze','Ink']]])
    if(mode==='film_variants')assert.deepEqual(written.variants,[['Amber',[[0,''],[1,'Light'],[2,'']]]])
    assert.deepEqual(await readFile(stage),original)
    assert.deepEqual(errors,[])
}

async function animateSurface({add,choose,ready,step,rows,until,evaluate,script,shot,click}){
    await add('Bezel')
    await choose('roughness')
    await until('app.tab.sequence?.data.properties.length===3')
    assert.deepEqual((await rows())[2],['Bezel','roughness',[[0,.198,'smooth']]])
    await step(2)
    await ready(2)
    await click('[data-lane="properties/2"] .cut-tag .tiny')
    await until('app.tab.sequence?.data.properties[2][2].length===2')
    await evaluate('const f=document.getElementsByName("film-1")[0];f.value=.94;f.dispatchEvent(new Event("change",{bubbles:true}))')
    await click('#cut-apply')
    await until('app.tab.sequence?.data.properties[2][2][1][1]===.94')
    await add('Bronze')
    await until('document.querySelector("#modal h2")?.textContent==="选择属性"')
    assert(!await script('Array.from(document.querySelectorAll("#modal .choice .small")).some(e=>e.textContent==="roughness")'))
    await choose('color.b')
    await until('app.tab.sequence?.data.properties.length===4')
    assert.deepEqual((await rows())[3],['Bronze','color.b',[[0,.18,'smooth']]])
    await click('[data-timekey="properties/0:1"]')
    await ready(1)
    await click('#cut-graph')
    await shot('curves')
    await step(1.5)
    await ready(1.5)
    await shot('preview')
}

/** Author a vector curve and a scalar on a shared material. Only the movie is saved. */
async function animateNodes({add,choose,ready,step,rows,until,evaluate,script,shot,project,click}){
    const file=join(project,'assets/Celadon.material.json')
    const material=await readFile(file)
    const options=async name=>{
        await add(name)
        await until('document.querySelector("#modal h2")?.textContent==="选择属性"')
        return script('Array.from(document.querySelectorAll("#modal .choice .small"),e=>e.textContent)')
    }
    const fields=await options('Bezel')
    assert(fields.includes('node.Glaze.rgb')&&fields.includes('node.Gold.r')&&fields.includes('node.Rough'))
    assert(!fields.includes('node.Gold.rgb')&&!fields.includes('node.Gold.b'))
    await choose('node.Glaze.rgb')
    await until('app.tab.sequence?.data.properties.length===2')
    assert.deepEqual((await rows())[1],['Bezel','node.Glaze.rgb',[[0,[.045,.294,.251],'smooth']]])
    const other=await options('Bronze')
    assert(!other.some(field=>field.startsWith('node.Glaze.')))
    await choose('node.Rough')
    await until('app.tab.sequence?.data.properties.length===3')
    assert.deepEqual((await rows())[2],['Bronze','node.Rough',[[0,.4,'smooth']]])
    await step(2)
    await ready(2)
    await click('[data-lane="properties/1"] .cut-tag .tiny')
    await until('app.tab.sequence?.data.properties[1][2].length===2')
    await evaluate('for(const [i,v] of [.95,.12,.06].entries()){const f=document.getElementsByName("film-1-"+i)[0];'+
        'f.value=v;f.dispatchEvent(new Event("change",{bubbles:true}))}')
    await click('#cut-apply')
    await until('app.tab.sequence?.data.properties[1][2][1][1][0]===.95')
    const compare=comparator(step,ready,evaluate)
    assert.equal(await compare(0),0)
    await click('#cut-graph')
    await shot('nodes-start')
    assert(await compare(1)>300)
    await shot('nodes-blend')
    assert(await compare(2)>300)
    await shot('nodes-end')
    assert.equal(await compare(0),0)
    assert.deepEqual(await readFile(file),material)
}

function comparator(step,ready,evaluate){
    return async time=>{
        await step(time)
        await ready(time)
        return evaluate('const img=document.querySelector(".cut-player img");await img.decode();'+
            'const c=document.createElement("canvas");c.width=img.naturalWidth;c.height=img.naturalHeight;'+
            'const ctx=c.getContext("2d");ctx.drawImage(img,0,0);const a=ctx.getImageData(0,0,c.width,c.height).data;'+
            'window.startPixels??=a;return a.reduce((n,v,i)=>n+(v!==window.startPixels[i]),0)')
    }
}

/** A named track changes a transparent sphere to an emitter and back to its original material. */
async function switches({add,choose,ready,step,until,evaluate,script,shot,click}){
    const compare=comparator(step,ready,evaluate)
    await click('[title="添加轨道"]')
    await click('#popup [title="切换材质"]')
    await choose('Amber')
    await until('app.tab.sequence?.data.variants?.length===1')
    assert.deepEqual(await script('app.tab.sequence.data.variants'),[['Amber',[[0,'']]]])
    assert.equal(await compare(0),0)
    const key=async (time,value)=>{
        await step(time)
        await ready(time)
        await click('[data-lane="variants/0"] .cut-tag .tiny')
        await until('app.tab.sequence?.data.variants[0][1].length==='+String(time+1))
        const options=await script('Array.from(document.querySelector("select[name=film-1]").options,e=>e.value)')
        assert(options.includes('')&&options.includes('Light')&&!options.includes('Bezel'))
        await evaluate('const f=document.querySelector("select[name=film-1]");f.value='+JSON.stringify(value)+
            ';f.dispatchEvent(new Event("change",{bubbles:true}))')
        await click('#cut-apply')
        await until('app.tab.sequence?.data.variants[0][1]['+time+'][1]==='+JSON.stringify(value))
    }
    await key(1,'Light')
    await key(2,'')
    await add('Bezel')
    await choose('roughness')
    await until('app.tab.sequence?.data.properties.length===2')
    await click('[data-timekey="variants/0:1"]')
    assert(await compare(1)>300)
    await shot('switch')
    assert(await compare(1.75)>300)
    assert.equal(await compare(2),0)
    await shot('restored')
    assert.equal(await compare(.5),0)
}
