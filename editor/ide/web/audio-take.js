/** The output remains silent. Send mono PCM to the recorder at most once per 4096 frames. */
class TenonCapture extends AudioWorkletProcessor {
    constructor(){
        super()
        this.count=0
        this.buffer=new Float32Array(4096)
        this.pending=0
        this.port.onmessage=()=>this.flush(true)
    }
    flush(done){
        const data=this.buffer.slice(0,this.pending)
        this.port.postMessage({data,done},[data.buffer])
        this.pending=0
        this.finished=done
    }
    process(inputs){
        if(this.finished)return false
        const track=inputs[0]?.[0]
        if(!track)return true
        for(const sample of track){
            this.buffer[this.pending++]=sample
            if(++this.count>=120*sampleRate){
                this.flush(true)
                return false
            }
            if(this.pending===this.buffer.length)this.flush(false)
        }
        return true
    }
}
registerProcessor('tenon-capture',TenonCapture)
