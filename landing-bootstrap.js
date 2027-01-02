(function() {
  'use strict';

  /* Fail-closed environment gate: same rule as the top of marg-app.js. Nothing below runs, so neither the app bundle
     nor any Supabase request is started on a blocked page. */
  if (typeof window !== 'undefined' && window.location && window.document && (
      (window.MARG_ENV && window.MARG_ENV.blocked === true) ||
      (!window.MARG_ENV && !/^((www\.)?trymarg\.com|marg-five\.vercel\.app|localhost|127\.0\.0\.1|\[::1\])$/i.test(String(window.location.hostname || ''))))) {
    return;
  }

  var MARG_IS_STAGING = typeof window !== 'undefined' && !!window.MARG_ENV && window.MARG_ENV.name === 'staging';
  var SUPABASE_URL = MARG_IS_STAGING ? window.MARG_ENV.supabaseUrl : 'https://kduqtrumhveteyjkyltf.supabase.co';
  var SUPABASE_ANON_KEY = MARG_IS_STAGING ? window.MARG_ENV.anonKey : 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYXNlIiwicmVmIjoia2R1cXRydW1odmV0ZXlqa3lsdGYiLCJyb2xlIjoiYW5vbiIsImlhdCI6MTc3OTE2NzQzMywiZXhwIjoyMDk0NzQzNDMzfQ.iUmZLf_GaeTyv2xD0VYY7sYEiTgavQVbITmc-KC6ZPo';
  var APP_BUNDLE_URL = '/marg-app.js?v=20270102-deep2';
  var INTELLIGENCE_URL = '/marg-intelligence.js?v=20261231-safety2';
  var THREAD_CONTEXT_URL = '/marg-thread-context.js?v=20261129-context1';
  var MODEL_ROUTER_URL = '/marg-model-router.js?v=20261201-routing1';
  var TOOLS_URL = '/marg-tools.js?v=20261201-tools1';
  var PILOT_URL = '/marg-pilot.js?v=20261201-pilot1';
  var HOMEPAGE_INTENT_STORAGE_KEY = 'marg_pending_homepage_intent_v1';
  var HOMEPAGE_DESTINATION_STORAGE_KEY = 'marg_pending_homepage_destination_v1';
  var DEEP_LINK_QUESTION_STORAGE_KEY = 'marg_pending_deep_link_question_v1';
  var VISITOR_STORAGE_KEY = 'marg_acquisition_visitor_v1';
  var INTENT_MAX_AGE_MS = 86400000;
  var pageViewId = makeId('page-view');
  var appLoadPromise = null;
  var selectedProblemKey = '';
  var homepageTextTypedTracked = false;
  var homepagePlaceholderTimer = null;
  var HOMEPAGE_CHAT_PLACEHOLDERS = [
    'Explain a difficult idea with a simple example…',
    'Help me compare two options without assuming the answer…',
    'Draft a concise message that gets the point across…',
    'I keep abandoning my weekly plan when work gets busy…',
    'My results dropped, but do not infer the cause from the numbers alone…'
  ];

  var HOMEPAGE_DESTINATIONS = {
    chat:{
      kicker:'Mentor chat',
      title:'Bring Marg the problem that is actually on your mind.',
      copy:'Ask a quick question, create something useful, or work through a decision, recurring problem or ongoing objective.',
      outcome:'After Google: Marg opens Mentor Chat, ready to continue from what you chose here.'
    }
  };

  var PATTERNS = {
    focus_habits:{
      intent:'I keep starting things and then dropping them.',
      context:'',
      question:'A task you planned stops feeling urgent halfway through. What do you usually do?',
      options:[
        { id:'switch_task', label:'Start something new that feels more exciting.' },
        { id:'wait_mood', label:'Wait until I feel motivated again.' },
        { id:'shrink_task', label:'Cut the task down to a smaller first step and finish that.' }
      ],
      results:{
        switch_task:{ code:'novelty_switching', title:'That is the tell—a new start relieves the discomfort of the unfinished one.', body:'The pattern may be about the dip in the middle of a task, not about discipline. It is a hypothesis: marking where you usually stop would test it.' },
        wait_mood:{ code:'motivation_dependency', title:'That is the tell—you wait for a feeling before you allow yourself to continue.', body:'The work may stall because it depends on how you feel that day. It is a hypothesis: one session started at a fixed time, whatever the mood, would test it.' },
        shrink_task:{ code:'smaller_first_step', title:'That is the tell—you already know how to keep a task moving by making it smaller.', body:'Your difficulty may not be follow-through. It could be which tasks you start in the first place. This is a hypothesis to check against what actually happens next week.' }
      }
    },
    decision_stuck:{
      intent:'I am stuck on a decision and keep going back and forth.',
      context:'',
      question:'You have two reasonable options. What do you usually do next?',
      options:[
        { id:'more_information', label:'Look for more information before deciding.' },
        { id:'ask_others', label:'Ask several people what they would do.' },
        { id:'set_deadline', label:'Set a date to decide and write down what would change my mind.' }
      ],
      results:{
        more_information:{ code:'information_loop', title:'That is the tell—more information feels safer than a choice, even when it stopped changing the answer.', body:'The decision may be waiting on a risk you have not named, not on facts. It is a hypothesis: writing down what you are afraid of in each option would test it.' },
        ask_others:{ code:'outsourced_judgement', title:'That is the tell—you look for agreement from outside before you trust your own read.', body:'Other views may be adding noise rather than clarity. It is a hypothesis: stating your own preference first, before asking, would test it.' },
        set_deadline:{ code:'decision_rule', title:'That is the tell—you already have a way to close a decision.', body:'The stuck point may be elsewhere, such as acting on the decision once it is made. This is a hypothesis to test with the next decision you make.' }
      }
    },
    plan_time:{
      intent:'My plan falls apart once the week gets busy.',
      context:'',
      question:'On the first day your plan slips, what usually happens?',
      options:[
        { id:'restart_monday', label:'I drop it and plan to restart next Monday.' },
        { id:'catch_up', label:'I try to catch up by doing double the next day.' },
        { id:'trim_plan', label:'I cut the plan down to what is still possible.' }
      ],
      results:{
        restart_monday:{ code:'all_or_nothing_reset', title:'That is the tell—one missed day turns into a missed week because the plan has no way to bend.', body:'The plan may be too rigid, not too ambitious. It is a hypothesis: a smaller version of the plan for busy days would test it.' },
        catch_up:{ code:'catch_up_overload', title:'That is the tell—you pay back a missed day with an overloaded one.', body:'The overload may be what breaks the plan on day three. It is a hypothesis: skipping the missed work instead of repaying it would test it.' },
        trim_plan:{ code:'plan_adjustment', title:'That is the tell—you already adjust the plan instead of abandoning it.', body:'The problem may be the size of the first version of the plan, not what you do when it slips. This is a hypothesis to check against your next busy week.' }
      }
    },
    learning_stall:{
      intent:'I am learning something new and I have stopped making progress.',
      context:'',
      question:'You hit a part you do not understand. What do you usually do?',
      options:[
        { id:'reread', label:'Go back over the same material again.' },
        { id:'skip_ahead', label:'Skip ahead and hope it makes sense later.' },
        { id:'test_myself', label:'Try to explain it or use it, and see where it breaks.' }
      ],
      results:{
        reread:{ code:'rereading_without_testing', title:'That is the tell—going over the material again feels like progress without showing where the gap is.', body:'The gap may be one specific step you have not located yet. It is a hypothesis: explaining that part aloud, without notes, would test it.' },
        skip_ahead:{ code:'gap_accumulation', title:'That is the tell—the unclear part follows you into the next one.', body:'Later material may be hard because of the skipped part. It is a hypothesis: going back to that one part first would test it.' },
        test_myself:{ code:'active_testing', title:'That is the tell—you already look for where your understanding breaks.', body:'The stall may come from something else, such as the amount of time or the order of topics. This is a hypothesis to check against your next session.' }
      }
    },
    something_else:{
      intent:'Something else keeps getting in the way of my goal. Help me identify the real pattern.',
      context:'',
      question:'On a day your plan for the goal collapses, what usually happens first?',
      options:[
        { id:'source_reset', label:'I compare plans or tools before starting.' },
        { id:'switching', label:'I switch to something easier when the work feels hard.' },
        { id:'avoid_evidence', label:'I keep busy but avoid checking whether it is working.' }
      ],
      results:{
        source_reset:{ code:'system_reset', title:'That is the tell—doubt about one tool makes you reopen the design of the whole system.', body:'The problem may not be in the plan itself. It is a hypothesis: keeping the plan fixed for one week would test it.' },
        switching:{ code:'discomfort_switching', title:'That is the tell—the moment the work gets hard, you change what you are doing.', body:'The difficulty may be where the work stops being easy. It is a hypothesis: staying with the hard part for a set time would test it.' },
        avoid_evidence:{ code:'evaluation_avoidance', title:'That is the tell—you keep the work active while avoiding the parts that could show whether it works.', body:'The problem may be what you measure, not how much you do. This is a hypothesis to test with one small, honest check.' }
      }
    }
  };
  // The authenticated bundle reuses the exact same locally scored checks after
  // OAuth/BFCache restoration. Keeping one runtime source prevents the public
  // and signed-in handoff from drifting apart.
  window.__MARG_PREAUTH_PATTERNS__ = PATTERNS;

  // Meta currently places the ad ID in utm_term and the ad-set ID in
  // utm_content. Keeping this map in the landing shell makes creative matching
  // adjustable without touching the authenticated application.
  var CAMPAIGN_DIAGNOSIS_MAP = {};

  function makeId(prefix) {
    try {
      if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
    } catch(e) {}
    return String(prefix || 'event') + '-' + Date.now() + '-' + Math.random().toString(36).slice(2, 10);
  }

  function safeGet(key) {
    try { return localStorage.getItem(key); } catch(e) { return null; }
  }

  function safeSet(key, value) {
    try { localStorage.setItem(key, value); return true; } catch(e) { return false; }
  }

  function safeRemove(key) {
    try { localStorage.removeItem(key); } catch(e) {}
  }

  function getVisitorId() {
    var existing = safeGet(VISITOR_STORAGE_KEY);
    if (existing) return existing;
    var created = makeId('visitor');
    safeSet(VISITOR_STORAGE_KEY, created);
    return created;
  }

  function getAttribution() {
    var result = { entry_path:String(window.location.pathname || '/').replace(/^\/chat\/[a-f0-9-]{36}\/?$/i, '/chat').slice(0, 120) };
    try {
      var params = new URLSearchParams(window.location.search || '');
      ['utm_source','utm_medium','utm_campaign','utm_content','utm_term','campaign_id','adset_id','ad_id','fbclid'].forEach(function(key) {
        var value = params.get(key);
        if (value) result[key] = String(value).slice(0, 160);
      });
    } catch(e) {}
    return result;
  }

  function sendAcquisitionEvent(eventType, metadata, eventPageViewId) {
    var safeMetadata = Object.assign({ entry_point:'homepage_chat_intent' }, getAttribution(), metadata || {});
    delete safeMetadata.text;
    delete safeMetadata.email;
    var payload = {
      id:makeId(eventType),
      visitor_id:getVisitorId(),
      page_view_id:String(eventPageViewId || pageViewId),
      user_id:null,
      event_type:eventType,
      occurred_at:new Date().toISOString(),
      metadata:safeMetadata
    };
    try {
      fetch(SUPABASE_URL + '/rest/v1/acquisition_funnel_events', {
        method:'POST',
        headers:{
          'Content-Type':'application/json',
          'apikey':SUPABASE_ANON_KEY,
          'Authorization':'Bearer ' + SUPABASE_ANON_KEY,
          'Prefer':'return=minimal'
        },
        body:JSON.stringify(payload),
        keepalive:true
      }).catch(function() {});
    } catch(e) {}
    try {
      if (typeof window.gtag === 'function') window.gtag('event', eventType, safeMetadata);
    } catch(e) {}
    return payload;
  }

  function normalizeIntentText(value) {
    return String(value || '').replace(/\u0000/g, '').trim().slice(0, 12000);
  }

  function readIntent() {
    try {
      var intent = JSON.parse(safeGet(HOMEPAGE_INTENT_STORAGE_KEY) || 'null');
      if (!intent || !intent.text || !intent.createdAt || Date.now() - Number(intent.createdAt) > INTENT_MAX_AGE_MS) {
        safeRemove(HOMEPAGE_INTENT_STORAGE_KEY);
        return null;
      }
      return intent;
    } catch(e) {
      safeRemove(HOMEPAGE_INTENT_STORAGE_KEY);
      return null;
    }
  }

  function writeIntent(intent) {
    if (!intent || !normalizeIntentText(intent.text)) return null;
    var stored = {
      id:String(intent.id || makeId('homepage')),
      text:normalizeIntentText(intent.text),
      source:'homepage',
      pageViewId:String(intent.pageViewId || pageViewId),
      createdAt:Number(intent.createdAt) || Date.now(),
      updatedAt:Date.now(),
      status:String(intent.status || 'previewed'),
      failureMessage:String(intent.failureMessage || ''),
      problemKey:String(intent.problemKey || ''),
      diagnosticAnswer:String(intent.diagnosticAnswer || ''),
      diagnosticResult:String(intent.diagnosticResult || ''),
      diagnosticCompleted:!!intent.diagnosticCompleted,
      visibleUserText:normalizeIntentText(intent.visibleUserText || ''),
      visibleDiagnosisText:normalizeIntentText(intent.visibleDiagnosisText || ''),
      handoffType:String(intent.handoffType || ''),
      funnel_intent_entered:!!intent.funnel_intent_entered,
      funnel_first_message_sent:!!intent.funnel_first_message_sent
    };
    safeSet(HOMEPAGE_INTENT_STORAGE_KEY, JSON.stringify(stored));
    return stored;
  }

  function setHomepageChatStatus(message, type) {
    var status = document.getElementById('homepage-chat-status');
    if (!status) return;
    status.textContent = message || '';
    status.style.color = type === 'error' ? '#A4382F' : type === 'success' ? '#2F6B4F' : '#2F6B4F';
  }

  function resizeHomepageChatInput(input) {
    if (!input) return;
    input.style.height = 'auto';
    input.style.height = Math.min(Math.max(input.scrollHeight, 46), 116) + 'px';
  }

  function homepageChatInputChanged(input) {
    resizeHomepageChatInput(input);
    var text = normalizeIntentText(input && input.value);
    setHomepageChatStatus('', '');
    if (text && !homepageTextTypedTracked) {
      homepageTextTypedTracked = true;
      sendAcquisitionEvent('homepage_text_typed', {
        source:'homepage_chat',
        length_bucket:text.length < 25 ? 'short' : text.length < 100 ? 'medium' : 'long'
      });
    }
  }

  function homepageChatKeydown(event) {
    if (!event || event.key !== 'Enter' || event.shiftKey) return;
    event.preventDefault();
    submitHomepageChat(event);
  }

  function useHomepageChatPrompt(text) {
    var input = document.getElementById('homepage-chat-input');
    if (!input) return false;
    input.value = normalizeIntentText(text);
    homepageChatInputChanged(input);
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
    return false;
  }

  function focusHomepageChat() {
    var shell = document.getElementById('homepage-chat-entry');
    var input = document.getElementById('homepage-chat-input');
    if (shell) shell.scrollIntoView({ behavior:'smooth', block:'center' });
    if (input) setTimeout(function() { input.focus({ preventScroll:true }); }, 260);
    return false;
  }

  function submitHomepageChat(event) {
    if (event && typeof event.preventDefault === 'function') event.preventDefault();
    var input = document.getElementById('homepage-chat-input');
    var text = normalizeIntentText(input && input.value);
    if (!text) {
      setHomepageChatStatus('Type the problem you want Marg to continue with.', 'error');
      if (input) input.focus();
      return false;
    }
    safeRemove(HOMEPAGE_DESTINATION_STORAGE_KEY);
    var existing = readIntent();
    var sameMessage = existing && normalizeIntentText(existing.visibleUserText || existing.text) === text;
    var intent = writeIntent({
      id:sameMessage ? existing.id : makeId('homepage-chat'),
      text:text,
      visibleUserText:text,
      visibleDiagnosisText:'',
      handoffType:'homepage_chat',
      pageViewId:sameMessage ? existing.pageViewId : pageViewId,
      createdAt:sameMessage ? existing.createdAt : Date.now(),
      status:'auth_started',
      funnel_intent_entered:sameMessage ? !!existing.funnel_intent_entered : true
    });
    if (!intent) {
      setHomepageChatStatus('That message could not be saved. Try once more.', 'error');
      return false;
    }
    if (!sameMessage || !existing.funnel_intent_entered) {
      sendAcquisitionEvent('homepage_intent_entered', { source:'homepage_chat' }, intent.pageViewId);
    }
    sendAcquisitionEvent('auth_started', { source:'homepage_chat' }, intent.pageViewId);
    var button = document.getElementById('homepage-chat-send');
    if (button) button.disabled = true;
    setHomepageChatStatus('Saved. Opening Google sign-in…', 'success');
    startLogin({ funnelAlreadyTracked:true });
    return false;
  }

  function startDirectHomepageLogin() {
    // Direct signup means exactly that: do not accidentally auto-send a stale
    // message or old workspace choice left behind by a cancelled OAuth trip.
    safeRemove(HOMEPAGE_INTENT_STORAGE_KEY);
    safeRemove(HOMEPAGE_DESTINATION_STORAGE_KEY);
    setHomepageChatStatus('Opening Google sign-in…', 'success');
    startLogin();
    return false;
  }

  function startHomepagePlaceholderRotation() {
    if (homepagePlaceholderTimer || window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var index = 0;
    homepagePlaceholderTimer = window.setInterval(function() {
      var input = document.getElementById('homepage-chat-input');
      if (!input || input.hasAttribute('data-fixed-placeholder') || document.activeElement === input || normalizeIntentText(input.value)) return;
      index = (index + 1) % HOMEPAGE_CHAT_PLACEHOLDERS.length;
      input.placeholder = HOMEPAGE_CHAT_PLACEHOLDERS[index];
    }, 2800);
  }

  function restoreHomepageChatDraft(intent) {
    if (!intent || intent.problemKey || intent.handoffType !== 'homepage_chat') return false;
    var input = document.getElementById('homepage-chat-input');
    if (!input) return false;
    input.value = normalizeIntentText(intent.visibleUserText || intent.text);
    resizeHomepageChatInput(input);
    setHomepageChatStatus('Your message is still saved.', 'success');
    return true;
  }

  function readDestination() {
    try {
      var destination = JSON.parse(safeGet(HOMEPAGE_DESTINATION_STORAGE_KEY) || 'null');
      if (!destination || !HOMEPAGE_DESTINATIONS[destination.destination] || !destination.createdAt || Date.now() - Number(destination.createdAt) > INTENT_MAX_AGE_MS) {
        safeRemove(HOMEPAGE_DESTINATION_STORAGE_KEY);
        return null;
      }
      return destination;
    } catch(e) {
      safeRemove(HOMEPAGE_DESTINATION_STORAGE_KEY);
      return null;
    }
  }

  function writeDestination(destination) {
    if (!destination || !HOMEPAGE_DESTINATIONS[destination.destination]) return null;
    var stored = {
      id:String(destination.id || makeId('destination')),
      destination:String(destination.destination),
      source:'homepage_product',
      pageViewId:String(destination.pageViewId || pageViewId),
      createdAt:Number(destination.createdAt) || Date.now(),
      updatedAt:Date.now(),
      status:String(destination.status || 'selected'),
      funnel_intent_entered:!!destination.funnel_intent_entered
    };
    safeSet(HOMEPAGE_DESTINATION_STORAGE_KEY, JSON.stringify(stored));
    return stored;
  }

  function renderEntrySelection(entryKey) {
    var shell = document.getElementById('homepage-entry');
    var diagnostic = document.getElementById('homepage-diagnostic-entry');
    var preview = document.getElementById('landing-destination-preview');
    Array.prototype.forEach.call(document.querySelectorAll('.landing-entry-card'), function(card) {
      var selected = card.getAttribute('data-entry-key') === entryKey;
      card.classList.toggle('selected', selected);
      card.setAttribute('aria-pressed', selected ? 'true' : 'false');
    });
    if (shell) shell.classList.toggle('has-selection', !!entryKey);
    if (diagnostic) diagnostic.classList.toggle('entry-visible', entryKey === 'diagnosis');
    if (preview) preview.classList.toggle('visible', !!entryKey && entryKey !== 'diagnosis');
  }

  function renderDestinationPreview(destination) {
    var config = HOMEPAGE_DESTINATIONS[destination && destination.destination];
    if (!config) return false;
    renderEntrySelection(destination.destination);
    var kicker = document.getElementById('landing-destination-kicker');
    var title = document.getElementById('landing-destination-title');
    var copy = document.getElementById('landing-destination-copy');
    var outcome = document.getElementById('landing-destination-outcome');
    if (kicker) kicker.textContent = config.kicker;
    if (title) title.textContent = config.title;
    if (copy) copy.textContent = config.copy;
    if (outcome) outcome.textContent = config.outcome;
    return true;
  }

  function chooseEntry(entryKey, options) {
    if (entryKey === 'diagnosis') {
      safeRemove(HOMEPAGE_DESTINATION_STORAGE_KEY);
      renderEntrySelection('diagnosis');
      var diagnostic = document.getElementById('homepage-diagnostic-entry');
      if (!(options && options.restoring) && diagnostic) diagnostic.scrollIntoView({ behavior:'smooth', block:'nearest' });
      return true;
    }
    if (!HOMEPAGE_DESTINATIONS[entryKey]) return false;
    safeRemove(HOMEPAGE_INTENT_STORAGE_KEY);
    var existing = readDestination();
    var isNew = !existing || existing.destination !== entryKey;
    var destination = writeDestination({
      id:isNew ? makeId('destination') : existing.id,
      destination:entryKey,
      pageViewId:isNew ? pageViewId : existing.pageViewId,
      createdAt:isNew ? Date.now() : existing.createdAt,
      status:'selected',
      funnel_intent_entered:isNew ? false : existing.funnel_intent_entered
    });
    if (!destination) return false;
    renderDestinationPreview(destination);
    if (!(options && options.restoring) && !destination.funnel_intent_entered) {
      sendAcquisitionEvent('homepage_intent_entered', { source:'homepage_product', destination:entryKey }, destination.pageViewId);
      writeDestination(Object.assign({}, destination, { funnel_intent_entered:true }));
    }
    return true;
  }

  function changeEntry() {
    safeRemove(HOMEPAGE_DESTINATION_STORAGE_KEY);
    safeRemove(HOMEPAGE_INTENT_STORAGE_KEY);
    selectedProblemKey = '';
    var diagnostic = document.getElementById('homepage-diagnostic-entry');
    if (diagnostic) diagnostic.classList.remove('has-selection', 'entry-visible');
    var diagnosisPreview = document.getElementById('homepage-diagnosis-preview');
    if (diagnosisPreview) diagnosisPreview.classList.remove('visible');
    renderEntrySelection('');
    focusEntry();
  }

  function focusEntry() {
    var shell = document.getElementById('homepage-entry');
    if (!shell) return false;
    shell.scrollIntoView({ behavior:'smooth', block:'center' });
    var selected = shell.querySelector('.landing-entry-card.selected');
    var first = shell.querySelector('.landing-entry-card');
    var target = selected || first;
    if (target && typeof target.focus === 'function') setTimeout(function() { target.focus({ preventScroll:true }); }, 250);
    return false;
  }

  function continueDestination() {
    var destination = readDestination();
    if (!destination) return focusEntry();
    destination = writeDestination(Object.assign({}, destination, { status:'auth_started' }));
    sendAcquisitionEvent('auth_started', { source:'homepage_product', destination:destination.destination }, destination.pageViewId);
    var button = document.getElementById('landing-destination-google');
    if (button) { button.disabled = true; button.textContent = 'Opening Google…'; }
    startLogin({ funnelAlreadyTracked:true });
    return true;
  }

  function captureDeepLinkQuestion() {
    try {
      var params = new URLSearchParams(window.location.search || '');
      if (!params.has('q')) return false;
      var question = normalizeIntentText(params.get('q'));
      if (question) safeSet(DEEP_LINK_QUESTION_STORAGE_KEY, JSON.stringify({ text:question, createdAt:Date.now() }));
      params.delete('q');
      var query = params.toString();
      window.history.replaceState({}, document.title, window.location.pathname + (query ? '?' + query : '') + window.location.hash);
      return !!question;
    } catch(e) { return false; }
  }

  function getCampaignDiagnosisKey() {
    var values = [];
    try {
      var params = new URLSearchParams(window.location.search || '');
      ['ad_id','utm_term','adset_id','utm_content','utm_campaign','utm_source'].forEach(function(key) {
        var value = params.get(key);
        if (value) values.push(String(value));
      });
    } catch(e) {}
    for (var i = 0; i < values.length; i++) {
      if (CAMPAIGN_DIAGNOSIS_MAP[values[i]]) return CAMPAIGN_DIAGNOSIS_MAP[values[i]];
    }
    return '';
  }

  function prioritizeCampaignOption() {
    var key = getCampaignDiagnosisKey();
    if (!key) return '';
    var container = document.querySelector('.homepage-problem-options');
    var matched = container && container.querySelector('[data-problem-key="' + key + '"]');
    if (!container || !matched) return '';
    container.insertBefore(matched, container.firstElementChild);
    matched.classList.add('campaign-match');
    matched.setAttribute('data-campaign-priority', 'first');
    var note = document.getElementById('homepage-campaign-note');
    if (note) note.classList.add('visible');
    document.documentElement.setAttribute('data-campaign-diagnosis', key);
    return key;
  }

  function personalizeHomepageChatPlaceholder(problemKey) {
    var pattern = PATTERNS[problemKey];
    var input = document.getElementById('homepage-chat-input');
    if (!pattern || !input || normalizeIntentText(input.value)) return false;
    input.placeholder = pattern.intent.replace(/^In\s+/i, '').replace(/^My\s+/i, 'My ');
    return true;
  }

  function setEntryStatus(message, type) {
    var status = document.getElementById('homepage-preview-note');
    if (!status) return;
    status.textContent = message || '';
    status.className = 'homepage-preview-note' + (type ? ' ' + type : '');
  }

  function buildDiagnosticMessage(pattern, option, result) {
    return [
      pattern.intent,
      'In Marg\'s 20-second check, I chose: "' + option.label + '"',
      'That points to a working hypothesis: ' + result.title + ' ' + result.body,
      'Treat this as a hypothesis, not a confirmed diagnosis. Continue from this evidence and test it with one small check; do not restart generic onboarding.'
    ].join('\n\n');
  }

  function renderDiagnosticResult(pattern, intent) {
    var answerId = String(intent && intent.diagnosticAnswer || '');
    var option = pattern.options.filter(function(item) { return item.id === answerId; })[0];
    var result = pattern.results[answerId];
    var resultBox = document.getElementById('homepage-diagnostic-result');
    var title = document.getElementById('homepage-diagnosis-title');
    var body = document.getElementById('homepage-diagnosis-body');
    var actions = document.getElementById('homepage-diagnosis-actions');
    if (!option || !result || !resultBox || !title || !body) return false;
    Array.prototype.forEach.call(document.querySelectorAll('.homepage-check-option'), function(button) {
      var selected = button.getAttribute('data-answer-id') === answerId;
      button.classList.toggle('selected', selected);
      button.setAttribute('aria-pressed', selected ? 'true' : 'false');
      button.disabled = true;
    });
    title.textContent = 'Untested hypothesis: ' + String(result.title || '').replace(/^That is the tell—\s*/i, '');
    body.textContent = result.body;
    resultBox.classList.add('visible');
    if (actions) actions.classList.add('visible');
    setEntryStatus('One choice is not a diagnosis. Sign in to test this pattern properly—your result is already saved.', '');
    return true;
  }

  function renderDiagnosis(problemKey, intent) {
    var pattern = PATTERNS[problemKey];
    var diagnostic = document.getElementById('homepage-diagnostic-entry');
    var preview = document.getElementById('homepage-diagnosis-preview');
    var context = document.getElementById('homepage-check-context');
    var question = document.getElementById('homepage-check-question');
    var options = document.getElementById('homepage-check-options');
    var resultBox = document.getElementById('homepage-diagnostic-result');
    var actions = document.getElementById('homepage-diagnosis-actions');
    var button = document.getElementById('homepage-google-cta');
    if (!pattern || !preview || !context || !question || !options) return false;
    selectedProblemKey = problemKey;
    if (diagnostic) diagnostic.classList.add('has-selection');
    Array.prototype.forEach.call(document.querySelectorAll('.homepage-problem-option'), function(option) {
      var selected = option.getAttribute('data-problem-key') === problemKey;
      option.classList.toggle('selected', selected);
      option.setAttribute('aria-pressed', selected ? 'true' : 'false');
    });
    context.textContent = pattern.context;
    question.textContent = pattern.question;
    options.innerHTML = '';
    pattern.options.forEach(function(option, index) {
      var choice = document.createElement('button');
      choice.type = 'button';
      choice.className = 'homepage-check-option';
      choice.setAttribute('data-answer-id', option.id);
      choice.setAttribute('aria-pressed', 'false');
      choice.setAttribute('onclick', "answerHomepageDiagnostic('" + option.id + "')");
      choice.textContent = String.fromCharCode(65 + index) + '. ' + option.label;
      options.appendChild(choice);
    });
    if (resultBox) resultBox.classList.remove('visible');
    if (actions) actions.classList.remove('visible');
    preview.classList.add('visible');
    if (button) {
      button.disabled = false;
      if (button.lastChild) button.lastChild.textContent = ' Continue with Google';
    }
    if (intent && intent.diagnosticCompleted) renderDiagnosticResult(pattern, intent);
    else setEntryStatus('Choose the option you would actually pick. No Gemini call is used here.', '');
    return true;
  }

  function selectProblem(problemKey, options) {
    var pattern = PATTERNS[problemKey];
    if (!pattern) return false;
    renderEntrySelection('diagnosis');
    safeRemove(HOMEPAGE_DESTINATION_STORAGE_KEY);
    var restoring = !!(options && options.restoring);
    var existing = readIntent();
    var isNew = !existing || existing.problemKey !== problemKey;
    var intent = restoring && existing ? existing : writeIntent({
      id:isNew ? makeId('homepage') : existing.id,
      text:pattern.intent,
      problemKey:problemKey,
      pageViewId:isNew ? pageViewId : existing.pageViewId,
      createdAt:isNew ? Date.now() : existing.createdAt,
        status:'checking',
        diagnosticAnswer:'',
        diagnosticResult:'',
        diagnosticCompleted:false,
        funnel_intent_entered:isNew ? false : existing.funnel_intent_entered
    });
    if (!intent) return false;
    renderDiagnosis(problemKey, intent);
    if (!restoring && !intent.funnel_intent_entered) {
      sendAcquisitionEvent('homepage_intent_entered', { problem_key:problemKey, source:'homepage_diagnostic', campaign_match:getCampaignDiagnosisKey() || null }, intent.pageViewId);
      writeIntent(Object.assign({}, intent, { funnel_intent_entered:true }));
    }
    return true;
  }

  function answerDiagnostic(answerId) {
    var intent = readIntent();
    var pattern = intent && PATTERNS[intent.problemKey];
    if (!pattern || intent.diagnosticCompleted) return false;
    var option = pattern.options.filter(function(item) { return item.id === String(answerId || ''); })[0];
    var result = option && pattern.results[option.id];
    if (!option || !result) return false;
    var completed = writeIntent(Object.assign({}, intent, {
      text:buildDiagnosticMessage(pattern, option, result),
      status:'diagnosed',
      diagnosticAnswer:option.id,
      diagnosticResult:result.code,
      diagnosticCompleted:true
    }));
    if (!completed) return false;
    renderDiagnosticResult(pattern, completed);
    return true;
  }

  function resetDiagnosis() {
    selectedProblemKey = '';
    safeRemove(HOMEPAGE_INTENT_STORAGE_KEY);
    var diagnostic = document.getElementById('homepage-diagnostic-entry');
    if (diagnostic) diagnostic.classList.remove('has-selection');
    Array.prototype.forEach.call(document.querySelectorAll('.homepage-problem-option'), function(option) {
      option.classList.remove('selected');
      option.setAttribute('aria-pressed', 'false');
    });
    var preview = document.getElementById('homepage-diagnosis-preview');
    if (preview) preview.classList.remove('visible');
    focusDiagnosis();
  }

  function focusDiagnosis() {
    var diagnostic = document.getElementById('homepage-diagnostic-entry');
    if (!diagnostic) return false;
    var completedCta = diagnostic.querySelector('.homepage-diagnosis-actions.visible .homepage-google-cta');
    var activeChoice = diagnostic.querySelector('.homepage-check-option:not(:disabled)');
    var selectedProblem = diagnostic.querySelector('.homepage-problem-option.selected');
    var firstProblem = diagnostic.querySelector('.homepage-problem-option');
    var target = completedCta || activeChoice || selectedProblem || firstProblem || diagnostic;
    target.scrollIntoView({ behavior:'smooth', block:'center' });
    diagnostic.classList.remove('cta-focused');
    void diagnostic.offsetWidth;
    diagnostic.classList.add('cta-focused');
    setTimeout(function() { diagnostic.classList.remove('cta-focused'); }, 900);
    setTimeout(function() {
      if (target && typeof target.focus === 'function') target.focus({ preventScroll:true });
    }, 350);
    return true;
  }

  function startLogin(options) {
    var intent = readIntent();
    var destination = readDestination();
    if (!options || !options.funnelAlreadyTracked) {
      sendAcquisitionEvent('auth_started', {
        source:intent ? (intent.handoffType === 'homepage_chat' ? 'homepage_chat' : 'homepage_diagnostic') : destination ? 'homepage_product' : 'direct_login',
        problem_key:intent && intent.problemKey || null,
        destination:destination && destination.destination || null
      }, intent && intent.pageViewId || destination && destination.pageViewId);
    }
    if (safeGet('marg_token')) {
      loadAuthenticatedApp().catch(function() {});
      return;
    }
    var redirectUrl = window.location.origin + window.location.pathname + window.location.search;
    window.location.href = SUPABASE_URL + '/auth/v1/authorize?provider=google&redirect_to=' + encodeURIComponent(redirectUrl);
  }

  function continueDiagnosis() {
    var intent = readIntent();
    if (!intent) return focusDiagnosis();
    if (!intent.diagnosticCompleted) {
      setEntryStatus('Choose one answer first—Marg needs one real decision before it makes a read.', 'error');
      var firstChoice = document.querySelector('.homepage-check-option');
      if (firstChoice) firstChoice.focus();
      return false;
    }
    writeIntent(Object.assign({}, intent, { status:'auth_started' }));
    sendAcquisitionEvent('auth_started', { source:'homepage_diagnostic', problem_key:intent.problemKey || null, diagnostic_result:intent.diagnosticResult || null, diagnostic_answer:intent.diagnosticAnswer || null }, intent.pageViewId);
    var button = document.getElementById('homepage-google-cta');
    if (button) {
      button.disabled = true;
      if (button.lastChild) button.lastChild.textContent = ' Opening Google…';
    }
    setEntryStatus('Saved. Opening Google sign-in…', 'success');
    startLogin({ funnelAlreadyTracked:true });
    return true;
  }

  function showLegalPage(id) {
    Array.prototype.forEach.call(document.querySelectorAll('.legal-section'), function(section) { section.classList.remove('active'); });
    Array.prototype.forEach.call(document.querySelectorAll('#landing-page > section:not(.legal-section), #landing-page > footer'), function(section) { section.style.display = 'none'; });
    var selected = document.getElementById(id);
    if (selected) selected.classList.add('active');
    window.scrollTo(0, 0);
  }

  function showLandingMain() {
    Array.prototype.forEach.call(document.querySelectorAll('.legal-section'), function(section) { section.classList.remove('active'); });
    Array.prototype.forEach.call(document.querySelectorAll('#landing-page > section:not(.legal-section), #landing-page > footer'), function(section) { section.style.display = ''; });
    window.scrollTo(0, 0);
  }

  // The app file is large. On a weak connection say that it is still coming,
  // and give a way to try again instead of a silent loading screen.
  function showLoadNotice(screen, message) {
    if (!screen) return;
    var notice = document.getElementById('marg-load-notice');
    if (!notice) {
      notice = document.createElement('div');
      notice.id = 'marg-load-notice';
      notice.setAttribute('role', 'status');
      notice.style.cssText = 'display:flex;flex-direction:column;align-items:center;gap:12px;max-width:300px;padding:0 16px;text-align:center;font:400 14px/1.5 Inter,system-ui,sans-serif;color:#12291F;';
      var text = document.createElement('div');
      var retry = document.createElement('button');
      retry.type = 'button';
      retry.textContent = 'Retry';
      retry.style.cssText = 'min-height:44px;padding:10px 24px;border:1px solid rgba(47,107,79,0.45);border-radius:10px;background:rgba(47,107,79,0.1);color:#2F6B4F;font:600 14px Inter,system-ui,sans-serif;cursor:pointer;';
      retry.addEventListener('click', function() { window.location.reload(); });
      notice.appendChild(text);
      notice.appendChild(retry);
      screen.appendChild(notice);
    }
    notice.children[0].textContent = message;
  }

  function loadAuthenticatedApp() {
    if (appLoadPromise) return appLoadPromise;
    appLoadPromise = new Promise(function(resolve, reject) {
      var loading = document.getElementById('loading-screen');
      var landing = document.getElementById('landing-page');
      if (loading) loading.style.display = 'flex';
      if (landing) landing.style.display = 'none';
      var slowTimer = setTimeout(function() { showLoadNotice(loading, 'Still loading. Your connection looks slow.'); }, 12000);
      function loadScript(src, asynchronous) {
        return new Promise(function(resolveScript, rejectScript) {
          var script = document.createElement('script');
          script.src = src;
          script.async = asynchronous === true;
          script.onload = function() { resolveScript(); };
          script.onerror = function() { rejectScript(new Error('Failed to load ' + src)); };
          document.body.appendChild(script);
        });
      }
      function loadOptionalCapability(name, src) {
        // These modules expose advisory/offline APIs only. They are not an
        // authorization boundary and ordinary startup must never depend on
        // them. Dynamic async loading also keeps each request independent.
        return loadScript(src, true).catch(function() {
          // Fixed labels only: never include a URL, error object, stack,
          // credentials or request/user data in this browser diagnostic.
          console.warn('Marg optional capability unavailable: ' + name + '.');
          return null;
        });
      }
      // Intentionally not awaited by the core chain. A missing advisory
      // router, dormant tool boundary or inactive pilot helper cannot block
      // intelligence, vision or the authenticated application. Successful
      // modules become available independently when their own script loads.
      loadOptionalCapability('model-router', MODEL_ROUTER_URL);
      loadOptionalCapability('tools', TOOLS_URL);
      loadOptionalCapability('pilot', PILOT_URL);
      loadScript(THREAD_CONTEXT_URL).catch(function(error) {
        // Thread context improves continuity, but the app has an explicit
        // bounded-history fallback. A transient optional-module failure must
        // not make authentication or the entire product unavailable.
        console.warn('Marg thread context unavailable; continuing with bounded chat history.', error && error.message || error);
      }).then(function() { return loadScript(INTELLIGENCE_URL); }).then(function() { return loadScript(APP_BUNDLE_URL); }).then(function() {
        if (typeof window.__MARG_AUTH_APP_INIT__ !== 'function') {
          reject(new Error('Authenticated app did not expose its initializer'));
          return;
        }
        clearTimeout(slowTimer);
        var notice = document.getElementById('marg-load-notice');
        if (notice && notice.remove) notice.remove();
        return Promise.resolve(window.__MARG_AUTH_APP_INIT__());
      }).then(resolve, function(error) {
        clearTimeout(slowTimer);
        if (loading) loading.style.display = 'none';
        if (landing) landing.style.display = 'flex';
        setEntryStatus('Marg could not finish loading. Check your connection and try again.', 'error');
        reject(error);
      });
    });
    return appLoadPromise;
  }

  function hasGuestTabSession() {
    try { return !!window.sessionStorage.getItem('marg_guest_session_v1'); } catch (error) { return false; }
  }

  function needsAuthenticatedApp() {
    return /(?:^|[#&])access_token=/.test(window.location.hash || '') || !!safeGet('marg_token') || hasGuestTabSession();
  }

  function initializeLandingShell() {
    // An email link can land here: send password resets and expired links to their pages.
    var linkHash = window.location.hash || '';
    if (/(?:^|[#&])type=recovery(?:&|$)/.test(linkHash)) { window.location.replace('/reset-password' + linkHash); return; }
    if (/(?:^|[#&])error_code=otp_expired/.test(linkHash)) { window.location.replace('/sign-in' + linkHash); return; }
    captureDeepLinkQuestion();
    var loading = document.getElementById('loading-screen');
    var landing = document.getElementById('landing-page');
    if (loading) loading.style.display = 'none';
    if (landing) landing.style.display = 'flex';
    var campaignKey = prioritizeCampaignOption();
    personalizeHomepageChatPlaceholder(campaignKey);
    var intent = readIntent();
    var destination = readDestination();
    if (intent && intent.handoffType === 'homepage_chat') restoreHomepageChatDraft(intent);
    else if (destination && document.getElementById('homepage-entry')) renderDestinationPreview(destination);
    else if (document.getElementById('homepage-diagnostic-entry') && intent && intent.problemKey && PATTERNS[intent.problemKey]) selectProblem(intent.problemKey, { restoring:true });
    startHomepagePlaceholderRotation();
    window.__MARG_LANDING_VISIBLE_TRACKED__ = true;
    sendAcquisitionEvent('homepage_chat_visible', { campaign_match:campaignKey || null });
    document.documentElement.classList.add('marg-landing-ready');
    if (needsAuthenticatedApp()) loadAuthenticatedApp().catch(function() {});
  }

  window.selectHomepageProblem = selectProblem;
  window.submitHomepageChat = submitHomepageChat;
  window.homepageChatInputChanged = homepageChatInputChanged;
  window.homepageChatKeydown = homepageChatKeydown;
  window.useHomepageChatPrompt = useHomepageChatPrompt;
  window.focusHomepageChat = focusHomepageChat;
  window.startDirectHomepageLogin = startDirectHomepageLogin;
  window.chooseHomepageEntry = chooseEntry;
  window.changeHomepageEntry = changeEntry;
  window.focusHomepageEntry = focusEntry;
  window.continueHomepageDestination = continueDestination;
  window.answerHomepageDiagnostic = answerDiagnostic;
  window.resetHomepageDiagnosis = resetDiagnosis;
  window.focusHomepageDiagnosis = focusDiagnosis;
  window.continueHomepageDiagnosis = continueDiagnosis;
  window.startLogin = startLogin;
  window.showLegalPage = showLegalPage;
  window.showLandingMain = showLandingMain;
  window.getCampaignDiagnosisKey = getCampaignDiagnosisKey;
  window.prioritizeCampaignOption = prioritizeCampaignOption;
  window.loadAuthenticatedMargApp = loadAuthenticatedApp;
  window.__MARG_LANDING_BOOTSTRAP__ = { initialize:initializeLandingShell, loadAuthenticatedApp:loadAuthenticatedApp };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initializeLandingShell, { once:true });
  else initializeLandingShell();
})();
