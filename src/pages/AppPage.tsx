import { useEffect, useState, type FormEvent } from 'react';
import { Check, LayoutGrid, Palette, Plus, SlidersHorizontal, Trash2 } from 'lucide-react';
import { AppShell, type AppNavItem } from '@/components/layout/AppShell';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';

export interface AppPageProps {
  onNavigateHome: () => void;
}

type WorkspaceTab = 'workspace' | 'tokens' | 'components';
type TaskScope = 'Landing' | 'App' | 'Shared';

interface WorkItem {
  id: string;
  title: string;
  scope: TaskScope;
  done: boolean;
}

const STORAGE_KEY = 'stereo-hackstage-tasks-v1';

const defaultTasks: WorkItem[] = [
  {
    id: 'task-1',
    title: 'Replace landing copy with Stereo product pitch',
    scope: 'Landing',
    done: false,
  },
  {
    id: 'task-2',
    title: 'Connect primary feature view inside AppPage.tsx',
    scope: 'App',
    done: false,
  },
  {
    id: 'task-3',
    title: 'Review shared tokens in DESIGN.md with teammate',
    scope: 'Shared',
    done: true,
  },
];

const colorSpecs = [
  { label: 'Canvas', variable: '--color-canvas', hex: '#F8F9FA', preview: 'bg-canvas' },
  { label: 'Surface', variable: '--color-surface', hex: '#FFFFFF', preview: 'bg-surface' },
  {
    label: 'Surface Subtle',
    variable: '--color-surface-subtle',
    hex: '#F1F3F5',
    preview: 'bg-surface-subtle',
  },
  { label: 'Ink Primary', variable: '--color-ink', hex: '#14161A', preview: 'bg-ink' },
  {
    label: 'Ink Secondary',
    variable: '--color-ink-secondary',
    hex: '#525866',
    preview: 'bg-ink-secondary',
  },
  { label: 'Accent Cobalt', variable: '--color-accent', hex: '#2F5BD3', preview: 'bg-accent' },
  { label: 'Success', variable: '--color-success', hex: '#15803D', preview: 'bg-success' },
  { label: 'Warning', variable: '--color-warning', hex: '#B45309', preview: 'bg-warning' },
  { label: 'Danger', variable: '--color-danger', hex: '#DC2626', preview: 'bg-danger' },
];

function loadTasks(): WorkItem[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultTasks;
    const parsed = JSON.parse(raw) as WorkItem[];
    return Array.isArray(parsed) ? parsed : defaultTasks;
  } catch {
    return defaultTasks;
  }
}

