// All scene colors are authored in display space. Render straight to the canvas.
export const backdrop = {
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = vec4(position.xy * 2., 1., 1.);
    }`,
  fragmentShader: `
    varying vec2 vUv;
    uniform float clock, aspect, travel;
    uniform vec3 light;
    uniform vec2 shift;

    float noise(vec2 p) {
      vec3 p3 = fract(p.xyx * .1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }
    void main() {
      vec2 p = (vUv-.5)*vec2(aspect,1.) - shift*.012;
      float floorY = p.y+.18;
      float shaft = p.x + .47*p.y + .04*sin(clock*.15);
      float haze = exp(-abs(floorY)*8.) * exp(-abs(p.x)*1.6);
      float beams = .48+.23*sin(shaft*9.)+.19*sin(shaft*17.+.4)+.06*sin(shaft*60.);
      vec3 col = vec3(.018,.036,.065);
      col += light*(.16*beams*exp(-abs(shaft)*1.9) + haze*.21);
      col += vec3(.04,.10,.16)*exp(-length((p-vec2(-.16,.37))*vec2(2.,4.)));
      if(floorY < 0.) {
        float depth = -.09 / floorY;
        vec2 plane = vec2(p.x*depth*3.,depth+travel);
        float grain = noise(floor(plane*vec2(65.,500.)));
        col *= .52 + .45*exp(floorY*28.);
        col += light*grain*.08*exp(-abs(p.x)*4.);
        col += light*.03*exp(-abs(fract(plane.x+.5)-.5)*84.);
      }
      col *= 1.-.60*smoothstep(.25,.64,length((vUv-.5)*vec2(.82,1.18)));
      col += (noise(gl_FragCoord.xy)-.5)*.019;
      gl_FragColor = vec4(col,1.);
    }`
};

export const projection = {
  vertexShader: `
    varying vec2 vUv;
    void main(){
      vUv=uv;
      gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
    }`,
  fragmentShader: `
    varying vec2 vUv;
    uniform sampler2D picture;
    uniform float reflection, intensity, clock, crop;
    uniform vec3 spill;
    void main() {
      vec2 pos = (vUv-.5)*1.25;
      // Filter the silhouette and rim in framebuffer pixels, even in perspective.
      vec2 edge = .5-abs(pos);
      vec2 pixels = edge/max(fwidth(pos),vec2(.000001));
      float distancePx = min(pixels.x,pixels.y);
      float coverage = smoothstep(-.9,.9,distancePx);
      float rim = 1.-smoothstep(0.,1.65,abs(distancePx));
      float dist = abs(min(edge.x*1.77,edge.y));
      float halo = .21*exp(-dist*32.)*(1.-smoothstep(.06,.12,dist));
      float light = mix(halo,.60,rim);

      vec2 st = pos*vec2(1.,crop)+.5;
      if(reflection>.5) {
        st.y=1.-st.y;
        st.x+=.007*sin(340.*st.y+clock)*sin(65.*st.y)+.004*sin(st.y*870.);
      }
      vec3 photo = texture2D(picture,st).rgb + .045*spill*pow(1.-vUv.x,3.);
      // Composite light over the antialiased photo, then return straight alpha.
      float opacity = mix(coverage,1.,light);
      vec3 col = mix(photo*coverage,spill,light)/max(opacity,.00001);
      float alpha = intensity*opacity;
      if(reflection>.5) alpha*=.24*pow(vUv.y,2.);
      gl_FragColor=vec4(col,alpha);
    }`
};

export const dust = {
  vertexShader: `
    attribute vec3 cluster;
    attribute float seed;
    varying float glow;
    uniform float clock, scatter, ratio;
    void main(){
      vec3 pos = mix(position, cluster, scatter);
      float arc = sin(scatter*3.141593);
      pos.x += arc*.72*sin(seed*36.+clock*.14);
      pos.z += arc*1.4*cos(seed*26.);
      pos.y+=.065*sin(seed*71.+clock*.4);
      pos.x+=.10*cos(seed*34.+clock*.27);
      vec4 view=modelViewMatrix*vec4(pos,1.);
      gl_Position=projectionMatrix*view;
      gl_PointSize=clamp((1.6+seed*2.2)*ratio*9./-view.z,1.,6.);
      glow=.56+.42*sin(seed*85.+clock*.75);
    }`,
  fragmentShader: `
    varying float glow;
    uniform vec3 light;
    uniform float intensity;
    void main(){
      float radial=length(gl_PointCoord-.5)*2.;
      gl_FragColor=vec4(light+.15,(1.-smoothstep(.05,1.,radial))*glow*intensity);
    }`
};
