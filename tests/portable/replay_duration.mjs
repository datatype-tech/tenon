/** Validate replay lengths before allocating a playback buffer. */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read = name => readFileSync(new URL('../../portable/web/'+name+'.js',import.meta.url));
const {duration}=await import('data:text/javascript;base64,'+read('replays').toString('base64'));
assert.equal(duration('TENON 5 60 INTRO\n-\n4269793280 65024\r\n'),1);
for(const tail of ['','5 3',' 0','65025','01 ','-1']) assert.throws(
    ()=>duration('TENON 5 60\n-\n4269793280 '+tail+'\n'));
assert.throws(()=>duration('TENON 3 60\n4269793280 42\n'));
