import assert from 'node:assert/strict'
import {signals,signalPreview} from '../../editor/ide/web/logic-finish.js'

/** Late shared materials, targets with inline settings, aliases and independent toggles. */
export function variants(read){
    const path='assets/Stage.tnm'
    const text='level Stage {\n'+
        '    entity Clay {type=material; roughness=0.4;}\n'+
        '    entity Pot {type=sphere; material=Clay;}\n'+
        '    entity Cup {type=box; color=0.3,0.5,0.6; roughness=0.8; pos=2,0,0;}\n'+
        '    entity Vase {type=box; material=Clay; pos=0,2,0;}\n'+
        '    entity Matte {type=material; color=0.8,0.5,0.2; roughness=0.2;}\n'+
        '}'
    const view=read(text)
    view.path=path
    const rows=signals(view,new Map([
        ['Pot.roughness',.6],['Cup.material','Matte'],['Pot.material','Matte'],
        ['Matte.emission.g',2.5],['Vase.material',''],['Gone.material','Clay'],['Clay.material','Fake']
    ]))
    assert.equal(rows.length,7)
    assert.deepEqual(rows.map(x=>!!x.target),[true,true,true,true,true,false,false])
    const preview=read(signalPreview(view,rows))
    const fields=name=>preview.entries.get(name).values
    assert.equal(fields('Pot').material,'Matte')
    assert.equal(fields('Cup').material,'Matte')
    assert(!('color' in fields('Cup'))&&!('roughness' in fields('Cup')))
    assert.equal(fields('Vase').material,'Clay')
    assert.equal(fields('Matte').roughness,.6)
    assert.deepEqual(fields('Matte').emission,[0,2.5,0])
    assert.equal(fields('Clay').roughness,.4)
    assert.equal(preview.nodes.filter(n=>n.name==='Matte').length,1)
    assert(preview.entries.get('Matte').start<preview.entries.get('Pot').start)
    const partial=read(signalPreview(view,rows.filter(x=>x.name!=='Pot'||x.field!=='material')))
    assert.equal(partial.entries.get('Pot').values.material,'Clay')
    assert.equal(partial.entries.get('Clay').values.roughness,.6)
    assert.equal(partial.entries.get('Matte').values.roughness,.2)
    assert.equal(signalPreview(view,rows.slice(4)),text)
    assert.equal(view.text,text)
}
