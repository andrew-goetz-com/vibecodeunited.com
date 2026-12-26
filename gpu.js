// Positions and normals are in world space. Animated pieces share a single
// interleaved mesh and draw call. The sky shows through the transparent canvas.
const shaders = `
struct Frame {
  eye: vec4f,     // xyz, aspect
  pose: vec4f,    // x, z, yaw, time
  camera: vec4f,  // cos pitch, sin pitch, focal length, event pulse
  lights: array<vec4f, 6>,
  messengers: array<vec4f, 4>
};
@group(0) @binding(0) var<uniform> frame: Frame;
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
  @location(2) material: vec4f, @location(3) id: f32) -> Out {
  var out: Out;
  let t=frame.pose.w;
  var p=point;
  var n=normal;
  var m=material;
  if (id==2. || id==3.) {
    let center=vec2f(select(-4.8,4.8,id==3.),-.65);
    let q=rotate(p.xz-center,t)+center;
    p=vec3f(q.x,p.y+.085*sin(2.1*t+id),q.y);
    let nn=rotate(n.xz,t);
    n=vec3f(nn.x,n.y,nn.y);
  } else if (id==4.) {
    let q=rotate(p.xz,frame.pose.z)+frame.pose.xy;
    p=vec3f(q.x,p.y+.043*sin(t*3.),q.y);
    let nn=rotate(n.xz,frame.pose.z);
    n=vec3f(nn.x,n.y,nn.y);
  } else if (id==5.) {
    p+=vec3f(.31*sin(t*.6+p.z),.38*sin(p.x*2.+t*.56),.16*cos(t*.35+p.x));
  } else if (id>=50.) {
    let k=(u32(id)-50u)/2u;
    let pose=frame.messengers[k];
    let offset=rotate(p.xz,pose.z)+pose.xy;
    let visible=pose.w==1.+f32(u32(id)%2u);
    let lift=select(.0,.068*sin(t*2.+id),pose.w==1. && p.y>.04);
    p=vec3f(offset.x,select(-100.,p.y+lift,visible),offset.y);
    let nn=rotate(n.xz,pose.z);
    n=vec3f(nn.x,n.y,nn.y);
  } else if (id>=20.) {
    let k=u32(id)-20u;
    let kind=frame.lights[k/4u][k%4u];
    let angle=id*2.4+t*.22;
    let radius=1.5+.88*sin(id*.5+t*.3);
    p+=vec3f(radius*cos(angle),3.96+radius*sin(angle),-5.3+.6*cos(id));
    if (kind==0.) { p.y=-10.; }
    m=select(vec4f(.05,.95,.98,3.),vec4f(1.,.39,.055,3.),kind>1.);
  } else if (id>=10.) {
    let a=t*(.096+(id-10.)*.012)+id*1.65;
    p+=vec3f(11.*cos(a),3.72+sin(2.*a)+.4*(id-10.),-9.+3.*sin(a));
  }
  let delta=p-frame.eye.xyz;
  // Tilt toward the player without altering the projected horizon.
  let y=delta.y*frame.camera.x-delta.z*frame.camera.y;
  let d=-delta.z*frame.camera.x-delta.y*frame.camera.y;
  out.clip=vec4f(delta.x*frame.camera.z/frame.eye.w,y*frame.camera.z,d*1.001-.05,d);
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
  return vec4f((tone+vec3f(.5,.92,1.)*(edge*.74+ring+.9*ripple))*alpha,alpha);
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
  let bronze=in.material.r>in.material.b*1.8;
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
  var color=in.material.rgb*(sky+warm+.047)+tint*gloss*reflectance*2.;
  color+=.22*spill+vec3f(.3,.5,.9)*rim*.115;
  if (deck) {
    let q=p.xz-frame.pose.xy;
    let shadow=exp(-4.*dot(q,q));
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
    color*=1.-.9*max(shadow,max(occlusion,max(.43*shade,exp(-foot*foot*.15))));
    color+=.057*cyan*exp(-1.9*dot(q,q));
  }
  if (in.material.w>0.) {
    color=in.material.rgb*(.7+.38*in.material.w);
    if (in.part==2u || in.part==3u) { color*=.48+.42*abs(n.x)+.34*abs(n.y); }
    if (in.part==5u) { color*=.72+.27*sin(p.z+t); }
  }
  color=mix(color,vec3f(.89,.51,.4),.18*smoothstep(18.,38.,distance(p,frame.eye.xyz)));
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
export async function createRenderer(canvas, mesh, failed) {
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
  const uniforms = device.createBuffer({size:208,usage:GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST});
  const params = device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:uniforms}}]});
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
    pass.draw(mesh.length/11);
    pass.end();
    paint(encoder,blur.createView(),down,small);
    paint(encoder,context.getCurrentTexture().createView(),finish,full);
    device.queue.submit([encoder.finish()]);
  }
  return {resize,draw};
}
