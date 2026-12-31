import {defaults,layer,palette,trail,readTerrain,encodeTerrain} from './land-data.js'
import {clamp,ground,decode,storeGrid} from './land-grid.js'

/** A hand-shaped coastline with a clear pad for a lighthouse and a graded footpath. */
function shore(x,z){
    const mound=(a,b,u,v)=>Math.exp(-(((x-a)/u)**2+((z-b)/v)**2))
    const sea=3.7*mound(-5,-4,8.6,8)+2.3*mound(-1,8.5,7.2,8.6)+
        2.3*mound(-13,1,6,6)+2.7*mound(12,-15,6,3)+2.3*mound(8,16,5,5)
    const s=Math.sin,c=Math.cos
    const noise=.27*c(x*.95+z*.53)+.16*c(x*2)*s(z)+.09*s(x*3.7+1)*c(z*2.5)
    const cliff=1.05*s(.8+x*.62)*s(z*.31)*mound(-7,-6,13,10)
    const y=sea-1.37+cliff+noise
    const clear=clamp((Math.hypot(x+4,z+4)-1.35)/1.45,0,1)
    return 2.62+(y-2.62)*clear*clear*(3-2*clear)
}

export function island(){
    const d={...defaults,cells:128,span:48,relief:5,pages:256,detail:.3,water:{height:0,extent:600},
        surface:{...palette,ground:[.22,.32,.095],brush:[.48,.29,.075],stone:[.19,.17,.16],
            path:[.68,.48,.27],start:21,end:39},trails:[],scatter:[]}
    const g=decode(d)
    for(let j=0;j<=d.cells;j++)for(let i=0;i<=d.cells;i++){
        const x=ground(g,i),z=ground(g,j),k=j*(d.cells+1)+i
        const y=g.y[k]=shore(x,z)
        const wind=Math.sin(x*1.35+z*.6)+Math.cos(z*1.4-x*.72)+Math.sin(x*2.65+z*2)
        const sand=1.4-3*y+wind*.1
        g.paint[k]=Math.round(255*clamp(Math.max(sand,.22*wind),0,1))
        const clearing=Math.min((Math.hypot(x+4,z+4)-2.1)*2,Math.hypot(x-1,z-5)-1.2)
        g.density[k]=Math.round(255*clamp(clearing,0,1))
    }
    storeGrid(d,g)
    d.trails.push({...trail,width:1.06,feather:.72,points:[
        [-4,2.62,-4],[-3.2,2.6,-2.54],[-1.2,2.04,-1.63],[.15,1.56,-.18],
        [-.21,1.27,1.41],[-2.5,1.32,3.8],[-1.7,1.21,5.58],[.75,.99,7.16],[1.4,.65,9.93],[-.55,.43,12.57]
    ]})
    d.scatter=[
        {...layer,name:'Pine',style:'tree',collider:'trunk',count:54,seed:71801,low:.54,slope:34,
            size:[1.12,2.87,1.12],color:[.033,.135,.069],variation:.38,spacing:1.22},
        {...layer,name:'Gorse',style:'tree',count:28,seed:173,low:.48,slope:39,
            size:[1.1,1.23,1.1],color:[.29,.31,.04],variation:.45,spacing:.86},
        {...layer,name:'Basalt',count:84,seed:10747,align:true,low:-.37,high:.4,slope:87,
            size:[2.14,1.06,1.3],color:[.16,.15,.146],variation:.66,spacing:1.08},
        {...layer,name:'Pebble',count:88,seed:3136,align:true,low:.5,slope:75,
            size:[.44,.3,.34],color:[.32,.31,.28],variation:.7,spacing:.28}
    ]
    return readTerrain(encodeTerrain(d))
}

export function meadow(){
    const d={...defaults,surface:{...palette},trails:[],scatter:[]}
    const g=decode(d)
    for(let j=0;j<=d.cells;j++)for(let i=0;i<=d.cells;i++){
        const x=ground(g,i),z=ground(g,j)
        g.y[j*(d.cells+1)+i]=Math.cos(x*.32)*Math.cos(z*.21)+.35*Math.sin(x*.19-z*.63)
    }
    storeGrid(d,g)
    d.scatter=[{...layer,name:'Grove',style:'tree',collider:'trunk',seed:321,count:42,
        size:[1.24,2.9,1.24],spacing:2,color:[.04,.18,.09]}]
    return readTerrain(encodeTerrain(d))
}
