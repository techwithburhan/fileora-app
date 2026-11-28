/**
 * App 1.2.5: what "Report a problem" sends to the website (POST /wp-json/fileora/v1/feedback,
 * plugin 2.25). Kept apart from the screen so it can be tested.
 */
import { Platform } from 'react-native';
import { APP_VERSION } from '../version';

export type Category = 'problem' | 'quality' | 'crash' | 'idea' | 'other';
export const CATEGORIES: { id: Category; label: string }[] = [
  { id: 'problem', label: 'Something didn’t work' },
  { id: 'quality', label: 'The result isn’t right' },
  { id: 'crash', label: 'The app closed' },
  { id: 'idea', label: 'Idea' },
  { id: 'other', label: 'Other' },
];

/** What the website gets (pure: tested in __tests__/report.test.ts). */
export function reportBody(f: { category: Category; message: string; email: string; tool?: string; error?: string }, os = Platform.OS, osVersion: string | number = Platform.Version) {
  return {
    source: os === 'ios' ? 'ios' : 'android',
    category: f.category,
    tool: f.tool ?? '',
    message: f.message.trim().slice(0, 2000),
    email: f.email.trim(),
    error: (f.error ?? '').slice(0, 255),
    app_version: APP_VERSION,
    os: `${os === 'ios' ? 'iOS' : 'Android'} ${osVersion}`.slice(0, 60),
    website: '', // the form's trap for robots: always empty from the app
  };
}
