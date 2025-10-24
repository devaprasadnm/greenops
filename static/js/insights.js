async function getAIInsights(section, metrics) {
    try {
        console.log('Sending metrics for section:', section, metrics);
        
        const response = await fetch(`/api/insights/${section}`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Accept': 'application/json',
                'hostName': window.location.hostname || 'localhost',
                'hostType': 'web'
            },
            body: JSON.stringify({ metrics: metrics })
        });

        const data = await response.json();
        
        if (!response.ok) {
            console.error('Server error:', data.error);
            throw new Error(data.error || `HTTP error! status: ${response.status}`);
        }

        if (!data.insights) {
            throw new Error('No insights received from server');
        }

        return data.insights;
    } catch (error) {
        console.error('Error fetching insights:', error);
        throw error;  // Propagate error to be handled by updateInsightsSection
    }
}

function updateInsightsSection(sectionId, metrics) {
    // Prefer a section-scoped container existing inside the view, otherwise create or reuse a per-section slot
    let insightElement = document.querySelector(`#${sectionId} .ai-insights-content`);
    const globalPanel = document.getElementById('aiInsightsContent');

    // If there's no per-section container inside the view, create a named slot under the global panel
    if (!insightElement) {
        if (!globalPanel) {
            console.warn('No AI insights container found (neither per-section nor global):', sectionId);
            return;
        }
        // ensure a dedicated child exists for this section
        const slotId = `aiInsights-${sectionId}`;
        let slot = document.getElementById(slotId);
        if (!slot) {
            slot = document.createElement('div');
            slot.id = slotId;
            slot.className = 'ai-insights-section';
            slot.style.display = 'none';
            // inner wrapper for content so selectors searching for .ai-insights-content still work
            const wrapper = document.createElement('div');
            wrapper.className = 'ai-insights-content';
            slot.appendChild(wrapper);
            globalPanel.appendChild(slot);
        }
        // use the wrapper as the insightElement
        insightElement = slot.querySelector('.ai-insights-content');
    }

    // Hide other per-section slots (if using global panel) and show only the current one
    if (globalPanel) {
        Array.from(globalPanel.querySelectorAll('.ai-insights-section')).forEach(s => {
            s.style.display = (s.id === `aiInsights-${sectionId}`) ? '' : 'none';
        });
    }

    // Render a nicer loader: centered card with spinner and message
    insightElement.innerHTML = `
        <div style="display:flex;align-items:center;gap:12px;padding:16px;border-radius:8px;background:#f6f9fb;border:1px solid #e3eef6;">
            <div style="width:48px;height:48px;display:flex;align-items:center;justify-content:center;">
                <div class="loading" style="width:36px;height:36px;border-width:4px;border-color:rgba(31,184,205,0.9) rgba(31,184,205,0.2) rgba(31,184,205,0.2) rgba(31,184,205,0.2);"></div>
            </div>
            <div style="flex:1;">
                <div style="font-weight:600;margin-bottom:6px;">Generating insights</div>
                <div style="color:#666;font-size:13px;">Our assistant is analyzing the selected filters and KPIs. This may take a few seconds.</div>
            </div>
        </div>
    `;

    getAIInsights(sectionId, metrics)
        .then(insights => {
            // Insert returned insights (plain-text) and preserve line breaks
            insightElement.innerHTML = '<div class="ai-result">' + (insights ? insights.replace(/\n/g, '<br>') : 'No insights returned') + '</div>';
        })
        .catch(error => {
            insightElement.innerHTML = '<div style="color:red;">Error generating insights. Please try again later.</div>';
            console.error(error);
        });
}

function showView(viewId) {
    // Remove 'active' class from all tabs
    document.querySelectorAll('.nav-tab').forEach(tab => tab.classList.remove('active'));

    // Add 'active' class to the clicked tab
    document.querySelector(`.nav-tab[onclick="showView('${viewId}')"]`).classList.add('active');

    // Hide all views
    document.querySelectorAll('.dashboard-view').forEach(view => view.style.display = 'none');

    // Show the selected view
    document.getElementById(`${viewId}View`).style.display = 'block';

    // When switching views, if we have per-section AI slots under the global panel, show only the relevant one
    try {
        const globalPanel = document.getElementById('aiInsightsContent');
        if (globalPanel) {
            const desired = document.getElementById(`aiInsights-${viewId}`);
            // hide all slots
            Array.from(globalPanel.querySelectorAll('.ai-insights-section')).forEach(s => s.style.display = 'none');
            if (desired) desired.style.display = '';
            // If no per-section slot exists, also clear the global panel to avoid stale insights showing for other tabs
            if (!desired) {
                // only clear if the global panel contains content not inside a per-section wrapper
                const hasPerSection = globalPanel.querySelector('.ai-insights-section');
                if (!hasPerSection) globalPanel.innerHTML = '';
            }
        }
    } catch (e) {
        // non-fatal
        console.debug('Error toggling AI insight slots on view change', e);
    }
}

