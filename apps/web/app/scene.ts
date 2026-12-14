import * as T from "three";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { backdrop, dust, projection } from "./projection";

type Pose = [x: number, y: number, distance: number, width: number, turn: number];
const mix = T.MathUtils.lerp;
const smooth = T.MathUtils.smoothstep;
const titles = ["orbit","alpenglow","forest","rain","tideline","blue-hour","surf"];
const times = [1,2,3,4,5];
const palette = [
  new T.Vector3(.34,.74,1), new T.Vector3(1,.66,.35), new T.Vector3(.24,.91,.72),
  new T.Vector3(.19,.83,.94), new T.Vector3(.48,.78,1),
];

// Each stop describes a screen center in fractions of the view, camera distance,
// angular width (relative to view height) and inward turn, in radians.
const gallery: Pose[] = [
  [-.391,.072,6.4,.51,.65], [.404,.116,7.1,.49,-.65],
  [-.294,.324,11,.27,.51], [.294,-.214,10,.29,-.51],
  [-.337,-.233,9,.285,.58], [.296,.339,15,.23,-.48],
  [.143,.315,20,.14,-.45], [-.224,-.084,18,.158,.49], [.229,-.076,16,.143,-.48]
];

function cloud(count: number, ambient: boolean) {
  const points = new T.BufferGeometry();
  const pos = [], cluster = [], seeds = [];
  let state = 72;
  const random = () => (state = state * 16807 % 2147483647) / 2147483647;
  for (let i=0; i<count; i++) {
    const n = i%5 - 2;
    if (ambient) pos.push((random()-.5)*25, (random()-.5)*13, 4-random()*20);
    else pos.push(n*3.25+(random()-.5)*2.95, -1.1+(random()-.5)*1.65, -Math.abs(n)*.5);
    const angle = random()*Math.PI*2;
    const radius = Math.pow(random(),.57)*1.9;
    cluster.push(n*3.38+Math.cos(angle)*radius, Math.sin(n*2.7)*1.9+Math.sin(angle)*radius*.72+(n===0?2.8:0), (random()-.5)*radius*2);
    seeds.push(random());
  }
  points.setAttribute("position",new T.Float32BufferAttribute(pos,3));
  points.setAttribute("cluster",new T.Float32BufferAttribute(cluster,3));
  points.setAttribute("seed",new T.Float32BufferAttribute(seeds,1));
  return points;
}

