import { dom } from './lib/dom.js';
import { memo,reactive } from './lib/chowk.js';
import { createSessionRenderer, renderSessionHistory } from './sessionRenderer.js';
import { modalPopUp } from './modal.js';
import { state } from './state.js';


// ===============================
// CONSTANTS & CONFIGURATION
// ===============================
const UNTITLED_WORKSPACE = 'Untitled';


// ===============================
// HELPERS
// ===============================
const basename = (path: string) => {
  return path.replace(/\\/g, '/').split('/').filter(Boolean).pop() || path;
};

const stripExtension = (filename: string, ext: string) => {
  return filename.endsWith(ext) ? filename.slice(0, -ext.length) : filename;
};

const formatRelativeTime = (date: Date) => {
  const diffMs = Date.now() - date.getTime();
  const diffSec = Math.floor(diffMs / 1000);
  if (diffSec < 60) return 'now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  const diffMo = Math.floor(diffDay / 30);
  if (diffMo < 12) return `${diffMo}mo ago`;
  return `${Math.floor(diffMo / 12)}y ago`;
};

interface SessionMeta {
  path: string;
  name: string;
  created: Date;
  modified: Date;
  cwd: string;
  workspaceName: string;
}

// ===============================
// MAPPING
// ===============================
const toSessionMeta = (info: any): SessionMeta | null => {
  if (!info || typeof info.path !== 'string') {
    console.warn('Invalid session info from pi-sdk:', info);
    return null;
  }
  const cwd = info.cwd || '';
  const workspaceName = cwd ? basename(cwd) : UNTITLED_WORKSPACE;
  const name = info.name || stripExtension(basename(info.path), '.jsonl');
  return {
    path: info.path,
    name,
    created: info.created ? new Date(info.created) : new Date(),
    modified: info.modified ? new Date(info.modified) : new Date(),
    cwd,
    workspaceName,
  };
};

// ===============================
// GROUPING & SORTING
// ===============================
const groupSessionsByWorkspace = (sessions: SessionMeta[]) => {
  const groups = new Map<string, SessionMeta[]>();
  for (const session of sessions) {
    const key = session.cwd || UNTITLED_WORKSPACE;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(session);
  }
  return groups;
};

const sortSessions = (sessions: SessionMeta[]) => {
  return sessions.slice().sort((a, b) => {
    const timeDiff = b.created.getTime() - a.created.getTime();
    if (timeDiff !== 0) return timeDiff;
    return a.name.localeCompare(b.name);
  });
};

const sortWorkspaceKeys = (groups: Map<string, SessionMeta[]>) => {
  return Array.from(groups.keys()).sort((a, b) => {
    const aName = a ? basename(a) : UNTITLED_WORKSPACE;
    const bName = b ? basename(b) : UNTITLED_WORKSPACE;
    if (aName !== bName) return aName.localeCompare(bName);
    return a.localeCompare(b);
  });
};

// ===============================
// SESSION MANAGEMENT
// ===============================
const createNewSession = async (sessionName) => {
  const { path } = await window.electronAPI.createSession({
    cwd: state.currentCwd.value(),
    name: sessionName,
  });
  state.currentSessionPath.next(path);
  renderSessionHistory([]);
};

const renderSessionList = (listElement: HTMLElement, sessions: SessionMeta[]) => {
  listElement.innerHTML = '';

  if (sessions.length === 0) {
    listElement.appendChild(dom(['li.session-empty', 'No sessions yet']));
    return;
  }

  const sortedSessions = sortSessions(sessions);
  const groups = groupSessionsByWorkspace(sortedSessions);
  const workspaceKeys = sortWorkspaceKeys(groups);

  for (const cwd of workspaceKeys) {
    const workspaceSessions = groups.get(cwd)!;
    const workspaceName = cwd ? basename(cwd) : UNTITLED_WORKSPACE;
    const isExpanded = expandedWorkspaces.value().has(cwd);

    const toggleIcon = dom(['span.workspace-toggle', isExpanded ? '▼' : '▶']);
    const sessionContainer = dom(['ul.workspace-sessions', {
      hide: !isExpanded,
    }]);

    const header = dom(['div.workspace-header', {
      onclick: () => {
        expandedWorkspaces.next((set) => {
          const next = new Set(set);
          if (next.has(cwd)) next.delete(cwd);
          else next.add(cwd);
          return next;
        });
      },
    },
      ['span.workspace-name', workspaceName],
      toggleIcon,
    ]);

    expandedWorkspaces.subscribe((set) => {
      const expanded = set.has(cwd);
      toggleIcon.textContent = expanded ? '▼' : '▶';
      sessionContainer.setAttribute('hide', (!expanded).toString());
    });

    for (const session of workspaceSessions) {
      const sessionItem = dom(['li.session-item', {
        'data-path': session.path,
        onclick: async () => {
          const { history, cwd } = await window.electronAPI.openSession(session.path);
					console.log('session path', session.path, 'cwd', cwd)
          state.currentSessionPath.next(session.path);
					state.currentCwd.next(cwd)
          renderSessionHistory(history);
        },
      },
        ['span.session-name', session.name],
        ['span.session-time', formatRelativeTime(session.modified)],
      ]);
      sessionContainer.appendChild(sessionItem);
    }

    const group = dom(['li.workspace-group', header, sessionContainer]);
    listElement.appendChild(group);
  }

  updateActiveSession();
};

