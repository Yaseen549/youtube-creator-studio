export const STUDIO_DEFAULTS = {
  name: 'Creator Studio',
  defaultChannelLabel: 'My YouTube Channel',
  primaryFormat: 'YouTube Shorts (1080 × 1920, 30 FPS)',
};

export const PROJECT_STATUSES = [
  'Draft',
  'Ready',
  'Uploading',
  'Processing',
  'Published',
  'Failed',
  'Cancelled',
];

export const PRIVACY_OPTIONS = [
  {
    value: 'private',
    label: 'Private',
    description: 'Only permitted viewers can watch.',
  },
  {
    value: 'unlisted',
    label: 'Unlisted',
    description: 'Only people with the link can watch.',
  },
  {
    value: 'public',
    label: 'Public',
    description: 'Anyone can watch.',
  },
];

export const DEFAULT_APP_SETTINGS = {
  defaultPrivacy: 'private',
  defaultMadeForKids: false,
  defaultTimezone: 'UTC',
  defaultCategoryId: '27',
  aiProvider: 'gemini',
  aiModel: 'gemini-2.5-flash',
  imageProvider: 'none',
};

export const NAV_ITEMS = [
  { href: '/', label: 'Dashboard', icon: 'LayoutDashboard' },
  { href: '/create', label: 'Create Video', icon: 'Clapperboard' },
  { href: '/library', label: 'Video Library', icon: 'Film' },
  { href: '/publish', label: 'Publishing', icon: 'UploadCloud' },
  { href: '/drafts', label: 'Drafts', icon: 'FileEdit' },
  { href: '/history', label: 'Publishing History', icon: 'History' },
  { href: '/integrations', label: 'Connections', icon: 'Plug' },
  { href: '/settings', label: 'Settings', icon: 'Settings' },
];

export const WORKFLOW_STEPS = [
  { id: 'select', label: 'Select Video', description: 'Pick your MP4 and attach a script or topic' },
  { id: 'generate', label: 'Generate Metadata', description: 'Create titles, descriptions, tags, and ideas' },
  { id: 'review', label: 'Review & Edit', description: 'Refine details and attach a thumbnail' },
  { id: 'publish', label: 'Publish or Schedule', description: 'Confirm privacy and upload to YouTube' },
];

export const SESSION_COOKIE_NAME = 'creator_studio_session';
