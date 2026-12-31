import {compileProcessors} from './processor-dsp.js'

/** The timeline owns the AudioContext and closes it on stop or seek. */
class MasterInsert extends AudioWorkletProcessor {
    constructor(options){
        super()
        const setup=options.processorOptions
        this.run=Array.isArray(setup)?compileProcessors(setup):compileProcessors(setup.rows,setup.master,setup.bus)
        this.names=setup.keys??[]
        this.keys=Object.create(null)
    }
    process(inputs,outputs){
        for(let i=0;i<this.names.length;i++)this.keys[this.names[i]]=inputs[i+1]
        this.run(inputs[0]?.[0],inputs[0]?.[1],outputs[0][0],outputs[0][1],this.keys)
        return true
    }
}

registerProcessor('tenon-master',MasterInsert)
