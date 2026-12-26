// One interleaved buffer. Instance indices select the matching projection
// or prop, and the camera transform is shared with the DOM hit targets.
import {poseSize} from './motion.js';
const shaders = `
struct Frame {
  eye: vec4f,     // xyz, aspect
  pose: vec4f,    // x, z, yaw, time
  camera: vec4f,  // cos pitch, sin pitch, focal length, event pulse
  lights: array<vec4f, 6>,
  messengers: array<vec4f, 4>,
  orbit: vec4f,
  bones: array<mat4x4f, ${poseSize/16}>
};
@group(0) @binding(0) var<uniform> frame: Frame;
@group(0) @binding(1) var surfaceSampler: sampler;
@group(0) @binding(2) var enamel: texture_2d<f32>;
@group(0) @binding(3) var suit: texture_2d<f32>;
@group(0) @binding(4) var workwear: texture_2d<f32>;
struct Out {
  @builtin(position) clip: vec4f,
  @location(0) position: vec3f,
  @location(1) normal: vec3f,
  @location(2) material: vec4f,
  @location(3) @interpolate(flat) part: u32
};
fn rotate(p: vec2f, a: f32) -> vec2f {
  return vec2f(p.x*cos(a)-p.y*sin(a), p.x*sin(a)+p.y*cos(a));
}
@vertex fn vs(@location(0) point: vec3f, @location(1) normal: vec3f,
  @location(2) material: vec4f, @location(3) id: f32,
  @builtin(instance_index) instance: u32) -> Out {
  var out: Out;
  let t=frame.pose.w;
  var p=point;
  var n=normal;
  var m=material;
  let index=f32(instance);
  let side=select(-1.,1.,instance%2u==1u);
  var angle=0.;
  var origin=vec3f(0.);
  if (id==2.) {
    angle=.35*side;
    origin=vec3f(4.8*side,0.,-.65);
    if (instance==1u && m.w>.5 && m.b>m.r) { m=vec4f(1.,.36,.032,m.w); }
    if (instance==1u && m.w>0. && m.w<.5) { m=vec4f(.084,.031,.007,m.w); }
  } else if (id==4.) {
    let pair=u32(m.z);
    let skin=frame.bones[pair%32u]*m.w+frame.bones[pair/32u]*(1.-m.w);
    p=(skin*vec4f(p,1.)).xyz;
    n=(skin*vec4f(n,0.)).xyz;
    origin=vec3f(frame.pose.x,0.,frame.pose.y);
    angle=frame.pose.z;
  } else if (id==5.) {
    p+=vec3f(.31*sin(t*.6+p.z),.38*sin(p.x*2.+t*.56),.16*cos(t*.35+p.x));
  } else if (id==6.) {
    p*=3.85;
    origin=vec3f(0.,3.96,-5.95);
  } else if (id==7.) {
    let far=instance<2u;
    origin=vec3f(side*select(7.67,6.38,far),.746,select(2.68,-2.34,far));
    angle=.53*side-.12*index;
    let breeze=sin(1.7*t+index+p.x*.63+p.z)*smoothstep(1.,4.,p.y);
    p.x+=.055*breeze;
    p*=select(.72,1.,far);
  } else if (id>=50.) {
    let pose=frame.messengers[instance];
    let human=pose.w==2.;
    let visible=pose.w>0. && (id==53. || (id==50.)!=human);
    origin=vec3f(pose.x,select(-100.,0.,visible),pose.y);
    angle=pose.z;
    if (id==50.) {
      p.y+=1.12+.089*sin(t*2.+index)+.16*smoothstep(.405,.72,abs(p.x))*sin(t*5.+index);
    } else if (id==53.) {
      if (human) { m=vec4f(1.,.4,.036,1.7); }
    } else {
      if (id==51.) { m.z=index; }
      let breath=sin(t*1.7+index);
      p.y+=.012*breath*smoothstep(.85,1.65,p.y);
      let tilt=.08*sin(t*.92+index)*smoothstep(1.43,1.58,p.y);
      let look=rotate(p.xz,tilt);
      p=vec3f(look.x,p.y,look.y);
    }
  } else if (id>=20.) {
    let k=u32(id)-20u;
    let kind=frame.lights[k/4u][k%4u];
    let angle=id*2.4+t*.22;
    let radius=1.5+.88*sin(id*.5+t*.3);
    p+=vec3f(radius*cos(angle),3.96+radius*sin(angle),-5.3+.6*cos(id));
    if (kind==0.) { p.y=-10.; }
    m=select(vec4f(.05,.95,.98,3.),vec4f(1.,.39,.055,3.),kind>1.);
  } else if (id>=10.) {
    let a=t*(.092+.015*index)+.81+index*2.22;
    origin=vec3f(12.*cos(a),5.22+.51*sin(2.*a)+1.22*index,-10.8+3.7*sin(a));
    angle=atan2(3.7*cos(a),-12.*sin(a));
  }
  let pos=rotate(p.xz,angle);
  let norm=rotate(n.xz,angle);
  p=vec3f(pos.x,p.y,pos.y)+origin;
  n=vec3f(norm.x,n.y,norm.y);
  let relative=p-frame.eye.xyz;
  let delta=vec3f(dot(relative.xz,frame.orbit.xy),relative.y,dot(relative.xz,frame.orbit.zw));
  // Tilt toward the player without altering the projected horizon.
  let y=delta.y*frame.camera.x-delta.z*frame.camera.y;
  let d=-delta.z*frame.camera.x-delta.y*frame.camera.y;
  out.clip=vec4f(delta.x*frame.camera.z/frame.eye.w,y*frame.camera.z,d-.05,d);
  out.position=p;
  out.normal=n;
  out.material=m;
  out.part=u32(id);
  return out;
}
fn sat(v: f32) -> f32 { return clamp(v,0.,1.); }
fn field(uv: vec2f,t: f32) -> vec4f {
  let r=length(uv);
  if (r>1.) { discard; }
  let a=atan2(uv.y,uv.x);
  let wave=.017*sin(a*7.+t*1.5)+.014*cos(11.*a-t*1.3);
  let outer=exp(-9.*abs(.99-r+wave));
  let wisps=pow(.5+.5*cos(36.*r+t*2.+sin(6.*a-t)*2.+wave*45.),5.);
  let rays=pow(.5+.5*sin(74.*a+1.5*sin(16.*a+t)),8.);
  let radiance=outer*(.84+.5*wisps)+.27*r*r*wisps+.3*outer*rays;
  let halo=.5*exp(-4.*abs(.91-r));
  let tone=mix(vec3f(.05,.21,.44),vec3f(.08,.91,.96),halo+radiance);
  let edge=smoothstep(.76,.99,r);
  let ring=exp(-180.*abs(r-.79+.006*sin(4.*a-t)));
  let ripple=frame.camera.w*exp(-70.*abs(r-1.+frame.camera.w));
  let alpha=sat(.28+.44*halo+.72*radiance+.5*ring+.65*ripple);
  let tracer=textureSampleLevel(enamel,surfaceSampler,rotate(uv,.046*t)*.5+.5,0.).r;
  let light=tone+vec3f(.5,.92,1.)*(edge*.74+ring+.9*ripple);
  return vec4f((light+vec3f(.29,.72,1.)*tracer)*alpha,alpha);
}
@fragment fn fs(in: Out) -> @location(0) vec4f {
  let p=in.position;
  let t=frame.pose.w;
  if (in.part==1u) { return field((p.xy-vec2f(0.,3.96))/2.851,t); }
  if (in.part>=20u && p.y<0.) { discard; }
  let n=normalize(in.normal);
  let view=normalize(frame.eye.xyz-p);
  let sun=normalize(vec3f(-.86,.39,-.47));
  let halfLight=normalize(sun+view);
  let rim=pow(1.-sat(dot(n,view)),3.);
  var surface=in.material;
  let pilot=in.part==4u;
  let human=pilot || in.part==51u;
  let lod=clamp(log2(max(.01,distance(p,frame.eye.xyz)*.31)),0.,3.);
  if (pilot) { surface=vec4f(textureSampleLevel(suit,surfaceSampler,in.material.xy,lod).rgb,0.); }
  if (in.part==51u) {
    let cloth=textureSampleLevel(workwear,surfaceSampler,in.material.xy,lod).rgb;
    let dyes=array<vec3f,4>(vec3f(.085,.58,.68),vec3f(.64,.2,.065),vec3f(.59,.27,.72),vec3f(.04,.23,.52));
    let mask=smoothstep(.002,.018,cloth.b-cloth.r)*smoothstep(.0,.035,cloth.b);
    surface=vec4f(mix(cloth,dyes[u32(round(in.material.z))]*(cloth.b*5.),mask),0.);
  }
  let bronze=!human && surface.r>surface.b*1.8;
  let tint=vec3f(1.,.59,.31);
  let reflectance=select(.16,.89,bronze);
  let gloss=pow(sat(dot(halfLight,n)),select(46.,96.,bronze));
  let warm=(sat(dot(n,sun))*1.7+.06)*tint;
  let sky=vec3f(.27,.38,.68)*(.56+.52*n.y);
  let deck=abs(p.y)<.04;
  let pool=exp(-.37*distance(p,vec3f(0.,.2,-5.65)));
  let l=length(p.xz-vec2f(-4.8,-.65));
  let r=length(p.xz-vec2f(4.8,-.65));
  let cyan=vec3f(.05,.83,1.);
  let spill=cyan*(pool*.52+exp(-1.6*l))+vec3f(1.,.37,.065)*exp(-1.6*r);
  var color=surface.rgb*(sky+warm+.047)+tint*gloss*reflectance*2.;
  if (human) {
    let key=sat(dot(n,normalize(vec3f(-.55,.63,.55))));
    let base=pow(surface.rgb,vec3f(.84));
    let lit=base*(vec3f(.48,.55,.68)+vec3f(1.06,.87,.73)*key+warm*.54);
    color=lit/(1.+.62*lit);
    color+=rim*(cyan*.17+tint*.41*sat(-n.x));
  }
  color+=.22*spill+vec3f(.3,.5,.9)*rim*.115;
  if (deck && in.part==0u) {
    let q=p.xz-frame.pose.xy;
    // Contact darkening and elongated shadows cast away from the sunset.
    let tail=vec2f(q.x-.83,q.y-.33);
    let longShadow=exp(-.92*tail.x*tail.x-8.*pow(abs(tail.y-.41*tail.x),2.));
    var shadow=max(exp(-5.*dot(q,q)),.49*longShadow);
    for(var i=0;i<4;i++) {
      let actor=frame.messengers[i];
      let local=p.xz-actor.xy;
      let size=select(4.4,2.7,actor.w==1.);
      if (actor.w>0.) {
        let projected=vec2f(local.x-.68,local.y-.42*local.x);
        let stripe=exp(-1.6*projected.x*projected.x-7.1*projected.y*projected.y);
        shadow=max(shadow,max(.87*exp(-size*dot(local,local)),.38*stripe));
      }
    }
    // Project the lower arc into brushed metal and attenuate the reflection
    // at grazing distances. The pixel footprint softens the inlay highlights.
    let grain=fract(sin(dot(floor(p.xz*vec2f(77.,290.)),vec2f(1.53,7.83)))*1251.);
    let ray=(p.z+5.95)/max(.05,view.z);
    let reflected=vec2f(p.x-ray*view.x,ray*view.y-3.96);
    let gate=exp(-2.1*abs(length(reflected)-3.+.32*(grain-.5)));
    let foot=length(p.xz-vec2f(0.,-5.95));
    let metal=step(.14,in.material.r);
    color*=mix(.48,.76,metal)*(.88+.17*grain);
    color+=cyan*(.04+.27*gate)*sat(1.1-.14*abs(p.x));
    color+=tint*(.24+.12*grain)*exp(-abs(p.x+5.2+p.z*.48)*.76);
    let projected=vec2f(p.x-.73*(p.z+.65),p.z+.65);
    let shade=sat(1.4-abs(abs(projected.x)-4.8)) * smoothstep(0.,.5,projected.y)*(1.-smoothstep(1.5,3.7,projected.y));
    let occlusion=max(exp(-l*l*.69),exp(-r*r*.69));
    let uv=(p.xz-vec2f(0.,1.))/6.18;
    let radius=length(uv)*2.;
    let chart=textureSampleLevel(enamel,surfaceSampler,uv+.5,clamp(log2(max(.001,distance(p,frame.eye.xyz)*.23)),0.,4.)).rgb;
    let sweep=fract(t*.14);
    let scan=exp(-72.*abs(radius-sweep))*smoothstep(0.,.14,sweep)*(1.-smoothstep(.73,1.,sweep));
    let inlay=chart*(1.13+scan*1.8)+vec3f(.016,.046,.09)+cyan*(.13*gate+.45*scan);
    color=mix(color,inlay,.95*(1.-smoothstep(.982,1.,radius)));
    color*=1.-.9*max(shadow,max(occlusion,max(.43*shade,exp(-foot*foot*.15))));
    color+=.057*cyan*exp(-1.9*dot(q,q));
    color+=cyan*frame.camera.w*exp(-15.*abs(length(q)-4.*(1.-frame.camera.w)));
  }
  if (surface.w>0.) {
    color=surface.rgb*(.7+.38*surface.w);
    if (in.part==2u) { color*=.76+.24*sin(p.y*39.-t*2.); }
    if (in.part==5u) { color*=.72+.27*sin(p.z+t); }
  }
  color=mix(color,vec3f(.81,.47,.39),.12*smoothstep(18.,38.,distance(p,frame.eye.xyz))*select(1.,.13,frame.camera.y>.4));
  return vec4f(pow(max(color,vec3f(0.)),vec3f(.47)),1.);
}
`;

