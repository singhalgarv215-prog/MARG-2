/* MARG personal library: the student's own photos and files, for any kind of conversation.
 * Two lists, owner-scoped on every request:
 *   - Files  : uploaded documents that Marg has indexed (knowledge_files in the "user-knowledge" bucket)
 *   - Photos : images the student attached to a chat (question_images in the "question-images" bucket)
 * The module only builds requests; the caller supplies request(), the owner id and the project URL. Row-level
 * security in the database is the real boundary, and every query here also names the owner explicitly. */
(function(root){
  'use strict';
  var FILE_BUCKET='user-knowledge', PHOTO_BUCKET='question-images';
  var PHOTO_MAX_COUNT=500, PHOTO_MAX_TOTAL_BYTES=1024*1024*1024, PHOTO_MAX_BYTES=15728640;
  var LIST_LIMIT=200, SIGN_SECONDS=300;
  var PHOTO_TYPES={'image/png':'png','image/jpeg':'jpg','image/webp':'webp','image/heic':'heic','image/heif':'heif'};

  function safePath(path){return String(path||'').split('/').map(encodeURIComponent).join('/');}
  function safeSegment(value){var cleaned=String(value||'').replace(/[^A-Za-z0-9_-]/g,'_').slice(0,64);return cleaned||'chat';}
  function validId(id){return /^[A-Za-z0-9_-]{1,64}$/.test(String(id||''));}
  function ignoreMissing(error){return error&&Number(error.status)===404;}
  function base64ToBlob(base64,mimeType){
    var text=String(base64||'').replace(/^data:[^,]*,/,'');
    var binary=atob(text),bytes=new Uint8Array(binary.length);
    for(var i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
    return new Blob([bytes],{type:mimeType});
  }

  function createClient(deps){
    deps=deps||{};
    if(typeof deps.request!=='function'||typeof deps.getUserId!=='function')throw new Error('library dependencies required');
    var baseUrl=String(deps.baseUrl||'').replace(/\/+$/,'');
    function owner(){return String(deps.getUserId()||'');}
    function newId(){return typeof deps.newId==='function'?deps.newId():root.crypto.randomUUID();}
    function enc(value){return encodeURIComponent(value);}

    async function listFiles(){
      var uid=owner();if(!uid)return[];
      var rows=await deps.request('/rest/v1/knowledge_files?select=id,display_name,mime_type,byte_size,processing_status,created_at&user_id=eq.'+enc(uid)+'&order=created_at.desc&limit='+LIST_LIMIT);
      return(Array.isArray(rows)?rows:[]).map(function(row){return{id:row.id,name:row.display_name,mimeType:row.mime_type,byteSize:row.byte_size,status:row.processing_status,createdAt:row.created_at};});
    }

    async function deleteFile(id){
      var uid=owner();if(!uid||!validId(id))return{ok:false,reason:'not_allowed'};
      var rows=await deps.request('/rest/v1/knowledge_files?select=id,storage_path&id=eq.'+enc(id)+'&user_id=eq.'+enc(uid)+'&limit=1');
      var row=Array.isArray(rows)?rows[0]:null;
      if(!row)return{ok:false,reason:'not_found'};
      if(row.storage_path){
        try{await deps.request('/storage/v1/object/'+FILE_BUCKET+'/'+safePath(row.storage_path),{method:'DELETE'});}
        catch(error){if(!ignoreMissing(error))return{ok:false,reason:'storage_failed'};}
      }
      try{await deps.request('/rest/v1/knowledge_files?id=eq.'+enc(id)+'&user_id=eq.'+enc(uid),{method:'DELETE',headers:{Prefer:'return=minimal'}});}
      catch(_error){return{ok:false,reason:'row_failed'};}
      return{ok:true};
    }

    async function listPhotos(){
      var uid=owner();if(!uid)return[];
      var rows=await deps.request('/rest/v1/question_images?select=id,original_filename,mime_type,byte_size,created_at,conversation_id&user_id=eq.'+enc(uid)+'&deleted_at=is.null&order=created_at.desc&limit='+LIST_LIMIT);
      return(Array.isArray(rows)?rows:[]).map(function(row){return{id:row.id,name:row.original_filename,mimeType:row.mime_type,byteSize:row.byte_size,createdAt:row.created_at,conversationId:row.conversation_id};});
    }

    async function photoRow(id,uid){
      var rows=await deps.request('/rest/v1/question_images?select=id,storage_path,thumbnail_path&id=eq.'+enc(id)+'&user_id=eq.'+enc(uid)+'&deleted_at=is.null&limit=1');
      return Array.isArray(rows)?rows[0]||null:null;
    }

    async function photoUrl(id,options){
      var uid=owner();if(!uid||!validId(id))return'';
      var row=await photoRow(id,uid);if(!row)return'';
      var path=(options&&options.full)?row.storage_path:(row.thumbnail_path||row.storage_path);
      if(!path)return'';
      var signed;
      try{signed=await deps.request('/storage/v1/object/sign/'+PHOTO_BUCKET+'/'+safePath(path),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({expiresIn:SIGN_SECONDS})});}
      catch(_error){return'';}
      var url=signed&&(signed.signedURL||signed.signedUrl||signed.signed_url)||'';
      if(!url)return'';
      if(/^https?:/i.test(url))return url;
      return baseUrl+'/storage/v1'+(url.charAt(0)==='/'?url:'/'+url);
    }

    async function deletePhoto(id){
      var uid=owner();if(!uid||!validId(id))return{ok:false,reason:'not_allowed'};
      var row=await photoRow(id,uid);
      if(!row)return{ok:false,reason:'not_found'};
      var paths=[row.storage_path,row.thumbnail_path].filter(Boolean);
      for(var i=0;i<paths.length;i++){
        try{await deps.request('/storage/v1/object/'+PHOTO_BUCKET+'/'+safePath(paths[i]),{method:'DELETE'});}
        catch(error){if(!ignoreMissing(error)&&i===0)return{ok:false,reason:'storage_failed'};}
      }
      try{await deps.request('/rest/v1/question_images?id=eq.'+enc(id)+'&user_id=eq.'+enc(uid),{method:'DELETE',headers:{Prefer:'return=minimal'}});}
      catch(_error){return{ok:false,reason:'row_failed'};}
      return{ok:true};
    }

    async function savePhoto(attachment,options){
      var uid=owner();if(!uid)throw new Error('Sign in to save photos.');
      attachment=attachment||{};options=options||{};
      var mimeType=String(attachment.mimeType||'').toLowerCase();
      var extension=PHOTO_TYPES[mimeType];
      if(!extension||!attachment.data)throw new Error('That file is not a supported photo.');
      var byteSize=Number(attachment.byteSize)||0;
      if(!byteSize)byteSize=Math.floor(String(attachment.data).replace(/^data:[^,]*,/,'').length*0.75);
      if(byteSize<=0||byteSize>PHOTO_MAX_BYTES)throw new Error('That photo is too large to save (15 MB limit).');
      var usage=await deps.request('/rest/v1/question_images?select=id,byte_size&user_id=eq.'+enc(uid)+'&deleted_at=is.null&limit='+(PHOTO_MAX_COUNT+1));
      var existing=Array.isArray(usage)?usage:[];
      var used=existing.reduce(function(total,row){return total+(Number(row.byte_size)||0);},0);
      if(existing.length>=PHOTO_MAX_COUNT||used+byteSize>PHOTO_MAX_TOTAL_BYTES)throw new Error('Your photo library limit has been reached. Delete an older photo and try again.');
      var id=newId(),conversationId=String(options.conversationId||'general');
      var folder=uid+'/'+safeSegment(conversationId)+'/'+id+'/';
      var sourcePath=folder+'source.'+extension,thumbnailPath=attachment.thumbnailData?folder+'thumbnail.jpg':null;
      await deps.request('/storage/v1/object/'+PHOTO_BUCKET+'/'+safePath(sourcePath),{method:'POST',headers:{'Content-Type':mimeType,'x-upsert':'false','cache-control':'3600'},body:base64ToBlob(attachment.data,mimeType)});
      if(thumbnailPath){
        try{await deps.request('/storage/v1/object/'+PHOTO_BUCKET+'/'+safePath(thumbnailPath),{method:'POST',headers:{'Content-Type':'image/jpeg','x-upsert':'false','cache-control':'3600'},body:base64ToBlob(attachment.thumbnailData,'image/jpeg')});}
        catch(_error){thumbnailPath=null;}
      }
      var row={id:id,user_id:uid,conversation_id:conversationId,storage_path:sourcePath,thumbnail_path:thumbnailPath,original_filename:String(attachment.name||'photo').slice(0,240),mime_type:mimeType,byte_size:byteSize,width:attachment.width||null,height:attachment.height||null,status:'uploaded',page_order:Math.min(4,Math.max(1,Number(options.pageOrder)||1))};
      try{await deps.request('/rest/v1/question_images',{method:'POST',headers:{Prefer:'return=minimal','Content-Type':'application/json'},body:JSON.stringify(row)});}
      catch(error){
        await deps.request('/storage/v1/object/'+PHOTO_BUCKET+'/'+safePath(sourcePath),{method:'DELETE'}).catch(function(){});
        if(thumbnailPath)await deps.request('/storage/v1/object/'+PHOTO_BUCKET+'/'+safePath(thumbnailPath),{method:'DELETE'}).catch(function(){});
        throw error;
      }
      return{libraryId:id,storagePath:sourcePath,thumbnailPath:thumbnailPath,status:'attached'};
    }

    return{listFiles:listFiles,deleteFile:deleteFile,listPhotos:listPhotos,photoUrl:photoUrl,deletePhoto:deletePhoto,savePhoto:savePhoto};
  }

  var api={createClient:createClient,PHOTO_MAX_COUNT:PHOTO_MAX_COUNT};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  root.MargLibrary=api;
})(typeof window!=='undefined'?window:globalThis);
