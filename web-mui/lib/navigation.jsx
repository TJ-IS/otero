import {
  BarChart3,
  BookMarked,
  CalendarRange,
  Code2,
  Copy,
  Gauge,
  GitBranch,
  HardDrive,
  LibraryBig,
  Network,
  Newspaper,
  ScrollText,
  Search,
  Shield,
  Trash2,
  Users,
} from 'lucide-react';

export function buildNavigation(t, canEdit) {
  const dashboardChildren = [
    { label: t('dashboard:nav.overview'), href: '/dashboard', icon: Gauge },
    { label: t('dashboard:nav.journals'), href: '/dashboard/journals', icon: Newspaper },
    { label: t('dashboard:nav.timeline'), href: '/dashboard/timeline', icon: CalendarRange },
    { label: t('dashboard:nav.authors'), href: '/dashboard/authors', icon: Network },
    { label: t('dashboard:authors.statsTitle'), href: '/dashboard/authors/stats', icon: Users },
    { label: t('dashboard:nav.merkle'), href: '/dashboard/merkle', icon: GitBranch },
  ];

  const docsChildren = [
    { label: t('docs:nav.api'), href: '/docs/api', icon: Code2 },
    { label: t('docs:nav.agents'), href: '/docs/agents', icon: BookMarked },
  ];

  const adminChildren = [
    { label: t('admin:nav.status'), href: '/admin', icon: Gauge },
    { label: t('admin:nav.accounts'), href: '/admin/accounts', icon: Users },
    { label: t('admin:nav.logs'), href: '/admin/logs', icon: ScrollText },
    { label: t('admin:nav.duplicates'), href: '/admin/duplicates', icon: Copy },
    { label: t('admin:nav.reconcile'), href: '/admin/reconcile', icon: HardDrive },
    { label: t('admin:nav.trash'), href: '/admin/trash', icon: Trash2 },
  ];

  return [
    {
      key: 'browse',
      label: t('nav.browse'),
      items: [
        { key: 'library', href: '/library', icon: LibraryBig, label: t('nav.library') },
        { key: 'journals', href: '/journals', icon: Newspaper, label: t('nav.journals') },
        { key: 'search', href: '/search', icon: Search, label: t('nav.search') },
      ],
    },
    {
      key: 'workspace',
      label: t('nav.workspace'),
      items: [
        {
          key: 'dashboard',
          href: '/dashboard',
          icon: BarChart3,
          label: t('nav.dashboard'),
          children: dashboardChildren,
        },
      ],
    },
    {
      key: 'resources',
      label: t('nav.resources'),
      items: [
        {
          key: 'openApi',
          href: '/docs/api',
          icon: BookMarked,
          label: t('nav.openApi'),
          children: docsChildren,
        },
      ],
    },
    ...(canEdit
      ? [
          {
            key: 'administration',
            label: t('nav.administration'),
            items: [
              {
                key: 'admin',
                href: '/admin',
                icon: Shield,
                label: t('nav.admin'),
                children: adminChildren,
              },
            ],
          },
        ]
      : []),
  ];
}

export function isPathActive(pathname, href) {
  if (href === '/') return pathname === '/';
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function findCurrentNav(pathname, groups) {
  let best = null;
  for (const group of groups) {
    for (const item of group.items) {
      const candidates = [item, ...(item.children || [])];
      for (const candidate of candidates) {
        if (!isPathActive(pathname, candidate.href)) continue;
        if (!best || candidate.href.length > best.href.length) best = candidate;
      }
    }
  }
  return best;
}

export function findSectionNav(pathname, groups) {
  for (const group of groups) {
    for (const item of group.items) {
      if (isPathActive(pathname, item.href)) return item;
      if (item.children?.some((child) => isPathActive(pathname, child.href))) return item;
    }
  }
  return null;
}