export function mount(host: HTMLElement, report: (index:number)=>void, lost:()=>void) {
  const root = host.parentElement!;
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("webgl2", {alpha:false, antialias:false, powerPreference:"low-power"});
  if (!context) throw new Error("WebGL2 unavailable");
  const renderer = new T.WebGLRenderer({canvas, context});
  host.prepend(canvas);
  canvas.setAttribute("aria-hidden","true");
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(53.13,1,.1,90);
  const geometry = new T.PlaneGeometry(1,1);
  const clock = {value:0};
  const light = {value:palette[0].clone()};
  const ratio = {value:1};
  const shift = {value:new T.Vector2()};
  const aspect = {value:1};
  const travel = {value:0};
  const sky = new T.Mesh(geometry,new T.ShaderMaterial({
    ...backdrop, uniforms:{clock,light,shift,aspect,travel}, depthTest:false, depthWrite:false,
  }));
  sky.frustumCulled=false;
  sky.renderOrder=-100;
  scene.add(sky);

  const economical = navigator.hardwareConcurrency <= 4 || innerWidth < 700;
  const loader = new T.TextureLoader();
  const clips: HTMLVideoElement[]=[];
  const textures: T.Texture[]=[];
  function screen(path:string, index:number) {
    const movie = path.endsWith(".mp4");
    let texture: T.Texture;
    if (movie) {
      const clip = document.createElement("video");
      clip.muted=true;
      clip.loop=true;
      clip.playsInline=true;
      clip.src=path;
      clips.push(clip);
      texture=new T.VideoTexture(clip);
    } else texture=loader.load(path, () => schedule());
    textures.push(texture);
    const strength = {value:0};
    const poster = movie ? loader.load(path.replace(".mp4","-1.jpg"),schedule) : texture;
    if (movie) textures.push(poster);
    const tint = [1,2].includes(index) ? new T.Vector3(1,.65,.33) : palette[0];
    const uniforms = {
      picture:{value:poster},intensity:strength,clock,spill:{value:tint},
      crop:{value:/alpenglow|tideline|blue-hour/.test(path) ? .85 : 1},
    };
    if (movie) {
      const clip = clips.at(-1)!;
      clip.onplaying = () => { uniforms.picture.value=texture; };
    }
    function plane(mirrored:boolean) {
      const mesh = new T.Mesh(geometry,new T.ShaderMaterial({
        ...projection,uniforms:{...uniforms,reflection:{value:Number(mirrored)}},
        transparent:true,depthWrite:false,
      }));
      scene.add(mesh);
      return mesh;
    }
    const face=plane(false);
    const mirror=plane(true);
    mirror.renderOrder=-1;
    // Start the reveal on the first drawable frame. A slow image gets the
    // same entrance as a cached one, independent of the canvas transition.
    let readyAt: number | undefined;
    function reveal(t: number, paused: boolean) {
      if (!uniforms.picture.value.image) return 0;
      if (paused) readyAt = -1;
      readyAt ??= Math.max(t, index < gallery.length ? Math.floor(index/2)*.055 : 0);
      return smooth(t - readyAt, 0, .9);
    }
    return {face,mirror,strength,reveal};
  }
  const panels=[
    ...titles.map(name=>"/artwork/"+name+".webp"),
    "/artwork/transit.mp4","/artwork/aurora.mp4",
    ...times.map(time=>"/artwork/transit-"+time+".jpg")
  ].map(screen);

  const scatter={value:0};
  function particles(ambient:boolean) {
    const count=ambient?480:6500;
    const material=new T.ShaderMaterial({
      ...dust, transparent:true, depthWrite:false, blending:T.AdditiveBlending,
      uniforms:{clock,light,ratio,scatter:ambient?{value:0}:scatter,intensity:{value:.52}},
    });
    const points=new T.Points(cloud(economical?count/2:count,ambient),material);
    points.frustumCulled=false;
    scene.add(points);
    return points;
  }
  const air=particles(true);
  const vectors=particles(false);
  let frame=0, previous=0, slow=0, current=-1;
  let paused=false, disposed=false, mediaActive=false;
  const target=new T.Vector2();
  const velocity=new T.Vector2();
  let quality=economical?1:Math.min(1.5,devicePixelRatio);
  function resize() {
    const w=host.clientWidth, h=Math.max(host.clientHeight,1);
    aspect.value=camera.aspect=w/h;
    camera.updateProjectionMatrix();
    ratio.value=Math.min(quality,Math.sqrt(2400000/(w*h)));
    renderer.setPixelRatio(ratio.value);
    renderer.setSize(w,h,false);
    schedule();
  }
  function schedule() {
    if (!disposed && !document.hidden && !frame) frame=requestAnimationFrame(draw);
  }
  function media(play:boolean) {
    if (mediaActive===play) return;
    mediaActive=play;
    for (const video of clips) {
      if (play) void video.play().catch(()=>{});
      else video.pause();
    }
  }

  function draw(now:number) {
    frame=0;
    const elapsed=previous ? (now-previous)/1000 : 0;
    previous=now;
    const dt=Math.min(.045,elapsed);
    if (!paused) {
      clock.value+=dt;
      slow=elapsed>.032 ? slow+1 : Math.max(0,slow-1);
      if (slow>16 && quality>.76) {
        quality=Math.max(.75,quality*.78);
        slow=0;
        resize();
      }
      // A critically damped camera rig, integrated analytically.
      for (const axis of ["x","y"] as const) {
        const delta=shift.value[axis]-target[axis];
        const slope=velocity[axis]+11*delta;
        const decay=Math.exp(-11*dt);
        shift.value[axis]=target[axis]+(delta+slope*dt)*decay;
        velocity[axis]=(velocity[axis]-11*slope*dt)*decay;
      }
    }
    const p=T.MathUtils.clamp(travel.value,0,4);
    const chapter=Math.min(3,Math.floor(p));
    if (current!==Math.round(p)) { current=Math.round(p); report(current); }
    const weight=smooth(p,chapter,chapter+1);
    light.value.lerpVectors(palette[chapter],palette[chapter+1],weight);
    const t=clock.value;
    const a=aspect.value;
    const z=10-p*5;
    const swing=Math.sin(p*Math.PI)*.48;
    camera.position.set(shift.value.x*.45+Math.sin(t*.28)*.11+swing,shift.value.y*.28+.075*Math.sin(t*.39),z+.13*Math.sin(t*.31));
    camera.lookAt(0,0,z-11);
    camera.rotation.z=.012*Math.sin(t*.21)+swing*.045;
    positionScreens(p, a, t, z);
    const dissolve=smooth(p,1.14,1.94);
    scatter.value=dissolve;
    vectors.material.uniforms.intensity.value=smooth(p,1,1.42)*(1-smooth(p,2.45,3));
    vectors.visible=vectors.material.uniforms.intensity.value>.001;
    vectors.scale.x=Math.min(1,a/1.74);
    vectors.position.z=z-10;
    vectors.rotation.y=dissolve*(.2*Math.sin(t*.27)+(p-2)*.54);
    air.position.z=z-10;
    air.rotation.y=.035*Math.sin(t*.1);
    renderer.render(scene,camera);
    if (!canvas.hasAttribute("data-painted")) canvas.setAttribute("data-painted","");
    if(!paused) schedule();
  }

  // p advances one unit per chapter. Keep all poses reversible on scroll.
  function positionScreens(p:number, a:number, t:number, z:number) {
    const narrow=a<1;
    const split=smooth(p,0,.96);
    const assemble=smooth(p,2.24,3);
    const finish=smooth(p,3.05,4);
    const showSamples=smooth(p,.37,.8)*(1-smooth(p,1.1,1.58));
    media(!paused && p<.85 && !document.hidden);

    panels.forEach(({face,mirror,strength,reveal},i)=>{
      const sample=i>=gallery.length;
      const n=i-gallery.length-2;
      const side=i%2===0?-1:1;
      let [x,y,d,width,turn] = gallery[i] ?? [n*.19,-.125,10,.3,-n*.13];
      if(sample) {
        strength.value=showSamples;
        const spread=smooth(p,.44,.98);
        d=10+Math.abs(n)*.5+(1-spread)*5;
        x=n*.185*spread;
        y=-.12+.018*n;
        width=Math.min(.32,a*.167);
        if(narrow) {
          x=n*.108*spread;
          y=-.12-n*.074;
          width=a*.49;
          d+=n*.48;
        }
      } else {
        if(narrow) {
          x=side*(i<2?.30:.32);
          y=i<2 ? .30-(i*.035) : -.292+((i%3)-1)*.044;
          width=a*(i<2?.52:.36);
          if (i>3) width=0;
        }
        const near=i<2;
        if (!narrow && a<1.52) width*=a/1.52;
        // The near screens hold their world-space width while the camera
        // advances. Widen the corridor as the eclipse takes center stage.
        const distance = d;
        d -= split * (near ? 4 : 3);
        const perspective = distance / d;
        x *= perspective;
        y *= perspective;
        width *= perspective;
        if (!near) x *= 1 + .35 * split;
        const match=i===6;
        const queryX=match?0:side*.468;
        x=mix(x,queryX,assemble);
        y=mix(y,match?-.135:(i%3-1)*.18,assemble);
        d=mix(d,match?8:23+i,assemble);
        turn=mix(turn,match?-.04:side*-.7,assemble);
        width=mix(width, match?Math.min(.66,a*.81):Math.min(.23,a*.23),assemble);
        const row = Math.floor(i/2) - 1;
        x=mix(x,side*(.39+.025*row),finish);
        y=mix(y,row*.255 + side*.034,finish);
        width=mix(width,Math.min(.31,a*.29),finish);
        d=mix(d,8+i,finish);
        strength.value=(1-split)*(near?1:i<6?.75:.46)+assemble*mix(match?1:.24,.62,finish);
        if (i>=6) strength.value*=1-finish;
        if (narrow && i>3 && !match) strength.value=0;
        if (narrow && match) strength.value=assemble*(1-finish);
        if (i===7) {
          // Carry the moving transit screen into the fan of extracted samples.
          const focus=smooth(p,0,.52);
          x=mix(x,0,focus);
          y=mix(y,-.12,focus);
          d=mix(d,12,focus);
          width=mix(width,Math.min(.34,a*.6),focus);
          turn*=1-focus;
          strength.value=(.58+focus*.42)*(1-smooth(p,.45,.71));
          if(narrow) strength.value*=smooth(p,.15,.43);
        }
        if(i===8) strength.value*=1-smooth(p,.4,.8);
      }
      const entrance = reveal(t, paused);
      strength.value *= entrance;
      face.visible=strength.value>.005 && width>0;
      mirror.visible=false;
      if(!face.visible) return;
      const planeWidth=width*d*1.25*mix(.965,1,entrance);
      face.position.set(x*d*a,y*d+.036*Math.sin(t*.48+i*2),z-d);
      face.rotation.set(.02*Math.sin(t*.3+i),turn,.015*Math.sin(t*.24+i));
      face.scale.set(planeWidth,planeWidth*9/16,1);
      if (!narrow && quality>.8 && (y<-.07 || i<2)) {
        mirror.visible=true;
        mirror.position.copy(face.position);
        mirror.position.y=-.39*d-Math.abs(face.position.y+.015*d);
        if(y<0) mirror.position.y=face.position.y-planeWidth*.48;
        mirror.rotation.set(0,turn,-face.rotation.z);
        mirror.scale.set(planeWidth,planeWidth*.36,1);
      }
    });
  }

  gsap.registerPlugin(ScrollTrigger);
  root.setAttribute("data-live","");
  const track=gsap.to(travel,{value:4,ease:"none",onUpdate:schedule,scrollTrigger:{
    trigger:root,start:"top top",end:"bottom bottom",scrub:true,
  }});
  const reveals = Array.from(root.querySelectorAll(".chapter:not(.intro) .copy")).map(copy =>
    gsap.from(copy, {
      yPercent: 14, rotateX: -14, transformPerspective: 850, ease: "power2.out",
      scrollTrigger: {trigger:copy.parentElement, start:"top 85%", end:"top 12%", scrub:true}
    })
  );
  // Clear the sightline before the outgoing title crosses the fixed navigation.
  // The two high-set titles reach the masthead earlier than the centered ones.
  const exits = Array.from(root.querySelectorAll(".chapter:not(:last-child) .copy")).map(copy =>
    gsap.to(copy, {
      autoAlpha: 0, scale: .93, ease: "power1.inOut",
      scrollTrigger: {
        trigger:copy.parentElement, start:"top top", scrub:true,
        end:copy.closest("#frames, #query") ? "top -21%" : "top -39%"
      }
    })
  );
  const observer=new ResizeObserver(resize);
  observer.observe(host);
  function move(event:PointerEvent) {
    if(event.pointerType==="mouse") target.set(event.clientX/innerWidth*2-1,1-event.clientY/innerHeight*2);
  }
  function visibility() {
    previous=0;
    if(document.hidden){ cancelAnimationFrame(frame); frame=0; media(false); }
    else schedule();
  }
  canvas.addEventListener("webglcontextlost",lost);
  document.addEventListener("visibilitychange",visibility);
  window.addEventListener("pointermove",move);
  resize();
  return {
    pause(value:boolean) { paused=value; previous=0; schedule(); },
    dispose() {
      disposed=true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      track.scrollTrigger?.kill();
      track.kill();
      for (const reveal of [...exits, ...reveals]) {
        reveal.scrollTrigger?.kill();
        reveal.revert();
      }
      document.removeEventListener("visibilitychange",visibility);
      window.removeEventListener("pointermove",move);
      canvas.removeEventListener("webglcontextlost",lost);
      for (const clip of clips) {
        clip.onplaying = null;
        clip.pause();
        clip.removeAttribute("src");
        clip.load();
      }
      textures.forEach(texture=>texture.dispose());
      for(const mesh of scene.children) {
        if(mesh instanceof T.Mesh || mesh instanceof T.Points) mesh.material.dispose();
      }
      geometry.dispose();
      vectors.geometry.dispose();
      air.geometry.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
