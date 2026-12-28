// Orthographic sample model. Each visible face is drawn in its own local plane.
// Render only when the visitor moves the model or changes the display mode.
(() => {
  const figure = document.querySelector('.bench');
  const canvas = figure.querySelector('canvas'), ctx = canvas.getContext('2d');
  if (!ctx) return;
  figure.hidden = false;
  const button = figure.querySelector('button');
  let angle = 32, wire = false, drag = null, frame;
  const amber = '#e8a33d', dark = '#242321';
  function panel(x, y, w, h, cut, color, edge = '#121211', width = 1) {
    ctx.beginPath();
    for (const [u,v] of [[cut,0],[w-cut,0],[w,cut],[w,h-cut],[w-cut,h],[cut,h],[0,h-cut],[0,cut]]) ctx.lineTo(x+u,y+v);
    ctx.closePath();
    ctx.fillStyle = wire ? '#1b1a18' : color;
    ctx.fill();
    ctx.lineWidth = wire ? .72 : width;
    ctx.strokeStyle = wire ? amber : edge;
    ctx.stroke();
  }
  function bolt(x,y) {
    ctx.fillStyle = '#171717';
    ctx.beginPath(); ctx.arc(x,y,3,0,2*Math.PI); ctx.fill();
    ctx.strokeStyle = '#88847b'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x-1.2,y); ctx.lineTo(x+1.2,y); ctx.stroke();
  }
  function face(top, side) {
    const steel = ctx.createLinearGradient(0,0,172,205);
    steel.addColorStop(0,'#66645d'); steel.addColorStop(.36,'#3e3d39'); steel.addColorStop(1,'#262522');
    const paint = ctx.createLinearGradient(34,16,173,197);
    paint.addColorStop(0,'#ffc35f'); paint.addColorStop(.49,amber); paint.addColorStop(1,'#b56b17');
    panel(0,0,220,220,0,steel);
    panel(8,8,204,204,9,'#181816','#88857b');
    panel(11,11,198,198,9,paint);
    panel(21,22,178,176,10,'#925410','#ffc96b');
    panel(23,25,174,171,10,top ? steel : paint);
    for (const y of top ? [50,69,150,169] : [56,167]) panel(29,y,162,3,1,top ? '#222' : '#c17c24',top ? '#77736c':'#975915',.8);
    if (top || side) {
      panel(43,82,134,56,8,steel,'#161616',2);
      panel(50,89,120,41,5,'#171716','#aaa59a');
      panel(60,93,100,18,4,'#454440','#0e0e0e',2);
      panel(62,94,96,3,1,'#74716a','#777267');
      for (const x of [55,165]) bolt(x,105);
      if (!top && !wire) {
        ctx.fillStyle = dark;
        for(let x=52; x<=166; x+=14) ctx.fillRect(x,148,8,4);
      }
    } else if (!wire) {
      ctx.fillStyle=dark; ctx.font='900 78px Arial,sans-serif'; ctx.fillText('01',65,135);
      ctx.font='700 9px monospace'; ctx.fillText('A R T B E N C H',70,151);
      for(let x=62;x<158;x+=3) ctx.fillRect(x,178,x%5===0?2:1,9);
      for(let x=67;x<150;x+=12) {
        ctx.beginPath(); ctx.moveTo(x,36);ctx.lineTo(x+7,36);ctx.lineTo(x+1,46);ctx.lineTo(x-6,46);ctx.fill();
      }
    }
    // Reinforced corners and two continuous straps.
    for (const x of [34,170]) {
      panel(x-2,0,20,220,0,'#282725');
      panel(x,0,16,220,0,steel,'#77756f',.7);
      for (const y of [15,183]) {
        panel(x-5,y,26,22,3,'#31302d','#141414',2);
        panel(x-2,y+3,20,7,1,'#a9a69b');
        panel(x+2,y+13,12,4,0,'#161616');
      }
    }
    for(let j=0;j<4;j++) {
      ctx.save();ctx.translate(110,110);ctx.rotate(j*Math.PI/2);ctx.translate(-110,-110);
      panel(0,0,32,32,0,'#252422');
      panel(1,1,30,30,4,steel,'#807c72');
      bolt(11,11); bolt(21,21);
      if(!wire) {ctx.fillStyle='#c3bba9';ctx.fillRect(2,2,26,1);}
      ctx.restore();
    }
    if (!wire) {
      let seed=81;
      const random=()=> (seed=seed*16807%2147483647)/2147483647;
      for(let i=0;i<1300;i++){
        ctx.fillStyle=i%2?'#ffeece31':'#17151233';
        ctx.fillRect(random()*217,random()*219,random()*1.9,.65);
      }
    }
  }
  function draw() {
    frame = 0;
    const rad=angle*Math.PI/180, c=Math.cos(rad), s=Math.sin(rad);
    const k=1.23, tilt=.415, up=Math.sqrt(1-tilt*tilt);
    const point=(x,y,z)=>[285+k*(x*c+z*s),228+k*((z*c-x*s)*tilt-y*up)];
    ctx.setTransform(2,0,0,2,0,0);
    ctx.clearRect(0,0,570,455);
    ctx.save();
    ctx.translate(276,352);ctx.scale(1,.36);
    const shade=ctx.createRadialGradient(0,0,3,0,0,224);
    shade.addColorStop(0,'#000e');shade.addColorStop(1,'#0000');
    ctx.fillStyle=shade;ctx.fillRect(-230,-230,460,460);
    ctx.restore();
    ctx.lineWidth=.75;
    for(let n=-6;n<=6;n++) {
      ctx.strokeStyle=n===0?'#e8a33d85':'#ffffff20';
      ctx.beginPath();
      ctx.moveTo(...point(n*32,-110,-190));ctx.lineTo(...point(n*32,-110,190));
      ctx.moveTo(...point(-190,-110,n*32));ctx.lineTo(...point(190,-110,n*32));
      ctx.stroke();
    }
    function plane(origin, u, v, light, top, side) {
      const [a,b]=point(...origin);
      ctx.save();
      ctx.transform(...point(...u).map((val,i)=>(val-[a,b][i])/220),
                    ...point(...v).map((val,i)=>(val-[a,b][i])/220),a,b);
      face(top,side);
      if (!wire) {ctx.fillStyle='rgba(0,0,0,'+light+')';ctx.fillRect(0,0,220,220);}
      ctx.restore();
    }
    const z=c>=0?110:-110, x=s>=0?-110:110;
    if(Math.abs(c)>.0001) plane([-z,110,z],[z,110,z],[-z,-110,z],.24-.17*Math.sin(rad*2),false,false);
    if(Math.abs(s)>.0001) plane([x,110,x],[x,110,-x],[x,-110,x],.24+.17*Math.sin(rad*2),false,true);
    plane([-110,110,-110],[110,110,-110],[-110,110,110],0,true,false);
    canvas.setAttribute('aria-valuenow', Math.floor(angle));
    canvas.setAttribute('aria-valuetext', Math.floor(angle)+' degrees');
  }
  function rotate(value) {
    angle=(value%360+360)%360;
    if(!frame) frame=requestAnimationFrame(draw);
  }
  canvas.onpointerdown=e=>{
    if(!e.isPrimary || e.button!==0) return;
    canvas.setPointerCapture(e.pointerId);
    drag={start:e.clientX,angle};
  };
  canvas.onpointermove=e=>{
    if(drag && canvas.hasPointerCapture(e.pointerId)) rotate(drag.angle+180*(e.clientX-drag.start)/canvas.clientWidth);
  };
  canvas.onlostpointercapture=()=>{drag=null;};
  canvas.onkeydown=e=>{
    const next={ArrowLeft:angle-5,ArrowRight:angle+5,ArrowUp:angle+5,ArrowDown:angle-5,Home:0,End:359};
    if(Object.hasOwn(next,e.key)) {e.preventDefault();rotate(next[e.key]);}
  };
  button.onclick=()=>{
    wire=!wire;
    button.setAttribute('aria-pressed',String(wire));
    draw();
  };
  draw();
})();
