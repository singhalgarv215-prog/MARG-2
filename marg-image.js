/* MARG image generation client. One request at a time, checked before and after the network call.
 * It never stores the prompt or the picture: the result is handed back once and the caller decides whether to
 * use it in this chat or save it. Nothing here claims a picture is accurate. */
(function(root,factory){
  var api=factory(root||{});
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root)root.MargImage=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(root){
  'use strict';
  var LIMITS={promptChars:600,imageBytes:3*1024*1024,aspects:['1:1','4:5','9:16','16:9'],timeoutMs:60000,perDay:5};
  var NOTE='AI pictures can contain wrong details. Check before you use one.';
  var LABEL='AI-generated';
  function result(ok,code,message,extra){return Object.assign({ok:ok,code:code,message:message},extra||{});}
  function canvasApi(options){return options&&options.canvas||root.MargCanvas||null;}
  function b64ToBytes(value){
    var s=String(value==null?'':value).replace(/\s+/g,'');
    if(!s||s.length%4===1||/[^A-Za-z0-9+\/=]/.test(s)||s.length>Math.ceil(LIMITS.imageBytes*4/3)+8)return null;
    try{if(typeof Buffer!=='undefined')return new Uint8Array(Buffer.from(s,'base64'));var bin=root.atob(s),out=new Uint8Array(bin.length);for(var i=0;i<bin.length;i++)out[i]=bin.charCodeAt(i);return out;}catch(_e){return null;}
  }
  function createImageClient(options){
    options=options||{};
    var busy=false;
    function check(prompt,aspect){
      var text=typeof prompt==='string'?prompt.trim():'';
      if(!text)return result(false,'empty_prompt','Describe the picture you want.');
      if(text.length>LIMITS.promptChars)return result(false,'prompt_too_long','Keep the description to '+LIMITS.promptChars+' characters or fewer.');
      if(LIMITS.aspects.indexOf(aspect)===-1)return result(false,'bad_aspect','Choose a picture shape: '+LIMITS.aspects.join(', ')+'.');
      var canvas=canvasApi(options),problem=canvas&&typeof canvas.imagePromptProblem==='function'?canvas.imagePromptProblem(text):null;
      if(problem)return result(false,problem.code,'This description was not sent because '+problem.detail+'.');
      return result(true,'ok','');
    }
    async function generate(input){
      input=input||{};
      var checked=check(input.prompt,input.aspect);if(!checked.ok)return checked;
      if(busy)return result(false,'busy','A picture is already being made. Wait for it to finish.');
      if(typeof options.fetch!=='function'||!options.endpoint)return result(false,'not_available','Picture making is not available here yet.');
      busy=true;
      var controller=typeof AbortController==='function'?new AbortController():null,timer=null,timedOut=false;
      try{
        var headers=Object.assign({'Content-Type':'application/json'},typeof options.getAuthHeaders==='function'?options.getAuthHeaders()||{}:{});
        var body={prompt:String(input.prompt).trim(),aspect:input.aspect};if(typeof input.conversationId==='string'&&input.conversationId)body.conversationId=input.conversationId.slice(0,80);
        var timeoutMs=Number(options.timeoutMs)>0?Number(options.timeoutMs):LIMITS.timeoutMs;
        var timeout=new Promise(function(_resolve,reject){timer=(options.setTimeout||setTimeout)(function(){timedOut=true;if(controller)controller.abort();reject(new Error('timeout'));},timeoutMs);});
        var response=await Promise.race([options.fetch(options.endpoint,{method:'POST',headers:headers,body:JSON.stringify(body),signal:controller?controller.signal:undefined}),timeout]);
        var data=null;try{data=await Promise.race([response.json(),timeout]);}catch(_e){data=null;}
        if(!response.ok){
          var code=data&&typeof data.code==='string'?data.code:'';
          if(code==='image_daily_limit')return result(false,'daily_limit','You have used today’s '+LIMITS.perDay+' pictures. They come back tomorrow.',{remaining:0,resetsAt:data&&typeof data.resets_at==='string'?data.resets_at:''});
          if(code==='sign_in_required'||response.status===401)return result(false,'sign_in_required',response.status===401?'Your sign-in is no longer valid. Sign in again to make pictures.':'Sign in to make pictures.');
          if(code==='adult_confirmation_required')return result(false,'adult_required','Confirm that you are 18 or older, then press the button again.');
          if(code==='image_blocked'||data&&data.safety&&data.safety.blocked===true){var left=data&&Number.isInteger(data.remaining)&&data.remaining>=0&&data.remaining<=LIMITS.perDay?data.remaining:null;return result(false,'blocked','The picture service would not make this picture. Try describing something different. This try counted toward today’s '+LIMITS.perDay+' pictures'+(left===null?'':' ('+left+' left)')+'. Nothing was saved.',{reason:data&&data.safety&&typeof data.safety.reason==='string'?data.safety.reason.slice(0,120):'',remaining:left});}
          if(code==='image_capacity')return result(false,'capacity','Marg has made all the pictures it can for today. Try again tomorrow. Nothing was counted against you.');
          if(code==='image_quota_unavailable')return result(false,'quota_unavailable','Marg could not check your daily picture limit right now, so no picture was made. Try again later.');
          if(response.status===422)return result(false,'prompt_refused','This description was not accepted, so nothing was made and nothing was counted. Try describing something different.');
          if(code==='image_paused')return result(false,'paused','Picture making is paused right now. Try again later.');
          if(code==='image_not_configured')return result(false,'unavailable','Picture making is not switched on right now.');
          if(response.status===429)return result(false,'busy','Marg is getting too many requests right now. Wait a minute and try again. Nothing was counted.');
          if(response.status===503)return result(false,'try_later','Marg could not check your sign-in or limits right now. Try again in a moment. Nothing was counted.');
          if(code==='image_provider_error'||code==='image_timeout'||code==='image_bad_output'){
            /* the Worker knows whether this try counted toward the day's pictures; show its own words and count, never a guess */
            var said=data&&typeof data.message==='string'&&data.message.length>0&&data.message.length<=300?data.message:'';
            var left2=data&&Number.isInteger(data.remaining)&&data.remaining>=0&&data.remaining<=LIMITS.perDay?data.remaining:null;
            if(said)return result(false,'failed',said+' Nothing was saved.',{remaining:left2});
          }
          return result(false,'failed','The picture could not be made. It was not counted if the service failed. Nothing was saved.');
        }
        if(!data||typeof data!=='object'||data.ok!==true)return result(false,'bad_response','The picture service gave an answer Marg could not check, so it was not used.');
        if(data.safety&&data.safety.blocked===true)return result(false,'blocked','The picture service would not make this picture. Nothing was saved.');
        if(data.mime!=='image/png'&&data.mime!=='image/jpeg')return result(false,'bad_response','The picture was not a PNG or JPEG, so it was not used.');
        var bytes=b64ToBytes(data.data),canvas2=canvasApi(options),info=bytes&&canvas2&&typeof canvas2._imageInfo==='function'?canvas2._imageInfo(bytes):null;
        if(!bytes||bytes.length>LIMITS.imageBytes)return result(false,'bad_response','The picture was missing, damaged or larger than '+Math.floor(LIMITS.imageBytes/1048576)+' MB, so it was not used.');
        if(!info||info.mime!==data.mime)return result(false,'bad_response','The picture was not a complete '+(data.mime==='image/png'?'PNG':'JPEG')+', so it was not used.');
        var remaining=Number.isInteger(data.remaining)&&data.remaining>=0&&data.remaining<=LIMITS.perDay?data.remaining:null;
        return {ok:true,code:'ok',message:'',label:LABEL,note:NOTE,mime:info.mime,bytes:bytes,width:info.width,height:info.height,remaining:remaining,limit:LIMITS.perDay,quotaText:remaining===null?'':remaining+' of '+LIMITS.perDay+' left today',aspect:input.aspect};
      }catch(error){
        if(timedOut||error&&error.message==='timeout')return result(false,'timeout','The picture took too long, so it was cancelled. If Marg had already made it, it may still have counted toward today’s limit. Nothing was saved.');
        return result(false,'network','Marg could not reach the picture service. Nothing was saved.');
      }finally{
        if(timer!=null)(options.clearTimeout||clearTimeout)(timer);
        busy=false;
      }
    }
    /* Makes a picture available to a deck in this chat. It is marked as AI-generated there. */
    function addToChat(conversationId,picture){
      var canvas=canvasApi(options);
      if(!picture||!picture.ok||!(picture.bytes instanceof Uint8Array)||!canvas||typeof canvas.registerPhoto!=='function')return result(false,'not_available','That picture cannot be added to this chat.');
      var made=canvas.registerPhoto(conversationId,{bytes:picture.bytes,origin:'generated'});
      return made.ok?{ok:true,code:'ok',message:'',id:made.id}:made;
    }
    /* Saving is a separate, explicit step the student chooses. */
    async function save(picture){
      if(typeof options.saveToLibrary!=='function')return result(false,'not_available','Saving pictures is not available here.');
      if(!picture||!picture.ok||!(picture.bytes instanceof Uint8Array))return result(false,'nothing_to_save','There is no picture to save.');
      try{var saved=await options.saveToLibrary({bytes:picture.bytes,mime:picture.mime,width:picture.width,height:picture.height,label:LABEL});return saved&&saved.ok===false?result(false,'save_failed','The picture could not be saved.'):result(true,'ok','');}
      catch(_e){return result(false,'save_failed','The picture could not be saved.');}
    }
    return{check:check,generate:generate,addToChat:addToChat,save:save,isBusy:function(){return busy;}};
  }
  /* Adds the sign-in, client and adult-confirmation headers a Worker call needs. The picture client itself stays
     header-agnostic; this wrapper is the only place the three headers are set for /image. */
  function createWorkerFetch(deps){
    deps=deps||{};
    return async function(url,init){
      var headers=Object.assign({},init&&init.headers||{});
      var token=typeof deps.getToken==='function'?deps.getToken():'';if(token)headers.Authorization='Bearer '+token;
      var clientId=typeof deps.getClientId==='function'?deps.getClientId():'';if(clientId)headers['X-Marg-Client-Id']=String(clientId).slice(0,120);
      var adult=typeof deps.getAdult==='function'?await deps.getAdult():'';if(adult)headers['X-Marg-Adult-Confirmed']=String(adult);
      return deps.fetch(url,Object.assign({},init,{headers:headers}));
    };
  }
  /* The in-chat "Make picture" control. It draws into a slot under an image-brief card: progress, then the picture
     (labelled AI-generated, with the accuracy note and what is left today) or a plain reason it failed. Nothing is
     saved unless the student presses a button. All text is set with textContent, never as HTML. */
  function createPictureMaker(options){
    options=options||{};
    var doc=options.document||root.document,urls=[];/* [{slot,url}]: each picture's link belongs to its own slot */
    function el(tag,className,text){var n=doc.createElement(tag);if(className)n.className=className;if(text!=null)n.textContent=text;return n;}
    function clear(slot){slot.textContent='';urls=urls.filter(function(entry){if(entry.slot!==slot)return true;try{if(typeof options.revokeUrl==='function')options.revokeUrl(entry.url);}catch(_e){}return false;});}
    function say(slot,text,kind){clear(slot);var p=el('p','marg-picture-status',text);p.setAttribute('role',kind==='error'?'alert':'status');slot.appendChild(p);return p;}
    function button(label,aria,handler){var b=el('button','marg-picture-action',label);b.setAttribute('type','button');b.setAttribute('aria-label',aria||label);b.addEventListener('click',handler);return b;}
    async function make(args){
      args=args||{};var slot=args.slot,trigger=args.button;
      if(!slot||!doc)return result(false,'not_available','Picture making is not available here.');
      var client=options.client;if(!client)return result(false,'not_available','Picture making is not available here.');
      if(typeof options.preflight==='function'){var gate=options.preflight();if(gate&&gate.ok===false){say(slot,gate.message||'Picture making is not available right now.','error');return result(false,gate.code||'not_available',gate.message||'');}}
      if(trigger)trigger.disabled=true;
      say(slot,'Making your picture. This can take up to '+Math.round(LIMITS.timeoutMs/1000)+' seconds and uses one of your '+LIMITS.perDay+' pictures a day.','status');
      var made;
      try{made=await client.generate({prompt:args.prompt,aspect:args.aspect,conversationId:args.conversationId});}
      catch(_e){made=result(false,'network','Marg could not reach the picture service. Nothing was saved.');}
      finally{if(trigger)trigger.disabled=false;}
      if(!made||!made.ok){say(slot,made&&made.message||'The picture could not be made. Nothing was saved.','error');return made||result(false,'failed','');}
      draw(slot,made,args);
      var key=keyFor(slot);
      if(key&&options.store){try{await options.store.put(key,{mime:made.mime,bytes:made.bytes,width:made.width,height:made.height,alt:String(args.alt||''),at:Date.now()});}catch(_e){}}
      return result(true,'ok','');
    }
    function keyFor(slot){try{return typeof options.slotKey==='function'?options.slotKey(slot)||'':'';}catch(_e){return'';}}
    /* A picture made earlier on this device is drawn again, without using another of the day's pictures. */
    async function restore(slots){
      for(var i=0;i<slots.length;i++){
        var slot=slots[i],key=keyFor(slot);
        if(!key||!options.store)continue;
        try{var saved=await options.store.get(key);if(saved&&!(slot.childNodes||slot.children).length)draw(slot,Object.assign({ok:true,quotaText:''},saved),{slot:slot,alt:saved.alt,conversationId:key.split('|')[1]});}catch(_e){}
      }
    }
    function draw(slot,made,args){
      var client=options.client;
      clear(slot);
      var url=typeof options.makeUrl==='function'?options.makeUrl(made.bytes,made.mime):'';
      if(url)urls.push({slot:slot,url:url});
      var fig=el('figure','marg-picture');
      if(url){var img=el('img','marg-picture-img');img.setAttribute('src',url);img.setAttribute('alt',(LABEL+': '+String(args.alt||'a picture made from your description')).slice(0,200));img.setAttribute('width',String(made.width));img.setAttribute('height',String(made.height));fig.appendChild(img);}
      var cap=el('figcaption','marg-picture-caption');
      cap.appendChild(el('strong','marg-picture-label',LABEL));
      cap.appendChild(el('span','marg-picture-note',' '+NOTE));
      if(made.quotaText)cap.appendChild(el('span','marg-picture-quota',' '+made.quotaText+'.'));
      fig.appendChild(cap);
      var bar=el('div','marg-picture-actions');
      var ext=made.mime==='image/png'?'png':'jpg',addedNote=null;
      bar.appendChild(button('Download','Download this picture',function(){if(typeof options.download==='function')options.download(url,'marg-picture.'+ext);}));
      bar.appendChild(button('Use in a deck','Use this picture in a deck in this chat',function(){
        var added=client.addToChat(args.conversationId||'general',made);
        if(addedNote&&addedNote.parentNode)addedNote.textContent=added&&added.ok?'Added to this chat as an AI-generated picture. Ask Marg to put it on a slide.':(added&&added.message)||'That picture could not be added to this chat.';
        else{addedNote=el('p','marg-picture-status',added&&added.ok?'Added to this chat as an AI-generated picture. Ask Marg to put it on a slide.':(added&&added.message)||'That picture could not be added to this chat.');addedNote.setAttribute('role','status');fig.appendChild(addedNote);}
      }));
      fig.appendChild(bar);
      slot.appendChild(fig);
    }
    return{make:make,restore:restore,clear:function(slot){if(slot)clear(slot);}};
  }
  /* Made pictures kept on this device only, newest thirty. */
  function createPictureStore(idb){
    if(!idb)return null;
    function run(mode,work){return new Promise(function(resolve,reject){
      var open=idb.open('marg-pictures',1);
      open.onupgradeneeded=function(){open.result.createObjectStore('pictures');};
      open.onerror=function(){reject(open.error);};
      open.onsuccess=function(){var db=open.result,tx=db.transaction('pictures',mode),request=work(tx.objectStore('pictures'));tx.oncomplete=function(){db.close();resolve(request&&request.result);};tx.onerror=function(){db.close();reject(tx.error);};};
    });}
    return{
      get:function(key){return run('readonly',function(store){return store.get(key);});},
      put:function(key,value){return run('readwrite',function(store){store.put(value,key);var keys=store.getAllKeys(),values=store.getAll();values.onsuccess=function(){var all=keys.result.map(function(k,i){return[k,values.result[i].at||0];}).sort(function(x,y){return y[1]-x[1];});all.slice(30).forEach(function(old){store.delete(old[0]);});};return null;});}
    };
  }
  return{createPictureStore:createPictureStore,LIMITS:LIMITS,LABEL:LABEL,NOTE:NOTE,createImageClient:createImageClient,createWorkerFetch:createWorkerFetch,createPictureMaker:createPictureMaker};
});
