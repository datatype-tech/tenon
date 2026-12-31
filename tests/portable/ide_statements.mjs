import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mask} from '../../editor/ide/web/symbols.js'
import {state as S} from '../../editor/ide/web/core.js'
import {statements,atCursor,locate,plan} from '../../editor/ide/web/bid-statements.js'

/** The only new instructions belong between complete statements in blocks. */
const path='main.bid'
const text=String.raw`private var v=1;
var Unit()=>{
    var value=2;
    var add(delta)=>value+delta;
    var act(x)=>{
        var twice(n)=>2*n;
        var calc=(n)=>{ return twice(n)+1; };
        if(x>1)
            value=x;
        else if(x==1) {
            value=0;
        } else value=5;
        for(var i=0; i<5; i++) value+=i;
        do { value++; } while(value<3);
        switch(x){case 0: value--; break; default: value+=2;}
        return value;
    }
}
var main()=>{
    const unit=Unit();
    print("🌊 // {} ; "); /* test */ print(unit.act(3));
    return 0;
}`
function load(source){
    S.files=new Map([[path,{path,kind:'script',editable:true}]])
    S.sources={[path]:source}
    return statements(path)
}
const doc='/** Debugging } ) 🌊\r\n * "quotes" // { var wrong()=>{\r\n * @param n integer\r\n */\r\n'
assert.equal(mask(doc+text).slice(0,doc.length),doc.slice(0,-2).replace(/[^\n]/g,' ')+'\r\n')
assert.deepEqual(load(doc.slice(0,-5)+'var test()=>{ go(); }'),[])
const documented=load(doc+text)
const list=load(text)
assert.deepEqual(documented.map(p=>[p.owner,p.from-doc.length,p.line-4]),
    list.map(p=>[p.owner,p.from,p.line]))
assert.deepEqual(list.map(p=>p.line),[7,7,8,11,13,14,14,15,15,15,15,16,20,21,21,22])
const call=atCursor(path,21,text.indexOf('unit.act'))
assert.equal(call.snippet,'print(unit.act(3));')
assert.equal(atCursor(path,9,text.indexOf('value=x;')),undefined)
const mark={...call,watch:false,skip:2,values:[['unit.value','integer']]}
const session=await plan([mark])
assert.equal(session.sites[session.lines.stops[0][0]].from,call.from)
const [file,signature,positions]=session.lines.files[0]
assert.equal(file,path)
assert.equal(signature,createHash('sha256').update(text).digest('hex'))
for(const [i,pos] of positions.entries()){
    assert.equal(pos,Buffer.byteLength(text.slice(0,list[i].from)))
}
assert.equal(locate(call,load('// header\n'+text)).line,22)
assert.equal(locate(call,load(text.replace('unit.act(3)','unit.act(4)'))),null)
await assert.rejects(plan([mark]),/断点/)
assert.deepEqual(load('var main()=>{ var x=1; /*'),[])
assert.deepEqual(load('var main()=>{ for(i in a) if (ok) log(i); else go(i); return 0;}')
    .map(p=>p.snippet.split('(')[0]),['for','return 0;}'])
assert.equal(load('var X()=>{var b=1;var init(b)=>{this.b=b;}}').length,1)
