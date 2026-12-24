// Stable geometry keeps a given result the same size on every rerender.
import rough from "roughjs";
const branded=document.documentElement.dataset.palette==="nebius";
const ink=branded?"#052B42":"#162b48", cobalt=branded?"#3277FF":"#115de5";
const palette=branded?{"#e7f1ff":"#CDF0FD","#deedff":"#CDF0FD","#ecf4ff":"#CDF0FD","#dbeeff":"#CDF0FD","#d3e8ff":"#CDF0FD","#ffe978":"#3277FF","#d0e6ff":"#CDF0FD"}:{};
const ns="http://www.w3.org/2000/svg";
const cache=new Map();
function canvas(width,height){
  const s=document.createElementNS(ns,"svg");
  s.setAttribute("viewBox",`0 0 ${width} ${height}`);
  s.setAttribute("aria-hidden","true");
  s.setAttribute("fill","none");
  s.setAttribute("stroke-linecap","round");
  s.setAttribute("stroke-linejoin","round");
  return [s,rough.svg(s)];
}
export function strokeBar(value,lead=false,seed=1){
  const key=`${value}/${lead}/${seed}`;
  if(cache.has(key)) return cache.get(key);
  const [s,r]=canvas(304,26);
  s.setAttribute("preserveAspectRatio","none");
  s.setAttribute("class","handbar");
  const w=Math.max(0,Math.min(value,100))*3;
  const line={stroke:branded?"rgba(5,43,66,.15)":"#c9d4e3", roughness:.34,strokeWidth:1,disableMultiStroke:true,seed};
  s.append(r.line(2,13,302,13,line),r.line(302,8,302,18,line));
  if(w>0){
    // The end of the ink outline is anchored to the unrounded score.
    const opt={seed:seed+301,roughness:.56,bowing:.65,strokeWidth:1.35,stroke:ink,preserveVertices:true};
    const fill=branded?(lead?cobalt:"#CDF0FD"):(lead?"#286cf6":"#d8eaff");
    s.append(r.rectangle(2,4,w,18,{...opt,fill,fillStyle:"solid",stroke:"none"}));
    s.append(r.rectangle(2,4,w,18,{...opt,fill:branded?(lead?"#CDF0FD":cobalt):(lead?"#9ac9ff":"#5596f6"),fillStyle:"hachure",hachureAngle:-43,hachureGap:lead?4.5:6.5,fillWeight:1.16,disableMultiStrokeFill:true}));
  }
  const result=s.outerHTML;
  cache.set(key,result);
  return result;
}
export const crown=`<svg class="sketch-crown" aria-hidden="true" viewBox="0 0 36 30" fill="none" stroke="${ink}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><g transform="rotate(-10 18 15)"><path fill="${branded?"#E0FF4F":"#ffe471"}" d="M7 21 3 6l10 7L17 3l6 10L33 6l-4 15Q16 20 7 21Z"/><path d="M8 26q10-2 19-.5"/></g></svg>`;
export function picture(i){
  const [svg,r]=canvas(112,88);
  svg.setAttribute("class","guide-pic");
  let id=200+(i*100);
  function path(d,fill="none",stroke=ink,sw=1.9){
    svg.append(r.path(d,{stroke,strokeWidth:sw,fill:palette[fill]||fill,fillStyle:"solid",roughness:.62,bowing:.64,seed:id++,disableMultiStroke:true,preserveVertices:true}));
  }
  function line(x,y,x1,y1,c=ink,w=1.65){svg.append(r.line(x,y,x1,y1,{roughness:.6,stroke:c,strokeWidth:w,seed:id++,disableMultiStroke:true}))}
  if(i===0){
    // A paper shortlist, one more card just peeking out.
    path("M24 20 L88 10 L96 69 L31 77Z","#e7f1ff");
    path("M16 10 L86 15 L81 78 L11 72Z","white");
    for(const y of [21,47]){
      path(`M25 ${y} l15 1 -1 15 -15 -1 Z`,"#deedff");
      path(`M24 ${y+6} l8 7 13 -17`,"none",cobalt,3.2);
      line(51,y+5,75,y+7);line(51,y+12,67,y+13,ink,1.25);
    }
    line(95,24,100,14,cobalt,2);line(98,31,106,29,cobalt,2);
  }else if(i===1){
    path("M34 12 L90 9 L94 71 L39 77Z","#ecf4ff");
    path("M26 7 L68 13 L82 31 L74 82 L16 74Z","white");
    path("M68 13 L66 29 L82 31Z","#dbeeff");
    line(31,22,57,26);line(30,28,47,30);
    line(27,62,60,66);line(26,67,47,70);
    path("M11 33 L72 40 L69 62 L8 55Z","#d3e8ff",cobalt,1.75);
    // Outlined pen lettering stays legible with no font loading.
    path("M22 51 L24 38 Q39 39 33 45 Q31 48 23 46 M41 40 L39 53 Q51 55 51 47 Q51 41 41 40 M57 55 L59 42 L68 43 M58 48 L65 49","none",ink,2.35);
    path("M88 31 L91 39 L99 42 L91 45 L88 54 L85 45 L77 42 L85 39Z","#ffe978",ink,1.4);
  }else{
    path("M12 12 L85 10 L86 67 L13 69Z","white");
    path("M12 12 L85 10 L85 24 L12 26Z","#d0e6ff");
    line(13,40,85,38);line(13,55,85,53);line(35,12,36,68);line(59,12,60,68);
    path("M78 59 L85 53 L105 72 Q107 80 100 81Z",cobalt,ink,1.7);
    svg.append(r.circle(65,42,48,{roughness:.58,strokeWidth:2.7,stroke:cobalt,fill:branded?"#FFFFFF":"#f2f8ff",fillStyle:"solid",seed:412}));
    path("M53 41 L62 51 L77 32","none",ink,3.4);
    line(89,17,94,9,cobalt,2);line(93,24,103,20,cobalt,2);
  }
  return svg.outerHTML;
}
const arrow=`<svg class="guide-arrow" viewBox="0 0 80 34" fill="none" aria-hidden="true" stroke="${cobalt}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 24Q35 0 74 19 M61 6l14 13-19 6"/></svg>`;
export function workflow(){
  return `<div class="field-guide"><ol aria-label="How to choose a model">${[
    ["Shortlist models","Compare scores for your task."],
    ["Test your PDFs","Check key fields against known answers."],
    ["Rank by accuracy","Deploy the best fit or fine-tune on your data."]
  ].map(([heading,copy],i)=>`<li>${picture(i)}<div><b>${i === 1 ? `<a href="#benchmark">${heading} ↗</a>` : heading}</b><span>${copy}</span></div></li>`).join("")}</ol>${arrow}${arrow}</div>`;
}