// Collect current UI filters and KPI values, then request AI insights for the active view.
async function generateGeminiInsights() {
    try {
        const btn = document.querySelector('.refresh-btn');
        if (btn) {
            btn.disabled = true;
            btn.textContent = 'Generating insights...';
        }

        // Determine active view (the one with display != 'none' or class 'active')
        let activeViewEl = document.querySelector('.dashboard-view.active') ||
            Array.from(document.querySelectorAll('.dashboard-view')).find(v => {
                const s = window.getComputedStyle(v);
                return s.display !== 'none';
            });

        const section = activeViewEl ? activeViewEl.id.replace(/View$/, '') : 'summary';

        // Read basic filters from the UI (if present)
        const timePeriod = document.getElementById('timePeriodFilter')?.value || 'all';
        const region = document.getElementById('regionFilter')?.value || 'all';
        const businessUnit = document.getElementById('businessUnitFilter')?.value || 'all';

        // Read some visible KPI values (if present) to provide context to the AI
        function textOrNull(id) {
            const el = document.getElementById(id);
            return el ? el.innerText.trim() : null;
        }

        const metrics = {
            filters: { timePeriod, region, businessUnit },
            kpis: {
                carbonFootprint: textOrNull('carbonFootprint'),
                carbonChange: textOrNull('carbonChange'),
                costEfficiency: textOrNull('costEfficiency'),
                energyPerEmployee: textOrNull('energyPerEmployee'),
                targetProgress: textOrNull('targetProgress'),
                emissionPerApp: textOrNull('emissionPerApp'),
                renewableEnergy: textOrNull('renewableEnergy')
            }
        };

        // Use helper to call server and update the UI (updateInsightsSection will render its own loader)
        updateInsightsSection(section, metrics);

    } catch (err) {
        console.error('Error during generateGeminiInsights:', err);
        const aiPanel = document.getElementById('aiInsightsContent');
        if (aiPanel) aiPanel.innerHTML = 'Error generating insights. See console for details.';
    } finally {
        const btn = document.querySelector('.refresh-btn');
        if (btn) {
            btn.disabled = false;
            btn.textContent = '⚡ Generate Insights with Gemini';
        }
    }
}

// Simple export and UI helper functions for the top buttons
function downloadBlob(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType || 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
}

