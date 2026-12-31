import React, { useEffect, useRef, useState } from 'react';
import * as signalR from '@microsoft/signalr';
import { apiRequest, downloadSystemLog } from './api';

const DEMO_ACCOUNTS = [
  { role: 'Admin', name: 'Hira Babar', email: 'hira@taskflow.dev', password: 'Admin@1234' },
  { role: 'User', name: 'Sara Khan', email: 'sara@taskflow.dev', password: 'User@1234' },
  { role: 'User', name: 'Ali Raza', email: 'ali@taskflow.dev', password: 'User@1234' },
  { role: 'User', name: 'Rabia Arif', email: 'rabia@taskflow.dev', password: 'User@1234' }
];

const createEmptyTaskForm = () => ({
  id: null, title: '', description: '', category: 'Backend', priority: 'Medium', status: 'Pending', dueDate: new Date().toISOString().slice(0, 10), assignedUserId: null
});

const TASK_STATUS_COLUMNS = [
  { value: 'Pending', label: 'Pending', className: 'pending' },
  { value: 'InProgress', label: 'In Progress', className: 'inprogress' },
  { value: 'Completed', label: 'Completed', className: 'completed' }
];

const SIGNALR_URL = `${(import.meta.env.VITE_API_URL || 'http://localhost:5000/api').replace(/\/api\/?$/, '')}/hubs/tasks`;

