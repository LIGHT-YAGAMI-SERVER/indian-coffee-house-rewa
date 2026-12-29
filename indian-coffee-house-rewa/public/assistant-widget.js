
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

  function addMessage(container, text, who='bot') {
    const item = document.createElement('div');
    item.className = `ich-message ${who}`;
    item.textContent = text;
    container.appendChild(item);
    container.scrollTop = container.scrollHeight;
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
    addMessage(messages, isAdmin
      ? 'Hello Admin. Ask about reservation trends, pending bookings, reviews or the menu.'
      : 'Hello! Welcome to Indian Coffee House, Rewa. Ask me about the menu, listed prices or how to reserve a table.');
    async function send(text) {
      const message = String(text || '').trim();
      if (!message) return;
      addMessage(messages, message, 'user');
      const input = panel.querySelector('#ichAssistantInput');
      input.value = '';
      const pending = document.createElement('div');
      pending.className = 'ich-message bot'; pending.textContent = 'Thinking…'; messages.appendChild(pending);
      const endpoint = isAdmin ? '/api/admin/assistant/chat' : '/api/assistant/chat';
      try {
        const headers = {'Content-Type':'application/json'};
        if (isAdmin) headers.Authorization = 'Bearer ' + token();
        const response = await fetch(endpoint, {method:'POST',headers,body:JSON.stringify({message})});
        const data = await response.json().catch(()=>({}));
        if (!response.ok) throw new Error(data.error || 'Assistant request failed.');
        pending.textContent = data.reply || 'I could not prepare a response.';
        if (data.mode === 'rules') pending.title = 'Answered using built-in café information';
        else if (data.mode === 'ai') pending.title = 'Answered using configured AI provider';
      } catch (error) {
        pending.textContent = isAdmin && !token()
          ? 'Please sign in to the admin dashboard first.'
          : (error.message || 'The assistant is temporarily unavailable.');
      }
      messages.scrollTop = messages.scrollHeight;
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
    await loadInsights();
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
