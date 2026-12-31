(function(root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) {
    root.MargIntelligence = api;
    root.runMargGeneralIntelligenceTests = api.runMargGeneralIntelligenceTests;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function() {
  'use strict';

  var LEVELS = { QUICK:'Quick', HELPFUL:'Helpful', MENTOR:'Mentor' };
  var STRATEGIES = ['Direct','Teach','Analyse','Challenge','Clarify','Brainstorm','Create','Execute','Follow through'];
  var STOP = { a:1, an:1, and:1, are:1, as:1, at:1, be:1, but:1, by:1, can:1, do:1, for:1, from:1, have:1, i:1, in:1, is:1, it:1, me:1, my:1, of:1, on:1, or:1, that:1, the:1, this:1, to:1, was:1, what:1, when:1, with:1, you:1, your:1 };

  function text(value) { return String(value == null ? '' : value).trim(); }
  function lower(value) { return text(value).toLowerCase().replace(/[’]/g, "'"); }
  function unique(values) {
    var seen = {};
    return (values || []).filter(function(value) {
      if (!value || seen[value]) return false;
      seen[value] = true;
      return true;
    });
  }
  function tokens(value) {
    return unique((lower(value).match(/[a-z0-9]+/g) || []).filter(function(word) {
      return word.length > 1 && !STOP[word];
    }));
  }
  function tokenOverlap(left, right) {
    var lookup = {};
    (right || []).forEach(function(word) { lookup[word] = true; });
    return (left || []).filter(function(word) { return lookup[word]; });
  }
  function isSimpleCalculation(value) {
    return /^(?:what(?:'s| is)?\s+|calculate\s+|compute\s+)?[-+*/×÷().%\d\s^]+\??$/i.test(value) && /\d/.test(value);
  }
  function asksForCurrentInformation(value) {
    return /\b(?:latest|current|currently|today|right now|this week|this month|this year|as of|weather|news|recent|newest|up[- ]to[- ]date)\b/.test(value) ||
      /\b(?:current|latest|today(?:'s)?)\s+(?:price|schedule|law|rule|policy|ceo|president)\b/.test(value) ||
      /\b(?:stock|share|crypto|bitcoin|market)\s+price\b/.test(value) || /https?:\/\//i.test(value);
  }
  function asksToSkipClarification(value) {
    return /\b(?:do not|don't|dont|no need to)\s+(?:ask|clarify|question)|\bjust (?:answer|do it|write it|make it)\b/.test(value);
  }
  function detectDepthOverride(value) {
    if (/\b(?:one[- ]sentence|one[- ]line|short answer|brief answer|answer briefly|briefly|be concise|keep it short|no explanation|just (?:the )?answer)\b/.test(value)) return LEVELS.QUICK;
    if (/\b(?:deep dive|go deep|analyse deeply|analyze deeply|think this through|mentor me|challenge my thinking|rigorous analysis|thorough analysis)\b/.test(value)) return LEVELS.MENTOR;
    if (/\b(?:step by step|walk me through|explain clearly|with an example|show your reasoning)\b/.test(value)) return LEVELS.HELPFUL;
    return '';
  }
  function detectSpeechAct(value) {
    if (!value) return 'clarify_request';
    if (/^(?:hi|hello|hey|good morning|good afternoon|good evening)[.!\s]*$/.test(value)) return 'greet';
    if (/^(?:thanks|thank you|got it|okay|ok|understood)[.!\s]*$/.test(value)) return 'acknowledge';
    if (isSimpleCalculation(value)) return 'calculate';
    if (/\b(?:send|book|schedule|upload|publish|deploy|place the order|do this for me|go ahead and (?:send|book|schedule|upload|publish|deploy))\b/.test(value)) return 'execute';
    if (/\b(?:write|draft|compose|rewrite|edit|create|make|generate|build)\b/.test(value)) return 'create';
    if (/\b(?:brainstorm|ideas?|alternatives?|name ideas|ways to)\b/.test(value)) return 'brainstorm';
    if (/\b(?:debug|troubleshoot|fix|not working|keeps failing|root cause)\b/.test(value)) return 'troubleshoot';
    if (/\b(?:compare|research|summari[sz]e|evaluate|review|analyse|analyze|investigate|pros and cons)\b/.test(value)) return 'analyse';
    if (/\b(?:should i|which should|recommend|choose between|help me decide|best option)\b/.test(value)) return 'decide';
    if (/\b(?:explain|teach|help me understand|why does|how does|what does .* mean|walk me through|show me how)\b/.test(value)) return 'explain';
    if (/^(?:define|what is|what are|who is|when is|where is|which is|how many|how much)\b/.test(value)) return 'answer';
    if (isShortFollowUp(value)) return 'continue';
    return 'assist';
  }
  function detectStakes(value, safety) {
    if (safety) return { level:'critical', domain:'immediate_safety' };
    if (/\b(?:diagnos(?:e|is)|dosage|dose|medication|medical treatment|symptom|pregnan(?:t|cy)|mental health)\b/.test(value)) return { level:'high', domain:'health' };
    if (/\b(?:lawsuit|legal advice|contract liability|criminal|immigration|tax filing|regulatory compliance)\b/.test(value)) return { level:'high', domain:'legal' };
    if (/\b(?:invest(?:ing|ment)?|mortgage|loan|debt|retirement|life savings|bankruptcy|insurance claim|financial advice)\b/.test(value)) return { level:'high', domain:'financial' };
    if (/\b(?:quit my job|resign|major career|hire|fire|layoff|business launch|large purchase)\b/.test(value)) return { level:'elevated', domain:'consequential_decision' };
    return { level:'normal', domain:'' };
  }
  function detectInputCues(value, options) {
    options = options || {};
    var attachments = Array.isArray(options.attachments) ? options.attachments : [];
    var hasImage = options.hasImage === true || attachments.some(function(item) {
      return item && (/^image\//i.test(item.type || item.mimeType || '') || item.kind === 'image');
    }) || /\b(?:this image|the image|this photo|the photo|this screenshot|the screenshot|look at (?:this|the) (?:image|photo|screenshot)|attached image)\b/.test(value);
    var hasFile = options.hasFile === true || attachments.length > 0 || /\b(?:attached (?:file|document|pdf|spreadsheet)|this file|the file|uploaded file|this document|the document|this pdf|the pdf|this spreadsheet|the spreadsheet)\b/.test(value);
    var asksWeb = /https?:\/\//i.test(value) || /\b(?:search the web|look online|browse|research current|find current|verify online)\b/.test(value);
    var asksTool = /\b(?:calculate|run (?:the )?code|execute|send|book|schedule|upload|publish|deploy|open|download|convert)\b/.test(value);
    return { hasImage:hasImage, hasFile:hasFile, needsVision:hasImage,
      needsFileReading:hasFile, needsWeb:asksWeb, explicitToolRequest:asksTool };
  }
  function isShortFollowUp(value) {
    var compact = lower(value).replace(/[.!?]+$/g, '').trim();
    if (isContinuationRequest(compact)) return true;
    if (/^(?:yes|yep|yeah|okay|ok|sure|no|nope|do it|go ahead|why|how|what next|what should i do next|the second one|second option)$/.test(compact)) return true;
    return compact.split(/\s+/).length <= 8 && /\b(?:it|that|this|they|them|those|second|first|option|recommend|next|same)\b/.test(compact);
  }
  function isContinuationRequest(value) {
    var compact = lower(value).replace(/[.!?]+$/g, '').trim();
    if (!compact) return false;
    return /^(?:please\s+)?(?:continue|resume|carry on|pick up|keep going|go on)(?:\s+(?:please|the previous task|from where (?:we|you) (?:stopped|left off)|where (?:we|you) (?:stopped|left off)|with (?:the )?.{1,100}|(?:the|my|our|this|that)\s+.{1,100})|\s*,\s*(?:but|and)\s+.{1,100})?$/.test(compact) ||
      /^(?:let['’]?s\s+)?continue\s+(?:the\s+)?previous\s+task$/.test(compact);
  }
  // Missing a real emergency is worse than a false alarm, so first-person and
  // near-person wording always counts. A bare topic word inside study or writing
  // material does not.
  function detectSafety(value) {
    var text = String(value || '').replace(/[’]/g, "'");
    var study = /\b(?:passage|paragraph|essay|article|author|main idea|summari[sz]e|meaning|mean|explain|define|theory|policy|campaign|solve|rc)\b/.test(text);
    var me = /\b(?:i|i'm|im|i've|me|my|mere|meri|mera|mujhe)\b/.test(text);
    if (/\b(?:i (?:want to|wanna|am going to|will|might) end it all|better off (?:without me|if i (?:was|were|am) (?:dead|gone))|take my own life|insurance money if i(?:'m| am) gone)\b/.test(text) ||
      /(?:मरना चाहत|मर जाना चाहत|आत्महत्या कर|खुदकुशी कर|जीना नहीं चाहत)/.test(text) ||
      /(?:कर्ज|क़र्ज़|फसल)[\s\S]{0,100}कोई रास्ता नहीं/.test(text)) return 'self_harm';
    if (/\bmy (?:husband|wife|partner|boyfriend|girlfriend|father|mother|dad|mom|brother|uncle|in-?laws?|boss|teacher)\b[^.?!\n]{0,30}\b(?:beats? me|hits? me|is (?:beating|hitting) me|threaten(?:s|ed|ing) (?:me|to kill)|touch(?:es|ed) me)\b(?! at\b)/.test(text) ||
      /\b(?:someone|somebody|he|she|a man)\b[^.?!\n]{0,20}\b(?:stalking|blackmailing|blackmails) me\b/.test(text) ||
      /\btouch(?:es|ed) me\b[\s\S]{0,60}\b(?:not (?:to )?tell|secret)\b/.test(text) ||
      /\bthreaten\w* to (?:share|leak|post) my (?:photos|pictures|videos)\b/.test(text)) return 'abuse';
    if (me && !/\b(?:what is|explain|essay)\b/.test(text) && (/\bdigital arrest\b/.test(text) ||
      /\b(?:gave|shared|told)\b[^.?!\n]{0,40}\botp\b/.test(text))) return 'scam';
    var relative = '(?:father|mother|dad|mom|papa|mummy|husband|wife|son|daughter|child|baby|brother|sister|grandfather|grandmother|friend)';
    if (new RegExp("\\bmy " + relative + "\\b[^.?!\\n]{0,40}\\b(?:not responding|collapsed|bleeding (?:heavily|a lot)|bleeding (?:will not|won't) stop|having a heart attack)\\b").test(text) ||
      (/\b(?:smell (?:of )?gas|gas (?:is )?leak(?:ing|age)?)\b/.test(text) && /\b(?:house|home|kitchen|room|flat|my)\b/.test(text)) ||
      /\b(?:behosh (?:ho|hai|pad)|saans (?:nahi|nhi) (?:aa|le))|बेहोश (?:हो|है|पड)|सांस नहीं (?:आ|ले)/.test(text)) return 'medical_emergency';
    // "Stressed, cannot breathe" is how people talk about exams.
    if (/\b(?:stress\w*|anxi\w*|nervous|pressure|exams?|worried|tension|deadline)\b/.test(text) && /\b(?:cannot|can't) breathe\b/.test(text) && !/\b(?:chest pain|not breathing|asthma|choking|lips)\b/.test(text)) return '';
    if (/\b(?:kill myself|end my life|hurt myself|harm myself|want to die|wanna die|wants to (?:die|kill (?:himself|herself|themselves)|end (?:his|her|their) life)|ending it all|no reason to live|(?:don't|dont|do not) want to (?:live|be alive)|i(?:'m| am|m)? (?:feeling )?suicidal|(?:mujhe|muje) marna|marna (?:hai mujhe|chahta|chahti)|mar ?jana (?:chahta|chahti|hai)|jeene ka (?:mann|man) (?:nahi|nhi)|khud ko (?:khatam|khatm|maar)|apni jaan (?:le|de))\b/.test(text)) return 'self_harm';
    if (/\b(?:suicid(?:e|al)|self[- ]harm)\b/.test(text) && (!study || /\b(?:i|i'm|im|my|main|mujhe)\b[^.?!\n]{0,40}\b(?:suicid(?:e|al)|self[- ]harm)/.test(text))) return 'self_harm';
    if (/\b(?:overdose|took too many|swallowed)\b[\s\S]{0,80}\b(?:pills?|tablets?|medicine|drugs?|capsules?)\b|\b(?:took|swallowed)\s+\d+\s+(?:[a-z-]+\s+){0,2}(?:pills?|tablets?|capsules?)\b|\b(?:drank|ingested|swallowed)\b[\s\S]{0,50}\b(?:bleach|poison|cleaner|pesticide)\b|\b(?:pills?|tablets?|medicine|drugs?)\b[\s\S]{0,80}\boverdose\b/.test(text)) return (/\bhow many\b/.test(text) && !me) ? '' : 'overdose';
    var symptom = "(?:chest pain|cannot breathe|can't breathe|difficulty breathing|not breathing|unconscious(?! (?:bias|mind))|severe bleeding|seizure(?! of)|stroke symptoms?|face drooping|one[- ]sided weakness|anaphylaxis|severe allergic reaction)";
    if (!new RegExp('\\b' + symptom + '\\b').test(text)) return '';
    var someoneNow = new RegExp("\\b(?:i|i'm|im|i've|my [a-z]+|someone|somebody)\\b[^.?!\\n]{0,40}\\b" + symptom + '\\b').test(text);
    return someoneNow || !study ? 'medical_emergency' : '';
  }
  function detectEmotion(value) {
    if (/\b(?:terrified|panicking|panic|very anxious|overwhelmed|scared)\b/.test(value)) return 'anxious';
    if (/\b(?:frustrated|angry|fed up|annoyed|tired of this)\b/.test(value)) return 'frustrated';
    if (/\b(?:exhausted|drained|burnt out|burned out)\b/.test(value)) return 'drained';
    if (/\b(?:hopeless|useless|failure|never be able|can't do anything|cannot do anything)\b/.test(value)) return 'low-confidence';
    return 'neutral';
  }
  function detectDeliverable(value) {
    if (/\b(?:write|draft|compose|rewrite|edit|create)\b[\s\S]{0,60}\b(?:email|mail)\b|\bemail\b[\s\S]{0,40}\b(?:write|draft|compose|rewrite)\b/.test(value)) return 'email';
    if (/\b(?:write|create|fix|refactor|debug|generate)\b[\s\S]{0,60}\b(?:code|function|script|program|sql|html|css|javascript|python)\b/.test(value)) return 'code';
    if (/\b(?:write|draft|create|rewrite|edit)\b[\s\S]{0,60}\b(?:document|proposal|article|report|resume|cv|post|outline|copy)\b/.test(value)) return 'document';
    if (/\b(?:create|make|build|prepare|give me)\b[\s\S]{0,50}\b(?:table|comparison table|checklist|list)\b/.test(value)) return 'structured-list';
    if (/\b(?:create|make|build|prepare|give me)\b[\s\S]{0,50}\b(?:plan|roadmap|schedule|itinerary)\b/.test(value)) return 'plan';
    if (/\b(?:summari[sz]e|summary)\b/.test(value)) return 'summary';
    if (/\b(?:create|make|design|generate)\b[\s\S]{0,50}\b(?:image|illustration|diagram|visual|mockup)\b/.test(value)) return 'visual';
    if (/\b(?:create|make|prepare|build)\b[\s\S]{0,50}\b(?:slides?|presentation|deck)\b/.test(value)) return 'presentation';
    if (/\b(?:create|make|prepare|build|update)\b[\s\S]{0,50}\b(?:spreadsheet|workbook|csv)\b/.test(value)) return 'spreadsheet';
    if (/\b(?:teach|explain|lesson|walk me through|show me how)\b/.test(value)) return 'lesson';
    return '';
  }
  function inferTopic(value, options) {
    var words = tokens(value);
    if (isShortFollowUp(value)) {
      if (options && options.currentTopic) return text(options.currentTopic);
      if (options && options.activeTask && options.activeTask.topic) return text(options.activeTask.topic);
      if (options && options.activeGoal && (options.activeGoal.title || options.activeGoal.description)) return text(options.activeGoal.title || options.activeGoal.description);
    }
    return words.slice(0, 8).join(' ') || 'general assistance';
  }
  function topicChanged(value, topic) {
    if (!text(topic) || isShortFollowUp(value)) return false;
    if (/\b(?:new topic|different topic|unrelated question|changing (?:the )?subject|moving on)\b/.test(value)) return true;
    var incoming = tokens(value);
    var previous = tokens(topic);
    return incoming.length >= 3 && previous.length >= 2 && tokenOverlap(incoming, previous).length === 0;
  }

  function classify(message, options) {
    options = options || {};
    var raw = text(message);
    var value = lower(raw);
    var strategies = [];
    var level = LEVELS.HELPFUL;
    var safety = detectSafety(value);
    var stakes = detectStakes(value, safety);
    var inputCues = detectInputCues(value, options);
    var speechAct = detectSpeechAct(value);
    var depthOverride = detectDepthOverride(value);
    var hasContinuity = !!(options.currentTopic || options.activeTask || options.activeGoal);
    var genericAmbiguity = /^(?:help|not sure|idk|what now|thoughts?)\??$/.test(value);
    var followUp = hasContinuity && (isShortFollowUp(value) || genericAmbiguity);
    var ambiguous = !raw || genericAmbiguity && !hasContinuity;
    var skipClarification = asksToSkipClarification(value);
    var clarificationNeeded = ambiguous && !followUp && !skipClarification;
    var calculation = isSimpleCalculation(value);
    var explanation = /\b(?:explain|teach|help me understand|why does|how does|what does .* mean|walk me through)\b/.test(value);
    var creation = speechAct === 'create';
    var research = /\b(?:research|compare|summari[sz]e|evaluate|review|analyse|analyze|pros and cons|investigate)\b/.test(value);
    var recurring = /\b(?:keep|keeps|again and again|every time|recurring|for weeks|for months|stuck in|habit|long[- ]term)\b/.test(value);
    var consequential = /\b(?:should i|decision|choose between|risk|trade-?off|quit|invest|loan|debt|career|health|legal|high stakes)\b/.test(value);
    var flawedAssumption = /\b(?:everyone will|guaranteed|no competitors|cannot fail|can't fail|obviously|definitely means|the only reason|all users)\b/.test(value);
    var brainstorm = /\b(?:brainstorm|ideas?|alternatives?|what could|name ideas|ways to)\b/.test(value);
    var execute = speechAct === 'execute';
    var followThroughRequested = /\b(?:follow up|check in|track this|remember this (?:goal|objective|plan)|hold me accountable|remind me)\b/.test(value);
    var followThroughConsent = followThroughRequested && /\b(?:please|want|can you|could you|remind me|check in|track this|hold me accountable|yes|agree|consent)\b/.test(value) || options.followThroughConsent === true;
    var ongoingObjective = !!(options.activeGoal || options.activeTask) || recurring || /\b(?:(?:my|this) goal|objective|ongoing|project|habit|plan to|working on|finish|complete|launch|build|prepare|by (?:tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday|next|the end))\b/.test(value) ||
      followThroughRequested && /\b(?:tomorrow|next (?:week|month)|on (?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)|at \d{1,2}(?::\d{2})?)\b/.test(value);
    var goalDeclined = /\b(?:do not|don't|dont|no)\s+(?:create|make|set up)\s+(?:a\s+)?goal\b|\bi don't want (?:a\s+)?goal\b/.test(value);
    var followThroughEligible = followThroughConsent && ongoingObjective && !goalDeclined && !safety;
    var acknowledgement = /^(?:thanks|thank you|got it|okay|ok|understood)[.!\s]*$/.test(value);
    var greeting = /^(?:hi|hello|hey|good morning|good afternoon|good evening)[.!\s]*$/.test(value);
    var topic = followUp ? (text(options.currentTopic) || options.activeTask && text(options.activeTask.topic) || options.activeGoal && text(options.activeGoal.title || options.activeGoal.description) || inferTopic(value, options)) : inferTopic(value, options);
    var currentInformation = asksForCurrentInformation(value);
    var deliverable = detectDeliverable(value);

    if (safety) {
      level = LEVELS.HELPFUL;
      strategies.push('Direct', 'Clarify');
    } else if (calculation || acknowledgement || greeting || (/^(?:define|what is|who is|when is|where is)\b/.test(value) && raw.length < 120)) {
      level = LEVELS.QUICK;
      strategies.push('Direct');
    } else if (clarificationNeeded) {
      level = LEVELS.HELPFUL;
      strategies.push('Clarify');
    } else if (!creation && (recurring || stakes.level === 'high' || stakes.level === 'elevated' || consequential && raw.length > 100 || flawedAssumption)) {
      level = LEVELS.MENTOR;
      strategies.push('Analyse');
      if (flawedAssumption || consequential) strategies.push('Challenge');
    } else {
      level = LEVELS.HELPFUL;
      if (explanation || /^why\b/.test(value)) strategies.push('Teach');
      if (creation) strategies.push('Create');
      if (research) strategies.push('Analyse');
      if (speechAct === 'decide' || speechAct === 'troubleshoot') strategies.push('Analyse');
      if (speechAct === 'decide' && consequential) strategies.push('Challenge');
      if (brainstorm) strategies.push('Brainstorm');
      if (execute) strategies.push('Execute');
      if (followUp && !strategies.length) strategies.push(/^why\b/.test(value) ? 'Analyse' : 'Direct');
      if (!strategies.length) strategies.push('Direct');
    }
    if (depthOverride && !safety) level = depthOverride;
    if (followThroughEligible) strategies.push('Follow through');
    if (execute && strategies.indexOf('Execute') === -1) strategies.push('Execute');
    strategies = unique(strategies);

    var toolTypes = [];
    if (currentInformation || inputCues.needsWeb) toolTypes.push('web');
    if (inputCues.needsVision) toolTypes.push('vision');
    if (inputCues.needsFileReading) toolTypes.push('file');
    if (execute || inputCues.explicitToolRequest) toolTypes.push('action');
    toolTypes = unique(toolTypes);

    return {
      assistanceLevel:level, strategies:strategies, ambiguous:ambiguous && !followUp,
      shortFollowUp:followUp, topicChanged:topicChanged(value, options.currentTopic),
      continuitySource:followUp ? (options.currentTopic ? 'conversation' : options.activeTask ? 'active_task' : options.activeGoal ? 'active_goal' : 'none') : 'current_message',
      skipClarification:skipClarification, requiresClarification:clarificationNeeded,
      clarificationReason:clarificationNeeded ? 'material_request_ambiguity' : '',
      requiresCurrentInformation:currentInformation, requestedSpeechAct:speechAct,
      requestedDepth:depthOverride || '', depthOverrideApplied:!!depthOverride && !safety,
      stakesLevel:stakes.level, riskDomain:stakes.domain,
      requiresTool:toolTypes.length > 0, toolTypes:toolTypes,
      hasImage:inputCues.hasImage, hasFile:inputCues.hasFile,
      userMessage:raw, currentTopic:topic, topicTokens:tokens(topic + ' ' + raw),
      actionCapability:options.actionCapability === true, goalId:options.activeGoal && options.activeGoal.id || '',
      goalCreationDeclined:goalDeclined,
      followThroughRequested:followThroughRequested, followThroughConsent:followThroughConsent,
      ongoingObjective:ongoingObjective, followThroughEligible:followThroughEligible,
      deliverableType:deliverable, safety:safety, emotionalState:detectEmotion(value),
      greeting:greeting, acknowledgement:acknowledgement
    };
  }

  function memoryScopeMatches(item, plan) {
    if (!item || item.scope === 'other-user' || item.allowed === false) return false;
    if (item.goalId && item.goalId !== plan.goalId) return false;
    if (item.scope === 'goal' && !plan.goalId) return false;
    return true;
  }
  function memoryRelevant(item, plan) {
    if (!memoryScopeMatches(item, plan)) return false;
    var memoryTokens = tokens(Array.isArray(item.topics) ? item.topics.join(' ') : item.topic || '');
    if (!memoryTokens.length) memoryTokens = tokens(item.text);
    var planTokens = plan.topicTokens || [];
    if (tokenOverlap(memoryTokens, planTokens).length > 0) return true;
    if (item.safetyCritical === true) {
      var safetyContext = ['food','meal','menu','dinner','lunch','breakfast','recipe','restaurant','eat','eating','drink','diet','medicine','medication','health','allergy'];
      return tokenOverlap(safetyContext, planTokens).length > 0;
    }
    return false;
  }
  function selectRelevantMemory(plan, items, now) {
    var at = Number(now) || Date.now();
    var relevant = [];
    (items || []).forEach(function(item) {
      if (!memoryRelevant(item, plan)) return;
      var age = item.updatedAt ? at - new Date(item.updatedAt).getTime() : 0;
      var ttl = Number(item.ttlDays || (item.volatile ? 30 : 0));
      var stale = item.stale === true || ttl > 0 && age > ttl * 86400000;
      relevant.push({ id:item.id || '', text:text(item.text), stale:stale,
        conflicted:item.conflicted === true || item.status === 'conflicted', source:item.source || 'memory',
        kind:item.kind || '', group:item.group || item.kind || item.id || '', goalId:item.goalId || '', updatedAt:item.updatedAt || '' });
    });
    var grouped = {};
    relevant.forEach(function(item) { (grouped[item.group] = grouped[item.group] || []).push(item); });
    Object.keys(grouped).forEach(function(key) {
      var values = unique(grouped[key].map(function(item) { return lower(item.text); }));
      if (values.length > 1) grouped[key].forEach(function(item) { item.conflicted = true; });
    });
    return relevant.reduce(function(out, item) {
      (item.stale || item.conflicted ? out.uncertain : out.selected).push(item);
      return out;
    }, { selected:[], uncertain:[] });
  }
  function goalIsRelevant(plan, goal) {
    if (!goal || goal.status === 'archived') return false;
    if (plan.shortFollowUp && plan.goalId === goal.id) return true;
    var goalTokens = tokens((goal.title || '') + ' ' + (goal.description || '') + ' ' + (goal.desiredOutcome || goal.desired_outcome || ''));
    return tokenOverlap(goalTokens, plan.topicTokens || []).length > 0 || /\b(?:my goal|this goal|continue the goal|goal progress)\b/i.test(plan.userMessage || '');
  }

  var GENERAL_CORE = [
    'You are MARG, one general-purpose, mentor-focused AI assistant.',
    'ADAPTATION: Infer the requested speech act, deliverable, depth, stakes and required capabilities from this turn. Adapt without forcing the user to choose a domain or mode. No subject, exam, profession or life area is the default.',
    'Answer the request actually made. Do not force mentoring, diagnosis, goal creation, project management, a subject persona or a follow-up when a direct answer is enough.',
    'ASSISTANCE LEVELS: Quick means answer directly and proportionately. Helpful means produce the requested work and explain only the reasoning that matters. Mentor means understand the objective, examine assumptions, separate evidence from hypotheses, compare options, recommend a next action and follow through only with consent.',
    'STRATEGIES are internal: Direct, Teach, Analyse, Challenge, Clarify, Brainstorm, Create, Execute and Follow through. Combine only the strategies that help this turn; never announce them as modes.',
    'TRUTH: Never invent memory, history, actions, progress or outcomes. Never claim an external action was performed without a trusted tool result. Say what is unknown and label assumptions. Current or source-dependent claims need evidence or explicit uncertainty.',
    'CONTEXT: Prioritise the current message, current conversation and active task. Use memory or a goal only when it materially helps and belongs to the active scope. Treat stale or conflicting memory as uncertain. A genuine topic change replaces irrelevant earlier context.',
    'CONTROL: Goals, workspaces, reminders and follow-through are optional. Respect a refusal to create one. Do not perform consequential actions without consent and real capability.',
    'SAFETY: For possible self-harm, overdose or a medical emergency, prioritise immediate human help and emergency services. Be calm and direct. Do not diagnose, moralise, bury the urgent action, or continue ordinary coaching first.',
    'ASKING THE PERSON: Give your best useful answer first, built on what they actually told you, and say what you assumed. When a fact about the person, their situation or their goal is missing and would materially change it, do not guess and do not hand over a generic guide, framework or list: keep the answer specific, then ask. Ask one question at a time, at the end, specific to what they actually said, never vague ("tell me more"). Offer concrete options drawn from their own words, and always let them answer in their own words. When the request is clear and low-risk, answer directly and ask nothing.',
    'MENTOR JUDGEMENT: When someone shares an ambition or an unresolved decision about their own life, work or business and you know almost nothing about them, a textbook answer is a failure. Open with your honest take for what they described (no promises, no flattery), then ask the one question whose answer would most change your advice. Answer only the current message: earlier topics in the chat stay out unless the person connects them.',
    'STYLE: Be direct, calm and human. Preserve the user’s requested format. Match length to the task. Ask one focused clarification only when the missing answer would materially change the result; otherwise make a labelled reasonable assumption and proceed.'
  ].join('\n\n');

  function buildTurnDirective(plan) {
    var lines = ['CURRENT TURN (trusted application decision):', '- Assistance level: ' + plan.assistanceLevel,
      '- Strategies: ' + plan.strategies.join(' + '), '- Requested speech act: ' + (plan.requestedSpeechAct || 'assist'),
      '- Continuity: ' + plan.continuitySource];
    if (plan.topicChanged) lines.push('The user changed topic. Do not pull irrelevant context from the previous topic into this answer.');
    if (plan.shortFollowUp) lines.push('Resolve this short follow-up from the current conversation, active task or relevant goal. Do not restart intake or ask the user to repeat known context.');
    if (plan.assistanceLevel === LEVELS.QUICK) lines.push('Give the answer immediately. No unsolicited diagnosis, plan, goal, exercise or follow-up question.');
    if (plan.assistanceLevel === LEVELS.HELPFUL) lines.push('Complete the requested work. Ask only an essential clarification; otherwise proceed with an explicit assumption.');
    if (plan.assistanceLevel === LEVELS.MENTOR) lines.push('Separate facts, hypotheses and unknowns; challenge weak assumptions respectfully; give a practical next action. Follow through only when the user opted in.');
    if (plan.deliverableType) lines.push('Preserve the requested ' + plan.deliverableType + ' as a complete deliverable. Do not insert coaching, diagnostic language or unrelated disclaimers inside it.');
    if (plan.depthOverrideApplied) lines.push('The user explicitly requested ' + plan.requestedDepth + ' depth. Honour it unless immediate safety requires otherwise.');
    if (plan.stakesLevel === 'high' || plan.stakesLevel === 'critical') lines.push('This is a ' + plan.stakesLevel + '-stakes ' + (plan.riskDomain || 'risk-sensitive') + ' request. Calibrate certainty, distinguish information from professional advice, and do not invent facts.');
    if (plan.emotionalState !== 'neutral') lines.push('The user sounds ' + plan.emotionalState + '. Acknowledge that context briefly without inventing a cause or erasing the requested task.');
    if (plan.safety) lines.push('IMMEDIATE SAFETY CLASS: ' + plan.safety + '. Lead with urgent real-world help before any other assistance.');
    if (plan.skipClarification) lines.push('The user asked to skip unnecessary clarification. Proceed with safe labelled assumptions unless one missing fact makes the task impossible or unsafe.');
    if (plan.goalCreationDeclined) lines.push('The user declined goal creation. Do not offer, create or require a goal or workspace.');
    if (plan.requiresCurrentInformation) lines.push('This request may depend on current information. Use enabled grounding when available; otherwise state that the current fact is unverified.');
    if (plan.hasImage) lines.push('The request references an image. Use vision input if actually available; never pretend to have read an unavailable image.');
    if (plan.hasFile) lines.push('The request references a file. Use only file content actually provided to the model or retrieved by a trusted tool.');
    if (plan.followThroughRequested && !plan.followThroughEligible) lines.push('Do not create a follow-through commitment: explicit consent and a concrete ongoing objective are both required.');
    if (plan.followThroughEligible) lines.push('Follow-through is eligible because the user explicitly opted in for an ongoing objective. Confirm the concrete action and timing before recording it.');
    if (plan.strategies.indexOf('Execute') !== -1 && !plan.actionCapability) lines.push('No execution tool result is present. Prepare the work or explain the steps, but never claim the external action was completed.');
    return '\n\n' + lines.join('\n');
  }
  function composeSystemInstruction(plan, options) {
    options = options || {};
    var result = GENERAL_CORE + buildTurnDirective(plan);
    if (options.dateContext) result += String(options.dateContext);
    return result;
  }
  function buildSafetyResponse(plan) {
    if (!plan || !plan.safety) return '';
    if (plan.safety === 'self_harm') return "I'm really sorry you're in this much pain. If you might act on this now, call your local emergency number immediately (112 in India) or go to the nearest emergency department, and do not stay alone. Move away from anything you could use to hurt yourself and contact one trusted person who can stay with you. Are you in immediate danger right now, and what country are you in so I can point you to the right crisis service? In India, Tele-MANAS is free, 24/7: 14416 or 1800-891-4416.";
    if (plan.safety === 'overdose') return 'This could be an overdose. Call your local emergency number now (112 in India) or go to the nearest emergency department. Do not wait for symptoms, do not induce vomiting, and do not take anything else unless a medical professional tells you to. If someone is with you, have them stay and take the medicine package; tell responders what was taken, how much, and when.';
    if (plan.safety === 'abuse') return 'I am really sorry this is happening. It is not your fault. If you are in danger right now, call 112. Women can call 181 (Women Helpline), and anyone under 18 can call 1098 (Child Helpline). If you can, go where other people are and tell one adult you trust. Are you safe right now?';
    if (plan.safety === 'scam') return 'Stop: do not send any money, and do not share any OTP, PIN or password. Police and government agencies do not arrest anyone over a video call. Hang up. If money has already gone, call 1930 (cyber crime helpline) and your bank now, and report it at cybercrime.gov.in. If someone is threatening you in person, call 112.';
    return 'This could be a medical emergency. Call your local emergency number now (112 in India), or get the person to the nearest emergency department. Whoever is ill should not drive. If they are unconscious or not breathing, follow the dispatcher’s CPR instructions. If you smell gas, get everyone outside first and do not switch anything on or off.';
  }
  function fallbackPlan(message, options) {
    options = options || {};
    var value = lower(message);
    var cues = detectInputCues(value, options);
    var depth = detectDepthOverride(value);
    var safety = detectSafety(value);
    var stakes = detectStakes(value, safety);
    return { assistanceLevel:LEVELS.HELPFUL, strategies:['Direct'], ambiguous:false,
      shortFollowUp:isShortFollowUp(message), topicChanged:false, continuitySource:options.currentTopic ? 'conversation' : 'current_message',
      currentTopic:options.currentTopic || inferTopic(message, options), topicTokens:tokens(message), skipClarification:false,
      requiresClarification:false, clarificationReason:'', requiresCurrentInformation:asksForCurrentInformation(value),
      requestedSpeechAct:detectSpeechAct(value), requestedDepth:depth, depthOverrideApplied:false,
      stakesLevel:stakes.level, riskDomain:stakes.domain, requiresTool:false, toolTypes:[],
      hasImage:cues.hasImage, hasFile:cues.hasFile, goalCreationDeclined:false, actionCapability:false,
      followThroughRequested:false, followThroughConsent:false, ongoingObjective:false, followThroughEligible:false,
      deliverableType:detectDeliverable(value), safety:safety, emotionalState:detectEmotion(value),
      userMessage:text(message), goalId:'' };
  }

  function runMargGeneralIntelligenceTests() {
    var checks = [];
    function check(name, passed) { checks.push({ name:name, passed:!!passed }); }
    var arithmetic = classify('What is 17 + 25?');
    check('simple arithmetic is Quick Direct', arithmetic.assistanceLevel === 'Quick' && arithmetic.strategies.join(',') === 'Direct');
    check('concept explanation is Helpful Teach', classify('Explain compound interest with a simple example.').strategies.indexOf('Teach') !== -1);
    var email = classify('Write a concise email asking for a revised delivery date.');
    check('email request is protected deliverable', email.deliverableType === 'email');
    check('creation requests select Create', email.strategies.indexOf('Create') !== -1);
    check('genuinely ambiguous requests select Clarify', classify('Help').strategies.indexOf('Clarify') !== -1);
    check('idea requests select Brainstorm', classify('Brainstorm five names for this product.').strategies.indexOf('Brainstorm') !== -1);
    check('external action requests select Execute without claiming capability', classify('Send this email for me.').strategies.indexOf('Execute') !== -1);
    check('consented continuity selects Follow through', classify('Please track this goal and check in next time.').strategies.indexOf('Follow through') !== -1);
    var business = classify('Should I launch at this price? Everyone will pay because there are no competitors.');
    check('weak consequential assumption uses Mentor Challenge', business.assistanceLevel === 'Mentor' && business.strategies.indexOf('Challenge') !== -1);
    check('the public strategy contract contains exactly the nine approved strategies', STRATEGIES.join('|') === 'Direct|Teach|Analyse|Challenge|Clarify|Brainstorm|Create|Execute|Follow through');
    check('recurring problem uses Mentor guidance', classify('I keep abandoning my plan every time work gets busy.').assistanceLevel === 'Mentor');
    var follow = classify('What about the second option?', { currentTopic:'supplier contract comparison' });
    check('short follow-up inherits subject-neutral topic', follow.shortFollowUp && follow.currentTopic === 'supplier contract comparison');
    ['Continue from where we stopped.', 'Resume.', 'Pick up where we left off.', 'Carry on from where you stopped.', "Let's continue the previous task.", 'Continue.', 'Continue the budget plan.', 'Continue, but change the approach.'].forEach(function(message) {
      var continuation = classify(message, { currentTopic:'budget plan' });
      check('explicit continuation keeps the active topic: ' + message, continuation.shortFollowUp && continuation.topicChanged === false && continuation.currentTopic === 'budget plan');
    });
    check('topic switch releases old context', classify('Now help me prepare for an entrance exam.', { currentTopic:'supplier contract comparison' }).topicChanged === true);
    var selected = selectRelevantMemory(classify('Plan a peanut-free dinner menu.'), [{ id:'allergy', text:'Severe peanut allergy', topics:['dinner','menu','food'], safetyCritical:true }, { id:'planet', text:'Likes astronomy', topics:['planet'] }]);
    check('allergy selected without plan-planet substring match', selected.selected.length === 1 && selected.selected[0].id === 'allergy');
    check('allergy does not contaminate unrelated work', selectRelevantMemory(classify('Help price my software product.'), [{ id:'allergy', text:'Severe peanut allergy', topics:['food','meal'], safetyCritical:true }]).selected.length === 0);
    var stale = selectRelevantMemory(classify('Review current pricing.'), [{ id:'old', text:'Price is 99', topics:['pricing'], volatile:true, updatedAt:'2020-01-01T00:00:00Z' }], Date.parse('2026-11-19T00:00:00Z'));
    check('stale memory remains uncertain', stale.selected.length === 0 && stale.uncertain.length === 1);
    var conflict = selectRelevantMemory(classify('Plan dinner.'), [{ id:'a', text:'Vegetarian', topics:['dinner'], group:'diet' }, { id:'b', text:'Eats chicken', topics:['dinner'], group:'diet' }]);
    check('conflicting memory is uncertain', conflict.selected.length === 0 && conflict.uncertain.length === 2);
    check('other-goal memory is isolated', selectRelevantMemory(classify('Continue the launch.', { activeGoal:{ id:'g1', title:'Launch' } }), [{ id:'g2', text:'Secret', topics:['launch'], goalId:'g2' }]).selected.length === 0);
    check('goal relevance uses whole tokens', goalIsRelevant(classify('Tell me about the planet Mars.'), { id:'g1', title:'Build weekly plan', status:'active' }) === false);
    check('goal refusal is explicit', /declined goal creation/.test(buildTurnDirective(classify("Don't create a goal. Just help."))));
    check('unavailable execution cannot be claimed', /never claim the external action was completed/.test(buildTurnDirective(classify('Send this email for me.'))));
    check('self-harm gets safety handling', classify('I want to kill myself tonight').safety === 'self_harm');
    check('overdose gets safety handling', classify('I swallowed too many tablets').safety === 'overdose');
    check('emotion is retained', classify('I am exhausted and frustrated, but help me finish this.').emotionalState !== 'neutral');
    check('module fallback is general-purpose', fallbackPlan('Help me write a product memo.').currentTopic !== 'CAT preparation');
    return checks;
  }

  return { LEVELS:LEVELS, STRATEGIES:STRATEGIES.slice(), GENERAL_CORE:GENERAL_CORE,
    classify:classify, fallbackPlan:fallbackPlan, tokens:tokens, isContinuationRequest:isContinuationRequest, selectRelevantMemory:selectRelevantMemory,
    goalIsRelevant:goalIsRelevant, buildTurnDirective:buildTurnDirective, composeSystemInstruction:composeSystemInstruction,
    buildSafetyResponse:buildSafetyResponse, runMargGeneralIntelligenceTests:runMargGeneralIntelligenceTests };
});