export default function App() {
  const [theme, setTheme] = useState('dark'); // Obsidian Dark default
  const [user, setUser] = useState(() => {
    const raw = localStorage.getItem('tf_user');
    return raw ? JSON.parse(raw) : null;
  }); 
  const [view, setView] = useState('dashboard');
  const [authMode, setAuthMode] = useState('login');
  const [authForm, setAuthForm] = useState({ fullName: '', email: '', password: '' });
  const [authError, setAuthError] = useState('');
  const [loading, setLoading] = useState(false);

  const [dashboard, setDashboard] = useState({ completedCount: 0, inProgressCount: 0, pendingCount: 0, atRiskCount: 0, teamWorkload: [] });
  const [tasks, setTasks] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [selectedTask, setSelectedTask] = useState(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [priorityFilter, setPriorityFilter] = useState('All');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [assigneeFilter, setAssigneeFilter] = useState('All');
  const [myTasksOnly, setMyTasksOnly] = useState(false);
  const [includeCompletedTasks, setIncludeCompletedTasks] = useState(true);
  const [taskDisplayMode, setTaskDisplayMode] = useState('board');
  const [showTrash, setShowTrash] = useState(false);
  const [toast, setToast] = useState('');
  const [dashboardGroupBy, setDashboardGroupBy] = useState('Status');
  const [showCompleted, setShowCompleted] = useState(false);
  const [auditSearch, setAuditSearch] = useState('');
  const importInputRef = useRef(null);

  const [taskForm, setTaskForm] = useState(createEmptyTaskForm);

  // Command Palette (Ctrl + K)
  const [cmdOpen, setCmdOpen] = useState(false);

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3000);
  };

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    const handleUnauthorized = () => {
      setUser(null);
      setTasks([]);
      setAuditLogs([]);
      setAuthForm({ fullName: '', email: '', password: '' });
      setAuthError('Your session has expired. Please sign in again.');
    };
    window.addEventListener('tf:unauthorized', handleUnauthorized);
    return () => window.removeEventListener('tf:unauthorized', handleUnauthorized);
  }, []);

  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((o) => !o);
      }
      if (e.key === 'Escape') setCmdOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const loadWorkspace = async (activeUser = user, includeDeleted = showTrash) => {
    if (!activeUser) return;
    try {
      const [dash, list, profile] = await Promise.all([
        apiRequest('/tasks/dashboard'),
        apiRequest(`/tasks?status=All&priority=All&includeDeleted=${includeDeleted}`),
        apiRequest('/auth/me')
      ]);
      setDashboard(dash);
      setTasks(list);
      if (profile) {
        const profileChanged =
          activeUser.fullName !== profile.fullName ||
          activeUser.email !== profile.email ||
          activeUser.role !== profile.role;
        if (profileChanged) {
          const nextUser = { ...activeUser, userId: profile.userId, fullName: profile.fullName, email: profile.email, role: profile.role };
          setUser(nextUser);
          localStorage.setItem('tf_user', JSON.stringify(nextUser));
        }
      }
      if (activeUser.role === 'Admin') {
        const logs = await apiRequest('/logs/audit');
        setAuditLogs(logs);
      }
    } catch (err) {
      showToast(err.message);
    }
  };

  useEffect(() => {
    if (user) loadWorkspace(user, showTrash);
  }, [user, showTrash]);

  useEffect(() => {
    if (!user) return undefined;
    const token = localStorage.getItem('tf_token');
    const connection = new signalR.HubConnectionBuilder()
      .withUrl(SIGNALR_URL, {
        accessTokenFactory: () => token || ''
      })
      .withAutomaticReconnect()
      .build();

    connection.on('TaskChanged', () => {
      loadWorkspace(user, showTrash);
    });
    connection.start().catch(() => {});
    return () => {
      connection.stop().catch(() => {});
    };
  }, [user, showTrash]);

  const handleAuth = async (e) => {
    e.preventDefault();
    setAuthError('');
    setLoading(true);
    try {
      const endpoint = authMode === 'login' ? '/auth/login' : '/auth/register';
      const data = await apiRequest(endpoint, { method: 'POST', body: JSON.stringify(authForm) });
      localStorage.setItem('tf_token', data.token);
      localStorage.setItem('tf_user', JSON.stringify(data));
      setUser(data);
      setAuthForm({ fullName: '', email: '', password: '' });
      setView('dashboard');
      showToast(`Welcome back, ${data.fullName}`);
    } catch (err) {
      setAuthError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const logout = () => {
    localStorage.removeItem('tf_token');
    localStorage.removeItem('tf_user');
    setUser(null);
    setAuthForm({ fullName: '', email: '', password: '' });
    setAuthError('');
    setTasks([]);
    setAuditLogs([]);
    setSearch('');
    setStatusFilter('All');
    setPriorityFilter('All');
    setCategoryFilter('All');
    setAssigneeFilter('All');
    setMyTasksOnly(false);
    setIncludeCompletedTasks(true);
    setTaskDisplayMode('board');
    setShowTrash(false);
  };

  const handleSaveTask = async (e) => {
    e.preventDefault();
    const payload = { ...taskForm, dueDate: new Date(taskForm.dueDate).toISOString() };
    try {
      if (taskForm.id) {
        await apiRequest(`/tasks/${taskForm.id}`, { method: 'PUT', body: JSON.stringify(payload) });
        showToast('Task updated successfully');
      } else {
        await apiRequest('/tasks', { method: 'POST', body: JSON.stringify(payload) });
        showToast('Task created successfully');
      }
      await loadWorkspace();
      setView('tasks');
    } catch (err) {
      showToast(err.message);
    }
  };

  const handleDeleteTask = async (id) => {
    if (!window.confirm('Move this task to the trash? You can restore it later.')) return;
    try {
      await apiRequest(`/tasks/${id}`, { method: 'DELETE' });
      showToast('Task moved to trash');
      await loadWorkspace();
      setView('tasks');
    } catch (err) {
      showToast(err.message);
    }
  };

  const handleRestoreTask = async (id) => {
    try {
      await apiRequest(`/tasks/${id}/restore`, { method: 'POST' });
      showToast('Task restored');
      setSelectedTask(null);
      setShowTrash(false);
      await loadWorkspace(user, false);
      setView('tasks');
    } catch (err) {
      showToast(err.message);
    }
  };

  const exportCsv = () => {
    const header = 'Id,Title,Category,Priority,Status,DueDate,AssignedTo\n';
    const escapeCsv = (value) => {
      let text = String(value ?? '');
      if (/^[=+\-@]/.test(text)) text = `'${text}`;
      return `"${text.replaceAll('"', '""')}"`;
    };
    const rows = visibleTasks.map((t) =>
      [t.id, t.title, t.category, t.priority, t.status, t.dueDate.slice(0, 10), t.assignedUserName]
        .map(escapeCsv)
        .join(',')
    ).join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'taskflow-export.csv';
    a.click();
    showToast('Exported CSV');
  };

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(visibleTasks, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'taskflow-export.json';
    a.click();
    showToast('Exported JSON');
  };

  const handleImportJson = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const requests = (Array.isArray(parsed) ? parsed : parsed.tasks);
      if (!Array.isArray(requests)) throw new Error('Import JSON must contain a task array.');
      const result = await apiRequest('/tasks/import', {
        method: 'POST',
        body: JSON.stringify(requests)
      });
      showToast(`Imported ${result.importedCount} task${result.importedCount === 1 ? '' : 's'}`);
      await loadWorkspace();
    } catch (err) {
      showToast(err.message || 'Could not import tasks');
    } finally {
      event.target.value = '';
    }
  };

  const getRisk = (t) => {
    if (t.status === 'Completed') return null;
    const days = Math.ceil((new Date(t.dueDate) - new Date()) / 86400000);
    if (days < 0) return <span className="badge risk-overdue">Overdue {Math.abs(days)}d</span>;
    if (days <= 1) return <span className="badge status-pending">Due Soon</span>;
    return null;
  };
  const statusClass = (s) => s === 'Completed' ? 'status-completed' : s === 'InProgress' ? 'status-inprogress' : 'status-pending';
  const statusLabel = (s) => s === 'InProgress' ? 'In Progress' : s;
  const formatTaskDate = (value) => new Date(`${value.slice(0, 10)}T12:00:00`)
    .toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  const formatTaskTimestamp = (value) => new Date(value)
    .toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  const isAdmin = user?.role === 'Admin';
  const initials = (name) => (name || '?')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('');

  const now = new Date();
  const weekStart = new Date(now);
  weekStart.setHours(0, 0, 0, 0);
  const weekEnd = new Date(weekStart);
  weekEnd.setDate(weekEnd.getDate() + 7);
  const taskCategories = [...new Set(tasks.map((task) => task.category).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b));
  const taskAssignees = [...new Map(tasks.map((task) => [task.assignedUserId, task.assignedUserName]))]
    .sort((a, b) => a[1].localeCompare(b[1]));
  const searchQuery = search.trim().toLowerCase();
  const visibleTasks = tasks.filter((task) => {
    if (!includeCompletedTasks && task.status === 'Completed') return false;
    if (statusFilter !== 'All' && task.status !== statusFilter) return false;
    if (priorityFilter !== 'All' && task.priority !== priorityFilter) return false;
    if (categoryFilter !== 'All' && task.category !== categoryFilter) return false;
    if (assigneeFilter !== 'All' && String(task.assignedUserId) !== assigneeFilter) return false;
    if (isAdmin && myTasksOnly && task.assignedUserId !== user.userId) return false;
    if (!searchQuery) return true;
    return `${task.title} ${task.description} ${task.category} ${task.priority} ${task.status} ${task.assignedUserName}`
      .toLowerCase()
      .includes(searchQuery);
  });
  const taskStatusTotals = Object.fromEntries(TASK_STATUS_COLUMNS.map((column) => [
    column.value,
    tasks.filter((task) => task.status === column.value).length
  ]));
  const hasTaskFilters = Boolean(
    searchQuery || statusFilter !== 'All' || priorityFilter !== 'All' ||
    categoryFilter !== 'All' || assigneeFilter !== 'All' || myTasksOnly || !includeCompletedTasks
  );
  const upcomingTasks = tasks
    .filter((task) => {
      const due = new Date(task.dueDate);
      return task.status !== 'Completed' && due >= weekStart && due < weekEnd;
    })
    .sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate))
    .slice(0, 5);
  const activitySeries = [
    { status: 'Pending', label: 'To-do', color: '#f59e0b' },
    { status: 'InProgress', label: 'In progress', color: '#3b82f6' },
    { status: 'Completed', label: 'Completed', color: '#10b981' }
  ];
  const activityDays = Array.from({ length: 7 }, (_, index) => {
    const date = new Date();
    date.setUTCHours(0, 0, 0, 0);
    date.setUTCDate(date.getUTCDate() - (6 - index));
    return {
      key: date.toISOString().slice(0, 10),
      label: date.toLocaleDateString(undefined, { weekday: 'short', timeZone: 'UTC' })
    };
  });
  const weeklyActivity = activityDays.map((day) => ({
    ...day,
    counts: activitySeries.map((series) => tasks.filter((task) =>
      task.status === series.status && task.createdAt?.slice(0, 10) === day.key
    ).length)
  }));
  const activityMax = Math.max(4, Math.ceil(Math.max(...weeklyActivity.flatMap((day) => day.counts)) / 4) * 4);
  const dueThisWeekTasks = tasks
    .filter((task) => {
      const due = new Date(task.dueDate);
      return due >= weekStart && due < weekEnd && (showCompleted || task.status !== 'Completed');
    })
    .sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate));
  const groupedTasks = dueThisWeekTasks.reduce((groups, task) => {
    const key = dashboardGroupBy === 'Priority' ? task.priority : task.status;
    if (!groups[key]) groups[key] = [];
    groups[key].push(task);
    return groups;
  }, {});
  const filteredAuditLogs = auditLogs.filter((log) => {
    const query = auditSearch.trim().toLowerCase();
    if (!query) return true;
    return `${log.userName} ${log.action} ${log.details}`.toLowerCase().includes(query);
  });

  const workTotal = dashboard.completedCount + dashboard.inProgressCount + dashboard.pendingCount;
  const progressPercent = workTotal ? Math.round((dashboard.completedCount / workTotal) * 100) : 0;
  const workSegments = [
    { label: 'Completed', count: dashboard.completedCount, color: '#10b981' },
    { label: 'In Progress', count: dashboard.inProgressCount, color: '#3b82f6' },
    { label: 'Pending', count: dashboard.pendingCount, color: '#f59e0b' }
  ];
  const workloadRows = isAdmin
    ? dashboard.teamWorkload
    : [{
        userId: user?.userId ?? 'current-user',
        fullName: user?.fullName ?? 'You',
        activeTasks: dashboard.inProgressCount + dashboard.pendingCount,
        completedTasks: dashboard.completedCount
      }];
  const donutRadius = 52;
  const donutCircumference = 2 * Math.PI * donutRadius;
  let donutOffset = 0;

  if (!user) {
    return (
      <div className="auth-split">
        <section className="auth-left">
          <div className="auth-box">
            <div className="auth-brand-row">
              <div className="brand" style={{ padding: 0 }}>
                <div className="brand-dot">T</div>
                <span>TaskFlow</span>
              </div>
              <button className="btn btn-ghost" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
                {theme === 'dark' ? 'Light Mode' : 'Dark Mode'}
              </button>
            </div>

            <div className="auth-intro">
              <span className="auth-eyebrow">{authMode === 'login' ? 'YOUR WORKSPACE AWAITS' : 'GET STARTED'}</span>
              <h1>
              {authMode === 'login' ? 'Welcome back' : 'Create account'}
              </h1>
              <p>{authMode === 'login' ? 'Sign in to pick up where you left off.' : 'Create your account and bring your work into focus.'}</p>
            </div>

            <div className="auth-tabs" role="tablist" aria-label="Account access">
              <button type="button" role="tab" aria-selected={authMode === 'login'} className={authMode === 'login' ? 'active' : ''} onClick={() => setAuthMode('login')}>Sign in</button>
              <button type="button" role="tab" aria-selected={authMode === 'register'} className={authMode === 'register' ? 'active' : ''} onClick={() => setAuthMode('register')}>Create account</button>
            </div>

            <form className="auth-form" onSubmit={handleAuth}>
              {authMode === 'register' && (
                <label>
                  Full name
                  <input className="input" name="name" autoComplete="name" placeholder="Your name" required value={authForm.fullName}
                    onChange={(e) => setAuthForm({ ...authForm, fullName: e.target.value })} />
                </label>
              )}
              <label>
                Email address
                <input className="input" type="email" name="email" autoComplete={authMode === 'login' ? 'username' : 'email'} placeholder="you@example.com" required value={authForm.email}
                  onChange={(e) => setAuthForm({ ...authForm, email: e.target.value })} />
              </label>
              <label>
                Password
                <input className="input" type="password" name="password" autoComplete={authMode === 'login' ? 'current-password' : 'new-password'} placeholder="Enter your password" required value={authForm.password}
                  onChange={(e) => setAuthForm({ ...authForm, password: e.target.value })} />
              </label>
              {authError && (
                <div className="auth-error" role="alert">
                  {authError}
                </div>
              )}
              <button className="btn btn-primary auth-submit" type="submit" disabled={loading}>
                {loading ? 'Authenticating...' : authMode === 'login' ? 'Sign In to Workspace' : 'Create Account'}
              </button>
            </form>

            {import.meta.env.DEV && authMode === 'login' && (
              <div className="demo-account-picker">
                <div className="demo-account-heading">
                  <p className="demo-account-title">Explore a demo account</p>
                  <p className="demo-account-hint">Select one to fill in the sign-in form.</p>
                </div>
                <div className="demo-account-grid">
                  {DEMO_ACCOUNTS.map((account) => (
                    <button
                      className="demo-account-button"
                      key={account.email}
                      type="button"
                      onClick={() => {
                        setAuthForm({ fullName: '', email: account.email, password: account.password });
                        setAuthError('');
                      }}
                    >
                      <span className="demo-account-initials">{initials(account.name)}</span>
                      <span className="demo-account-identity">
                        <strong>{account.name}</strong>
                        <span>{account.role}</span>
                      </span>
                      <span className="demo-account-arrow" aria-hidden="true">+</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>

        <aside className="auth-right">
          <div className="auth-showcase">
            <span className="auth-showcase-eyebrow">PLAN WITH INTENTION. MOVE WITH MOMENTUM.</span>
            <h2>Less chaos.<br /><span>More meaningful work.</span></h2>
            <p className="auth-showcase-copy">Bring your tasks, priorities, and progress into one calm, focused workspace.</p>

            <div className="auth-preview-card">
              <div className="auth-preview-header">
                <div>
                  <span className="auth-preview-kicker">A QUICK LOOK</span>
                  <h3>Your work, at a glance</h3>
                </div>
                <span className="auth-preview-mark">TF</span>
              </div>
              <div className="auth-preview-task">
                <span className="auth-preview-dot preview-dot-done" />
                <span>Plan this week's priorities</span>
                <span className="badge status-completed">Done</span>
              </div>
              <div className="auth-preview-task">
                <span className="auth-preview-dot preview-dot-active" />
                <span>Build with focus</span>
                <span className="badge status-inprogress">In progress</span>
              </div>
              <div className="auth-preview-task">
                <span className="auth-preview-dot preview-dot-pending" />
                <span>Make room for what's next</span>
                <span className="badge status-pending">To do</span>
              </div>
            </div>
            <div className="auth-showcase-footer"><span />One clear place for everything you're working on</div>
          </div>
        </aside>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-dot">T</div>
          <span>TaskFlow</span>
        </div>
        <button className={`nav-btn ${view === 'dashboard' ? 'active' : ''}`} onClick={() => setView('dashboard')}>
          Dashboard / {isAdmin ? 'Admin Overview' : 'Overview'}
        </button>
        <button className={`nav-btn ${view === 'tasks' ? 'active' : ''}`} onClick={() => setView('tasks')}>Tasks</button>
        <button className={`nav-btn ${view === 'profile' ? 'active' : ''}`} onClick={() => setView('profile')}>Profile</button>

        <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <button className="btn btn-ghost" onClick={() => setCmdOpen(true)}>⌘ Command (Ctrl+K)</button>
          <button className="btn btn-danger" onClick={logout}>Sign Out</button>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <div className="topbar-spacer" />
          <div className="row">
            <button className="btn btn-ghost" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
              {theme === 'dark' ? 'Light Mode' : 'Dark Mode'}
            </button>
            {isAdmin && (
              <button className="btn" onClick={() => downloadSystemLog().catch((e) => showToast(e.message))}>
                Download System Logs (.txt)
              </button>
            )}
            <span className={`badge ${user.role === 'Admin' ? 'badge-admin' : 'badge-user'}`}>
              {user.role.toUpperCase()}
            </span>
            <button className="btn btn-primary" onClick={() => {
              setTaskForm(createEmptyTaskForm());
              setView('new');
            }}>+ New Task</button>
          </div>
        </header>

        <main className="content">
          {view === 'dashboard' && (
            <>
              {!isAdmin && (
                <div className="user-welcome">
                  <div>
                    <span className="user-welcome-eyebrow">YOUR WORKSPACE</span>
                    <h1>Hello, {user.fullName.split(' ')[0]}!</h1>
                    <p>Keep the momentum going. Here is your task progress this week.</p>
                  </div>
                  <span className="user-welcome-date">{now.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</span>
                </div>
              )}

              <div className={`grid-kpi ${isAdmin ? '' : 'user-dashboard-kpis'}`}>
                {isAdmin ? (
                  <>
                    <div className="card kpi-card"><div className="kpi-label">Completed</div><div className="kpi-val" style={{ color: 'var(--ok)' }}>{dashboard.completedCount}</div></div>
                    <div className="card kpi-card"><div className="kpi-label">In Progress</div><div className="kpi-val" style={{ color: 'var(--info)' }}>{dashboard.inProgressCount}</div></div>
                    <div className="card kpi-card"><div className="kpi-label">Pending</div><div className="kpi-val" style={{ color: 'var(--warn)' }}>{dashboard.pendingCount}</div></div>
                    <div className="card kpi-card"><div className="kpi-label">At Risk (≤ 24h)</div><div className="kpi-val" style={{ color: 'var(--danger)' }}>{dashboard.atRiskCount}</div></div>
                  </>
                ) : (
                  <>
                    <div className="card user-stat-card user-stat-progress">
                      <span className="user-stat-icon" aria-hidden="true">↗</span>
                      <span className="user-stat-label">In progress</span>
                      <strong>{dashboard.inProgressCount}</strong>
                      <small>Active tasks</small>
                    </div>
                    <div className="card user-stat-card user-stat-todo">
                      <span className="user-stat-icon" aria-hidden="true">○</span>
                      <span className="user-stat-label">To-do</span>
                      <strong>{dashboard.pendingCount}</strong>
                      <small>Waiting to start</small>
                    </div>
                    <div className="card user-stat-card user-stat-complete">
                      <span className="user-stat-icon" aria-hidden="true">✓</span>
                      <span className="user-stat-label">Completed</span>
                      <strong>{dashboard.completedCount}</strong>
                      <small>Tasks finished</small>
                    </div>
                    <button className="card user-create-card" type="button" onClick={() => {
                      setTaskForm(createEmptyTaskForm());
                      setView('new');
                    }}>
                      <span className="user-create-icon" aria-hidden="true">+</span>
                      <span><strong>Create task</strong><small>Plan what's next</small></span>
                    </button>
                  </>
                )}
              </div>

              <div className={`dashboard-modules ${isAdmin ? '' : 'user-dashboard-modules'}`}>
                {!isAdmin && (
                  <section className="card module-card user-performance-card">
                    <div className="module-header">
                      <div>
                        <span className="module-eyebrow">Last 7 days</span>
                        <h3>My task activity</h3>
                      </div>
                      <div className="performance-legend">
                        {activitySeries.map((series) => (
                          <span key={series.status}><i style={{ background: series.color }} />{series.label}</span>
                        ))}
                      </div>
                    </div>
                    <svg className="user-performance-chart" viewBox="0 0 640 270" role="img" aria-label="Tasks created in the last seven days, grouped by status">
                      {[0, 1, 2, 3, 4].map((step) => {
                        const value = activityMax * (4 - step) / 4;
                        const y = 18 + step * 48;
                        return (
                          <g key={step}>
                            <line x1="42" y1={y} x2="626" y2={y} className="chart-grid-line" />
                            <text x="32" y={y + 4} textAnchor="end" className="chart-axis-label">{value}</text>
                          </g>
                        );
                      })}
                      {weeklyActivity.map((day, dayIndex) => {
                        const center = 82 + dayIndex * 81;
                        return (
                          <g key={day.key}>
                            {day.counts.map((count, seriesIndex) => {
                              const height = count / activityMax * 192;
                              return count > 0 ? (
                                <rect
                                  key={activitySeries[seriesIndex].status}
                                  x={center - 23 + seriesIndex * 16}
                                  y={210 - height}
                                  width="11"
                                  height={height}
                                  rx="4"
                                  fill={activitySeries[seriesIndex].color}
                                >
                                  <title>{`${day.label}: ${count} ${activitySeries[seriesIndex].label.toLowerCase()}`}</title>
                                </rect>
                              ) : null;
                            })}
                            <text x={center} y="238" textAnchor="middle" className="chart-axis-label">{day.label}</text>
                          </g>
                        );
                      })}
                    </svg>
                  </section>
                )}

                {isAdmin && (
                  <>
                  <section className="card module-card due-task-module">
                    <div className="module-header">
                      <div>
                        <span className="module-eyebrow">This week</span>
                        <h3>Tasks due this week</h3>
                      </div>
                      <span className="module-count">{dueThisWeekTasks.length}</span>
                    </div>
                    <div className="module-pills" aria-label="Task grouping controls">
                      <span>Group by:</span>
                      <button className={dashboardGroupBy === 'Status' ? 'pill active' : 'pill'} onClick={() => setDashboardGroupBy('Status')}>Status</button>
                      <button className={dashboardGroupBy === 'Priority' ? 'pill active' : 'pill'} onClick={() => setDashboardGroupBy('Priority')}>Priority</button>
                      <button className={showCompleted ? 'pill active' : 'pill'} onClick={() => setShowCompleted((shown) => !shown)}>Show Completed</button>
                    </div>
                    <div className="compact-task-list">
                      {Object.entries(groupedTasks).length === 0 ? (
                        <div className="empty-state">No tasks due in the next 7 days</div>
                      ) : Object.entries(groupedTasks).map(([group, grouped]) => (
                        <div className="task-group" key={group}>
                          <div className="task-group-label">{group} <span>{grouped.length}</span></div>
                          {grouped.map((task) => (
                            <button className="compact-task-row" key={task.id} onClick={() => { setSelectedTask(task); setView('detail'); }}>
                              <span className="avatar" title={task.assignedUserName}>{initials(task.assignedUserName)}</span>
                              <span className="compact-task-title">{task.title}</span>
                              <span className="priority-flag" title={`${task.priority} priority`}>⚑</span>
                              <span className="compact-task-date">{new Date(task.dueDate).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>
                            </button>
                          ))}
                        </div>
                      ))}
                    </div>
                  </section>

                  <section className="card module-card audit-module">
                    <div className="module-header">
                      <div>
                        <span className="module-eyebrow">Workspace</span>
                        <h3>Live Audit Logs</h3>
                      </div>
                      <span className="live-indicator"><i /> Live</span>
                    </div>
                    <div className="audit-feed">
                      {filteredAuditLogs.length === 0 ? (
                        <div className="empty-state">No matching activity</div>
                      ) : filteredAuditLogs.map((log) => (
                        <div className="audit-item" key={log.id}>
                          <span className="avatar audit-avatar">{initials(log.userName)}</span>
                          <div className="audit-copy">
                            <div className="audit-meta">
                              <strong>{log.userName}</strong>
                              <time>{new Date(log.timestamp).toLocaleString()}</time>
                            </div>
                            <p><b>{log.action}</b>{log.details ? ` · ${log.details}` : ''}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                    <div className="audit-filter">
                      <input className="input" placeholder="Search activity..." value={auditSearch} onChange={(e) => setAuditSearch(e.target.value)} />
                    </div>
                  </section>
                  </>
                )}

                  <section className={`card module-card ${isAdmin ? '' : 'user-chart-card'}`}>
                    <div className="module-header">
                      <div>
                        <span className="module-eyebrow">{isAdmin ? 'Distribution' : 'Your progress'}</span>
                        <h3>{isAdmin ? 'Workload by status' : 'Overall progress'}</h3>
                      </div>
                    </div>
                    <div className="donut-layout">
                      <div className="donut-chart">
                        <svg viewBox="0 0 140 140" role="img" aria-label={isAdmin ? 'Workload by status donut chart' : 'My overall task completion'}>
                          <circle cx="70" cy="70" r={donutRadius} fill="none" stroke="var(--surface-2)" strokeWidth="16" />
                          {workSegments.map((segment) => {
                            const fraction = workTotal ? segment.count / workTotal : 0;
                            const length = fraction * donutCircumference;
                            const offset = donutOffset;
                            donutOffset += length;
                            return (
                              <circle
                                key={segment.label}
                                cx="70"
                                cy="70"
                                r={donutRadius}
                                fill="none"
                                stroke={segment.color}
                                strokeWidth="16"
                                strokeDasharray={`${length} ${donutCircumference - length}`}
                                strokeDashoffset={-offset}
                                transform="rotate(-90 70 70)"
                              />
                            );
                          })}
                          <text x="70" y="66" textAnchor="middle" className="donut-total">{isAdmin ? workTotal : `${progressPercent}%`}</text>
                          <text x="70" y="82" textAnchor="middle" className="donut-caption">{isAdmin ? 'Tasks' : 'Complete'}</text>
                        </svg>
                      </div>
                      <div className="chart-legend">
                        {workSegments.map((segment) => {
                          const pct = workTotal ? Math.round((segment.count / workTotal) * 100) : 0;
                          return (
                            <div className="legend-row" key={segment.label}>
                              <span className="legend-dot" style={{ background: segment.color }} />
                              <span>{segment.label}</span>
                              <strong>{segment.count}</strong>
                              <span className="legend-pct">{pct}%</span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </section>

                  <section className={`card module-card ${isAdmin ? '' : 'user-chart-card'}`}>
                    <div className="module-header">
                      <div>
                        <span className="module-eyebrow">{isAdmin ? 'Team capacity' : 'Your workload'}</span>
                        <h3>{isAdmin ? 'Tasks by assignee' : 'Your tasks'}</h3>
                      </div>
                    </div>
                    <div className="stacked-chart">
                      {workloadRows.length === 0 ? (
                        <div className="empty-state">No assignee workload data</div>
                      ) : workloadRows.map((worker) => {
                        const total = worker.activeTasks + worker.completedTasks;
                        const activePct = total ? (worker.activeTasks / total) * 100 : 0;
                        const completedPct = total ? (worker.completedTasks / total) * 100 : 0;
                        return (
                          <div className="stacked-row" key={worker.userId}>
                            <span className="assignee-name" title={worker.fullName}>{worker.fullName}</span>
                            <div className="stacked-bar" aria-label={`${worker.fullName}: ${worker.activeTasks} active, ${worker.completedTasks} completed`}>
                              {worker.activeTasks > 0 && <span className="stack-active" style={{ width: `${activePct}%` }} />}
                              {worker.completedTasks > 0 && <span className="stack-completed" style={{ width: `${completedPct}%` }} />}
                            </div>
                            <span className="stack-total">{total}</span>
                          </div>
                        );
                      })}
                      {workloadRows.length > 0 && (
                        <div className="stack-legend">
                          <span><i className="stack-key active-key" /> Active</span>
                          <span><i className="stack-key completed-key" /> Completed</span>
                        </div>
                      )}
                    </div>
                  </section>

                  {!isAdmin && (
                    <section className="card module-card user-upcoming-card">
                      <div className="module-header">
                        <div>
                          <span className="module-eyebrow">Coming up</span>
                          <h3>Due this week</h3>
                        </div>
                        <button className="pill" onClick={() => setView('tasks')}>View all tasks</button>
                      </div>
                      <div className="upcoming-task-list">
                        {upcomingTasks.length === 0 ? (
                          <div className="empty-state">No upcoming tasks. Create one to get started.</div>
                        ) : upcomingTasks.map((task) => (
                          <button
                            className="upcoming-task-row"
                            key={task.id}
                            onClick={() => { setSelectedTask(task); setView('detail'); }}
                          >
                            <span className={`upcoming-task-status ${statusClass(task.status)}`} />
                            <span className="upcoming-task-title">{task.title}</span>
                            <span className="upcoming-task-priority">{task.priority}</span>
                            <span className="upcoming-task-date">{new Date(task.dueDate).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>
                            {getRisk(task)}
                          </button>
                        ))}
                      </div>
                    </section>
                  )}
              </div>
            </>
          )}

          {view === 'tasks' && (
              <div className="task-page">
                <div className="task-page-header">
                  <div>
                    <h1>{showTrash ? 'Trash' : 'Tasks'}</h1>
                    <p>{showTrash ? 'Restore tasks you previously moved to the trash.' : `Manage and track ${isAdmin ? 'all workspace tasks' : 'your tasks'}.`}</p>
                </div>
                  <div className="task-page-actions">
                    <div className="task-view-toggle" role="group" aria-label="Task layout">
                      <button className={taskDisplayMode === 'board' ? 'active' : ''} aria-pressed={taskDisplayMode === 'board'} onClick={() => setTaskDisplayMode('board')}>Kanban</button>
                      <button className={taskDisplayMode === 'table' ? 'active' : ''} aria-pressed={taskDisplayMode === 'table'} onClick={() => setTaskDisplayMode('table')}>Table</button>
                    </div>
                    <button className="btn btn-primary" onClick={() => { setTaskForm(createEmptyTaskForm()); setView('new'); }}>+ New Task</button>
                </div>
              </div>

                <div className="task-summary-grid">
                  {TASK_STATUS_COLUMNS.map((column) => (
                    <div className={`task-summary-card task-summary-${column.className}`} key={column.value}>
                      <span className="task-summary-marker" />
                      <span>{column.label}</span>
                      <strong>{taskStatusTotals[column.value]}</strong>
                    </div>
                  ))}
                </div>

                <div className="task-filter-bar">
                  <button
                    className={`pill trash-toggle ${showTrash ? 'active' : ''}`}
                    aria-pressed={showTrash}
                    onClick={() => setShowTrash((showing) => !showing)}
                  >
                    {showTrash ? 'Show active tasks' : 'View trash'}
                  </button>
                  {isAdmin && (
                    <button className={`pill ${myTasksOnly ? 'active' : ''}`} aria-pressed={myTasksOnly} onClick={() => setMyTasksOnly((enabled) => !enabled)}>
                      My tasks
                    </button>
                  )}
                  <input className="input task-search" type="search" placeholder="Search tasks..." aria-label="Search tasks" value={search}
                    onChange={(e) => setSearch(e.target.value)} />
                  <select className="input task-filter-select" aria-label="Filter by priority" value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)}>
                    <option value="All">All priorities</option>
                    <option value="Urgent">Urgent</option>
                    <option value="High">High</option>
                    <option value="Medium">Medium</option>
                    <option value="Low">Low</option>
                  </select>
                  <select className="input task-filter-select" aria-label="Filter by status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                    <option value="All">All statuses</option>
                    {TASK_STATUS_COLUMNS.map((column) => <option value={column.value} key={column.value}>{column.label}</option>)}
                  </select>
                  <select className="input task-filter-select" aria-label="Filter by category" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
                    <option value="All">All categories</option>
                    {taskCategories.map((category) => <option value={category} key={category}>{category}</option>)}
                  </select>
                  {isAdmin && (
                    <select className="input task-filter-select" aria-label="Filter by assignee" value={assigneeFilter} onChange={(e) => setAssigneeFilter(e.target.value)}>
                      <option value="All">All assignees</option>
                      {taskAssignees.map(([userId, fullName]) => <option value={userId} key={userId}>{fullName}</option>)}
                    </select>
                  )}
                  <button className={`pill ${includeCompletedTasks ? 'active' : ''}`} aria-pressed={includeCompletedTasks}
                    onClick={() => setIncludeCompletedTasks((included) => !included)}>
                    Completed tasks
                  </button>
                  {hasTaskFilters && (
                    <button className="clear-task-filters" onClick={() => {
                      setSearch('');
                      setStatusFilter('All');
                      setPriorityFilter('All');
                      setCategoryFilter('All');
                      setAssigneeFilter('All');
                      setMyTasksOnly(false);
                      setIncludeCompletedTasks(true);
                    }}>Clear filters</button>
                  )}
                </div>

                <div className="task-results-bar">
                  <span>{visibleTasks.length} of {tasks.length} {showTrash ? 'deleted tasks' : 'tasks'}</span>
                  <div className="row">
                    <input
                      ref={importInputRef}
                      type="file"
                      accept=".json,application/json"
                      onChange={handleImportJson}
                      hidden
                    />
                    <button className="btn" onClick={() => importInputRef.current?.click()}>Import JSON</button>
                    <button className="btn" onClick={exportCsv}>Export CSV</button>
                    <button className="btn" onClick={exportJson}>Export JSON</button>
                  </div>
                </div>

                {taskDisplayMode === 'board' ? (
                  <div className="kanban-board">
                    {TASK_STATUS_COLUMNS
                      .filter((column) => includeCompletedTasks || column.value !== 'Completed')
                      .map((column) => {
                        const columnTasks = visibleTasks.filter((task) => task.status === column.value);
                        return (
                          <section className={`kanban-column kanban-column-${column.className}`} key={column.value}>
                            <header className="kanban-column-header">
                              <div><span className={`kanban-status-dot kanban-dot-${column.className}`} /><h2>{column.label}</h2></div>
                              <span className="kanban-column-count">{columnTasks.length}</span>
                            </header>
                            <div className="kanban-card-list">
                              {columnTasks.length === 0 ? (
                                <div className="kanban-empty">No {column.label.toLowerCase()} tasks</div>
                              ) : columnTasks.map((task) => (
                                <div className="kanban-task-entry" key={task.id}>
                                  <button
                                    className="kanban-task-card"
                                    onClick={() => { setSelectedTask(task); setView('detail'); }}
                                  >
                                    <div className="kanban-task-card-top">
                                      <span className={`badge priority-badge priority-${task.priority.toLowerCase()}`}>{task.priority}</span>
                                      {getRisk(task)}
                                    </div>
                                    <h3>{task.title}</h3>
                                    <p>{task.description || 'No description provided.'}</p>
                                    <div className="kanban-task-card-footer">
                                      <span className="kanban-category">{task.category}</span>
                                      <span>{new Date(task.dueDate).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>
                                    </div>
                                    <div className="kanban-assignee">
                                      <span className="avatar">{initials(task.assignedUserName)}</span>
                                      <span>{task.assignedUserName}</span>
                                    </div>
                                  </button>
                                  {showTrash && (
                                    <button className="btn btn-restore-task" onClick={() => handleRestoreTask(task.id)}>
                                      Restore task
                                    </button>
                                  )}
                                </div>
                              ))}
                            </div>
                          </section>
                        );
                      })}
                  </div>
                ) : (
                  <div className="card table-wrap task-table-card">
                    <table>
                      <thead><tr><th>Title</th><th>Category</th><th>Priority</th><th>Status</th><th>Assignee</th><th>Due Date</th>{showTrash && <th>Actions</th>}</tr></thead>
                      <tbody>
                        {visibleTasks.map((task) => (
                          <tr key={task.id} style={{ cursor: 'pointer' }} onClick={() => { setSelectedTask(task); setView('detail'); }}>
                            <td><div className="row"><strong>{task.title}</strong>{getRisk(task)}</div></td>
                            <td>{task.category}</td>
                            <td><span className={`badge priority-badge priority-${task.priority.toLowerCase()}`}>{task.priority}</span></td>
                            <td><span className={`badge ${statusClass(task.status)}`}>{statusLabel(task.status)}</span></td>
                            <td>{task.assignedUserName}</td>
                            <td>{new Date(task.dueDate).toLocaleDateString()}</td>
                            {showTrash && (
                              <td>
                                <button
                                  className="btn btn-restore-task"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    handleRestoreTask(task.id);
                                  }}
                                >
                                  Restore
                                </button>
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {visibleTasks.length === 0 && <div className="empty-state">No tasks match these filters.</div>}
                  </div>
                )}
                {visibleTasks.length === 0 && taskDisplayMode === 'board' && (
                  <div className="empty-state task-board-empty">No tasks match these filters.</div>
                )}
              </div>
          )}

          {view === 'detail' && selectedTask && (
            <div className="task-detail-page">
              <div className="task-detail-toolbar">
                <button className="btn btn-ghost" onClick={() => setView('tasks')}>Back to tasks</button>
                <span className="task-detail-id">TASK #{selectedTask.id}</span>
              </div>

              <section className="card task-detail-hero">
                <div className="task-detail-hero-top">
                  <span className="task-detail-eyebrow">TASK OVERVIEW</span>
                  <div className="task-detail-actions">
                    {selectedTask.isDeleted ? (
                      <button className="btn btn-primary" onClick={() => handleRestoreTask(selectedTask.id)}>Restore task</button>
                    ) : (
                      <>
                        <button className="btn" onClick={() => {
                          setTaskForm({ ...selectedTask, dueDate: selectedTask.dueDate.slice(0, 10) });
                          setView('new');
                        }}>Edit task</button>
                        <button className="btn btn-danger" onClick={() => handleDeleteTask(selectedTask.id)}>Move to trash</button>
                      </>
                    )}
                  </div>
                </div>

                <h1 className="task-detail-title">{selectedTask.title}</h1>

                <div className="task-detail-badges">
                  {selectedTask.isDeleted && <span className="badge status-pending">In trash</span>}
                  <span className={`badge ${statusClass(selectedTask.status)}`}>{statusLabel(selectedTask.status)}</span>
                  <span className={`badge priority-badge priority-${selectedTask.priority.toLowerCase()}`}>{selectedTask.priority} priority</span>
                  <span className="task-detail-category">{selectedTask.category}</span>
                </div>

                <div className="task-detail-highlights">
                  <div className="task-detail-highlight">
                    <span className="task-detail-highlight-label">DUE DATE</span>
                    <strong>{formatTaskDate(selectedTask.dueDate)}</strong>
                  </div>
                  <div className="task-detail-highlight">
                    <span className="task-detail-highlight-label">ASSIGNED TO</span>
                    <div className="task-detail-assignee">
                      <span className="avatar">{initials(selectedTask.assignedUserName)}</span>
                      <strong>{selectedTask.assignedUserName}</strong>
                    </div>
                  </div>
                  <div className="task-detail-highlight">
                    <span className="task-detail-highlight-label">TASK ID</span>
                    <strong>#{selectedTask.id}</strong>
                  </div>
                </div>
              </section>

              <div className="task-detail-grid">
                <section className="card task-detail-description-card">
                  <div className="task-detail-section-heading">
                    <span className="task-detail-eyebrow">WORK ITEM</span>
                    <h2>Description</h2>
                  </div>
                  <p className="task-detail-description">{selectedTask.description || 'No description has been added to this task yet.'}</p>
                  <div className="task-detail-timestamps">
                    <div>
                      <span>Created</span>
                      <strong>{formatTaskTimestamp(selectedTask.createdAt)}</strong>
                    </div>
                    <div>
                      <span>Last updated</span>
                      <strong>{formatTaskTimestamp(selectedTask.updatedAt)}</strong>
                    </div>
                  </div>
                </section>

                <aside className="card task-detail-metadata-card">
                  <div className="task-detail-section-heading">
                    <span className="task-detail-eyebrow">PROPERTIES</span>
                    <h2>Task details</h2>
                  </div>
                  <dl className="task-detail-properties">
                    <div><dt>Status</dt><dd><span className={`badge ${statusClass(selectedTask.status)}`}>{statusLabel(selectedTask.status)}</span></dd></div>
                    <div><dt>Priority</dt><dd><span className={`badge priority-badge priority-${selectedTask.priority.toLowerCase()}`}>{selectedTask.priority}</span></dd></div>
                    <div><dt>Category</dt><dd>{selectedTask.category}</dd></div>
                    <div><dt>Assigned to</dt><dd>{selectedTask.assignedUserName}</dd></div>
                    <div><dt>Due date</dt><dd>{formatTaskDate(selectedTask.dueDate)}</dd></div>
                  </dl>
                </aside>
              </div>
            </div>
          )}

          {view === 'new' && (
            <div className="card" style={{ maxWidth: 680 }}>
              <h2 style={{ marginBottom: 16 }}>{taskForm.id ? 'Edit Task' : 'Create New Task'}</h2>
              <form onSubmit={handleSaveTask} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <input className="input" placeholder="Task Title" required value={taskForm.title}
                  onChange={(e) => setTaskForm({ ...taskForm, title: e.target.value })} />
                <textarea className="input" rows={4} placeholder="Description" value={taskForm.description}
                  onChange={(e) => setTaskForm({ ...taskForm, description: e.target.value })} />
                <div className="row">
                  <input className="input" style={{ flex: 1 }} placeholder="Category" value={taskForm.category}
                    onChange={(e) => setTaskForm({ ...taskForm, category: e.target.value })} />
                  <select className="input" style={{ flex: 1 }} value={taskForm.priority}
                    onChange={(e) => setTaskForm({ ...taskForm, priority: e.target.value })}>
                    <option>Low</option><option>Medium</option><option>High</option><option>Urgent</option>
                  </select>
                </div>
                <div className="row">
                  <select className="input" style={{ flex: 1 }} value={taskForm.status}
                    onChange={(e) => setTaskForm({ ...taskForm, status: e.target.value })}>
                    <option value="Pending">Pending</option>
                    <option value="InProgress">In Progress</option>
                    <option value="Completed">Completed</option>
                  </select>
                  <input className="input" style={{ flex: 1 }} type="date" value={taskForm.dueDate}
                    onChange={(e) => setTaskForm({ ...taskForm, dueDate: e.target.value })} />
                </div>
                {isAdmin && (
                  <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    Assign to
                    <select className="input" value={taskForm.assignedUserId ?? ''} required
                      onChange={(e) => setTaskForm({ ...taskForm, assignedUserId: e.target.value ? Number(e.target.value) : null })}>
                      <option value="">Select a user</option>
                      {dashboard.teamWorkload.map((member) => (
                        <option key={member.userId} value={member.userId}>{member.fullName}</option>
                      ))}
                    </select>
                  </label>
                )}
                <div className="row">
                  <button className="btn btn-primary" type="submit">{taskForm.id ? 'Save Changes' : 'Create Task'}</button>
                  <button className="btn" type="button" onClick={() => setView('tasks')}>Cancel</button>
                </div>
              </form>
            </div>
          )}

          {view === 'profile' && (
            <div className="profile-page">
              <header className="profile-page-header">
                <div>
                  <span className="profile-eyebrow">YOUR ACCOUNT</span>
                  <h1>Your profile</h1>
                </div>
                <span className="profile-header-note">{isAdmin ? 'Workspace administrator' : 'TaskFlow member'}</span>
              </header>

              <section className={`profile-hero profile-hero-${isAdmin ? 'admin' : 'user'}`}>
                <div className="profile-hero-orbit" aria-hidden="true" />
                <div className="profile-hero-body">
                  <div className="profile-avatar">{initials(user.fullName)}</div>
                  <div className="profile-identity">
                    <span className="profile-kicker">{isAdmin ? 'WORKSPACE ADMINISTRATOR' : 'YOUR TASKFLOW ACCOUNT'}</span>
                    <h2>{user.fullName}</h2>
                    <p>{user.email}</p>
                  </div>
                </div>
                <div className="profile-hero-role">
                  <span className="profile-role-label">ACCOUNT TYPE</span>
                  <span className={`badge ${isAdmin ? 'badge-admin' : 'badge-user'}`}>{user.role}</span>
                </div>
              </section>

              <div className="profile-overview-grid">
                <div className="profile-primary-column">
                  <section className="profile-stats-grid" aria-label={isAdmin ? 'Workspace task overview' : 'My task overview'}>
                    <article className="card profile-stat-card profile-stat-total">
                      <span className="profile-stat-label">{isAdmin ? 'Workspace tasks' : 'My tasks'}</span>
                      <strong>{workTotal}</strong>
                      <span className="profile-stat-caption">Total across all statuses</span>
                    </article>
                    <article className="card profile-stat-card profile-stat-active">
                      <span className="profile-stat-label">In progress</span>
                      <strong>{dashboard.inProgressCount}</strong>
                      <span className="profile-stat-caption">Currently being worked on</span>
                    </article>
                    <article className="card profile-stat-card profile-stat-done">
                      <span className="profile-stat-label">Completed</span>
                      <strong>{dashboard.completedCount}</strong>
                      <span className="profile-stat-caption">Finished tasks</span>
                    </article>
                  </section>

                  <section className="card profile-account-card">
                    <div className="profile-section-heading">
                      <div>
                        <span className="profile-eyebrow">ACCOUNT DETAILS</span>
                        <h2>Contact and access</h2>
                      </div>
                      <span className="profile-detail-mark" aria-hidden="true">@</span>
                    </div>
                    <div className="profile-detail-row">
                      <span className="profile-detail-icon profile-email-icon" aria-hidden="true">@</span>
                      <div>
                        <span>Email address</span>
                        <strong>{user.email}</strong>
                      </div>
                    </div>
                    <div className="profile-detail-row">
                      <span className="profile-detail-icon profile-role-icon" aria-hidden="true">ID</span>
                      <div>
                        <span>Workspace role</span>
                        <strong>{isAdmin ? 'Administrator' : 'Team member'}</strong>
                      </div>
                    </div>
                  </section>
                </div>

                <aside className="profile-side-column">
                  <section className="card profile-progress-card">
                    <div className="profile-section-heading">
                      <div>
                        <span className="profile-eyebrow">MOMENTUM</span>
                        <h2>Completion rate</h2>
                      </div>
                      <strong className="profile-progress-value">{progressPercent}%</strong>
                    </div>
                    <div
                      className="profile-progress-track"
                      role="progressbar"
                      aria-label={isAdmin ? 'Workspace task completion' : 'My task completion'}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={progressPercent}
                    >
                      <span style={{ width: `${progressPercent}%` }} />
                    </div>
                    <p>{dashboard.completedCount} of {workTotal} {isAdmin ? 'workspace tasks' : 'tasks'} completed.</p>
                  </section>

                  <section className="card profile-session-card">
                    <span className="profile-session-label">SESSION</span>
                    <h2>Signing off?</h2>
                    <p>Sign out of TaskFlow on this device. You can come back any time.</p>
                    <button className="btn btn-danger" onClick={logout}>Sign Out</button>
                  </section>
                </aside>
              </div>
            </div>
          )}
        </main>
      </div>

      {cmdOpen && (
        <div className="modal-backdrop" onClick={() => setCmdOpen(false)}>
          <div className="card modal-box" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ marginBottom: 14 }}>Command Palette (Ctrl + K)</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <button className="btn" onClick={() => { setView('dashboard'); setCmdOpen(false); }}>Go to Dashboard</button>
              <button className="btn" onClick={() => { setView('tasks'); setCmdOpen(false); }}>Go to Tasks</button>
              <button className="btn" onClick={() => { setTaskForm(createEmptyTaskForm()); setView('new'); setCmdOpen(false); }}>Create New Task</button>
              <button className="btn" onClick={() => { setTheme(theme === 'dark' ? 'light' : 'dark'); setCmdOpen(false); }}>Toggle Dark / Light Mode</button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div style={{ position: 'fixed', bottom: 22, right: 22, background: 'var(--surface)', border: '1px solid var(--accent)', padding: '12px 18px', borderRadius: 10, fontWeight: 600, fontSize: '0.88rem', boxShadow: 'var(--shadow)', zIndex: 80 }}>
          {toast}
        </div>
      )}
    </div>
  );
}
