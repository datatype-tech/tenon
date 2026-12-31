import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'

/** Build a stick dead zone and dash condition through the editor. Verify persistence and
 * compare the first computation in the running game with the graph debugger.
 */
export async function testValues({call,script,evaluate,until,click,project,errors}){
    const set=(selector,value)=>script(`((e)=>{e.value=${JSON.stringify(value)};
        e.dispatchEvent(new Event('change'))})(document.querySelector(${JSON.stringify(selector)}))`)
    const selected=id=>until('app.tab.logic?.selected==='+JSON.stringify(id))
    const nodes=()=>script('app.tab.logic.data.nodes')
    const card=id=>'[data-id="'+id+'"]'
    const add=async (type,id)=>{
        await set('.logic-tools select',type)
        await click('.logic-tools [title="添加节点"]')
        await selected(id)
    }
    const wire=async (from,to,slot='main')=>{
        await click(card(from)+' .data-out')
        const target=card(to)+' .data-in[data-slot="'+slot+'"]'
        await until('document.querySelector('+JSON.stringify(target)+')?.classList.contains("available")')
        await click(target)
        await selected(to)
    }
    async function shot(key){
        if(!process.env.TENON_EDITOR_SHOTS)return
        await evaluate('await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))')
        const {data}=await call('Page.captureScreenshot',{format:'png'})
        await writeFile(join(process.env.TENON_EDITOR_SHOTS,'logic-'+key+'.png'),Buffer.from(data,'base64'))
    }
    await call('Emulation.setDeviceMetricsOverride',{width:1560,height:940,deviceScaleFactor:1,mobile:false})
    await evaluate('await api.openLogic()')
    await until('document.querySelectorAll(".logic-node").length===4')
    await add('math','Math1')
    await set('#logic-key','deadzone')
    await set('#logic-operand-0-kind','input')
    await set('#logic-operand-1-value',.5)
    await set('#logic-id','Stick')
    await selected('Stick')
    await add('math','Math1')
    await set('#logic-key','abs')
    await wire('Stick','Math1','operand-0')
    await set('#logic-id','Speed')
    await add('math','Math1')
    await set('#logic-key','gt')
    await set('#logic-operand-1-value',.4)
    await wire('Speed','Math1','operand-0')
    await set('#logic-id','Fast')
    await click('[data-id="Reset"] .out')
    await add('if','If1')
    await click(card('Speed')+' .data-out')
    assert(await script('document.querySelector("[data-id=If1] .data-in").disabled'))
    assert(await script('document.querySelector("[data-id=Stick] .in")===null'))
    await wire('Fast','If1')
    await click(card('If1')+' [data-edge="next"]')
    await add('command','Command1')
    await set('#logic-key','dash')
    await set('#logic-id','Dash')
    await click('[title="自动排列当前图"]')
    await set('.logic-footer select','move')
    await set('.logic-footer input',-.75)
    const step='.logic-footer [title="模拟一帧"]'
    await click(step)
    await until('app.tab.logic.trace?.command.dash===1')
    assert.equal(await script('app.tab.logic.trace.values.get("Stick").first'),-.5)
    assert.equal(await script('document.querySelectorAll("path.wire").length'),3)
    await click(card('Fast')+' .logic-title')
    await selected('Fast')
    await click('[title="显示全部节点"]')
    await shot('wires')
    await set('#logic-id','Threshold')
    await selected('Threshold')
    assert.equal((await nodes()).find(n=>n.id==='If1').wire,'Threshold')
    await click('[title="删除节点并解除连线"]')
    assert.equal((await nodes()).find(n=>n.id==='If1').value,0)
    await script('edit.undo()')
    await until('app.tab.logic.data.nodes.find(n=>n.id==="If1").wire==="Threshold"')
    await click('[title="新建函数"]')
    await selected('Function1')
    await click('[title="添加命名参数"]')
    await set('#logic-param-0-key','amount')
    await click('[title="返回主图"]')
    await click(card('Dash')+' .out')
    await add('call','Call1')
    await wire('Speed','Call1','arg-amount')
    await set('#logic-wire','Speed')
    await click('[title="自动排列当前图"]')
    await click(step)
    await until('app.tab.logic.trace?.calls.get("Call1")?.inputs.get("amount")===.5')
    assert.equal(await script('app.tab.logic.trace.values.get("Speed").count'),2)
    assert.equal(await script('app.tab.logic.trace.registers.get("result")'),.5)
    const clear=await script(`(()=>{
        const cards=[...document.querySelectorAll('.logic-node')].map(n=>n.getBoundingClientRect())
        return [...document.querySelectorAll('.logic-plane path')].filter(p=>p.ownerSVGElement.parentElement.classList.contains('logic-plane')).every(path=>{
            const matrix=path.getScreenCTM(),limit=path.getTotalLength()
            for(let t=4;t<limit-4;t+=3){
                const {x,y}=path.getPointAtLength(t).matrixTransform(matrix)
                if(cards.some(c=>x>c.left+2&&x<c.right-2&&y>c.top+2&&y<c.bottom-2))return false
            }
            return true
        })
    })()`)
    assert(clear,'a graph wire passes through a card')
    await shot('bindings')
    const saved=await nodes()
    assert(await evaluate('return await api.save()'))
    assert.deepEqual(JSON.parse(await readFile(join(project,'assets/tenon.logic.json'),'utf8')).nodes,saved)
    await evaluate('await api.close(app.tab,true);await api.openLogic()')
    await until('document.querySelectorAll("path.wire").length===5')
    assert.deepEqual(await nodes(),saved)
    await click(card('Threshold')+' .logic-title')
    await click('[title="运行至节点 · Threshold"]')
    await until('app.job?.state==="error"||(app.playing&&app.stats?.paused&&+app.stats.completed>0)',3400)
    assert.notEqual(await script('app.job?.state'),'error',await script('app.job?.log'))
    await selected('Threshold')
    const observation=await script('app.samples.at(-1).values')
    assert.equal(observation.node,'Threshold')
    assert.equal(observation.value,0)
    assert.equal(observation.next,'If1')
    assert.equal(observation.hits,1)
    await click('[title="显示全部节点"]')
    await shot('values-live')
    await click('#stop')
    await until('!app.playing')
    await call('Emulation.setDeviceMetricsOverride',{width:390,height:800,mobile:true,deviceScaleFactor:1})
    await script('app.tab.logic.select("Threshold",true)')
    await click('[title="节点属性"]')
    await until('document.querySelector("#logic-operand-0-wire")?.clientWidth>60')
    await evaluate('await new Promise(done=>setTimeout(done,300))')
    assert(await script('document.querySelector("#logic-operand-0-wire").getBoundingClientRect().right<=innerWidth'))
    await shot('values-mobile')
    assert.deepEqual(errors,[])
}
