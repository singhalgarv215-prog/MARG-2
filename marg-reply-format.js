/* MARG reply formatting: repairs markdown that a model ran together on one line, before the reply is drawn.
 * Example: "Here is the plan: --- ### Step 1: Start" would otherwise show the rule and the hashes as raw symbols.
 * This only changes how a reply is DISPLAYED; the saved reply text is never rewritten. General: no exam vocabulary. */
(function(root){
  'use strict';

  function normalizeLine(line){
    var out=line;
    /* a horizontal rule written inline between two pieces of text */
    out=out.replace(/(\S)[ \t]+-{3,}[ \t]+(?=\S)/g,'$1\n\n---\n\n');
    /* a heading (two or more #) that follows a sentence on the same line */
    out=out.replace(/(\S)[ \t]+(#{2,4})[ \t]+(?=\S)/g,'$1\n\n$2 ');
    /* bullets run together on one line; needs at least two so a lone "a * b" is never touched */
    var marker=/(^|[ \t])\*[ \t]+(?=\*\*|[A-Z])/g;
    var found=out.match(marker);
    if(found&&found.length>=2){
      out=out.replace(/([^\s*])[ \t]+\*[ \t]+(?=\*\*|[A-Z])/g,'$1\n* ');
    }
    return out;
  }

  function normalize(text){
    if(typeof text!=='string')return '';
    var inFence=false;
    return text.split('\n').map(function(line){
      var trimmed=line.trim();
      if(/^```/.test(trimmed)){inFence=!inFence;return line;}
      if(inFence||trimmed.charAt(0)==='|')return line;
      return normalizeLine(line);
    }).join('\n');
  }

  var api={normalize:normalize};
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.MargReplyFormat=api;
})(typeof self!=='undefined'?self:this);
