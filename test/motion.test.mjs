import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {animator, readClips} from '../motion.js';

const file = new URL('../assets/poses.bin.gz',import.meta.url);
const data = gunzipSync(readFileSync(file));
const clips = readClips(data.buffer.slice(data.byteOffset,data.byteOffset+data.length));

test('idle, walking and running loop and stay finite across a mode change',()=>{
  const player=animator(clips);
  for(const name of ['Idle','Walk','Run']) {
    const tick=dt=>player.update(dt,name!=='Idle',name==='Run');
    tick(.25);
    const pose=player.pose.slice();
    tick(clips[name].duration);
    assert.equal(player.state,name);
    assert.ok(player.pose.every((value,i)=>Math.abs(value-pose[i])<.0001));
  }
});

test('Jump travels vertically once, lands once and resumes the requested gait',()=>{
  for(const rate of [20,30,60,144]) {
    const player=animator(clips);
    player.update(.2,true,false);
    assert.ok(player.jump());
    let landings=0, peak=0;
    for(let i=0;i<rate*3;i++) {
      if (i<rate) assert.equal(player.jump(),false);
      if (player.update(1/rate,true,true)) landings++;
      peak=Math.max(peak,player.pose[13]);
    }
    assert.ok(peak>.35);
    assert.equal(landings,1);
    assert.equal(player.state,'Run');
    assert.ok(player.jump());
    player.reset();
    assert.equal(player.state,'Idle');
    assert.deepEqual(player.pose,animator(clips).pose);
  }
});
