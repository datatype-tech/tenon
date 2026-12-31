import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import {join,dirname} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'

/** Use the real downloads and reopen the new scene before continuing the brush tests. */
export async function walkOutput({project,call,click,button,script,until,shot,evaluate,ready}){
    const folder=dirname(project)
    await call('Page.setDownloadBehavior',{behavior:'allow',downloadPath:folder})
    async function choose(option){
        await button('使用路线')
        await click('#popup [aria-label="'+option+'"]')
    }
    async function download(option,ext){
        await choose(option)
        const name='Beacon.route.'+ext
        for(let i=0;i<100;i++){
            const data=await readFile(join(folder,name),'utf8').catch(()=>null)
            if(data!==null){
                if(process.env.TENON_EDITOR_SHOTS)await writeFile(join(process.env.TENON_EDITOR_SHOTS,name),data)
                return data
            }
            await wait(50)
        }
        throw Error(name)
    }
    const csv=await download('下载三维路线 CSV','csv'),q=JSON.parse(await download('下载查询 JSON','json'))
    assert.equal(q.height,1.8)
    assert.equal(q.slope,45)
    assert.equal(q.radius,.3)
    assert(Math.abs(q.start[0]-9.1875)<.08&&Math.abs(q.end[1]+11.4375)<.08)
    const rows=csv.trim().split('\n')
    assert.equal(rows.shift(),'x,y,z')
    assert.equal(rows.length,219)
    let prev,length=0
    for(const row of rows){
        const p=row.split(',').map(Number)
        assert(p.length===3&&p.every(Number.isFinite))
        if(prev)length+=Math.hypot(...p.map((x,i)=>x-prev[i]))
        prev=p
    }
    assert(Math.abs(length-51.02320484)<1e-5)
    await choose('新建漫游场景…')
    await until('document.querySelector("#modal input")?.value==="Walk"')
    await click('#modal [data-answer=yes]')
    await until('app.scene?.path==="assets/Walk.tnm"&&app.scene.byName.has("WalkTo1")')
    const scene=await readFile(join(project,'assets/Walk.tnm'),'utf8')
    const count=(scene.match(/entity WalkTo/g)||[]).length
    assert(count>1&&count<110)
    assert(scene.includes('entity PlayerStart')&&scene.includes('src="Beacon.terrain.json"'))
    if(process.env.TENON_EDITOR_SHOTS)await writeFile(join(process.env.TENON_EDITOR_SHOTS,'Walk.tnm'),scene)
    await shot('walk-level')
    await evaluate('await api.open("assets/Beacon.terrain.json","visual")')
    await ready()
    await script('window.v=app.tab.land;true')
    await until('v.walk.data?.status==="found"&&v.camera.plan')
    console.log('Walk scene',count,'waypoints,',rows.length,'surface samples,',length,'m')
}
