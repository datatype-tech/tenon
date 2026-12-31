import assert from 'node:assert/strict'

/** Use physical screen hits to cover the projected handles, including cancel and undo. */
export async function transform({call,script,click,until}){
    await until('app.selected==="Statue"&&app.scene?.model.triangles>50000')
    await script("app.settings.preview=640;window.original=app.scene.input")
    const cancel=()=>call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape'})
    const handle=(axis,offset)=>script('(()=>{const a=document.querySelector("#axes [data-axis='+axis+']");'+
        'const at=(x,y)=>new DOMPoint(x,y).matrixTransform(a.getScreenCTM());'+
        'const test=p=>document.elementFromPoint(p.x,p.y)?.closest(".axis")===a; '+
        'let p;if('+JSON.stringify(offset??null)+'!==null)p=at('+(offset??0)+',0);'+
        'else{const path=a.querySelector("path");for(let i=0;i<72;i++){const t=path.getPointAtLength(i/72*path.getTotalLength());'+
        'p=at(t.x,t.y);if(t.x>24&&t.y<-10&&test(p))break}}'+
        'const o=at(0,0);return {x:p.x,y:p.y,cx:o.x,cy:o.y,hit:test(p)}})()')
    const mouse=async(type,p)=>call('Input.dispatchMouseEvent',{type,x:p.x,y:p.y,button:'left',clickCount:1,modifiers:8,buttons:type==='mouseReleased'?0:1})
    const val=key=>script('document.querySelector("[name=\\"'+key+'\\"]").valueAsNumber')
    await click('#rotate')
    const p=await handle('Z')
    assert.ok(p.hit)
    const moved={x:p.cx+p.y-p.cy,y:p.cy-p.x+p.cx}
    await mouse('mousePressed',p)
    await mouse('mouseMoved',moved)
    const n=await val('rot.2')
    assert(n!==0&&n%15===0)
    await cancel()
    await mouse('mouseReleased',moved)
    assert.equal(await val('rot.2'),0)
    assert(await script('!app.tab.fields?.size&&app.tab.cm.doc.toString()===original'))
    await mouse('mousePressed',p)
    await mouse('mouseMoved',moved)
    await mouse('mouseReleased',moved)
    await until('app.scene?.input!==original&&!app.tab.fields?.size')
    assert.equal(await val('rot.2'),n)
    await click('#undo')
    await until('app.scene?.input===original')
    await click('#scale')
    const s=await handle('XYZ',0),before=await val('size.0')
    assert.ok(s.hit)
    const end={x:s.x+96,y:s.y}
    await mouse('mousePressed',s)
    await mouse('mouseMoved',end)
    await mouse('mouseReleased',end)
    await until('app.scene?.input!==original&&!app.tab.fields?.size')
    for(const i of [0,1,2])assert.equal(await val('size.'+i),before*2)
    await click('#undo')
    await until('app.scene?.input===original')
    await click('#scale')
    const a=await handle('X',58)
    assert(a.hit)
    await mouse('mousePressed',a)
    await mouse('mouseMoved',{x:a.x+48,y:a.y})
    assert(await val('size.0')>before)
    assert.equal(await val('size.1'),before)
    await cancel()
    await mouse('mouseReleased',{x:a.x+48,y:a.y})
    assert.equal(await val('size.0'),before)
    await call("Emulation.setTouchEmulationEnabled",{enabled:true})
    const touch=(type,points=[])=>call("Input.dispatchTouchEvent",{type,touchPoints:points})
    await touch("touchStart",[{x:s.x,y:s.y}])
    await touch("touchMove",[{x:s.x+48,y:s.y-48}])
    await until('document.querySelector("[name=\\"size.0\\"]").valueAsNumber==='+before*2)
    await touch("touchCancel")
    assert.equal(await val('size.0'),before)
    assert(await script('!app.tab.fields?.size&&app.tab.cm.doc.toString()===original'))
    await call("Emulation.setTouchEmulationEnabled",{enabled:false})
    await click('#pointer')
}
