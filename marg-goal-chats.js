/* Each goal on My Goals keeps its own chats and memory. A goal gets one database goal the first time it needs one;
 * the chat, prompt and memory rules for that goal live in marg-app.js. No exam or subject is named here. */
(function (root) {
  'use strict';
  var creating = {};

  function on() { return !!(root.MargGoals && root.MargGoals.isEnabled(root)); }
  function say(text) { if (typeof root.showComposerStatus === 'function') root.showComposerStatus(text, 'error', true); }

  // What the mentor is told about a goal inside its chats: the person's own words, as they are now.
  function remember(goals) {
    (goals || []).forEach(function (goal) {
      if (!goal || !goal.dbId) return;
      root.margGoalCache[goal.dbId] = { id:goal.dbId, title:goal.title, description:goal.step ? 'Current next step: ' + goal.step : '',
        desiredOutcome:goal.byDate ? 'Wanted by ' + goal.byDate : '', status:'active', origin:'created' };
    });
  }
  async function sync() {
    if (!on() || !root.MargSteps) return;
    try { remember(await root.MargSteps.load()); } catch (e) {}
  }
  function ensure(goal) {
    if (!on() || !goal) return Promise.resolve('');
    if (goal.dbId) { remember([goal]); return Promise.resolve(goal.dbId); }
    if (!creating[goal.id]) creating[goal.id] = (async function () {
      var result = await root.margGetWriteClient().createGoal({ title:goal.title, kind:'other' });
      if (result.state !== 'ok') { delete creating[goal.id]; say(result.error || 'That did not save. Try again.'); return ''; }
      var saved = Object.assign({}, goal, { dbId:result.goalId });
      await root.MargSteps.save(saved);
      remember([saved]);
      return result.goalId;
    })();
    return creating[goal.id];
  }
  async function start(goal) {
    var goalId = await ensure(goal);
    if (!goalId) return false;
    var opened = await root.margGoalsNewChat(goalId);
    if (opened === false) say('Could not start that chat. Wait a moment and try again.');
    return opened !== false;
  }
  function chatsOf(goal) {
    if (!goal || !goal.dbId) return [];
    return root.margChatThreads.filter(function (thread) { return root.margGoalScopes[thread.id] === goal.dbId; }).reverse();
  }
  function nameFor(threadId) {
    var goal = root.margGoalCache && root.margGoalCache[root.margGoalScopes[threadId]];
    return goal ? goal.title : '';
  }
  // The new chat is tied to the goal first, so a copied message can never sit outside it.
  async function copyInto(goal, thread, rows) {
    var goalId = await ensure(goal);
    if (!goalId) return false;
    return copyToScope(goalId, thread, rows);
  }
  async function copyToScope(goalId, thread, rows) {
    var linked = await root.margGetWriteClient().createGoalThread(goalId, thread.id, thread.title);
    if (linked.state !== 'ok') return false;
    var result = await root.sbFetch('chats', 'POST', rows);
    if (!result || !result.ok) return false;
    root.margGoalScopes[thread.id] = goalId;
    var local = root.margReadLocalGoalThreads(); local[thread.id] = goalId;
    try { root.localStorage.setItem(root.margGoalThreadsKey(), JSON.stringify(local)); } catch (e) {}
    return true;
  }
  // Removing a goal frees its place (ten are allowed). Its chats stay in the list.
  async function drop(goal) {
    if (!on() || !goal || !goal.dbId) return;
    try { await root.margPersistenceRequest('/rest/v1/rpc/archive_goal', { method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify({ p_goal:goal.dbId }) }); }
    catch (e) {}
  }

  root.MargGoalChats = { remember:remember, sync:sync, ensure:ensure, start:start, chatsOf:chatsOf, nameFor:nameFor, copyInto:copyInto, copyToScope:copyToScope, drop:drop };
})(typeof window !== 'undefined' ? window : globalThis);
