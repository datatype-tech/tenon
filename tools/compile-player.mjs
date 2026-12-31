/** Regenerate the desktop compute module after changing portable/compute. */
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';
import {execFileSync} from 'node:child_process';

const root = fileURLToPath(new URL('../portable/compute/',import.meta.url));
const modules = process.argv[2] || 'build/naga';
const req = createRequire(path.resolve(modules,'package.json'));
const naga = await import(pathToFileURL(req.resolve('naga-wasm')));
const source = fs.readdirSync(root).filter(n=>n.endsWith('.wgsl')).sort()
    .map(n=>fs.readFileSync(path.join(root,n),'utf8')).join('\n');
function compile(source,name) {
    const code = naga.translate({from:'wgsl',to:'spirv',source,writeOptions:{langVersion:[1,3]}});
    const bytes = Buffer.from(code.buffer,code.byteOffset,code.byteLength);
    execFileSync('spirv-val',['--target-env','vulkan1.1','-'],{input:bytes});
    const sha=data=>createHash('sha256').update(data).digest('hex');
    fs.writeFileSync(name,bytes);
    fs.writeFileSync(name+'.sha256',sha(source)+'\n'+sha(bytes)+'\n');
    console.log('Validated',bytes.length,'bytes of SPIR-V');
}

try {
    compile(source,path.join(root,'player.spv'));
    const live=path.resolve(root,'../reconstruction');
    const inputs=fs.readdirSync(root).filter(n=>n.endsWith('.wgsl')&&n<'72').sort()
        .map(n=>fs.readFileSync(path.join(root,n),'utf8'));
    inputs.push(fs.readFileSync(path.join(live,'live.wgsl'),'utf8'));
    compile(inputs.join('\n'),path.join(live,'live.spv'));
} catch(error) {
    console.error(error.message);
    process.exitCode=1;
}