const updateActiveSession = () => {
  const activePath = state.currentSessionPath.value();
  const items = sessionListElement.querySelectorAll('li.session-item');
  items.forEach((item) => {
    const isActive = item.getAttribute('data-path') === activePath;
    item.classList.toggle('active', isActive);
  });
};

const loadSessionList = async () => {
  sessionListElement.textContent = 'Loading...';
  const sessions = await window.electronAPI.listSessions(state.currentCwd.value());
	console.log(sessions)
  const metas = sessions.map(toSessionMeta);
  const validMetas = metas.filter(Boolean) as SessionMeta[];
  renderSessionList(sessionListElement, validMetas);
};

state.currentCwd.subscribe(async () => {
  await loadSessionList();
});

// ===============================
// UI STATE
// ===============================
const expandedWorkspaces = reactive(new Set<string>());

state.currentSessionPath.subscribe(() => {
  updateActiveSession();
  loadSessionList();
});

// ===============================
// UI COMPONENT CREATION
// ===============================
const sessionListElement = dom(['ul#sessionList', { 
  style: 'list-style: none; padding: 0;' 
}]);

const newSessionButton = dom(['button.new-session-btn', {
  onclick: () => modalPopUp('Enter session name:', createNewSession),
}, '+ New Session']);

const sessionBrowser = dom(['.session',
  ['div.session-header',
    ['h3', 'Sessions'],
    newSessionButton
  ],
  sessionListElement
]);

// ===============================
// INITIALIZATION
// ===============================
const sessionRenderer = createSessionRenderer();

document.body.appendChild(sessionBrowser);
document.body.appendChild(sessionRenderer);

const SIDEBAR_WIDTH = '30%';
const sidebarVisible = reactive(true);

// computed styles
const sidebarStyle = memo(() => ({
  position: 'fixed',
  top: '0',
  left: '0',
  width: SIDEBAR_WIDTH,
  height: '100vh',
  display: sidebarVisible.value() ? 'block' : 'none',
}), [sidebarVisible]);

const rendererStyle = memo(() => {
  const visible = sidebarVisible.value();
  return {
    position: 'fixed',
    top: '0',
    right: '0',
    height: '100vh',
    left: visible ? SIDEBAR_WIDTH : '0',
    width: visible ? '70%' : '100%',
  };
}, [sidebarVisible]);

const applyStyles = (element, styleMemo) => {
  Object.assign(element.style, styleMemo.value());
};

sidebarStyle.subscribe(() => applyStyles(sessionBrowser, sidebarStyle));
rendererStyle.subscribe(() => applyStyles(sessionRenderer, rendererStyle));

// toggle hotkey
document.addEventListener('keydown', (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'e') {
    event.preventDefault();
    sidebarVisible.next(v => !v);
  }
});

applyStyles(sessionBrowser, sidebarStyle);
applyStyles(sessionRenderer, rendererStyle);

// Load available models on startup.
(async () => {
  try {
    const models = await window.electronAPI.getAvailableModels();
    state.availableModels.next(models);
    const current = state.currentModel.value();
    if ((!current.provider || !current.id) && models.length > 0) {
      state.currentModel.next(models[0]);
    }
  } catch (err) {
    console.error('Failed to load available models:', err);
  }
})();

loadSessionList();
