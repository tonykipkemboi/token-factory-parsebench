import "./arena.css";
import { archive } from "./arena-data";
import { createElement, Pause, Play, Maximize, Minimize, StepForward, X, ChevronLeft, ChevronRight, RotateCcw, Columns2 } from "lucide";

const sym = icon => createElement(icon, {width:16, height:16, "aria-hidden":"true"}).outerHTML;
const money = (value, digits=5) => value == null ? "—" :
  value > 0 && value < 10 ** -digits ? "<$" + (10 ** -digits).toFixed(digits) : "$" + value.toFixed(digits);
const pct = v => v == null ? "—" : (100*v).toFixed(2) + "%";
const time = ms => ms == null ? "—" : ms < 1000 ? Math.round(ms)+"ms" : (ms/1000).toFixed(2)+"s";
const sum = (items, get) => items.reduce((n, r) => n + get(r), 0);
const spend = rows => {
  const sent=rows.filter(r=>r.latency_ms!=null);
  return sent.length && sent.every(r=>Number.isFinite(r.estimated_usd))
    ? sum(sent,r=>r.estimated_usd) : null;
};
const id = page => page.id || "doc"+String(page.document).padStart(2,"0")+"-p"+String(page.page).padStart(2,"0");
const short = s => s.replace("insurance-filing-tables","ins").replace("headings","head").replace("strikeout","strike").replace("underline","under").replace("complex-table-headers","headers")
  .replace("fillable-forms","fillable").replace("financial-tables","fin").replace("dense-tables","dense");
const failure = row => row.error ? (row.status ? "HTTP "+row.status : row.finish==="length" ? "limit" :
  row.latency_ms==null ? "render" : "error") : row.status==="truncated" ? "limit" : null;
const median = values => {
  if(!values.length) return null;
  const sorted = [...values].sort((a,b)=>a-b), m = Math.floor(sorted.length/2);
  return sorted.length%2 ? sorted[m] : (sorted[m-1]+sorted[m])/2;
};

export function metrics(rows, overall=null) {
  const cost = spend(rows);
  const perfect = rows.filter(r=>!failure(r) && (r.score===1 || (r.fields && r.matches===r.fields.length))).length;
  const fields = sum(rows,r=>r.fields?.length || 0), matched = sum(rows,r=>r.matches || 0);
  const errors = rows.filter(failure).length;
  const p50 = median(rows.filter(r=>r.latency_ms!=null).map(r=>r.latency_ms));
  const score = overall ?? (fields ? matched/fields : rows.length && rows[0].score!=null ? sum(rows,r=>r.score)/rows.length : null);
  return {cost, score, perfect, errors, p50, fields, matched,
    perField:cost!=null && matched ? cost/matched : null,
    perPage:cost!=null && perfect ? cost/perfect : null};
}

// A replay only schedules presentation of completed results. It has no path to the API.
function timeline(run) {
  const events=[];
  let start=0;
  for (const page of run.pages) {
    // Live runs may have more than four models, launched in successive groups.
    for(let i=0; i<page.rows.length; i+=4) {
      const cohort=page.rows.slice(i,i+4);
      const pending=cohort.map((_,j)=>i+j);
      events.push({at:start, page, pending});
      const arrivals=cohort.map((row,j)=>({at:start+(row.latency_ms ?? 0),page,index:i+j,row}))
        .sort((a,b)=>a.at-b.at);
      events.push(...arrivals);
      start=arrivals.at(-1).at;
    }
  }
  return events;
}

