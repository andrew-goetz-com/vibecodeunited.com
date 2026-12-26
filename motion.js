// Each sample transforms the 25 joints from bind space to deck space.
// The last frame closes a cycle, or holds the landing for a one-shot jump.
export const poseSize = 25*16;

export function readClips(bytes) {
  const result = {};
  const header = new DataView(bytes);
  let offset = 0;
  for (const name of ['Idle','Walk','Run','Jump']) {
    const frames = header.getUint32(offset,true);
    if (frames<2 || frames>1800) throw Error('Invalid pose count');
    const samples = new Float32Array(bytes,offset+4,frames*poseSize);
    result[name] = {samples, duration:(frames-1)/30, last:frames-1};
    offset+=4+samples.byteLength;
  }
  if (offset!==bytes.byteLength) throw Error('Invalid pilot motion');
  return result;
}

export function animator(clips) {
  let state = 'Idle', clock = 0, blend = 1, airborne = false;
  // Project the two boot soles through the toe joints. A jump includes
  // its own lift and recovery, so the landing can precede the clip end.
  function sole(joint,x) {
    const j=joint*16;
    return pose[j+1]*x+pose[j+9]*.016+pose[j+13];
  }
  const outgoing = new Float32Array(poseSize);
  const pose = clips.Idle.samples.slice(0,poseSize);
  function enter(next) {
    if (state===next) return;
    outgoing.set(pose);
    state=next;
    clock=blend=0;
  }
  return {
    pose,
    get state() { return state; },
    jump() {
      if (state==='Jump') return false;
      enter('Jump');
      return true;
    },
    reset() {
      state='Idle';
      airborne=false;
      clock=0;
      blend=1;
      pose.set(clips.Idle.samples.subarray(0,poseSize));
    },
    update(dt, moving, running) {
      if (state!=='Jump' || clock>=clips.Jump.duration) enter(moving ? running ? 'Run':'Walk':'Idle');
      const {duration,last,samples} = clips[state];
      clock+=dt;
      const at=(state==='Jump' ? Math.min(clock,duration) : clock%duration)*30;
      const first=Math.min(Math.floor(at),last-1);
      const fraction=at-first;
      blend=Math.min(1,blend+dt*7.5);
      for(let i=0, j=first*poseSize;i<poseSize;i++,j++) {
        const value=samples[j]+(samples[j+poseSize]-samples[j])*fraction;
        pose[i]=outgoing[i]+(value-outgoing[i])*blend;
      }
      if (state!=='Jump') return false;
      const height=Math.min(sole(4,.298),sole(9,-.298));
      if (height>.15) airborne=true;
      if (!airborne || height>.08) return false;
      airborne=false;
      return true;
    }
  };
}
