import assert from 'node:assert/strict'
import {join} from 'node:path'
import {writeFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {compileFilter} from '../../editor/ide/web/land-filter.js'
import {readTerrain,encodeTerrain} from '../../editor/ide/web/land-data.js'
import {raster} from '../../editor/ide/web/land-grid.js'
import {scatter} from '../../editor/ide/web/land-scatter.js'

const graph={output:'Out',nodes:[
    {id:'Out',op:'multiply',a:'Mix',b:'Ridge'},
    {id:'Ridge',op:'min',a:'Slope',b:'Height'},
    {id:'Mix',op:'max',a:'Cluster',b:'Paths'},
    {id:'Cluster',op:'multiply',a:'Pattern',b:'Availability'},
    {id:'Availability',op:'subtract',a:'One',b:'Cover'},
    {id:'Paths',op:'min',a:'Trail',b:'Brush'},
    {id:'Pattern',op:'remap',a:'Smooth',low:.1,high:.8},
    {id:'Smooth',op:'inverse',a:'Noise'},
    {id:'Height',op:'height',low:.1,high:3,fade:1.5},
    {id:'Slope',op:'slope',low:3,high:38,fade:12},
    {id:'Cover',op:'material',name:'铜'},
    {id:'Noise',op:'noise',scale:3.1,seed:2147483646},
    {id:'Brush',op:'paint'},{id:'Trail',op:'trail'},
    {id:'One',op:'constant',value:1}
]}

function compare(dir,app,d,shouldPass=true){
    const file=join(dir,'Rules.terrain.json')
    writeFileSync(file,JSON.stringify(d))
    const result=spawnSync(app,['terrain',file,'--sample','0','0','--json'],{timeout:15000,encoding:'utf8'})
    if(result.error)throw result.error
    if(!shouldPass){
        assert.throws(()=>readTerrain(JSON.stringify(d)))
        assert(result.status>0,JSON.stringify(d.scatter[0].filter))
        return
    }
    assert.equal(result.status,0,result.stderr)
    const src=readTerrain(encodeTerrain(d)),plots=scatter(src,raster(src))
    const {instances}=JSON.parse(result.stdout)
    assert.equal(plots.length,instances.length)
    for(const [i,p] of plots.entries()){
        assert.equal(p.layer,instances[i].layer)
        p.matrix.forEach((x,k)=>assert(Math.abs(x-instances[i].matrix[k])<1e-9,'instance '+i+' element '+k))
    }
    return plots
}

/** Exercise forward references, invalid unused nodes, masks, seed extremes and the maximum DAG. */
export function verifyRules(dir,app,source){
    const d=structuredClone(source),row=d.scatter[0]
    const mask=Array.from({length:d.cells+1},(_,z)=>'cd'.repeat(z)+'60'.repeat(d.cells+1-z))
    const coat={name:'铜',color:[.5,.4,.2],mask,visible:true,opacity:.8}
    d.surface.layers=[coat]
    row.count=180
    row.spacing=.3
    d.scatter=[row]
    row.filter=graph
    const filtered=compare(dir,app,d)
    assert(filtered.length>5)
    const g=raster(d),sample=compileFilter(graph,d,g,'Cover')
    assert.equal(sample(0,0,0,1,0),96*.8/255)
    row.filter={...graph,output:'Cover'}
    coat.visible=false
    assert.equal(compare(dir,app,d).length,0)
    coat.visible=true
    delete coat.mask
    assert.equal(compare(dir,app,d).length,0)
    coat.mask=mask
    const deep=structuredClone(graph)
    while(deep.nodes.length<24){
        const id='Inv'+deep.nodes.length
        deep.nodes.push({id,op:'inverse',a:deep.output})
        deep.output=id
    }
    row.filter=deep
    const inverted=compare(dir,app,d)
    assert.notDeepEqual(filtered.map(p=>p.matrix),inverted.map(p=>p.matrix))
    for(const filter of [null,{}, {output:'missing',nodes:graph.nodes}, {...graph,extra:true},
        {...graph,nodes:[...deep.nodes,{id:'Extra',op:'paint'}]},
        ...[{id:'Out',op:'paint'},{id:'Loop',op:'inverse',a:'Loop'},
            {id:'Invalid',op:'remap',a:'Out',low:.3,high:.3},
            {id:'Missing',op:'material',name:'金'},{id:'Bad',op:'noise',scale:.2,seed:0},
            {id:'Fade',op:'height',low:0,high:1,fade:null},{id:'No',op:'paint',a:'Smooth'}]
            .map(node=>({...graph,nodes:[...graph.nodes,node]}))]){
        row.filter=filter
        compare(dir,app,d,false)
    }
    console.log('Scatter graphs · '+(filtered.length+inverted.length)+' matching matrices, 13 operations, 12 invalid inputs')
}
