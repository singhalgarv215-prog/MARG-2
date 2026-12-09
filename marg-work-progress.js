/* MARG work progress: what the student sees while Marg is preparing a reply.
 * The checklist is driven by the real stages of the reply path (the caller reports each stage when it actually
 * starts), and the time shown comes from the clock. Nothing here is a scripted animation pretending to be work.
 * Also holds the pure maths for revealing a finished, already-checked answer smoothly. General: no exam vocabulary. */
(function(root){
  'use strict';
  var REVEAL_MIN_CHARS=60, REVEAL_CPS=220, REVEAL_MIN_MS=250, REVEAL_MAX_MS=2200;

  function buildSteps(options){
    options=options||{};
    if(options.single)return[{id:'write',label:'Working on your answer'}];
    return[
      {id:'understand',label:options.hasImage?'Reading your photo':'Reading your message'},
      {id:'context',label:'Looking at your saved context and files'},
      {id:'write',label:options.webGrounded?'Checking sources and writing your answer':'Writing your answer'},
      {id:'check',label:'Checking the answer before showing it'}
    ];
  }

  function formatElapsed(ms){
    var n=Number(ms);if(!isFinite(n)||n<0)n=0;
    var total=Math.floor(n/1000);
    if(total<60)return total+'s';
    return Math.floor(total/60)+'m '+(total%60)+'s';
  }

  function createTracker(config){
    config=config||{};
    var steps=(config.steps||[]).map(function(step){return{id:String(step.id),label:String(step.label)};});
    var now=typeof config.now==='function'?config.now:function(){return Date.now();};
    var startedAt=now(),stepStartedAt=null,current=-1,finishedAt=null;
    function begin(id){
      if(finishedAt!==null)return false;
      var index=-1;for(var i=0;i<steps.length;i++)if(steps[i].id===id){index=i;break;}
      if(index<0||index<=current)return false;
      current=index;stepStartedAt=now();return true;
    }
    function finish(){if(finishedAt===null){finishedAt=now();current=steps.length;}return true;}
    function snapshot(){
      var clock=finishedAt!==null?finishedAt:now();
      return{
        steps:steps.map(function(step,index){return{id:step.id,label:step.label,state:index<current?'done':index===current?'active':'pending'};}),
        active:current>=0&&current<steps.length?{id:steps[current].id,label:steps[current].label}:null,
        elapsedMs:Math.max(0,clock-startedAt),
        stepElapsedMs:stepStartedAt===null?0:Math.max(0,clock-stepStartedAt)
      };
    }
    return{begin:begin,finish:finish,snapshot:snapshot};
  }

  function revealDurationMs(totalChars){
    var n=Number(totalChars);if(!isFinite(n)||n<REVEAL_MIN_CHARS)return 0;
    return Math.min(REVEAL_MAX_MS,Math.max(REVEAL_MIN_MS,Math.round(n/REVEAL_CPS*1000)));
  }

  function charsVisibleAt(elapsedMs,totalChars,durationMs){
    var total=Math.max(0,Math.floor(Number(totalChars)||0));
    if(!total)return 0;
    var duration=Number(durationMs)||0,elapsed=Number(elapsedMs)||0;
    if(duration<=0||elapsed>=duration)return total;
    if(elapsed<=0)return 0;
    return Math.min(total,Math.floor(total*elapsed/duration));
  }

  var api={createTracker:createTracker,buildSteps:buildSteps,formatElapsed:formatElapsed,revealDurationMs:revealDurationMs,charsVisibleAt:charsVisibleAt};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  root.MargWorkProgress=api;
})(typeof window!=='undefined'?window:globalThis);