export function setupArena({batch, esc}) {
  const stage=batch.querySelector("#arena"), summary=batch.querySelector("#arena-summary");
  const lifetime=new AbortController();
  let session, raf, timer, pauseResolve, originalFocus, stopAnchor;
  const find = sel => stage.querySelector(sel);
  const listen = (node,event,handler) => node.addEventListener(event,handler,{signal:lifetime.signal});
  function release() {
    pauseResolve?.();
    pauseResolve=null;
  }
  function exitFull() {
    if(document.fullscreenElement===stage) document.exitFullscreen().catch(()=>{});
    stage.classList.remove("theater");
    document.body.classList.remove("arena-lock");
  }
  const gridSize=new ResizeObserver(trimRows);
  function trimRows() {
    for(const box of stage.querySelectorAll(".ar-rows")) {
      const rowHeight=parseFloat(getComputedStyle(box.firstElementChild||box).lineHeight);
      if (!box.clientHeight || !box.firstElementChild || !rowHeight) continue;
      const count=Math.max(1,Math.floor((box.clientHeight+.25)/rowHeight));
      for(const [i,el] of Array.from(box.children).entries()) el.hidden=i<box.children.length-count;
    }
  }
  function close() {
    gridSize.disconnect();
    cancelAnimationFrame(raf);
    clearTimeout(timer);
    release();
    exitFull();
    if(stopAnchor) {
      stopAnchor.replaceWith(find("#live-stop"));
      stopAnchor=null;
    }
    stage.hidden=true;
    stage.replaceChildren();
    summary.hidden=true;
    batch.removeAttribute("data-arena");
    session=null;
  }
  function returnToSetup() {
    close();
    if(location.hash==="#benchmark/replay") history.replaceState(null,"","#benchmark");
    originalFocus?.focus({preventScroll:true});
    batch.scrollIntoView({block:"start"});
  }
  function closeButton() {
    const label=history.state?.fromLeaderboard?"Back to leaderboard":"Back to setup";
    return `<button class="ar-close" aria-label="${label}" title="${label}">${sym(X)}</button>`;
  }
  function leaveReplay() {
    if(history.state?.fromLeaderboard) history.back();
    else returnToSetup();
  }
  function fullscreenUI() {
    if(!session) return;
    const active=document.fullscreenElement===stage || stage.classList.contains("theater");
    find(".ar-full").innerHTML = sym(active?Minimize:Maximize)+"<span>"+(active?"Exit fullscreen":"Fullscreen")+"</span>";
    find(".ar-full").setAttribute("aria-label",active?"Exit fullscreen":"Fullscreen");
  }
  async function fullscreen() {
    if(document.fullscreenElement===stage || stage.classList.contains("theater")) exitFull();
    else {
      try { await stage.requestFullscreen(); }
      catch {
        if(!session) return;
        stage.classList.add("theater");
        document.body.classList.add("arena-lock");
      }
    }
    fullscreenUI();
  }
  listen(document,"fullscreenchange",fullscreenUI);

  function open(run,{recorded=false,stop,onDone}={}) {
    close();
    originalFocus=document.activeElement;
    const study=run===archive, replay=recorded||study;
    const s=session={run,study,replay,graded:study||run.graded,onDone,focus:-1,group:0,
      pageCount:run.pageCount??run.pages.length,paused:false,done:false,lanes:run.models.map(()=>[]),
      pending:new Set(),elapsed:0,rate:study?20:1,pos:0,delay:0};
    batch.dataset.arena="running";
    stage.hidden=false;
    const models=run.models.length;
    const title=study?"Benchmark replay":replay?"Run replay":"Live benchmark";
    stage.innerHTML=`<div class="ar-heading">
      <div><h1 tabindex="-1">${title}</h1><div class="ar-sub">${models} ${models===1?"endpoint":"endpoints"} · ${s.pageCount} ${s.pageCount===1?"page":"pages"}${study?" · Recorded Dec 14, 2026":""}${replay?" · No API calls":""}</div></div>
      <div class="ar-actions">
        ${replay?' <button class="ar-skip">View results</button>':''}
        <button class="ar-full"></button>
        ${study?closeButton():""}
      </div></div>
      <div class="ar-shell">
        <div class="ar-grid" role="group" aria-label="Endpoint comparison"></div>
        <div class="ar-footer">
          <div class="ar-brand"><b>NEBIUS</b> TOKEN FACTORY</div>
          <div class="ar-counter"><b class="${replay?"is-replay":"is-live"}">${replay?"REPLAY":"LIVE"}</b><span class="ar-progress"></span><span class="ar-spent"></span></div>
          <div class="ar-controls">
          ${models>4?`<button data-group="-1" aria-label="Previous models">${sym(ChevronLeft)}</button><span class="ar-range"></span><button data-group="1" aria-label="Next models">${sym(ChevronRight)}</button>`:""}
          <button class="ar-pause"></button>
          ${replay?`<button class="ar-next" aria-label="Next page" title="Next page (N)">${sym(StepForward)}</button>
            <button class="ar-rate" title="Change playback speed" aria-label="Playback speed">${s.rate}×</button>`:""}
          </div>
        </div>
      </div>
      <div class="ar-hints"><span class="ar-tip"></span><span class="ar-keys">${models>1?"1–4 focus &nbsp; Z restore &nbsp; ":""}Space pause</span></div>`;
    if(stop) {
      stopAnchor=document.createComment("stop");
      stop.before(stopAnchor);
      find(".ar-actions").prepend(stop);
      stop.hidden=false;
    }
    find(".ar-full").onclick=fullscreen;
    fullscreenUI();
    if(study) find(".ar-close").onclick=leaveReplay;
    find(".ar-pause").onclick=togglePause;
    if(replay) {
      find(".ar-skip").onclick=finish;
      find(".ar-next").onclick=nextPage;
      find(".ar-rate").onclick=()=>{
        const rates=study?[5,10,20,40,80]:[0.5,1,2,5,10];
        s.rate=rates[(rates.indexOf(s.rate)+1)%rates.length];
        find(".ar-rate").textContent=s.rate+"×";
      };
    }
    for(const b of stage.querySelectorAll("[data-group]")) b.onclick=()=>{
      s.group+=Number(b.dataset.group);
      s.focus=-1;
      layout();
    };
    layout();
    window.scrollTo(0,0);
    find("h1").focus({preventScroll:true});
    return s;
  }
  function layout() {
    const s=session, grid=find(".ar-grid");
    grid.dataset.fields=String(s.graded&&!s.study);
    const indices=s.focus>=0?[s.focus]:s.run.models.map((_,i)=>i).slice(s.group*4,s.group*4+4);
    grid.dataset.cols=indices.length;
    gridSize.observe(grid);
    grid.innerHTML=indices.map(i=>{
      const model=s.run.models[i];
      const label=esc(model.label);
      return `<div role="region" data-i="${i}" class="ar-lane lane-${i%4}" aria-label="${label}">
        <button class="ar-model" ${s.run.models.length===1?"disabled":""} aria-label="${s.focus>=0?"Restore comparison":"Focus "+label}" title="${esc(model.id)}">
          <b>${label}</b>${s.run.models.length===1?"":sym(s.focus>=0?Columns2:Maximize)}
        </button><div class="ar-feed"></div></div>`;
    }).join("");
    for(const b of grid.querySelectorAll("button")) b.onclick=()=>focusModel(Number(b.parentElement.dataset.i));
    if(find(".ar-range")) {
      find(".ar-range").textContent=`${s.group*4+1}–${Math.min(s.group*4+4,s.run.models.length)} / ${s.run.models.length}`;
      find('[data-group="-1"]').disabled=!s.group;
      find('[data-group="1"]').disabled=s.group*4+4>=s.run.models.length;
    }
    paint();
  }
  function focusModel(i) {
    const s=session;
    if(i>=s.run.models.length || s.run.models.length===1) return;
    const old=s.focus;
    s.focus=s.focus===i?-1:i;
    layout();
    find(`[data-i="${s.focus<0?old:s.focus}"] button`)?.focus({preventScroll:true});
  }
  function togglePause() {
    if(!session || session.done) return;
    session.paused=!session.paused;
    if(!session.paused) release();
    paint();
  }
  function nextPage() {
    const s=session;
    if(!s?.replay || s.done) return;
    s.paused=true;
    const current=s.events[s.pos]?.page;
    while(s.events[s.pos]?.page===current && s.pos<s.events.length) {
      s.elapsed=s.events[s.pos].at;
      applyEvent(s,s.events[s.pos++]);
    }
    paint();
    if(s.pos===s.events.length) settle();
  }
  listen(document,"keydown",event=>{
    if(!session || event.altKey||event.metaKey||event.ctrlKey||event.repeat) return;
    const k=event.key.toLowerCase();
    if(k==="escape" && stage.classList.contains("theater")) { exitFull(); fullscreenUI(); return; }
    if(event.target.matches("input,textarea,select")) return;
    if(k===" " && !event.target.closest("button")) togglePause();
    else if(k==="n" && session.replay) nextPage();
    else if(/^[1-4]$/.test(k)) focusModel(session.group*4+Number(k)-1);
    else if(k==="z" && session.focus>=0) focusModel(session.focus);
    else return;
    event.preventDefault();
  });

  function paint() {
    const s=session, {lanes,study,graded,pending,pageCount}=s;
    const completed=Math.min(...lanes.map(l=>l.length));
    const total=spend(lanes.flat());
    find(".ar-progress").textContent=completed+" / "+pageCount+" pages";
    find(".ar-spent").textContent=total==null?"":"Est. "+money(total,4);
    find(".ar-pause").innerHTML=sym(s.paused?Play:Pause)+`<span>${s.paused?"Resume":"Pause"}</span>`;
    find(".ar-pause").setAttribute("aria-label",s.paused?"Resume":"Pause");
    find(".ar-pause").disabled=s.done;
    if(find(".ar-next")) find(".ar-next").disabled=s.done;
    find(".ar-tip").textContent=s.paused&&!s.replay&&pending.size?"Pausing after this page. Sent requests may still be billed.":
      study?"Page scores update as each model finishes. Final scores use ParseBench weights.":
      graded?"A perfect page matches every required field. Costs use reported tokens.":"Add an answer key before a run to measure accuracy.";
    for(const pane of stage.querySelectorAll(".ar-lane")) {
      const i=Number(pane.dataset.i), rows=lanes[i], last=rows.at(-1);
      const m=metrics(rows,study&&rows.length===pageCount?archive.overall[i]:null);
      const noResult=rows.length>0 && m.errors===rows.length;
      const active=pending.has(i);
      const bad=last&&failure(last);
      const state=s.done?(bad || (s.run.incomplete?"Stopped":"Finished")):s.paused&&s.replay?"Paused":
        active?"Running":bad|| (s.paused?"Paused":s.page?"Waiting":"Ready");
      const meter=graded?m.score:rows.length/pageCount;
      const tip=active?short(s.page):rows.length+" / "+pageCount;
      const stat=(key,value,cls="",compact="")=>`<div class="ar-stat ${cls}">${compact?
        `<span class="ar-wide">${key}</span><span class="ar-narrow" title="${key}">${compact}</span>`:
        `<span>${key}</span>`}<b>${value}</b></div>`;
      const header=study?(rows.length===pageCount?"Overall score":"Mean page score"):graded?"Field accuracy":"Progress";
      const current=graded&&noResult?"No result":pct(meter);
      const details=graded?`${study?"":stat("Fields correct",m.matched+"/"+m.fields)}
        ${stat("Perfect pages",m.perfect+"/"+rows.length)}`:stat("Completed",rows.length-m.errors+"/"+rows.length);
      const log=rows.slice(-Math.max(35,Math.ceil(innerHeight/18))).map(r=>{
        const error=failure(r);
        const score=study?r.score:graded?r.matches/r.fields.length:null;
        const result=error||(study?pct(score):graded?r.matches+"/"+r.fields.length:"ok");
        return line(r.slug,esc(result),time(r.latency_ms),money(r.estimated_usd),
          error?"bad":score===1||!graded?"good":study?"accent":"bad");
      });
      if(active) {
        const elapsed=(s.replay?s.elapsed:performance.now())-s.start;
        log.push(line(s.page,"…",`<span class="ar-clock">${time(Math.max(0,elapsed))}</span>`,"—","accent"));
      }
      // Show which checks failed while keeping the user's actual values out of the projection.
      const checks=last?.fields && !last.error ? last.fields.slice(0,4).map(f=>
        `<div class="ar-check"><span title="${esc(f.name)}">${esc(f.name.replaceAll("_"," "))}</span>
          <b class="${f.match?"pass":"miss"}" aria-label="${f.match?"Matched":"Mismatch"}">${f.match?"✓":"×"}</b></div>`).join("") : "";
      pane.querySelector(".ar-feed").innerHTML=`
        <div class="ar-state ${active&&!s.paused?"running":""} ${!active&&bad?"bad":""}"><span>${esc(state)}</span><span>${esc(tip)}</span></div>
        <div class="ar-stats">
          ${stat(header,current,"primary"+(noResult?" bad":""))}
          <div class="ar-meter"><div style="width:${100*(meter||0)}%"></div></div>
          ${details}
          ${stat("p50 latency",noResult?"—":time(m.p50))}
          ${stat("Est. spend",money(m.cost))}
          ${!study&&graded?stat("$/correct field",money(m.perField,6),"accent","$/correct"):""}
          ${graded?stat("$/perfect page",money(m.perPage),"accent","$/perfect"):""}
          ${stat("Failed calls",m.errors,m.errors?"bad":"")}
        </div>
        <div class="ar-log">
          ${line("Page",study?"Score":graded?"Fields":"Status","Time","Est USD","head")}
          <div class="ar-rows">${log.join("")}</div>
          ${graded&&!study?`<div class="ar-checks">${last?.fields?
            `<div class="ar-check"><span>Last page</span><b>${bad||last.matches+"/"+last.fields.length}</b></div>
              ${checks||"No usable answer"}${checks && last.fields.length>4?`<small>+${last.fields.length-4} more fields</small>`:""}` : ""}</div>`:""}
        </div>`;
    }
    trimRows();
    function line(slug,score,latency,cost,cls) {
      return `<div class="ar-row ${cls}"><span title="${esc(slug)}">${esc(short(slug))}</span><b>${score}</b><span>${latency}</span><span>${cost}</span></div>`;
    }
  }
  function applyEvent(s,event) {
    if(event.pending) {
      s.page=id(event.page);
      s.pending=new Set(event.pending);
      s.start=event.at;
    } else {
      s.pending.delete(event.index);
      s.lanes[event.index].push({...event.row,slug:id(event.page)});
    }
  }
  function tick(now) {
    const s=session;
    if(!s||s.done) return;
    if(s.replay && !s.paused) {
      s.elapsed+=Math.max(0,Math.min(250,now-s.prev))*s.rate;
      const before=s.pos;
      while(s.pos<s.events.length && s.events[s.pos].at<=s.elapsed) applyEvent(s,s.events[s.pos++]);
      if(s.pos!==before) paint();
      if(s.pos===s.events.length) {settle();return;}
    }
    s.prev=now;
    if(now-s.delay>=100) {
      for(const clock of stage.querySelectorAll(".ar-clock")) {
        clock.textContent=time(Math.max(0,(s.replay?s.elapsed:now)-s.start));
      }
      s.delay=now;
    }
    raf=requestAnimationFrame(tick);
  }
  function replay(run=archive,onDone) {
    const s=open(run,{recorded:true,onDone});
    s.events=timeline(run);
    s.prev=performance.now();
    raf=requestAnimationFrame(tick);
  }
  function live(run,stop,onDone) {
    const s=open(run,{stop,onDone});
    raf=requestAnimationFrame(tick);
    return {
      beforePage:()=>s.paused ? new Promise(resolve=>{pauseResolve=resolve;}) : Promise.resolve(),
      update({page,pending,stage:phase}) {
        if(session!==s) return;
        if(phase==="rendering") {s.page=id(page);return;}
        if(!s.pending.size && pending.length) s.start=performance.now();
        s.pending=new Set(pending);
        s.lanes=s.run.models.map((_,i)=>run.pages.filter(p=>p.rows[i]).map(p=>({...p.rows[i],slug:id(p)})));
        paint();
      },
      finish(){if(session===s) settle();},
    };
  }
  function settle() {
    const s=session;
    s.done=true;
    s.pending.clear();
    paint();
    timer=setTimeout(finish, matchMedia("(prefers-reduced-motion: reduce)").matches?0:950);
  }
  function finish() {
    if(!session) return;
    const {study,onDone}=session;
    close();
    if(study) showStudy();
    else onDone?.();
  }
  function showStudy() {
    batch.dataset.arena="review";
    summary.hidden=false;
    const list=archive.models.map((m,i)=>({model:m,...metrics(archive.pages.map(p=>p.rows[i]),archive.overall[i])}));
    summary.innerHTML=`<div class="ar-heading">
      <div><h1 tabindex="-1">Replay results</h1><div class="ar-sub">65 pages · 13 ParseBench subsets · Recorded Dec 14, 2026</div></div>
      <div class="ar-actions"><button id="ar-again">${sym(RotateCcw)} Replay</button><button class="black" id="ar-setup">Test your PDFs</button>${history.state?.fromLeaderboard?closeButton():""}</div></div>
      <div class="live-scroll"><table aria-label="Recorded results"><thead><tr><th>Endpoint</th><th>Overall score</th><th>Perfect pages</th><th>p50 latency</th><th>Est. spend</th><th>$/perfect page</th></tr></thead>
      <tbody>${list.map(m=>`<tr><th>${esc(m.model.label)}</th><td>${pct(m.score)}</td><td>${m.perfect}/65</td><td>${time(m.p50)}</td><td>${money(m.cost)}</td><td>${money(m.perPage)}</td></tr>`).join("")}</tbody></table></div>
      <p>Overall scores use <a href="#method">ParseBench weights</a>. A perfect page earned full credit. Median times include network and queueing.</p>
      <div class="ar-heading ar-case"><h2>Inspect a page</h2><select aria-label="Study page">${archive.pages.map((p,i)=>`<option value="${i}">${p.id}</option>`).join("")}</select></div>
      <div class="ar-inspect"></div>
      <p>Open a pair in the Explorer to compare the original outputs. Source PDFs load from Hugging Face.</p>`;
    const pick=summary.querySelector("select");
    pick.value=String(archive.pages.findIndex(p=>p.id==="forms-05"));
    pick.onchange=()=>{
      const page=archive.pages[+pick.value];
      summary.querySelector(".ar-inspect").innerHTML=page.rows.map((r,i)=>{
        const other=archive.models[i===0?2:0];
        const url=`#explore/${page.id}/${archive.models[i].index+2}/${other.index+2}`;
        return `<a href="${url}"><b>${esc(archive.models[i].label)}</b><strong>${failure(r)?"Output limit":pct(r.score)}</strong><span>Compare with ${esc(other.label)}</span></a>`;
      }).join("");
    };
    pick.onchange();
    summary.querySelector("#ar-setup").onclick=returnToSetup;
    summary.querySelector("#ar-again").onclick=()=>replay();
    const back=summary.querySelector(".ar-close");
    if(back) back.onclick=leaveReplay;
    summary.querySelector("h1").focus({preventScroll:true});
    summary.scrollIntoView({block:"nearest"});
  }
  batch.querySelector("#batch-replay").onclick=()=>replay();
  if(location.hash==="#benchmark/replay") replay();
  return {live,replay,release,close,dispose(){close();lifetime.abort();}};
}