export function AppPage({ onNavigateHome }: AppPageProps) {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('workspace');
  const [tasks, setTasks] = useState<WorkItem[]>(loadTasks);
  const [title, setTitle] = useState('');
  const [scope, setScope] = useState<TaskScope>('App');
  const [formError, setFormError] = useState('');
  const [filter, setFilter] = useState<'All' | TaskScope>('All');

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
    } catch {
      // Ignore storage quota errors in private browsing modes.
    }
  }, [tasks]);

  const navItems: AppNavItem[] = [
    {
      id: 'workspace',
      label: 'Workspace',
      icon: <LayoutGrid className="h-4 w-4" strokeWidth={1.75} />,
    },
    {
      id: 'tokens',
      label: 'Design Tokens',
      icon: <Palette className="h-4 w-4" strokeWidth={1.75} />,
    },
    {
      id: 'components',
      label: 'UI Primitives',
      icon: <SlidersHorizontal className="h-4 w-4" strokeWidth={1.75} />,
    },
  ];

  const handleAddTask = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) {
      setFormError('Enter a short task title before adding.');
      return;
    }

    const nextTask: WorkItem = {
      id: `task-${Date.now()}`,
      title: trimmed,
      scope,
      done: false,
    };

    setTasks((prev) => [nextTask, ...prev]);
    setTitle('');
    setFormError('');
  };

  const toggleTask = (id: string) => {
    setTasks((prev) =>
      prev.map((item) => (item.id === id ? { ...item, done: !item.done } : item)),
    );
  };

  const removeTask = (id: string) => {
    setTasks((prev) => prev.filter((item) => item.id !== id));
  };

  const visibleTasks = filter === 'All' ? tasks : tasks.filter((item) => item.scope === filter);
  const completedCount = tasks.filter((item) => item.done).length;

  const headerMeta: Record<WorkspaceTab, { title: string; subtitle: string }> = {
    workspace: {
      title: 'Workspace',
      subtitle: 'MVP starter board — replace or extend inside src/pages/AppPage.tsx',
    },
    tokens: {
      title: 'Design Tokens',
      subtitle: 'Live tokens mirrored from DESIGN.md and src/index.css',
    },
    components: {
      title: 'UI Primitives',
      subtitle: 'Shared Button, Card, Badge, and Input states from src/components/ui/',
    },
  };

  return (
    <AppShell
      items={navItems}
      activeId={activeTab}
      onSelect={(id) => setActiveTab(id as WorkspaceTab)}
      onNavigateHome={onNavigateHome}
      title={headerMeta[activeTab].title}
      subtitle={headerMeta[activeTab].subtitle}
      actions={
        <Badge tone="accent" className="font-mono tabular-nums">
          {completedCount}/{tasks.length} done
        </Badge>
      }
    >
      {activeTab === 'workspace' ? (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Task list column */}
          <div className="flex flex-col gap-4 lg:col-span-7">
            <Card>
              <CardHeader className="flex-row flex-wrap items-center justify-between gap-3">
                <div>
                  <CardTitle>Sprint Checklist</CardTitle>
                  <CardDescription>
                    Track landing, app, and shared tasks locally while scaffolding your MVP.
                  </CardDescription>
                </div>
                <div className="flex flex-wrap gap-1">
                  {(['All', 'Landing', 'App', 'Shared'] as const).map((item) => (
                    <button
                      key={item}
                      type="button"
                      onClick={() => setFilter(item)}
                      className={
                        filter === item
                          ? 'rounded-sm bg-accent-soft px-2.5 py-1 text-xs font-medium text-accent cursor-pointer'
                          : 'rounded-sm px-2.5 py-1 text-xs font-medium text-ink-secondary hover:bg-surface-subtle hover:text-ink cursor-pointer'
                      }
                    >
                      {item}
                    </button>
                  ))}
                </div>
              </CardHeader>
              <CardContent className="pt-0">
                {visibleTasks.length === 0 ? (
                  <div className="rounded-md border border-dashed border-border-strong bg-canvas px-4 py-8 text-center">
                    <p className="text-sm font-medium text-ink">No tasks in this scope</p>
                    <p className="mt-1 text-xs text-ink-muted">
                      Add a task on the right or switch the filter to view all items.
                    </p>
                  </div>
                ) : (
                  <ul className="divide-y divide-border rounded-md border border-border">
                    {visibleTasks.map((item) => (
                      <li
                        key={item.id}
                        className="flex items-center justify-between gap-3 px-4 py-3"
                      >
                        <button
                          type="button"
                          onClick={() => toggleTask(item.id)}
                          className="flex min-w-0 flex-1 items-center gap-3 text-left cursor-pointer"
                        >
                          <span
                            className={
                              item.done
                                ? 'inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-sm border border-accent bg-accent text-white'
                                : 'inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-sm border border-border-strong bg-surface'
                            }
                          >
                            {item.done ? <Check className="h-3.5 w-3.5" strokeWidth={2.25} /> : null}
                          </span>
                          <span
                            className={
                              item.done
                                ? 'truncate text-sm text-ink-muted line-through'
                                : 'truncate text-sm text-ink'
                            }
                          >
                            {item.title}
                          </span>
                        </button>
                        <div className="flex shrink-0 items-center gap-2">
                          <Badge
                            tone={
                              item.scope === 'Landing'
                                ? 'accent'
                                : item.scope === 'App'
                                  ? 'success'
                                  : 'neutral'
                            }
                          >
                            {item.scope}
                          </Badge>
                          <button
                            type="button"
                            aria-label={`Remove ${item.title}`}
                            onClick={() => removeTask(item.id)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-sm text-ink-muted transition-colors hover:bg-danger-soft hover:text-danger cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Add task form column */}
          <div className="lg:col-span-5">
            <Card>
              <CardHeader>
                <CardTitle>Add Work Item</CardTitle>
                <CardDescription>Assign a scope so teammates know which branch owns it.</CardDescription>
              </CardHeader>
              <CardContent className="pt-0">
                <form onSubmit={handleAddTask} className="flex flex-col gap-4" noValidate>
                  <Input
                    label="Task title"
                    placeholder="e.g. Build onboarding modal"
                    value={title}
                    onChange={(event) => {
                      setTitle(event.target.value);
                      if (formError) setFormError('');
                    }}
                    error={formError}
                  />

                  <div className="flex flex-col gap-1.5">
                    <span className="text-[13px] font-medium text-ink">Branch scope</span>
                    <div className="grid grid-cols-3 gap-2">
                      {(['Landing', 'App', 'Shared'] as const).map((option) => (
                        <button
                          key={option}
                          type="button"
                          onClick={() => setScope(option)}
                          className={
                            scope === option
                              ? 'h-9 rounded-md border border-accent-border bg-accent-soft text-xs font-medium text-accent cursor-pointer'
                              : 'h-9 rounded-md border border-border-strong bg-surface text-xs font-medium text-ink-secondary hover:bg-surface-subtle cursor-pointer'
                          }
                        >
                          {option}
                        </button>
                      ))}
                    </div>
                  </div>

                  <Button type="submit" className="w-full">
                    <Plus className="h-4 w-4" strokeWidth={1.75} />
                    Add to checklist
                  </Button>
                </form>
              </CardContent>
            </Card>
          </div>
        </div>
      ) : null}

      {activeTab === 'tokens' ? (
        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle>Color Tokens</CardTitle>
              <CardDescription>
                Use semantic Tailwind utilities (`bg-canvas`, `bg-surface`, `text-ink`, `bg-accent`)
                instead of raw hex values.
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-0">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {colorSpecs.map((item) => (
                  <div
                    key={item.variable}
                    className="flex items-center gap-3 rounded-md border border-border bg-canvas p-3"
                  >
                    <span
                      className={`h-10 w-10 shrink-0 rounded-sm border border-border-strong ${item.preview}`}
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-ink">{item.label}</p>
                      <p className="truncate font-mono text-xs text-ink-muted">{item.variable}</p>
                      <p className="font-mono text-[11px] tabular-nums text-ink-secondary">
                        {item.hex}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Typography Scale</CardTitle>
              <CardDescription>Geist for hierarchy and Geist Mono for tabular data.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4 pt-0">
              <div className="border-b border-border pb-4">
                <p className="font-mono text-xs text-ink-muted">Display / 600 / -0.03em</p>
                <p className="mt-1 text-3xl font-semibold tracking-[-0.03em] text-ink">
                  Modern Product SaaS
                </p>
              </div>
              <div className="border-b border-border pb-4">
                <p className="font-mono text-xs text-ink-muted">Body / 400 / max 65ch</p>
                <p className="mt-1 max-w-[65ch] text-sm leading-relaxed text-ink-secondary">
                  High-contrast neutral text on pure surfaces keeps long forms, tables, and live
                  workflows legible across desktop and mobile viewports.
                </p>
              </div>
              <div>
                <p className="font-mono text-xs text-ink-muted">Mono / tabular-nums</p>
                <p className="mt-1 font-mono text-sm tabular-nums text-ink">
                  PRJ-041 &middot; 128ms &middot; 2026-12-12
                </p>
              </div>
            </CardContent>
          </Card>
        </div>
      ) : null}

      {activeTab === 'components' ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Buttons &amp; Badges</CardTitle>
              <CardDescription>Keep at most one primary button per section.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-5 pt-0">
              <div className="flex flex-wrap gap-2">
                <Button variant="primary">Primary</Button>
                <Button variant="secondary">Secondary</Button>
                <Button variant="ghost">Ghost</Button>
                <Button variant="danger">Danger</Button>
              </div>
              <div className="flex flex-wrap gap-2 border-t border-border pt-4">
                <Badge tone="neutral">Neutral</Badge>
                <Badge tone="accent">Accent</Badge>
                <Badge tone="success">Success</Badge>
                <Badge tone="warning">Warning</Badge>
                <Badge tone="danger">Danger</Badge>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Form Controls</CardTitle>
              <CardDescription>Label above, optional hint or inline error below.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4 pt-0">
              <Input
                label="Project slug"
                placeholder="stereo-hackstage"
                hint="Lowercase letters, numbers, and hyphens only."
              />
              <Input
                label="Webhook URL"
                defaultValue="http://invalid-endpoint"
                error="URL must start with https://"
              />
            </CardContent>
          </Card>
        </div>
      ) : null}
    </AppShell>
  );
}
