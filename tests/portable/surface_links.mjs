import assert from 'node:assert/strict'
import {signals,signalPreview} from '../../editor/ide/web/logic-finish.js'
import {hasImage} from '../../editor/ide/web/logic-surface.js'
import {rename} from '../../editor/ide/web/structure.js'

/** Action history, late declarations, reciprocal slots and renaming use identical references. */
export function textureLinks(read){
    const path='assets/Stage.tnm'
    const text='level Stage {\n'+
        '    entity Clay {type=material; albedo_map="red.ppm"; albedo_source=Glaze;}\n'+
        '    entity Pot {type=sphere; material=Clay;}\n'+
        '    entity Glaze {type=material; albedo_map="green.ppm"; albedo_source="Clay";}\n'+
        '    entity Gold {type=material; albedo_map="gold.ppm"; normal_map="height.png";}\n'+
        '}'
    const view=read(text)
    view.path=path
    const rows=signals(view,new Map([
        ['Clay.albedo_map','Gold'],['Clay.normal_map','Gold'],['Clay.roughness',.33],
        ['Gold.albedo_map','Clay'],['Gold.roughness',.15],['Pot.material','Gold'],
        ['Glaze.albedo_map','Glaze'],['Pot.normal_map','Gold'],['Glaze.normal_map','Clay'],['Gone.normal_map','Gold']
    ]),(n,slot)=>hasImage(n.values,slot))
    assert.deepEqual(rows.map(x=>!!x.target),[true,true,true,true,true,true,true,false,false,false])
    const preview=read(signalPreview(view,rows))
    const value=name=>preview.entries.get(name).values
    assert.equal(value('Clay').roughness,.33)
    assert.equal(value('Clay').albedo_source,'Gold')
    assert.equal(value('Clay').normal_source,'Gold')
    assert.equal(value('Clay').albedo_map,'red.ppm')
    assert.equal(value('Glaze').albedo_source,undefined)
    assert.equal(value('Gold').albedo_source,'Clay')
    assert.equal(value('Gold').roughness,.15)
    assert.equal(value('Pot').material,'Gold')
    assert(preview.entries.get('Gold').start<preview.entries.get('Pot').start)
    const cleared=signals(view,new Map([['Clay.albedo_map','']]))
    assert.equal(signalPreview(view,cleared),text)
    const changed=read(rename(view,'Clay','Cinder'))
    assert.equal(changed.entries.get('Glaze').values.albedo_source,'Cinder')
    assert.equal(changed.entries.get('Pot').values.material,'Cinder')
    assert.equal(view.text,text)
}
