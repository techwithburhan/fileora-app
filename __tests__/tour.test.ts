/**
 * App 1.5: the app tour. Built-in steps without App Center, App Center's own texts and switched-off
 * steps, shown once per tour id.
 */
let mockConfig: unknown = null;
let mockPrefs: { tour?: string } = {};
jest.mock('../src/remote/remote', () => ({
  remote: {
    get: () => ({ config: mockConfig }),
    prefs: () => mockPrefs,
    setPrefs: (p: { tour?: string }) => {
      mockPrefs = { ...mockPrefs, ...p };
    },
  },
}));

import { DEFAULT_STEPS, markTourSeen, TOUR_KEYS, tourConfig, tourDue } from '../src/tour/tour';

describe('app tour', () => {
  beforeEach(() => {
    mockConfig = null;
    mockPrefs = {};
  });

  it('has the eight built-in steps in order when App Center sends none (older plugin)', () => {
    const c = tourConfig();
    expect(c.on).toBe(true);
    expect(c.steps.map(s => s.key)).toEqual(TOUR_KEYS);
    expect(c.steps[0].title).toBe(DEFAULT_STEPS.credits.title);
    expect(c.steps.every(s => !s.custom)).toBe(true);
  });

  it('uses App Center texts, leaves out switched-off steps, keeps defaults for empty fields', () => {
    mockConfig = {
      tour: {
        on: true,
        id: 't2',
        skip: 'Chhodo',
        next: '',
        done: '',
        steps: [
          { key: 'festival', on: false, title: '', text: '' },
          { key: 'search', on: true, title: 'Dhoondho', text: '' },
        ],
      },
    };
    const c = tourConfig();
    expect(c.steps.map(s => s.key)).not.toContain('festival');
    const search = c.steps.find(s => s.key === 'search')!;
    expect(search.title).toBe('Dhoondho');
    expect(search.text).toBe(DEFAULT_STEPS.search.text);
    expect(search.custom).toBe(true);
    expect(c.skip).toBe('Chhodo');
    expect(c.id).toBe('t2');
  });

  it('is shown once per tour id, and not at all when App Center switches it off', () => {
    expect(tourDue()).toBe(true);
    markTourSeen();
    expect(tourDue()).toBe(false);
    mockConfig = { tour: { on: true, id: 'new', skip: '', next: '', done: '', steps: [] } };
    expect(tourDue()).toBe(true); // "Show the tour again to everyone"
    mockConfig = { tour: { on: false, id: 'new', skip: '', next: '', done: '', steps: [] } };
    expect(tourDue()).toBe(false);
  });
});