async function exportReport(format) {
    try {
        const btns = document.querySelectorAll('.export-btn');
        btns.forEach(b => b.disabled = true);

        if (format === 'csv') {
            // Fetch combined data and create a multi-section CSV for quick export
            const res = await fetch('/api/data');
            if (!res.ok) throw new Error('Failed to fetch data for CSV export');
            const data = await res.json();

            // Helper to convert array of objects to CSV string
            function toCSV(rows) {
                if (!rows || !rows.length) return '';
                const keys = Object.keys(rows[0]);
                const header = keys.join(',');
                const lines = rows.map(r => keys.map(k => {
                    const v = r[k] === null || r[k] === undefined ? '' : String(r[k]).replace(/"/g, '""');
                    return '"' + v + '"';
                }).join(','));
                return header + '\n' + lines.join('\n');
            }

            let csvParts = [];
            if (data.summary_kpis) {
                csvParts.push('"SUMMARY_KPIS"');
                csvParts.push(toCSV(data.summary_kpis));
            }
            if (data.datacenters) {
                csvParts.push('\n"DATACENTERS"');
                csvParts.push(toCSV(data.datacenters));
            }
            if (data.applications) {
                csvParts.push('\n"APPLICATIONS"');
                csvParts.push(toCSV(data.applications));
            }

            const csv = csvParts.join('\n\n');
            downloadBlob('cio-sustainability-dashboard.csv', csv, 'text/csv');
            return;
        }

        if (format === 'pdf') {
            // Open a new window and print the current dashboard view as a quick PDF export
            const content = document.querySelector('main.dashboard-content') || document.body;
            const win = window.open('', '_blank');
            win.document.write('<html><head><title>Dashboard Export</title>');
            win.document.write('<link rel="stylesheet" href="' + window.location.origin + '/static/style.css" />');
            win.document.write('</head><body>');
            win.document.write(content.innerHTML);
            win.document.write('</body></html>');
            win.document.close();
            // Give the browser a moment to render before calling print
            setTimeout(() => { win.print(); win.close(); }, 800);
            return;
        }

        if (format === 'ppt') {
            // PPTX export isn't implemented client-side; fall back to PDF export
            alert('PPT export is not available in this lightweight demo. Falling back to PDF export.');
            exportReport('pdf');
            return;
        }

        console.warn('Unknown export format:', format);
    } catch (err) {
        console.error('Error exporting report:', err);
        alert('Failed to export report: ' + err.message);
    } finally {
        const btns = document.querySelectorAll('.export-btn');
        btns.forEach(b => b.disabled = false);
    }
}

function toggleBenchmarks() {
    const body = document.body;
    const toggleBtn = document.getElementById('benchmarkToggle');
    const isActive = body.classList.toggle('benchmarks-visible');
    if (toggleBtn) toggleBtn.textContent = isActive ? '📏 Hide Benchmarks' : '📏 Show Benchmarks';
    // Also toggle visibility of elements with class .benchmark if present
    document.querySelectorAll('.benchmark').forEach(el => {
        el.style.display = isActive ? '' : 'none';
    });
}

// ------------------ Chat Widget (floating) ------------------
// Adds a corner chat button and a panel to interact with the AI Sustainability Advisor.
function initChatWidget() {
    // Avoid double-init
    if (document.getElementById('sustainabilityChatButton')) return;

    // Inject minimal styles for the widget
    const style = document.createElement('style');
    style.innerHTML = `
        #sustainabilityChatButton { position: fixed; right: 20px; bottom: 20px; width:56px; height:56px; border-radius:28px; background:#1FB8CD; color:#fff; display:flex; align-items:center; justify-content:center; cursor:pointer; box-shadow:0 6px 18px rgba(0,0,0,0.18); z-index:1200; }
        #sustainabilityChatPanel { position: fixed; right: 20px; bottom: 86px; width: 360px; max-width: calc(100% - 40px); height: 480px; background:#fff; border-radius:10px; box-shadow:0 12px 30px rgba(0,0,0,0.2); z-index:1200; display:none; flex-direction:column; overflow:hidden; }
        #sustainabilityChatPanel .header { background: linear-gradient(90deg,#1FB8CD,#153C6E); color:#fff; padding:10px 12px; display:flex; align-items:center; justify-content:space-between; }
        #sustainabilityChatPanel .messages { flex:1; padding:10px; overflow:auto; background:#fbfbfd; }
        #sustainabilityChatPanel .input { padding:8px; border-top:1px solid #eee; display:flex; gap:8px; }
        #sustainabilityChatPanel textarea { flex:1; resize:none; height:44px; padding:8px; border-radius:6px; border:1px solid #e6eef5; }
        .chat-bubble { max-width:80%; padding:8px 10px; margin:6px 0; border-radius:8px; display:inline-block; }
        .chat-bubble.user { background:#e6f7ff; color:#00303a; align-self:flex-end; }
        .chat-bubble.bot { background:#fff; border:1px solid #eef6fb; color:#073642; }
        .chat-loading { width:18px;height:18px;border-radius:50%;border:3px solid rgba(31,184,205,0.9);border-right-color:transparent;animation:spin 1s linear infinite;display:inline-block }
        @keyframes spin { to { transform: rotate(360deg); } }
    `;
    document.head.appendChild(style);

    // Button
    const btn = document.createElement('div');
    btn.id = 'sustainabilityChatButton';
    btn.title = 'Ask the AI Sustainability Advisor';
    btn.innerHTML = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M4 4h16v10H7l-3 3V4z" stroke="white" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    document.body.appendChild(btn);

    // Panel
    const panel = document.createElement('div');
    panel.id = 'sustainabilityChatPanel';
    panel.innerHTML = `
        <div class="header"><div style="font-weight:600">AI Sustainability Advisor</div><div style="font-size:12px;opacity:0.9">Ask for insights, actions, or explain charts</div></div>
        <div class="messages" id="sustainabilityChatMessages"></div>
        <div class="input">
            <textarea id="sustainabilityChatInput" placeholder="Ask me about emissions, datacenters, applications, suppliers..."></textarea>
            <button id="sustainabilityChatSend">Send</button>
        </div>
    `;
    document.body.appendChild(panel);

    // Event handlers
    btn.addEventListener('click', () => toggleChatPanel());
    document.getElementById('sustainabilityChatSend').addEventListener('click', () => {
        const ta = document.getElementById('sustainabilityChatInput');
        const text = ta.value.trim();
        if (!text) return;
        sendChatMessage(text);
        ta.value = '';
        ta.focus();
    });

    // allow Enter to send (shift+Enter for newline)
    document.getElementById('sustainabilityChatInput').addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            document.getElementById('sustainabilityChatSend').click();
        }
    });

    // Load persisted history
    loadChatFromStorage();
}

