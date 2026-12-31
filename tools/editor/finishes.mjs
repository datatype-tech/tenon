/** Render the Editor's built-in PBR swatches from the actual studio levels. */
import {mkdtempSync,rmSync,writeFileSync,readFileSync,copyFileSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {tmpdir} from 'node:os'
import {execFileSync} from 'node:child_process'
import {studio} from '../../editor/ide/web/surface-studio.js'
import {finishes} from '../../editor/ide/web/surface-library.js'

if(!process.argv[2])throw Error('node tools/editor/finishes.mjs build/bin/tenon [--check]')
const cli=resolve(process.argv[2]),check=process.argv.includes('--check')
const root=fileURLToPath(new URL('../../editor/ide/web/',import.meta.url))
const work=mkdtempSync(join(tmpdir(),'tenon-finishes-'))
try{
    const level=join(work,'Finish.tnm')
    for(const [i,[label,data]] of finishes.entries()){
        const file='finish-'+i+'.png',image=join(work,file)
        writeFileSync(level,studio('Finish.tnm',data))
        execFileSync(cli,['render','--scene',level,'--backend','cpu','--tone','filmic','--headless','--quality','photo',
            '--width','224','--height','126','--spp','32','--supersample','2','-o',image],{cwd:work})
        if(check){
            if(!readFileSync(image).equals(readFileSync(join(root,file))))throw Error(label+' differs')
        }else copyFileSync(image,join(root,file))
        console.log(file,label)
    }
}finally{rmSync(work,{recursive:true,force:true})}
