import assert from "node:assert/strict";

/** Exercise the actual pointer handlers in top view, including a drag followed by a single undo. */
export async function obstacles({call, script, click, until}) {
    const change=(key,value)=>script('(()=>{const input=field("'+key+'");input.value='+JSON.stringify(value)+
        ';input.dispatchEvent(new Event("change"));})()');
    const where=id=>script('(()=>{const [x,y]=toScreen(nodes['+id+']),r=canvas.getBoundingClientRect();'+
        'return {x:r.x+x,y:r.y+y}})()');
    const send=(type,pos)=>call("Input.dispatchMouseEvent", {type,...pos,button:"left",clickCount:1,
        buttons:type==="mouseReleased"?0:1});
    const move=async(from,to=from)=>{
        await send("mousePressed",await where(from));
        if (to!==from) await send("mouseMoved",await where(to));
        await send("mouseReleased",await where(to));
    };
    const expected=await script("JSON.stringify(mesh)");
    await click("#view");
    await click("#obstacle");
    await until("topView && ordered.length");
    await move(3);
    await until('result?.status==="blocked" && result.obstructed.join()==="3"');
    const [x,y,z]=await script("query.obstacles[0].center");
    assert.ok(Math.hypot(x-7,y-3.5,z-3)<1e-5);
    await change("yaw",28);
    await until("result?.tested===8 && query.obstacles[0].yaw===28");
    await move(3,2);
    await until('result?.obstructed.join()==="2"');
    await click("#undo");
    await until('result?.obstructed.join()==="3"');
    await click("#obstacle-add");
    await change("kind","cylinder");
    await change("radius",.26);
    await move(4);
    await until('result?.obstructed.join()==="3,4" && result?.tested===16');
    assert.equal(await script("blockers()[1].radius"),.26);
    await change("cy",6);
    await until('result?.obstructed.join()==="3" && result?.tested===16');
    await click("#obstacle-delete");
    await until("result?.tested===8");
    await click("#obstacle-delete");
    await until('result?.status==="found" && !("obstacles" in query)');
    assert.equal(await script("JSON.stringify(mesh)"),expected);
    await click("#view");
    await click("#start");
}