function toggleChatPanel() {
    const panel = document.getElementById('sustainabilityChatPanel');
    if (!panel) return;
    panel.style.display = (panel.style.display === 'none' || panel.style.display === '') ? 'flex' : 'none';
}

function renderChatMessage(who, text, opts = {}) {
    const container = document.getElementById('sustainabilityChatMessages');
    if (!container) return;
    const wrapper = document.createElement('div');
    wrapper.style.display = 'flex';
    wrapper.style.flexDirection = 'column';
    wrapper.style.alignItems = (who === 'user') ? 'flex-end' : 'flex-start';
    const bubble = document.createElement('div');
    bubble.className = 'chat-bubble ' + (who === 'user' ? 'user' : 'bot');
    if (opts.loading) {
        bubble.innerHTML = '<span class="chat-loading" style="vertical-align:middle"></span> ' + (opts.text || 'Thinking...');
    } else {
        bubble.innerHTML = text.replace(/\n/g, '<br>');
    }
    wrapper.appendChild(bubble);
    container.appendChild(wrapper);
    container.scrollTop = container.scrollHeight;
}

async function sendChatMessage(text) {
    // render user message
    renderChatMessage('user', text);
    saveMessageToHistory({ who: 'user', text, ts: Date.now() });

    // render bot placeholder
    renderChatMessage('bot', 'Thinking...', { loading: true });

    try {
        // provide some context (current filters and visible KPIs)
        const timePeriod = document.getElementById('timePeriodFilter')?.value || null;
        const region = document.getElementById('regionFilter')?.value || null;
        const businessUnit = document.getElementById('businessUnitFilter')?.value || null;

        const metrics = {
            message: text,
            context: { timePeriod, region, businessUnit }
        };

        // Use getAIInsights wrapper to call /api/insights/chat
        const reply = await getAIInsights('chat', metrics);

        // remove last loading bubble and append real reply
        const container = document.getElementById('sustainabilityChatMessages');
        if (container && container.lastChild) {
            // replace the last bubble's content
            container.lastChild.querySelector('.chat-bubble').outerHTML = '<div class="chat-bubble bot">' + (reply ? reply.replace(/\n/g, '<br>') : 'No response') + '</div>';
        } else {
            renderChatMessage('bot', reply || 'No response');
        }
        saveMessageToHistory({ who: 'bot', text: reply, ts: Date.now() });
    } catch (err) {
        console.error('Chat error', err);
        const container = document.getElementById('sustainabilityChatMessages');
        if (container && container.lastChild) {
            container.lastChild.querySelector('.chat-bubble').outerHTML = '<div class="chat-bubble bot" style="color:red;">Error getting response</div>';
        }
    }
}

function saveMessageToHistory(msg) {
    try {
        const key = 'sustainabilityChatHistory_v1';
        const raw = localStorage.getItem(key) || '[]';
        const arr = JSON.parse(raw);
        arr.push(msg);
        // keep only last 100 messages
        const slice = arr.slice(-100);
        localStorage.setItem(key, JSON.stringify(slice));
    } catch (e) {
        // ignore
    }
}

function loadChatFromStorage() {
    try {
        const key = 'sustainabilityChatHistory_v1';
        const raw = localStorage.getItem(key) || '[]';
        const arr = JSON.parse(raw);
        const container = document.getElementById('sustainabilityChatMessages');
        if (!container) return;
        container.innerHTML = '';
        arr.forEach(m => renderChatMessage(m.who, m.text || ''));
    } catch (e) {
        // ignore
    }
}

// Initialize chat widget when DOM is ready
document.addEventListener('DOMContentLoaded', () => {
    try { initChatWidget(); } catch (e) { console.error('Failed to init chat widget', e); }
});
