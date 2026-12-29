
(() => {
  'use strict';
  const isAdmin = location.pathname.endsWith('/admin.html') || location.pathname === '/admin.html';
  const token = () => localStorage.getItem('ich_token') || '';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  if (!document.querySelector('link[href="/assistant-widget.css"]')) {
    const style = document.createElement('link');
    style.rel = 'stylesheet';
    style.href = '/assistant-widget.css';
    document.head.appendChild(style);
  }

  function addInlineText(parent, text) {
    const parts = String(text).split(/(\*\*[^*]+\*\*)/g);
    parts.forEach(part => {
      if (part.startsWith('**') && part.endsWith('**')) {
        const strong = document.createElement('strong');
        strong.textContent = part.slice(2, -2);
        parent.appendChild(strong);
      } else parent.appendChild(document.createTextNode(part));
    });
  }

  // Render a small, safe Markdown-like subset using DOM nodes (never innerHTML).
  function addMessage(container, text, who='bot') {
    const item = document.createElement('div');
    item.className = `ich-message ${who}`;
    const lines = String(text ?? '').replace(/\r/g, '').split('\n');
    let list = null;
    lines.forEach(line => {
      const trimmed = line.trim();
      if (!trimmed) { list = null; return; }
      const bullet = /^(?:[-*•])\s+(.+)$/.exec(trimmed);
      const numbered = /^\d+[.)]\s+(.+)$/.exec(trimmed);
      if (bullet || numbered) {
        if (!list || list.tagName !== (bullet ? 'UL' : 'OL')) {
          list = document.createElement(bullet ? 'ul' : 'ol');
          item.appendChild(list);
        }
        const li = document.createElement('li');
        addInlineText(li, (bullet || numbered)[1]);
        list.appendChild(li);
        return;
      }
      list = null;
      const p = document.createElement('p');
      if (trimmed.length < 70 && /:$/.test(trimmed)) p.className = 'ich-message-label';
      addInlineText(p, trimmed);
      item.appendChild(p);
    });
    container.appendChild(item);
    container.scrollTop = container.scrollHeight;
    return item;
  }

  function initChat() {
    if (document.getElementById('ichAssistantPanel')) return;
    const launcher = document.createElement('button');
    launcher.className = 'ich-assistant-launch';
    launcher.type = 'button';
    launcher.innerHTML = '<span aria-hidden="true">☕</span> '+(isAdmin ? 'Admin AI' : 'Ask ICH');
    launcher.setAttribute('aria-label','Open ICH Café Assistant');
    launcher.onclick = () => panel.classList.toggle('open');

    const panel = document.createElement('section');
    panel.id = 'ichAssistantPanel';
    panel.className = 'ich-assistant-panel';
    panel.innerHTML = `
      <header class="ich-assistant-head"><div class="ich-assistant-avatar">☕</div>
        <div><strong>${isAdmin ? 'ICH Admin Assistant' : 'ICH Café Assistant'}</strong><small>Hybrid assistant · ${isAdmin ? 'Private admin chat' : 'Menu & reservations help'}</small></div>
        <button class="ich-assistant-close" type="button" aria-label="Close">×</button>
      </header>
      <div class="ich-assistant-messages" id="ichAssistantMessages"></div>
      <div class="ich-assistant-quick">
        <button type="button" data-ask="Show me the menu">Menu</button>
        <button type="button" data-ask="How do I reserve a table?">Reservations</button>
        <button type="button" data-ask="What prices are listed?">Prices</button>
      </div>
      <form class="ich-assistant-form"><input id="ichAssistantInput" maxlength="1200" autocomplete="off" placeholder="Ask something…" aria-label="Message"><button type="submit">Send</button></form>
      <div class="ich-assistant-note">Answers use website information. Please confirm details with the restaurant.</div>`;
    document.body.append(launcher, panel);
    panel.querySelector('.ich-assistant-close').onclick = () => panel.classList.remove('open');
    const messages = panel.querySelector('#ichAssistantMessages');
    const conversation = [];
    let busy = false;
    addMessage(messages, isAdmin
      ? 'Hello Admin. Ask about reservation trends, pending bookings, reviews or the menu.'
      : 'I’m the ICH Café Assistant, a virtual helper on this website. I can help with menu information, listed prices and reservation steps.');
    async function send(text) {
      const message = String(text || '').trim();
      if (!message || busy) return;
      busy = true;
      const input = panel.querySelector('#ichAssistantInput');
      const sendButton = panel.querySelector('.ich-assistant-form button');
      addMessage(messages, message, 'user');
      input.value = '';
      const pending = addMessage(messages, 'Thinking…', 'bot');
      pending.classList.add('ich-thinking');
      sendButton.disabled = true;
      input.disabled = true;
      const endpoint = isAdmin ? '/api/admin/assistant/chat' : '/api/assistant/chat';
      try {
        const headers = {'Content-Type':'application/json'};
        if (isAdmin) headers.Authorization = 'Bearer ' + token();
        const response = await fetch(endpoint, {method:'POST',headers,body:JSON.stringify({message,history:conversation.slice(-8)})});
        const data = await response.json().catch(()=>({}));
        if (!response.ok) throw new Error(data.error || 'Assistant request failed.');
        pending.remove();
        addMessage(messages, data.reply || 'I could not prepare a response.', 'bot');
        conversation.push({role:'user',content:message},{role:'assistant',content:data.reply || ''});
        if (conversation.length > 8) conversation.splice(0, conversation.length - 8);
      } catch (error) {
        pending.textContent = isAdmin && !token()
          ? 'Please sign in to the admin dashboard first.'
          : (error.message || 'The assistant is temporarily unavailable.');
      } finally {
        busy = false;
        sendButton.disabled = false;
        input.disabled = false;
        input.focus();
        messages.scrollTop = messages.scrollHeight;
      }
    }
    panel.querySelector('.ich-assistant-form').addEventListener('submit', e => {
      e.preventDefault(); send(inputValue());
    });
    function inputValue(){ return panel.querySelector('#ichAssistantInput').value; }
    panel.querySelectorAll('[data-ask]').forEach(button => button.onclick = () => send(button.dataset.ask));
  }

  async function initAdminInsights() {
    const nav = document.querySelector('.navrow');
    const content = document.querySelector('.content');
    if (!nav || !content || document.getElementById('assistantSection')) return;
    const button = document.createElement('button');
    button.className = 'navbtn'; button.dataset.page = 'assistant'; button.textContent = '✦ AI Assistant';
    nav.appendChild(button);
    const section = document.createElement('section');
    section.className = 'section'; section.id = 'assistantSection';
    section.innerHTML = `
      <div class="sectionhead"><div><h2>AI Café Assistant</h2><p>Live summaries from your reservations and reviews database.</p></div>
      <button class="btn" id="ichAssistantRefresh">↻ Refresh insights</button></div>
      <div class="ich-admin-assistant">
        <div class="stats">
          <div class="stat"><label>Total reservations</label><b id="ichAiBookings">—</b><small>All saved bookings</small></div>
          <div class="stat"><label>Pending reservations</label><b id="ichAiPending">—</b><small>Awaiting admin action</small></div>
          <div class="stat"><label>Today's bookings</label><b id="ichAiToday">—</b><small>Scheduled for today</small></div>
          <div class="stat"><label>Average review</label><b id="ichAiRating">—</b><small>Across all reviews</small></div>
        </div>
        <div class="panel"><h3>Ask about your café</h3><p class="muted">Try: “Summarize today's bookings”, “How many reviews are pending?” or “What should I check first?”</p>
          <div class="ich-admin-prompts">
            <button data-admin-ask="Summarize the current reservation and review situation.">Daily summary</button>
            <button data-admin-ask="How many reservations are pending and confirmed?">Booking status</button>
            <button data-admin-ask="Summarize review performance and pending reviews.">Review insights</button>
          </div>
          <div id="ichAdminInsightAnswer" class="ich-admin-chatlog"></div>
        </div>
        <div class="panel"><h3>Assistant knowledge base</h3><p class="muted">Add verified café information here. Active entries are supplied to the customer assistant automatically; no code editing is needed.</p>
          <form id="ichKnowledgeForm" class="ich-knowledge-form">
            <input type="hidden" id="ichKnowledgeId">
            <label>Category<input id="ichKnowledgeCategory" maxlength="60" value="General" required placeholder="Menu, FAQ, Policies…"></label>
            <label>Title<input id="ichKnowledgeTitle" maxlength="160" required placeholder="Example: Parking information"></label>
            <label>Information<textarea id="ichKnowledgeContent" maxlength="8000" rows="4" required placeholder="Enter verified information clearly. Avoid passwords or private customer data."></textarea></label>
            <div class="ich-knowledge-actions"><button class="btn" type="submit" id="ichKnowledgeSave">Save knowledge</button><button class="btn soft" type="button" id="ichKnowledgeCancel">Clear</button></div>
          </form>
          <div id="ichKnowledgeList" class="ich-knowledge-list"><div class="muted">Loading knowledge…</div></div>
        </div>
        <div class="panel"><h3>Recent customer assistant chats</h3><p class="muted">Recent messages sent through the public website assistant.</p><div id="ichRecentChats" class="ich-admin-chatlog"><div class="muted">Loading…</div></div></div>
      </div>`;
    content.appendChild(section);

    // Hook into the existing dashboard navigation.
    button.addEventListener('click', () => {
      document.querySelectorAll('.section').forEach(x => x.classList.remove('active'));
      document.querySelectorAll('[data-page]').forEach(x => x.classList.toggle('active', x.dataset.page === 'assistant'));
      section.classList.add('active');
      const title = document.getElementById('pageTitle'); if (title) title.textContent = 'AI Café Assistant';
      loadInsights();
    });
    section.querySelector('#ichAssistantRefresh').onclick = loadInsights;
    section.querySelectorAll('[data-admin-ask]').forEach(b => b.onclick = () => askAdmin(b.dataset.adminAsk));
    section.querySelector('#ichKnowledgeForm').addEventListener('submit', saveKnowledge);
    section.querySelector('#ichKnowledgeCancel').onclick = clearKnowledgeForm;
    await Promise.all([loadInsights(), loadKnowledge()]);
  }

  function clearKnowledgeForm() {
    const form = document.getElementById('ichKnowledgeForm');
    if (!form) return;
    form.reset();
    document.getElementById('ichKnowledgeId').value = '';
    document.getElementById('ichKnowledgeCategory').value = 'General';
    document.getElementById('ichKnowledgeSave').textContent = 'Save knowledge';
  }

  async function loadKnowledge() {
    const target = document.getElementById('ichKnowledgeList');
    if (!target) return;
    target.textContent = 'Loading knowledge…';
    try {
      const response = await fetch('/api/admin/assistant/knowledge', {headers:{Authorization:'Bearer '+token()}});
      const data = await response.json().catch(()=>({}));
      if (!response.ok) throw new Error(data.error || 'Could not load knowledge.');
      const entries = data.entries || [];
      if (!entries.length) { target.innerHTML = '<div class="muted">No knowledge entries yet. Add the first verified fact above.</div>'; return; }
      target.innerHTML = entries.map(entry => `<article class="ich-knowledge-entry"><div><strong>${esc(entry.title)}</strong><small>${esc(entry.category)} · ${entry.is_active ? 'Active' : 'Inactive'}</small><p>${esc(entry.content)}</p></div><div class="ich-knowledge-entry-actions"><button class="btn soft small" data-knowledge-edit="${esc(entry.id)}">Edit</button><button class="btn ${entry.is_active ? 'gray' : 'green'} small" data-knowledge-toggle="${esc(entry.id)}">${entry.is_active ? 'Disable' : 'Enable'}</button><button class="btn red small" data-knowledge-delete="${esc(entry.id)}">Delete</button></div></article>`).join('');
      entries.forEach(entry => {
        target.querySelector(`[data-knowledge-edit="${entry.id}"]`)?.addEventListener('click', () => {
          document.getElementById('ichKnowledgeId').value = entry.id;
          document.getElementById('ichKnowledgeCategory').value = entry.category;
          document.getElementById('ichKnowledgeTitle').value = entry.title;
          document.getElementById('ichKnowledgeContent').value = entry.content;
          document.getElementById('ichKnowledgeSave').textContent = 'Update knowledge';
          document.getElementById('ichKnowledgeTitle').focus();
        });
        target.querySelector(`[data-knowledge-toggle="${entry.id}"]`)?.addEventListener('click', () => updateKnowledge(entry, {is_active:!entry.is_active}));
        target.querySelector(`[data-knowledge-delete="${entry.id}"]`)?.addEventListener('click', async () => {
          if (!confirm(`Delete knowledge entry “${entry.title}”?`)) return;
          try { const r = await fetch(`/api/admin/assistant/knowledge/${entry.id}`, {method:'DELETE',headers:{Authorization:'Bearer '+token()}}); const d=await r.json().catch(()=>({})); if(!r.ok)throw new Error(d.error||'Delete failed.'); await loadKnowledge(); }
          catch(error) { alert(error.message); }
        });
      });
    } catch (error) { target.textContent = error.message; }
  }

  async function updateKnowledge(entry, patch) {
    try {
      const response = await fetch(`/api/admin/assistant/knowledge/${entry.id}`, {method:'PATCH',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token()},body:JSON.stringify({category:entry.category,title:entry.title,content:entry.content,is_active:patch.is_active})});
      const data = await response.json().catch(()=>({}));
      if (!response.ok) throw new Error(data.error || 'Could not update entry.');
      await loadKnowledge();
    } catch (error) { alert(error.message); }
  }

  async function saveKnowledge(event) {
    event.preventDefault();
    const id = document.getElementById('ichKnowledgeId').value;
    const payload = {category:document.getElementById('ichKnowledgeCategory').value.trim(),title:document.getElementById('ichKnowledgeTitle').value.trim(),content:document.getElementById('ichKnowledgeContent').value.trim()};
    const button = document.getElementById('ichKnowledgeSave');
    button.disabled = true;
    try {
      const response = await fetch(id ? `/api/admin/assistant/knowledge/${id}` : '/api/admin/assistant/knowledge', {method:id?'PATCH':'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token()},body:JSON.stringify(payload)});
      const data = await response.json().catch(()=>({}));
      if (!response.ok) throw new Error(data.error || 'Could not save knowledge.');
      clearKnowledgeForm();
      await loadKnowledge();
    } catch (error) { alert(error.message); }
    finally { button.disabled = false; }
  }

  async function loadInsights() {
    const target = document.getElementById('ichRecentChats');
    if (!target) return;
    target.innerHTML = '<div class="muted">Loading insights…</div>';
    try {
      const response = await fetch('/api/admin/assistant/summary',{headers:{Authorization:'Bearer '+token()}});
      const data = await response.json().catch(()=>({}));
      if (!response.ok) throw new Error(data.error || 'Could not load insights.');
      document.getElementById('ichAiBookings').textContent = data.reservations.total ?? 0;
      document.getElementById('ichAiPending').textContent = data.reservations.pending ?? 0;
      document.getElementById('ichAiToday').textContent = data.reservations.today ?? 0;
      document.getElementById('ichAiRating').textContent = data.reviews.average ?? '—';
      const chats = data.recentCustomerChats || [];
      target.innerHTML = chats.length ? chats.map(row =>
        `<div class="ich-admin-chatrow"><small>${esc(row.role)} · ${esc(new Date(row.created_at).toLocaleString())}</small>${esc(row.message)}</div>`
      ).join('') : '<div class="muted">No customer chats yet.</div>';
    } catch (error) {
      target.innerHTML = `<div class="muted">${esc(error.message)}</div>`;
    }
  }

  async function askAdmin(message) {
    const output = document.getElementById('ichAdminInsightAnswer');
    if (!output) return;
    output.innerHTML = '<div class="ich-admin-chatrow">Preparing answer…</div>';
    try {
      const response = await fetch('/api/admin/assistant/chat',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token()},body:JSON.stringify({message})});
      const data = await response.json().catch(()=>({}));
      if (!response.ok) throw new Error(data.error || 'Could not answer.');
      output.innerHTML = `<div class="ich-admin-chatrow">${esc(data.reply)}</div>`;
      loadInsights();
    } catch (error) {
      output.innerHTML = `<div class="ich-admin-chatrow">${esc(error.message)}</div>`;
    }
  }

  function boot() {
    initChat();
    if (isAdmin) {
      const observer = new MutationObserver(() => {
        if (document.querySelector('.navrow') && document.querySelector('.content')) {
          observer.disconnect(); initAdminInsights();
        }
      });
      observer.observe(document.body,{childList:true,subtree:true});
      if (document.querySelector('.navrow') && document.querySelector('.content')) {
        observer.disconnect();
        initAdminInsights();
      }
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',boot); else boot();
})();