// Extract just the brightest pixels, blur at quarter size, and add the
// glow back into the translucent foreground in premultiplied form.
const bloom = `
@group(0) @binding(0) var linear: sampler;
@group(0) @binding(1) var scene: texture_2d<f32>;
@group(0) @binding(2) var blur: texture_2d<f32>;
struct Quad {
  @builtin(position) clip: vec4f,
  @location(0) uv: vec2f,
}
@vertex fn quad(@builtin(vertex_index) i: u32) -> Quad {
  var output: Quad;
  let uv=vec2f(f32((i<<1u)&2u),f32(i&2u));
  output.uv=uv;
  output.clip=vec4f(uv*vec2f(2.,-2.)+vec2f(-1.,1.),0.,1.);
  return output;
}
fn bright(uv: vec2f) -> vec3f {
  let c=textureSample(scene,linear,uv).rgb;
  return c*smoothstep(.8,1.,max(max(c.r,c.g),c.b));
}
@fragment fn down(q: Quad) -> @location(0) vec4f {
  let d=1./vec2f(textureDimensions(scene));
  let flip=vec2f(d.x,-d.y);
  return vec4f((bright(q.uv+d)+bright(q.uv-d)+bright(q.uv+flip)+bright(q.uv-flip))*.25,1.);
}
@fragment fn finish(q: Quad) -> @location(0) vec4f {
  let pixel=textureSample(scene,linear,q.uv);
  let d=1./vec2f(textureDimensions(blur));
  var lights=vec3f(0.);
  for (var i=0;i<24;i++){
    let angle=f32(i)*2.39996;
    let p=q.uv+vec2f(cos(angle),sin(angle))*d*(.35+f32(i)*.218);
    lights+=textureSample(blur,linear,p).rgb;
  }
  let halo=lights*.033;
  let opacity=clamp(pixel.a+max(halo.r,max(halo.g,halo.b))*.52,0.,1.);
  return vec4f(min(vec3f(opacity),pixel.rgb+halo),opacity);
}
`;

