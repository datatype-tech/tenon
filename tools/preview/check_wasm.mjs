import {readFileSync} from 'node:fs'
import {relative} from 'node:path'

/** Compile without instantiating or executing the player. Include worker and editor modules. */
const [, , root, ...modules] = process.argv
if (!modules.length) throw Error('Missing WebAssembly players')
for (const path of modules) {
    try {
        new WebAssembly.Module(readFileSync(path))
    } catch (error) {
        throw Error('Invalid module ' + relative(root, path) + ' | ' + error.message)
    }
}
console.log('Validated', modules.length, 'WebAssembly modules')