// Four-sample antialiasing on hardware. The controller stops the render loop
// when paused, backgrounded or using the Code view.
export async function createRenderer(canvas, {buffer:mesh, draws}, failed) {
  const adapter = await navigator.gpu?.requestAdapter();
  if (!adapter) throw Error('WebGPU adapter unavailable');
  const device = await adapter.requestDevice();
  const context = canvas.getContext('webgpu');
  const format = navigator.gpu.getPreferredCanvasFormat();
  const samples = adapter.info?.isFallbackAdapter ? 1 : 4;
  const shader = device.createShaderModule({code:shaders});
  const pipeline = await device.createRenderPipelineAsync({
    layout:'auto',multisample:{count:samples},
    vertex:{module:shader,entryPoint:'vs',buffers:[{arrayStride:44,attributes:[
      {shaderLocation:0,offset:0,format:'float32x3'}, {shaderLocation:1,offset:12,format:'float32x3'},
      {shaderLocation:2,offset:24,format:'float32x4'}, {shaderLocation:3,offset:40,format:'float32'}
    ]}]},
    fragment:{module:shader,entryPoint:'fs',targets:[{format}]},
    depthStencil:{format:'depth24plus',depthWriteEnabled:true,depthCompare:'less'}
  });
  const buffer = device.createBuffer({size:mesh.byteLength,usage:GPUBufferUsage.VERTEX,mappedAtCreation:true});
  new Float32Array(buffer.getMappedRange()).set(mesh);
  buffer.unmap();
  const uniforms = device.createBuffer({size:(56+poseSize)*4,usage:GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST});
  async function image(name,mipLevelCount=1) {
    const response=await fetch('/assets/'+name+'.webp');
    if (!response.ok) throw Error('Missing texture '+name);
    const bitmap=await createImageBitmap(await response.blob());
    const size=[bitmap.width,bitmap.height];
    const texture=device.createTexture({size,mipLevelCount,format:'rgba8unorm-srgb',
      usage:GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT});
    try {
      for(let mipLevel=0;mipLevel<mipLevelCount;mipLevel++) {
        const width=size[0]>>mipLevel, height=size[1]>>mipLevel;
        const source=mipLevel ? new OffscreenCanvas(width,height) : bitmap;
        if (mipLevel) source.getContext('2d').drawImage(bitmap,0,0,width,height);
        device.queue.copyExternalImageToTexture({source},{texture,mipLevel},[width,height]);
      }
    } finally { bitmap.close(); }
    return texture.createView();
  }
  const paintSampler=device.createSampler({magFilter:'linear',minFilter:'linear',mipmapFilter:'linear'});
  const textures=await Promise.all([image('compass',5),image('pilot',4),image('engineer',4)]);
  const params = device.createBindGroup({layout:pipeline.getBindGroupLayout(0),
    entries:[{buffer:uniforms},paintSampler,...textures].map((resource,binding)=>({binding,resource}))});
  device.lost.then(failed);
  const post = device.createShaderModule({code:bloom});
  const effect = entryPoint => device.createRenderPipelineAsync({
    layout:'auto',vertex:{module:post,entryPoint:'quad'},
    fragment:{module:post,entryPoint,targets:[{format}]}
  });
  const [down, finish] = await Promise.all([effect('down'),effect('finish')]);
  const sampler=device.createSampler({magFilter:'linear',minFilter:'linear'});
  let depth, color, scene, blur, small, full;
  const group = (program,textures) => device.createBindGroup({layout:program.getBindGroupLayout(0),
    entries:[sampler,...textures].map((resource,binding) => ({binding,resource}))});
  function paint(encoder,view,effect,bindings) {
    const pass = encoder.beginRenderPass({colorAttachments:[{view,loadOp:'clear',storeOp:'store'}]});
    pass.setPipeline(effect);
    pass.setBindGroup(0,bindings);
    pass.draw(3);
    pass.end();
  }
  function resize(width,height) {
    const scale = Math.min(devicePixelRatio,1.7,Math.sqrt((samples===1 ? 950000:2700000)/(width*height)));
    canvas.width = Math.max(1,Math.round(width*scale));
    canvas.height = Math.max(1,Math.round(height*scale));
    context.configure({device,format,alphaMode:'premultiplied'});
    depth?.destroy();
    color?.destroy();
    const config={size:[canvas.width,canvas.height],sampleCount:samples,usage:GPUTextureUsage.RENDER_ATTACHMENT};
    depth = device.createTexture({...config,format:'depth24plus'});
    if (samples>1) color = device.createTexture({...config,format});
    scene?.destroy();
    blur?.destroy();
    const layer = divisor => device.createTexture({
      size:config.size.map(x => Math.ceil(x/divisor)),format,
      usage:GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT
    });
    scene=layer(1);
    blur=layer(4);
    small=group(down,[scene.createView()]);
    full=group(finish,[scene.createView(),blur.createView()]);
  }
  function draw(frame) {
    device.queue.writeBuffer(uniforms,0,frame);
    const texture = scene.createView();
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments:[{view:color?.createView() ?? texture,resolveTarget:color ? texture : undefined,
        loadOp:'clear',clearValue:[0,0,0,0],storeOp:color ? 'discard' : 'store'}],
      depthStencilAttachment:{view:depth.createView(),depthLoadOp:'clear',depthClearValue:1,depthStoreOp:'discard'}
    });
    pass.setPipeline(pipeline);
    pass.setBindGroup(0,params);
    pass.setVertexBuffer(0,buffer);
    for (const {count,instances,first} of draws) pass.draw(count,instances,first);
    pass.end();
    paint(encoder,blur.createView(),down,small);
    paint(encoder,context.getCurrentTexture().createView(),finish,full);
    device.queue.submit([encoder.finish()]);
  }
  return {resize,draw};
}
